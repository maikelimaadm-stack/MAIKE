/**
 * D-PROD-756 — do aviso à resposta, sem perder nem repetir.
 *
 * 1. O aviso (já com a assinatura conferida) entra na fila e a Meta recebe o 200 na hora; o mesmo aviso de novo não entra.
 * 2. Uma mensagem por pessoa por vez, na ordem em que foi enviada. Fotos do mesmo álbum viram um documento só.
 * 3. A resposta é gravada antes de sair. Falhou certo, sai de novo depois; se pode ter saído, não se repete. Na hora de
 *    sair o acesso é conferido de novo, e uma pessoa recebe uma mensagem por vez, mesmo com duas funções mandando.
 *
 * Quem não tem vínculo não deixa nada no banco: recebe o aviso de como ligar o número, e só o código dele é olhado.
 * O que a função não terminou a tempo fica na fila; o agendador de 5 em 5 minutos passa por aqui.
 */
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../database/prismaClient.js';
import { criarMotor } from '../../../../compartilhado/interacoes/index.js';
import { TEXTOS } from '../../../../compartilhado/interacoes/textos.js';
import { escritaDoWhatsApp, lerAviso, montarEnvios, situacaoMaisNova } from '../../../../compartilhado/interacoes/canais/whatsapp.js';
import { CANAL, configDoCanal } from './canaisConfig.js';
import { criarPorta } from './canalPorta.js';
import { acharVinculo, lerPessoa, pareceCodigo, tentarVincular } from './vinculoService.js';
import { ErroDaRede, redeDoCanal } from './whatsappRede.js';

const SEGUNDO = 1000;
const HORA = 3_600_000;
/** As fotos de um álbum chegam em avisos separados, quase juntas. */
export const ESPERA_DO_ALBUM_MS = 4 * SEGUNDO;
const ALBUM_MS = 60 * SEGUNDO;
const MAX_NO_ALBUM = 8;
const PRESA_MS = 2 * 60 * SEGUNDO;
const TENTATIVAS = 3;
const TENTATIVAS_DO_ENVIO = 5;
const VOLTAS_DO_ENVIO = 5;
/** Esperando na fila de uma pessoa; acima disto é enxurrada, e o resto não entra. */
export const MAX_ESPERANDO = 30;
/** A Meta só entrega texto livre até 24 h depois da última mensagem da pessoa. */
export const JANELA_MS = 23 * HORA;
const DIAS_GUARDADO = 30;
/** Da função de 60 s, o que sobra para começar outra mensagem. */
const FOLEGO_MS = 25 * SEGUNDO;

// ─── quem não tem vínculo: só memória, por instância ─────────────────────────
/** @type {Map<string, { ate: number, respostas: number, codigos: number }>} */
const estranhos = new Map();
const chaveDoEstranho = (/** @type {any} */ m) => createHash('sha256').update(`${m.conta}|${[...m.remetente].sort().join('|')}`).digest('hex').slice(0, 24);
const contaDoEstranho = (/** @type {any} */ m) => {
  const agora = Date.now();
  if (estranhos.size > 5000) for (const [k, v] of estranhos) if (v.ate < agora) estranhos.delete(k);
  const chave = chaveDoEstranho(m);
  const atual = estranhos.get(chave);
  if (atual && atual.ate > agora) return atual;
  const nova = { ate: agora + 10 * 60 * SEGUNDO, respostas: 0, codigos: 0 };
  estranhos.set(chave, nova);
  return nova;
};
/** Só testes. */
export const esquecerEstranhos = () => estranhos.clear();

const paraDe = (/** @type {{ usuario_canal?: string|null, telefone?: string|null }} */ v) => ({ usuario: v.usuario_canal ?? null, telefone: v.telefone ?? null });
const corposDe = (/** @type {import('../../../../compartilhado/interacoes/motor.js').Resposta} */ r, /** @type {any} */ para) => montarEnvios({ ...r, texto: escritaDoWhatsApp(r.texto) }, para);

/** Mensagem de quem não está ligado: confere o código ou diz como ligar, no máximo uma vez a cada 10 minutos. */
const atenderEstranho = async (/** @type {any} */ m, /** @type {any} */ rede, /** @type {string} */ requestId) => {
  const conta = contaDoEstranho(m);
  const codigo = m.tipo === 'texto' && pareceCodigo(m.texto);
  // Muitos códigos errados do mesmo número: para de conferir e de responder.
  if (codigo ? (conta.codigos += 1) > 5 : (conta.respostas += 1) > 1) return;
  const r = codigo ? await tentarVincular(m, requestId) : 'nao_e_codigo';
  const texto = TEXTOS[r === 'feito' ? 'vinculo_feito' : r === 'recusado' ? 'codigo_recusado' : 'sem_vinculo'];
  const de = (/** @type {string} */ tipo) => m.remetente.find((/** @type {string} */ x) => x.startsWith(`${tipo}:`))?.slice(tipo.length + 1) ?? null;
  for (const corpo of corposDe({ texto }, { usuario: de('usuario'), telefone: de('telefone') })) await rede.enviar(corpo);
};

/**
 * Guarda o que chegou. Volta quantas entraram na fila; tratar é com `tratarFila`.
 * @param {any} aviso @param {{ requestId?: string, log?: any }} [o]
 */
export const receberAviso = async (aviso, { requestId = randomUUID(), log } = {}) => {
  const config = configDoCanal();
  if (!config) return { guardadas: 0 };
  const prisma = getPrismaClient();
  const { mensagens, situacoes, ignoradas } = lerAviso(aviso);
  if (ignoradas.length) log?.info({ motivos: ignoradas.map((i) => i.motivo) }, 'whatsapp: itens do aviso sem tratamento');
  let guardadas = 0;
  for (const m of mensagens) {
    if (m.conta !== config.conta || Date.now() - Date.parse(m.enviada_em) > JANELA_MS) continue;
    const v = await acharVinculo(m.canal, m.conta, m.remetente);
    // Código novo vale também para número já ligado: é assim que se volta depois de trocar a senha.
    if (!v || (m.tipo === 'texto' && pareceCodigo(m.texto))) {
      try { await atenderEstranho(m, redeDoCanal(config), requestId); } catch (err) { log?.warn({ err }, 'whatsapp: resposta a número sem vínculo não saiu'); }
      continue;
    }
    const esperando = await prisma.mensagemCanal.count({ where: { cliente_id: v.cliente_id, vinculo_id: v.id, situacao: 'pendente' } });
    if (esperando >= MAX_ESPERANDO) { log?.warn({ vinculo_id: v.id }, 'whatsapp: fila da pessoa cheia; mensagem não guardada'); continue; }
    const { count } = await prisma.mensagemCanal.createMany({
      data: [{ cliente_id: v.cliente_id, vinculo_id: v.id, canal: m.canal, conta: m.conta, id_externo: m.id_externo, tipo: m.tipo, conteudo: /** @type {any} */ ({ mensagem: m }), enviada_em: new Date(m.enviada_em), disponivel_em: new Date(Date.now() + (ehArquivo(m) ? ESPERA_DO_ALBUM_MS : 0)) }],
      skipDuplicates: true,
    });
    guardadas += count;
  }
  for (const s of situacoes) await anotarSituacao(s);
  return { guardadas };
};
const ehArquivo = (/** @type {any} */ m) => m.tipo === 'midia' && !/^(audio|video)\//.test(m.midia.mime);

const anotarSituacao = async (/** @type {any} */ s) => {
  const prisma = getPrismaClient();
  // O id é da Meta e único: diz de qual envio é, e o envio diz de qual cliente.
  const e = await prisma.envioCanal.findFirst({ where: { id_externo: s.id_externo, canal: CANAL } });
  if (!e) return;
  const situacao = situacaoMaisNova(['enviada', 'entregue', 'lida', 'falhou'].includes(e.situacao) ? e.situacao : null, s.situacao);
  await prisma.envioCanal.updateMany({ where: { id: e.id, cliente_id: e.cliente_id }, data: { situacao, ...(s.erro ? { erro: s.erro.slice(0, 200) } : {}), ...(s.cobrada === null ? {} : { cobrada: s.cobrada }), ...(s.categoria ? { categoria: s.categoria.slice(0, 32) } : {}) } });
};

/** A próxima mensagem que pode ser tratada: a mais antiga de cada pessoa que não tenha outra em andamento. */
const pegarProxima = async (/** @type {string|null} */ vinculoId) => {
  const prisma = getPrismaClient();
  const presa = new Date(Date.now() - PRESA_MS);
  await prisma.mensagemCanal.updateMany({ where: { situacao: 'tratando', pega_em: { lt: presa } }, data: { situacao: 'pendente' } });
  const linhas = /** @type {Array<{ id: string }>} */ (await prisma.$queryRaw`
    UPDATE "MensagemCanal" SET "situacao" = 'tratando', "tentativas" = "tentativas" + 1, "pega_em" = NOW() AT TIME ZONE 'UTC', "updatedAt" = NOW() AT TIME ZONE 'UTC'
    WHERE "id" = (
      SELECT f."id" FROM "MensagemCanal" f
      WHERE f."situacao" = 'pendente' AND f."disponivel_em" <= NOW() AT TIME ZONE 'UTC' AND (${vinculoId}::text IS NULL OR f."vinculo_id" = ${vinculoId})
        AND NOT EXISTS (
          SELECT 1 FROM "MensagemCanal" g WHERE g."cliente_id" = f."cliente_id" AND g."vinculo_id" = f."vinculo_id" AND g."id" <> f."id"
            AND (g."situacao" = 'tratando' OR (g."situacao" = 'pendente' AND (g."enviada_em", g."createdAt", g."id") < (f."enviada_em", f."createdAt", f."id"))))
      ORDER BY f."enviada_em", f."createdAt", f."id" LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING "id"`);
  return linhas.length ? prisma.mensagemCanal.findUnique({ where: { id: linhas[0].id }, include: { vinculo: true } }) : null;
};

/** As outras fotos do mesmo álbum, que ainda esperam. */
const pegarAlbum = async (/** @type {any} */ linha) => {
  if (!ehArquivo(linha.conteudo?.mensagem) || linha.conteudo.lidos) return [];
  const prisma = getPrismaClient();
  const dela = { cliente_id: linha.cliente_id, vinculo_id: linha.vinculo_id };
  const seguintes = /** @type {any[]} */ (await prisma.mensagemCanal.findMany({ where: { ...dela, situacao: 'pendente' }, orderBy: [{ enviada_em: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], take: MAX_NO_ALBUM - 1 }));
  const album = [];
  // Só o que veio logo em seguida e sem outra conversa no meio.
  for (const s of seguintes) { if (!ehArquivo(s.conteudo?.mensagem) || s.enviada_em.getTime() - linha.enviada_em.getTime() > ALBUM_MS) break; album.push(s); }
  if (!album.length) return [];
  await prisma.mensagemCanal.updateMany({ where: { ...dela, id: { in: album.map((a) => a.id) }, situacao: 'pendente' }, data: { situacao: 'tratando', pega_em: new Date() } });
  return album;
};

const terminar = (/** @type {any[]} */ linhas, /** @type {'tratada'|'falhou'} */ situacao, /** @type {string|null} */ erro = null) =>
  getPrismaClient().mensagemCanal.updateMany({ where: { cliente_id: linhas[0].cliente_id, id: { in: linhas.map((l) => l.id) } }, data: { situacao, erro, conteudo: Prisma.DbNull } });

/** Grava a resposta antes de mandar: a queda no meio não perde nem dobra. */
const guardarResposta = async (/** @type {any} */ linha, /** @type {any} */ r, /** @type {string} */ modo) => {
  const prisma = getPrismaClient();
  const v = await prisma.vinculoCanal.findFirstOrThrow({ where: { id: linha.vinculo_id, cliente_id: linha.cliente_id } });
  const corpos = corposDe(r, paraDe(v));
  await prisma.envioCanal.createMany({ data: corpos.map((corpo, ordem) => ({ cliente_id: linha.cliente_id, empresa_id: v.empresa_id, vinculo_id: v.id, canal: linha.canal, modo, responde_a: linha.id, ordem, corpo: /** @type {any} */ (corpo) })) });
};

const tratarUma = async (/** @type {any} */ app, /** @type {any} */ config, /** @type {any} */ linha) => {
  const prisma = getPrismaClient();
  const log = app.log;
  const requestId = randomUUID();
  const mensagem = linha.conteudo?.mensagem;
  // Voltou da queda já respondida: não conversa de novo.
  if (!mensagem || (await prisma.envioCanal.count({ where: { cliente_id: linha.cliente_id, responde_a: linha.id } }))) { await terminar([linha], 'tratada'); return; }
  if (linha.tentativas > TENTATIVAS) {
    await guardarResposta(linha, { texto: TEXTOS.falha }, config.modo);
    await terminar([linha], 'falhou', 'tentativas');
    return;
  }
  const album = await pegarAlbum(linha);
  const motor = criarMotor(criarPorta({
    app, rede: redeDoCanal(config), vinculo: linha.vinculo, requestId, juntas: album.map((a) => a.conteudo.mensagem), lidos: linha.conteudo.lidos ?? [],
    // O documento lido fica anotado: se a função cair, a volta não baixa nem lê de novo.
    aoLer: async (ids) => {
      await prisma.mensagemCanal.updateMany({ where: { id: linha.id, cliente_id: linha.cliente_id }, data: { conteudo: { mensagem: { ...mensagem, texto: [mensagem, ...album.map((a) => a.conteudo.mensagem)].map((m) => m.texto).filter(Boolean).join('\n') || null }, lidos: ids } } });
      if (album.length) await terminar(album, 'tratada');
    },
    responder: (_m, r) => guardarResposta(linha, r, config.modo),
    anotarFalha: async (m, err) => { log.error({ err, request_id: requestId, mensagem_canal: linha.id }, 'whatsapp: mensagem não tratada como devia'); },
  }));
  await motor.receber([mensagem]);
  await terminar([linha, ...album], 'tratada');
};

/** O número ainda pode receber isto? Desligado não recebe nada; com o acesso encerrado, só o recado de que encerrou. */
const aindaPode = async (/** @type {any} */ e) => {
  const v = await getPrismaClient().vinculoCanal.findFirst({ where: { id: e.vinculo_id, cliente_id: e.cliente_id, revogado_em: null } });
  if (!v) return false;
  return Boolean(await lerPessoa(v)) || corposDe({ texto: TEXTOS.acesso_encerrado }, paraDe(v)).some((c) => isDeepStrictEqual(c, e.corpo));
};

/** Pega este envio, se for a vez dele: com outro da mesma pessoa saindo, ou um mais antigo esperando, não é. */
const pegarEnvio = (/** @type {any} */ e) => getPrismaClient().$executeRaw`
  UPDATE "EnvioCanal" f SET "situacao" = 'enviando', "tentativas" = f."tentativas" + 1, "updatedAt" = NOW() AT TIME ZONE 'UTC'
  WHERE f."id" = ${e.id} AND f."cliente_id" = ${e.cliente_id} AND f."situacao" = 'pendente'
    AND NOT EXISTS (
      SELECT 1 FROM "EnvioCanal" g WHERE g."cliente_id" = f."cliente_id" AND g."vinculo_id" = f."vinculo_id" AND g."id" <> f."id"
        AND (g."situacao" = 'enviando' OR (g."situacao" = 'pendente' AND g."modo" = f."modo" AND (g."createdAt", g."ordem", g."id") < (f."createdAt", f."ordem", f."id"))))`;

const mandarUmaVez = async (/** @type {any} */ config, /** @type {any} */ rede, /** @type {string|null} */ vinculoId, /** @type {any} */ log) => {
  const prisma = getPrismaClient();
  // Trocou de modo com envio esperando: o simulado nunca sai de verdade, nem o de verdade pelo simulado.
  const espera = await prisma.envioCanal.findMany({ where: { situacao: 'pendente', modo: config.modo, ...(vinculoId ? { vinculo_id: vinculoId } : {}) }, orderBy: [{ createdAt: 'asc' }, { ordem: 'asc' }, { id: 'asc' }], take: 100 });
  const parados = new Set();
  let enviados = 0;
  for (const e of espera) {
    if (parados.has(e.vinculo_id)) continue;
    if (e.disponivel_em > new Date()) { parados.add(e.vinculo_id); continue; }
    const deste = { id: e.id, cliente_id: e.cliente_id };
    if (!(await pegarEnvio(e))) { parados.add(e.vinculo_id); continue; }
    try {
      if (!(await aindaPode(e))) { await prisma.envioCanal.updateMany({ where: deste, data: { situacao: 'falhou', erro: 'sem_acesso', corpo: {} } }); continue; }
    } catch (err) {
      // Não deu para conferir: nada saiu, então volta para a vez.
      await prisma.envioCanal.updateMany({ where: deste, data: { situacao: 'pendente' } });
      throw err;
    }
    try {
      const { id } = await rede.enviar(e.corpo);
      await prisma.envioCanal.updateMany({ where: deste, data: { situacao: 'enviada', id_externo: id } });
      enviados += 1;
    } catch (err) {
      const quando = err instanceof ErroDaRede ? err.quando : 'incerta';
      const erro = err instanceof ErroDaRede ? err.codigo : 'erro';
      log?.warn({ codigo: erro, envio: e.id }, 'whatsapp: envio não confirmado');
      const deNovo = quando === 'depois' && e.tentativas + 1 < TENTATIVAS_DO_ENVIO;
      await prisma.envioCanal.updateMany({ where: deste, data: deNovo ? { situacao: 'pendente', erro, disponivel_em: new Date(Date.now() + 30 * SEGUNDO * 2 ** e.tentativas) } : { situacao: quando === 'incerta' ? 'incerta' : 'falhou', erro } });
      if (deNovo) parados.add(e.vinculo_id);
    }
  }
  return enviados;
};

/** Manda o que está pronto, na ordem de cada pessoa. @param {any} config @param {{ vinculoId?: string|null, log?: any }} [o] */
export const enviarPendentes = async (config, { vinculoId = null, log } = {}) => {
  const prisma = getPrismaClient();
  const rede = redeDoCanal(config);
  // Ficou "enviando" e a função caiu: pode ter saído. Não se manda duas vezes.
  await prisma.envioCanal.updateMany({ where: { situacao: 'enviando', updatedAt: { lt: new Date(Date.now() - PRESA_MS) } }, data: { situacao: 'incerta', erro: 'interrompido' } });
  await prisma.envioCanal.updateMany({ where: { situacao: 'pendente', createdAt: { lt: new Date(Date.now() - JANELA_MS) } }, data: { situacao: 'falhou', erro: 'fora_da_janela' } });
  // Enquanto esta função mandava, outra pode ter deixado uma resposta esperando a vez: olha de novo antes de sair.
  let enviados = 0;
  for (let volta = 0; volta < VOLTAS_DO_ENVIO; volta += 1) {
    const n = await mandarUmaVez(config, rede, vinculoId, log);
    enviados += n;
    if (!n) break;
  }
  return enviados;
};

/**
 * Trata a fila até acabar ou até faltar tempo. @param {any} app
 * @param {{ prazoMs?: number, vinculoId?: string|null }} [o]
 */
export const tratarFila = async (app, { prazoMs = 55 * SEGUNDO, vinculoId = null } = {}) => {
  const config = configDoCanal();
  if (!config) return { ligado: false, tratadas: 0, enviados: 0 };
  const inicio = Date.now();
  const sobra = () => prazoMs - (Date.now() - inicio);
  const prisma = getPrismaClient();
  let tratadas = 0;
  let enviados = await enviarPendentes(config, { vinculoId, log: app.log });
  while (sobra() > FOLEGO_MS) {
    const linha = /** @type {any} */ (await pegarProxima(vinculoId));
    if (linha) {
      try { await tratarUma(app, config, linha); } catch (err) {
        app.log.error({ err, mensagem_canal: linha.id }, 'whatsapp: mensagem voltou para a fila');
        await prisma.mensagemCanal.updateMany({ where: { id: linha.id, cliente_id: linha.cliente_id, situacao: 'tratando' }, data: { situacao: 'pendente', disponivel_em: new Date(Date.now() + 30 * SEGUNDO), erro: 'erro' } });
      }
      tratadas += 1;
      enviados += await enviarPendentes(config, { vinculoId, log: app.log });
      continue;
    }
    // O álbum ainda está se juntando: espera o pouco que falta em vez de deixar para o agendador.
    const logo = await prisma.mensagemCanal.findFirst({ where: { situacao: 'pendente', disponivel_em: { gt: new Date(), lt: new Date(Date.now() + ESPERA_DO_ALBUM_MS + SEGUNDO) }, ...(vinculoId ? { vinculo_id: vinculoId } : {}) }, orderBy: { disponivel_em: 'asc' }, select: { disponivel_em: true } });
    if (!logo) return { ligado: true, tratadas, enviados };
    await new Promise((r) => { setTimeout(r, Math.max(50, logo.disponivel_em.getTime() - Date.now() + 20)); });
  }
  const falta = await prisma.mensagemCanal.count({ where: { situacao: 'pendente', disponivel_em: { lte: new Date() } } });
  return { ligado: true, tratadas, enviados, falta };
};

/** O que passou do prazo de guarda. Roda com o agendador. */
export const limparCanais = async () => {
  if (!configDoCanal()) return;
  const prisma = getPrismaClient();
  const velho = new Date(Date.now() - DIAS_GUARDADO * 24 * HORA);
  await prisma.mensagemCanal.deleteMany({ where: { createdAt: { lt: velho } } });
  await prisma.envioCanal.deleteMany({ where: { createdAt: { lt: velho } } });
  await prisma.propostaCanal.deleteMany({ where: { createdAt: { lt: velho } } });
  await prisma.codigoCanal.deleteMany({ where: { expira_em: { lt: new Date(Date.now() - 24 * HORA) } } });
};
