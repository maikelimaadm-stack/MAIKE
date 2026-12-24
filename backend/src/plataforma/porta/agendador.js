/**
 * O que a rodada das automações precisa do MAIKE: as regras publicadas, a trava, os fatos da central de eventos, a sessão de
 * quem publicou, e onde gravar aviso, proposta e andamento.
 */
import { createHash } from 'node:crypto';

import { Prisma } from '@prisma/client';

import { ATRASO_PADRAO_SEGUNDOS, LIMITE_MAXIMO, codificarCursor, decodificarCursor, lerEventos } from '../../centralEventos/centralEventos.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { FUSO_RESERVA, proximaHora } from '../../modules/automacoes/automacaoService.js';
import { normalizarFusoIana } from '../../modules/rebanhoLedger/rebanhoLedgerTempo.js';
import { construirAuthContext } from '../../shared/auth/authContext.js';
import { PAPEL_ADMIN_TENANT } from '../../shared/auth/exigirAdminTenant.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';
import { ErroPlataforma, ehDia } from '../../../../compartilhado/plataforma/index.js';
import { horasDo } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { REGRAS } from './regrasPublicadas.js';
import { DO_STUDIO, fatosDoStudio } from './leiturasStudio.js';
import { TAMANHO_DO_RESUMO, encerrarDosRegistros, encerrarEstas, encerrarPropostas, montarProposta, mesmoPedido, origensVencidas, resolverSituacoes, vencerPropostas } from './propostas.js';

const PAGINAS = 5;
/** A regra que ficou parada (com erro, ou esperando a correção) retoma os fatos do ponto em que estava, até este tanto. */
const DIAS_PARA_RETOMAR = 7;
/** Resumo curto de uma chave: não passa da coluna e não guarda valor de ninguém. @param {string} texto */
export const resumoDaChave = (texto) => createHash('sha256').update(texto, 'utf8').digest('hex').slice(0, TAMANHO_DO_RESUMO);
const cortar = (/** @type {any} */ v, /** @type {number} */ n) => String(v ?? '').slice(0, n);

/** Dia da semana de um dia civil: 1 = segunda, 7 = domingo. @param {string} dia */
export const diaDaSemana = (dia) => { if (!ehDia(dia)) throw new ErroPlataforma('DATA_INVALIDA', 'dia inválido'); return new Date(`${dia}T00:00:00Z`).getUTCDay() || 7; };
/** O último dia do mês de um dia civil. @param {string} dia */
const fimDoMes = (dia) => new Date(Date.UTC(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)), 0)).getUTCDate();
/** A regra roda neste dia? O dia que o mês não tem vale no último. @param {{ dias?: number[], dias_do_mes?: number[] }} quando @param {string} dia */
export const rodaNoDia = (quando, dia) => {
  if (!quando.dias_do_mes?.length) return !quando.dias?.length || quando.dias.includes(diaDaSemana(dia));
  const [hoje, ultimo] = [Number(dia.slice(8, 10)), fimDoMes(dia)];
  return quando.dias_do_mes.some((d) => Math.min(d, ultimo) === hoje);
};

/** Próxima vez de uma regra. A de fato roda a cada passada. @param {any} quando @param {Date} agora @param {string} fuso */
export const proximaVez = (quando, agora, fuso) => {
  if (quando.tipo === 'fato') return agora;
  const seguinte = (/** @type {Date} */ de) => new Date(Math.min(...horasDo(quando).map((h) => proximaHora(de, h, fuso).getTime())));
  let c = seguinte(agora);
  const dia = (/** @type {Date} */ d) => new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  while (!rodaNoDia(quando, dia(c))) c = seguinte(c);
  return c;
};
const fusoDe = async (/** @type {any} */ db, /** @type {string} */ clienteId, /** @type {string} */ empresaId) =>
  normalizarFusoIana((await db.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } }, select: { fuso_horario: true } }))?.fuso_horario) || FUSO_RESERVA;

/** Fato antigo não dispara regra nova: ela começa a ler do agora, menos o atraso de segurança. @param {Date} agora */
const cursorDeAgora = (agora) => codificarCursor({ t: new Date(agora.getTime() - ATRASO_PADRAO_SEGUNDOS * 1000).toISOString(), i: '~' });
/** O cursor guardado, se não for velho demais. @param {string|null|undefined} cursor @param {Date} agora */
const cursorGuardado = (cursor, agora) => {
  const c = decodificarCursor(cursor ?? null);
  if (!c) return cursorDeAgora(agora);
  const limite = new Date(agora.getTime() - DIAS_PARA_RETOMAR * 86_400_000);
  return c.t < limite ? codificarCursor({ t: limite.toISOString(), i: '~' }) : /** @type {string} */ (cursor);
};
/** A primeira falha desde a última vez em que rodou certo, e a versão que falhou. @param {any} db @param {{ cliente_id: string, id?: string, falhas?: number, ultima_em?: Date|null }} l @returns {Promise<{ createdAt: Date, versao: number|null }|null>} */
const comecouAFalhar = async (db, l) => (!l.falhas || !l.id ? null : (await db.automacaoExecucao.findFirst({
  where: { cliente_id: l.cliente_id, automacao_id: l.id, resultado: { in: ['FALHOU', 'PAROU'] }, ...(l.ultima_em ? { createdAt: { gt: l.ultima_em } } : {}) }, orderBy: { createdAt: 'asc' }, select: { createdAt: true, versao: true },
})));
/** Quando rodava a versão que deve: a que falhou ou, sem falha, a que estava valendo. A linha já pode ter a hora da versão nova. @param {any} db @param {any} l @param {number|null|undefined} versao */
const comoRodava = async (db, l, versao) => { const n = versao ?? l.definicao_versao; return l.definicao_id && n ? (await REGRAS.documento(db, l.cliente_id, l.definicao_id, n))?.quando ?? null : null; };
/**
 * Por onde uma regra nova, trocada ou religada começa: sem situações e do agora. A que estava rodando, ou parou por erro,
 * retoma os fatos de onde estava: o que aconteceu enquanto ela falhava não se perde.
 * @param {any} db @param {{ id?: string, cliente_id: string, empresa_id: string, ativo?: boolean, falhas?: number, cursor_eventos?: string|null, proxima_em?: Date|null, ultima_em?: Date|null, gatilho?: string, agenda_hora?: number|null, definicao_id?: string|null, definicao_versao?: number|null }} l @param {any} quando @param {Date} agora
 */
export const recomeco = async (db, l, quando, agora) => {
  const falha = await comecouAFalhar(db, l);
  return {
    situacoes: {}, falhas: 0, ultimo_erro: null, cursor_eventos: l.ativo || l.falhas ? cursorGuardado(l.cursor_eventos, agora) : cursorDeAgora(agora), proxima_em: devendo({ ...l, desde: falha?.createdAt, antes: await comoRodava(db, l, falha?.versao) }, quando, agora, await fusoDe(db, l.cliente_id, l.empresa_id)),
  };
};
const UM_DIA_MS = 86_400_000;
/** Até quando se procura a rodada que falhou: a mensal parada há mais de um mês espera a próxima. */
const DIAS_DEVENDO = 31;
/**
 * A rodada que já passou da hora e não saiu (a regra falhou, ou a passada ainda não chegou nela) sai agora com a versão nova, em vez de
 * ficar para amanhã. Só se a hora da versão nova já passou hoje, ou se a hora é a mesma: quem trocou das 7h para as 18h espera as 18h, e
 * a regra que era por acontecimento não devia hora nenhuma. A que parou por erro procura desde a primeira falha: a do dia 1, religada no dia 3,
 * ainda deve a do mês.
 * @param {{ ativo?: boolean, falhas?: number, proxima_em?: Date|null, gatilho?: string, agenda_hora?: number|null, desde?: Date|null, antes?: any }} l `desde`: quando ela começou a falhar; `antes`: quando rodava a versão que deve @param {any} quando @param {Date} agora @param {string} fuso
 */
export const devendo = (l, quando, agora, fuso) => {
  const depois = proximaVez(quando, agora, fuso);
  const ficou = Boolean(l.falhas) || Boolean(l.ativo && l.proxima_em && l.proxima_em <= agora);
  const { antes } = l;
  if (quando.tipo !== 'horario' || !ficou || (antes ? antes.tipo !== 'horario' : l.gatilho === 'evento')) return depois;
  /** @type {Date|null} */
  let ultima = null;
  const desde = Math.max(Math.min(agora.getTime(), l.desde?.getTime() ?? Infinity) - UM_DIA_MS, agora.getTime() - DIAS_DEVENDO * UM_DIA_MS);
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: fuso, year: 'numeric', month: '2-digit', day: '2-digit' });
  // Só o dia em que as duas versões rodam: a do dia 1 que passou para o dia 10 não devia a do dia 10.
  for (let t = proximaVez(quando, new Date(desde), fuso); t <= agora; t = proximaVez(quando, t, fuso)) if (!antes || rodaNoDia(antes, dia.format(t))) ultima = t;
  if (!ultima) return depois;
  return dia.format(ultima) === dia.format(agora) || (antes ? antes.hora : l.agenda_hora) === quando.hora ? agora : depois;
};
const agoraDoBanco = async (/** @type {any} */ db) => /** @type {any[]} */ (await db.$queryRaw`SELECT now() AS agora`)[0].agora;

/**
 * Uma página de fatos do sistema e dos módulos criados, em ordem, com um cursor só: os dois saem da mesma trilha. Os dois
 * leem até o mesmo instante; se um deles parou antes, o outro para junto, e o que passou disso fica para a próxima.
 * @param {any} contexto @param {{ empresaId: string, tipos: string[], depois: string|null }} p
 */
const lerPagina = async (contexto, { empresaId, tipos, depois }) => {
  const [criados, doSistema] = [tipos.filter((t) => t.startsWith(DO_STUDIO)), tipos.filter((t) => !t.startsWith(DO_STUDIO))];
  /** @type {any} */
  const um = doSistema.length ? await lerEventos(contexto, { empresa_id: empresaId, depois, tipos: doSistema, limite: LIMITE_MAXIMO }) : null;
  if (!criados.length) return um;
  const prisma = getPrismaClient();
  const ate = um?.ate ?? new Date((await agoraDoBanco(prisma)).getTime() - ATRASO_PADRAO_SEGUNDOS * 1000).toISOString();
  const dois = await fatosDoStudio(prisma, contexto, { empresa_id: empresaId, tipos: criados, depois, ate });
  if (!um) return dois;
  const ordem = (/** @type {{ t: Date, i: string }} */ a, /** @type {{ t: Date, i: string }} */ b) => a.t.getTime() - b.t.getTime() || (a.i < b.i ? -1 : a.i > b.i ? 1 : 0);
  const posicoes = [um, dois].map((r) => ({ completo: r.completo !== false, c: decodificarCursor(r.proximo) })).filter((x) => x.c !== null);
  const pararam = posicoes.filter((x) => !x.completo).map((x) => /** @type {any} */ (x.c)).sort(ordem);
  const fim = pararam[0] ?? posicoes.map((x) => /** @type {any} */ (x.c)).sort(ordem).at(-1) ?? null;
  const dentro = (/** @type {any} */ e) => fim !== null && ordem({ t: new Date(e.ocorrido_em), i: e.id }, fim) <= 0;
  return {
    eventos: [...um.eventos, ...dois.eventos].filter(dentro).sort((a, b) => ordem({ t: new Date(a.ocorrido_em), i: a.id }, { t: new Date(b.ocorrido_em), i: b.id })),
    proximo: fim ? codificarCursor({ t: fim.t.toISOString(), i: fim.i }) : depois, completo: !pararam.length,
  };
};
/** @param {any} contexto @param {{ empresaId: string, tipos: string[], depois: string|null }} p */
const lerPaginas = async (contexto, { empresaId, tipos, depois }) => {
  /** @type {any[]} */
  let fatos = [];
  let cursor = depois;
  for (let n = 0; n < PAGINAS; n += 1) {
    const r = await lerPagina(contexto, { empresaId, tipos, depois: cursor });
    fatos = fatos.concat(r.eventos);
    cursor = r.proximo ?? cursor;
    if (r.completo !== false) return { fatos, cursor, cortado: false };
  }
  return { fatos, cursor, cortado: true };
};

const LINHA = Object.freeze({ id: true, cliente_id: true, empresa_id: true, nome: true, criado_por: true, definicao_id: true, definicao_versao: true, falhas: true });

export const agendador = Object.freeze({
  agora: () => agoraDoBanco(getPrismaClient()),

  /**
   * Põe as linhas de andamento de acordo com as definições publicadas: regra nova nasce DESLIGADA em cada fazenda; versão
   * nova esquece as situações e roda com a permissão de quem publicou; regra tirada do ar (ou de uma fazenda) para.
   * Com `so`, só aquela definição: quem acabou de publicar liga sem esperar a próxima passada.
   * @param {{ cliente_id: string, definicao_id: string }|null} [so]
   */
  sincronizar: async (so = null) => {
    const prisma = getPrismaClient();
    if (!so) await vencerPropostas();
    const publicadas = (await REGRAS.publicadas(prisma)).filter((r) => !so || (r.cliente_id === so.cliente_id && r.id === so.definicao_id));
    const agora = await agoraDoBanco(prisma);
    const linhas = await prisma.automacao.findMany({ where: { acao: 'regra', ...(so ?? {}) }, select: { ...LINHA, ativo: true, cursor_eventos: true, proxima_em: true, ultima_em: true, gatilho: true, agenda_hora: true } });
    const porChave = new Map(linhas.map((l) => [`${l.cliente_id}|${l.definicao_id}|${l.empresa_id}`, l]));
    const vivas = new Set();
    for (const r of publicadas) {
      const empresas = r.empresas ?? (await prisma.empresa.findMany({ where: { cliente_id: r.cliente_id }, select: { id: true } })).map((e) => e.id);
      /** @type {any} */
      let doc = null;
      for (const empresaId of empresas) {
        const chave = `${r.cliente_id}|${r.id}|${empresaId}`;
        vivas.add(chave);
        const atual = porChave.get(chave);
        if (atual?.definicao_versao === r.versao) continue;
        doc ??= await REGRAS.documento(prisma, r.cliente_id, r.id, r.versao);
        if (!doc?.quando) continue;
        const dados = {
          nome: cortar(doc.nome, 120), definicao_versao: r.versao, criado_por: r.autor_id, gatilho: doc.quando.tipo === 'fato' ? 'evento' : 'agenda', agenda_hora: doc.quando.tipo === 'fato' ? null : doc.quando.hora,
          eventos: doc.quando.fatos ?? [], ...(await recomeco(prisma, { ...atual, cliente_id: r.cliente_id, empresa_id: empresaId }, doc.quando, agora)),
          // Parada por erro: continua marcada até alguém religar, que é quando ela retoma os fatos de onde parou.
          ...(atual && !atual.ativo && atual.falhas ? { falhas: atual.falhas } : {}),
        };
        // Outro servidor pode ter trocado a versão, e já rodado, desde a leitura: escrever por cima esqueceria o que ela avisou.
        if (atual) {
          const { count } = await prisma.automacao.updateMany({ where: { cliente_id: r.cliente_id, id: atual.id, definicao_versao: atual.definicao_versao }, data: dados });
          // Não olha mais uma lista: ninguém voltaria a conferir o que a versão de antes avisou.
          if (count && (!doc.olhar || doc.olhar.so_do_fato)) await resolverSituacoes(prisma, [atual.id]);
        } else await prisma.automacao.createMany({ skipDuplicates: true, data: [{ cliente_id: r.cliente_id, empresa_id: empresaId, definicao_id: r.id, acao: 'regra', ativo: false, ...dados }] });
      }
    }
    const paradas = linhas.filter((l) => l.ativo && !vivas.has(`${l.cliente_id}|${l.definicao_id}|${l.empresa_id}`)).map((l) => l.id);
    if (paradas.length) await prisma.$transaction(async (tx) => { await tx.automacao.updateMany({ where: { id: { in: paradas } }, data: { ativo: false } }); await resolverSituacoes(tx, paradas); });
  },

  /** @param {Date} agora @param {number} limite */
  devidas: (agora, limite) => getPrismaClient().automacao.findMany({
    where: { acao: 'regra', ativo: true, cliente: { ativo: true }, proxima_em: { lte: agora } }, orderBy: [{ ultima_em: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }], take: limite, select: LINHA,
  }),

  /** O cursor logo depois de um fato. @param {{ id: string, ocorrido_em: string }} fato */
  cursorDoFato: (fato) => codificarCursor({ t: fato.ocorrido_em, i: fato.id }),
  /** @param {any} contexto @param {{ empresaId: string, tipos: string[], depois: string|null }} p */
  fatosNovos: (contexto, p) => lerPaginas(contexto, p),
  /** @param {any} contexto @param {{ empresaId: string, tipos: string[], dias: number }} p */
  fatosRecentes: (contexto, { empresaId, tipos, dias }) => lerPaginas(contexto, { empresaId, tipos, depois: codificarCursor({ t: new Date(Date.now() - dias * 86_400_000).toISOString(), i: '~' }) }),

  /**
   * Uma regra, travada, numa transação: aviso, proposta, histórico e andamento entram juntos ou não entram.
   * Outra passada já está com ela, ou deixou de estar devida: devolve `null`.
   * @param {any} regra @param {Date} agora @param {number} tempo_ms @param {(g: any) => Promise<any>} fn
   */
  comTrava: (regra, agora, tempo_ms, fn) => getPrismaClient().$transaction(async (tx) => {
    const travada = /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`SELECT id FROM "Automacao" WHERE cliente_id = ${regra.cliente_id} AND id = ${regra.id} AND ativo AND proxima_em <= ${agora} FOR UPDATE SKIP LOCKED`));
    if (!travada.length) return null;
    const onde = { cliente_id_id: { cliente_id: regra.cliente_id, id: regra.id } };
    const linha = /** @type {any} */ (await tx.automacao.findUnique({ where: onde }));
    const doc = await REGRAS.documento(tx, linha.cliente_id, linha.definicao_id, linha.definicao_versao);
    if (!doc) throw new ErroPlataforma('REGRA_NAO_VALE', 'a versão publicada não foi encontrada');
    const usuario = await tx.usuario.findUnique({ where: { cliente_id_id: { cliente_id: linha.cliente_id, id: linha.criado_por } }, select: { id: true, login: true } });
    if (!usuario) throw new ErroPlataforma('REGRA_NAO_VALE', 'quem publicou a automação não existe mais');
    const contexto = { requestId: `automacao-${linha.id}`, aparelhoId: null, origem: ORIGENS.AUTOMACAO, auth: construirAuthContext({ cliente_id: linha.cliente_id, usuario_id: usuario.id, login: usuario.login }) };
    const base = { cliente_id: linha.cliente_id, empresa_id: linha.empresa_id, automacao_id: linha.id };
    const chaveDe = (/** @type {string} */ c) => `regra:${resumoDaChave(`${linha.id}|${c}`)}`;
    return fn(Object.freeze({
      linha, doc, contexto, resumo: (/** @type {string} */ c) => resumoDaChave(c),
      /** De uma lista de escolhidos, quem ainda está na conta. @param {string[]} todas @returns {Promise<(quais: string[]) => string[]>} */
      quemLe: async (todas) => {
        const usuarios = await tx.usuario.findMany({ where: { cliente_id: linha.cliente_id, ativo: true, OR: [{ id: { in: todas } }, { papel_tenant: PAPEL_ADMIN_TENANT }] }, select: { id: true, papel_tenant: true }, orderBy: { id: 'asc' } });
        const presentes = new Set(usuarios.map((u) => u.id));
        const responsaveis = [...new Set([linha.criado_por, ...usuarios.filter((u) => u.papel_tenant === PAPEL_ADMIN_TENANT).map((u) => u.id)])];
        return (quais) => { const ficam = quais.filter((id) => presentes.has(id)); return ficam.length ? ficam : responsaveis; };
      },
      avisar: async (/** @type {any} */ a) => (await tx.avisoInterno.createMany({
        skipDuplicates: true,
        data: [{
          ...base, modulo: a.modulo ?? 'automacoes', titulo: cortar(a.titulo, 160), texto: cortar(a.texto, 2000), chave: chaveDe(a.chave), categoria: a.categoria, prioridade: a.prioridade, fonte: a.fonte ?? null,
          campos: a.campos ?? [], destinatarios: a.destinatarios ?? [], dados: a.dados ?? Prisma.DbNull, situacoes: a.situacoes ?? [], registro_tipo: a.registro_tipo ?? null, registro_id: a.registro_id ?? null,
        }],
      })).count,
      propor: async (/** @type {any} */ p) => {
        const nova = { titulo: cortar(p.titulo, 160), ...await montarProposta(tx, p.operacao, p.corpo, linha.empresa_id, p.pessoa) };
        // O mesmo registro, corrigido: fica pronto o de agora. Se nada do pedido mudou, o que já espera continua.
        const espera = p.do_fato ? await tx.propostaAutomacao.findFirst({ where: { cliente_id: linha.cliente_id, automacao_id: linha.id, origem: p.origem, situacao: 'PENDENTE' }, select: { titulo: true, operacao: true, corpo: true } }) : null;
        if (espera && !mesmoPedido(espera, nova)) await encerrarEstas(tx, linha, [p.origem]);
        return (await tx.propostaAutomacao.createMany({ skipDuplicates: true, data: [{ ...base, versao: linha.definicao_versao, vence_em: p.vence_em, chave: chaveDe(p.chave), origem: p.origem, fonte: p.fonte, campos: p.campos, ...nova }] })).count;
      },
      avisosDesde: (/** @type {Date} */ desde) => tx.avisoInterno.count({ where: { ...base, createdAt: { gte: desde } } }),
      /** Aviso em aberto cujas situações acabaram todas: resolvido. @param {string[]} valendo */
      resolver: async (valendo) => {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "AvisoInterno" SET resolvido_em = ${agora}, "updatedAt" = ${agora}
           WHERE cliente_id = ${linha.cliente_id} AND automacao_id = ${linha.id} AND resolvido_em IS NULL AND cardinality(situacoes) > 0 AND NOT (situacoes && ${valendo}::text[])`);
      },
      /** O que ela tinha avisado sobre os dados deixa de contar como em aberto. */
      recomecar: () => resolverSituacoes(tx, [linha.id]),
      /** O aviso que falava só destes registros. @param {string[]} registros */
      resolverDe: async (registros) => { await tx.avisoInterno.updateMany({ where: { cliente_id: linha.cliente_id, automacao_id: linha.id, resolvido_em: null, registro_id: { in: registros } }, data: { resolvido_em: agora } }); },
      /** Destas, as que tiveram a última proposta vencida. @param {string[]} origens @returns {Promise<Set<string>>} */
      venceram: (origens) => origensVencidas(tx, linha, origens),
      /** Proposta que ninguém decidiu e cuja situação acabou: encerrada. @param {string[]} valendo */
      encerrar: (valendo) => encerrarPropostas(tx, linha, valendo),
      /** @param {string[]} registros @param {string[]} valem */
      encerrarDosRegistros: (registros, valem) => encerrarDosRegistros(tx, linha, registros, valem),
      anotar: async (/** @type {any} */ e) => { await tx.automacaoExecucao.create({ data: { ...base, versao: linha.definicao_versao, ...e } }); },
      andar: async (/** @type {any} */ dados) => {
        await tx.automacao.update({ where: onde, data: { ...dados, ultima_em: agora, falhas: 0, ultimo_erro: null, proxima_em: proximaVez(doc.quando, agora, await fusoDe(tx, linha.cliente_id, linha.empresa_id)) } });
      },
    }));
  }, { maxWait: 2000, timeout: tempo_ms + 2000 }),

  /** @param {any} regra @param {{ mensagem: string, falhas: number, parar: boolean, proxima: Date }} f */
  anotarFalha: (regra, { mensagem, falhas, parar, proxima }) => getPrismaClient().$transaction(async (tx) => {
    const base = { cliente_id: regra.cliente_id, empresa_id: regra.empresa_id, automacao_id: regra.id };
    const { count } = await tx.automacao.updateMany({ where: { cliente_id: regra.cliente_id, id: regra.id, falhas: falhas - 1, definicao_versao: regra.definicao_versao }, data: { falhas, ultimo_erro: cortar(mensagem, 500), proxima_em: proxima, ...(parar ? { ativo: false } : {}) } });
    if (!count) return;
    await tx.automacaoExecucao.create({ data: { ...base, versao: regra.definicao_versao, resultado: parar ? 'PAROU' : 'FALHOU', erro: cortar(mensagem, 500) } });
    if (parar) {
      // Quem publicou pode ter saído: os administradores também precisam saber que ela parou.
      const admins = await tx.usuario.findMany({ where: { cliente_id: regra.cliente_id, ativo: true, papel_tenant: PAPEL_ADMIN_TENANT }, select: { id: true }, orderBy: { id: 'asc' } });
      await tx.avisoInterno.create({ data: {
        ...base, modulo: 'automacoes', titulo: cortar(`A automação "${regra.nome}" parou`, 160), texto: cortar(`Ela falhou ${falhas} vezes seguidas e foi desligada. Motivo: ${mensagem}`, 2000),
        chave: `regra:${resumoDaChave(`${regra.id}|parou|${proxima.toISOString()}`)}`, categoria: 'sistema', prioridade: 'alta', destinatarios: [...new Set([regra.criado_por, ...admins.map((a) => a.id)])],
      } });
    }
  }),
});
