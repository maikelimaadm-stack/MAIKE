/**
 * D-PROD-756 — a porta do motor das interações (`compartilhado/interacoes/motor.js`) para uma conversa de fora do app.
 *
 * Não há segundo MAK IA: a mensagem vira uma chamada interna às MESMAS rotas que o app usa (perguntar, ler documento,
 * transcrever, confirmar, cancelar), com uma sessão curta da pessoa do vínculo. Autenticação, permissão, teto de gasto,
 * ensaio, cartão, reserva do Confirmar e trilha são os de sempre; a trilha só diz que veio do WhatsApp.
 */
import { randomUUID } from 'node:crypto';

import { getPrismaClient } from '../../database/prismaClient.js';
import { CATALOGO, operacaoPermitida } from '../../catalogoSistema/catalogoSistema.js';
import { carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { ORIGENS, comOrigem } from '../../shared/request/origemDaRequisicao.js';
import { dizer } from '../../../../compartilhado/interacoes/textos.js';
import { descobrir } from '../../../../compartilhado/interacoes/index.js';
import { formatoDaRota } from '../assistente/assistenteEnsaio.js';
import { cancelarCartao, carregarConversa, cartoesPendentes } from '../assistente/assistenteConversa.js';
import { lerVale } from '../assistente/assistenteLancamentos.js';
import { montarPayloadDeSessao } from '../auth/authService.js';
import { FORMATOS, formatoDoArquivo } from '../assistente/documentos/formatoDoArquivo.js';
import { MidiaRecusada } from './whatsappRede.js';
import { escolherAvisos, lerPessoa } from './vinculoService.js';

/** Uma proposta que ficou gravando além disto não teve resposta: pode ter gravado. */
const GRAVANDO_PRESA_MS = 2 * 60 * 1000;
/** O documento lido há pouco segue valendo na conversa, até algo ser gravado. */
const DOCUMENTO_NA_CONVERSA_MS = 15 * 60 * 1000;
const PEDIDO_DO_DOCUMENTO = 'Mandei este documento. Diga o que é e prepare o lançamento dele; o que faltar ou estiver em dúvida, me pergunte.';
const MAX_PERGUNTA = 1000;
const EM_ABERTO = Object.freeze(['aberta', 'corrigindo']);

/** @typedef {import('../../../../compartilhado/interacoes/motor.js').Porta} Porta @typedef {import('../../../../compartilhado/interacoes/motor.js').Acesso & { sessao: () => string, auth: any }} AcessoDaqui */
/** O que a pessoa pode ler: a mensagem do próprio servidor. */
class RecusaDaRota extends Error {}
const frase = (/** @type {unknown} */ t) => { const s = String(t ?? '').trim(); return s ? `${s[0].toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? '' : '.'}` : ''; };

/**
 * @param {{ app: import('fastify').FastifyInstance, rede: import('./whatsappRede.js').Rede, vinculo: any, requestId: string, juntas?: any[], responder: Porta['responder'], anotarFalha: Porta['anotarFalha'], aoLer?: (ids: string[]) => Promise<void>, lidos?: string[] }} o
 * @returns {Porta}
 */
export const criarPorta = ({ app, rede, vinculo, requestId, juntas = [], responder, anotarFalha, aoLer, lidos = [] }) => {
  const prisma = getPrismaClient();
  const cliente_id = vinculo.cliente_id;
  const quem = { clienteId: cliente_id, usuarioId: vinculo.usuario_id };
  const cancelarVales = async (/** @type {any} */ corpo, /** @type {Set<string>} */ menos = new Set()) => { for (const vale of corpo?.vales ?? []) if (!menos.has(vale)) await cancelarCartao(quem, vale, requestId).catch(() => {}); };

  /** @param {AcessoDaqui} a @param {'POST'} metodo @param {string} url @param {any} corpo */
  const chamar = async (a, metodo, url, corpo) => {
    const r = await comOrigem(ORIGENS.WHATSAPP, () => app.inject({ method: metodo, url, payload: corpo, headers: { authorization: `Bearer ${a.sessao()}`, 'x-request-id': requestId } }));
    const lido = r.json();
    // Desligado é resposta para a pessoa, não falha.
    if (r.statusCode >= 500 && lido?.code !== 'ASSISTENTE_NAO_CONFIGURADO') throw new Error(`rota interna ${url} respondeu ${r.statusCode}: ${lido?.code}`);
    if (r.statusCode >= 400) throw new RecusaDaRota(frase(lido?.message));
    return lido;
  };

  /** Guarda e lê os arquivos da mensagem (e os do mesmo álbum) como um documento só. @param {AcessoDaqui} a @param {any[]} mensagens */
  const lerArquivos = async (a, mensagens) => {
    const ids = [];
    for (const { midia } of mensagens) {
      const bytes = await rede.baixar(midia);
      const { id } = await chamar(a, 'POST', '/assistente/documentos', { empresa_id: a.empresa, nome: midia.nome ?? `arquivo.${extensaoDe(bytes, midia)}`, conteudo: bytes.toString('base64') });
      ids.push(id);
    }
    await chamar(a, 'POST', '/assistente/documentos/ler', { empresa_id: a.empresa, documentos: ids });
    await aoLer?.(ids);
    return ids;
  };

  /** O último documento lido nesta conversa, se nada foi gravado depois dele. @param {AcessoDaqui} a */
  const documentoDaConversa = async (a) => {
    const dono = { cliente_id, empresa_id: String(a.empresa), usuario_id: a.pessoa };
    const d = await prisma.documentoAssistente.findFirst({ where: { ...dono, situacao: 'lido', lido_em: { gt: new Date(Date.now() - DOCUMENTO_NA_CONVERSA_MS) } }, orderBy: { lido_em: 'desc' }, select: { id: true, lido_em: true } });
    if (!d?.lido_em) return [];
    const gravou = await prisma.propostaCanal.findFirst({ where: { ...dono, canal: vinculo.canal, estado: { in: ['feita', 'incerta'] }, updatedAt: { gt: d.lido_em } }, select: { id: true } });
    return gravou ? [] : [d.id];
  };

  /** @param {any} mensagem @param {AcessoDaqui} a @returns {Promise<{ pergunta: string, documentos: string[] }>} */
  const perguntaDe = async (mensagem, a) => {
    if (mensagem.tipo === 'midia') {
      const { mime } = mensagem.midia;
      if (mime.startsWith('audio/')) {
        const bytes = await rede.baixar(mensagem.midia);
        const { texto } = await chamar(a, 'POST', '/assistente/transcrever', { audio: bytes.toString('base64'), tipo: mime, empresa_id: a.empresa });
        if (!texto) throw new RecusaDaRota('Não entendi o áudio. Grave de novo ou escreva.');
        return { pergunta: texto, documentos: await documentoDaConversa(a) };
      }
      if (mime.startsWith('video/')) throw new RecusaDaRota(dizer({}, 'nao_suportada'));
      const todas = [mensagem, ...juntas];
      const documentos = lidos.length ? lidos : await lerArquivos(a, todas);
      return { pergunta: todas.map((m) => m.texto).filter(Boolean).join('\n') || PEDIDO_DO_DOCUMENTO, documentos };
    }
    if (mensagem.tipo === 'local') return { pergunta: `${mensagem.texto ? `${mensagem.texto}\n` : ''}Mandei a minha localização: latitude ${mensagem.local.latitude}, longitude ${mensagem.local.longitude}.`, documentos: await documentoDaConversa(a) };
    return { pergunta: mensagem.texto, documentos: await documentoDaConversa(a) };
  };

  const deBanco = (/** @type {any} */ p) => ({ id: p.id, versao: p.versao, estado: p.estado, pessoa: p.usuario_id, empresa: p.empresa_id, canal: p.canal, operacao: p.operacao, corpo: p.corpo, linhas: p.linhas, expira_em: p.expira_em.toISOString() });

  return {
    // A repetição já foi barrada ao entrar na fila (unique da mensagem); quem pega a linha é o único a tratá-la.
    registrar: async () => true,
    acharVinculo: async () => ({ id: vinculo.id }),
    tentarVincular: async () => 'nao_e_codigo',
    lerAcesso: async () => {
      const v = await prisma.vinculoCanal.findFirst({ where: { id: vinculo.id, cliente_id } });
      const pessoa = await lerPessoa(v);
      if (!v || !pessoa) return null;
      const empresa = v.empresa_id && pessoa.empresas.some((e) => e.id === v.empresa_id) ? v.empresa_id : pessoa.empresas.length === 1 ? pessoa.empresas[0].id : null;
      await prisma.vinculoCanal.update({ where: { id: v.id }, data: { empresa_id: empresa, ultimo_uso_em: new Date() } });
      const carga = montarPayloadDeSessao({ clienteId: cliente_id, usuarioId: v.usuario_id, login: pessoa.login, clienteSessaoEpoca: v.epoca_cliente, usuarioSessaoEpoca: v.epoca_usuario });
      // Uma por chamada: o freio de rajada do app conta por sessão, e aqui quem freia é a fila (e o teto de gasto).
      const sessao = () => app.jwt.sign(carga, { expiresIn: '5m', jti: randomUUID() });
      return /** @type {AcessoDaqui} */ ({ pessoa: v.usuario_id, empresa, empresas: pessoa.empresas, idioma: 'pt-BR', sessao, auth: { ...quem, login: pessoa.login } });
    },
    mudarAvisos: async (_id, ligar) => { await escolherAvisos({ requestId, origem: ORIGENS.WHATSAPP, auth: { clienteId: cliente_id, usuarioId: vinculo.usuario_id } }, vinculo.id, ligar ? 'todos' : 'nenhum'); },
    trocarEmpresa: async (_id, empresaId) => {
      await prisma.vinculoCanal.updateMany({ where: { id: vinculo.id, cliente_id, revogado_em: null }, data: { empresa_id: empresaId } });
      const abertas = await prisma.propostaCanal.findMany({ where: { cliente_id, usuario_id: vinculo.usuario_id, canal: vinculo.canal, estado: { in: [...EM_ABERTO] } } });
      await prisma.propostaCanal.updateMany({ where: { cliente_id, id: { in: abertas.map((p) => p.id) }, estado: { in: [...EM_ABERTO] } }, data: { estado: 'cancelada' } });
      for (const p of abertas) await cancelarVales(p.corpo);
    },
    capacidades: async (acesso) => {
      const autorizacao = await carregarAutorizacao({ auth: /** @type {AcessoDaqui} */ (acesso).auth });
      return descobrir({ modulos: CATALOGO.modulos, permitida: (op) => operacaoPermitida(autorizacao, op), schemaDe: (op) => formatoDaRota(op.rota.metodo, op.rota.url)?.body ?? null });
    },
    conversar: async ({ mensagem, acesso, capacidades }) => {
      const a = /** @type {AcessoDaqui} */ (acesso);
      try {
        const { pergunta, documentos } = await perguntaDe(mensagem, a);
        if (pergunta.length > MAX_PERGUNTA) return { texto: `A mensagem ficou comprida demais. Mande em partes de até ${MAX_PERGUNTA} letras.` };
        const r = await chamar(a, 'POST', '/assistente/perguntar', { empresa_id: a.empresa, pergunta, ...(documentos.length ? { documentos } : {}) });
        const cartoes = (r.acoes ?? []).filter((/** @type {any} */ x) => x?.tipo === 'lancamento' && typeof x.vale === 'string');
        if (!cartoes.length) return { texto: r.resposta };
        // Vários cartões vão numa confirmação só, todos à vista e na ordem. Um bloqueado segura todos.
        const barrado = cartoes.find((/** @type {any} */ c) => { const cap = capacidades.find((x) => x.operacao === c.operacao); return !cap?.pronta || !cap.grava; });
        const linhas = cartoes.flatMap((/** @type {any} */ c, /** @type {number} */ i) => [...(cartoes.length > 1 ? ['', `${i + 1}. ${c.titulo}`] : []), ...c.linhas.map((/** @type {any} */ l) => `${l.rotulo}: ${l.valor}`)]);
        return { proposta: { ...(cartoes.length > 1 ? { titulo: `${cartoes.length} registros, gravados nesta ordem` } : {}), operacao: (barrado ?? cartoes[0]).operacao, corpo: { vales: cartoes.map((/** @type {any} */ c) => c.vale), titulos: cartoes.map((/** @type {any} */ c) => c.titulo) }, linhas } };
      } catch (erro) {
        if (erro instanceof RecusaDaRota || erro instanceof MidiaRecusada) return { texto: erro.message };
        throw erro;
      }
    },
    guardarProposta: async (p, pendente) => {
      // Nunca vale mais do que o cartão que ela carrega.
      const limite = Math.min(Date.parse(p.expira_em), ...p.corpo.vales.map((/** @type {string} */ v) => lerVale(v, quem).exp));
      const valendo = new Set(cartoesPendentes(await carregarConversa(quem, p.empresa), quem).map((c) => c.vale));
      const { nova, antigas } = await prisma.$transaction(async (tx) => {
        const abertas = { cliente_id, usuario_id: p.pessoa, canal: p.canal, estado: { in: [...EM_ABERTO] } };
        // Cai a que estava em correção e a que o MAK IA trocou nesta conversa. Pedido diferente continua esperando.
        const derrubadas = (await tx.propostaCanal.findMany({ where: abertas })).filter((v) => v.estado === 'corrigindo' || !(/** @type {any} */ (v.corpo).vales.every((/** @type {string} */ x) => valendo.has(x))));
        await tx.propostaCanal.updateMany({ where: { ...abertas, id: { in: derrubadas.map((v) => v.id) } }, data: { estado: 'substituida' } });
        return { antigas: derrubadas, nova: await tx.propostaCanal.create({ data: { cliente_id, empresa_id: p.empresa, usuario_id: p.pessoa, canal: p.canal, versao: (pendente?.versao ?? 0) + 1, operacao: p.operacao, corpo: p.corpo, linhas: /** @type {any} */ (p.linhas), expira_em: new Date(limite) } }) };
      });
      for (const v of antigas) await cancelarVales(v.corpo, new Set(p.corpo.vales));
      return deBanco(nova);
    },
    lerProposta: async (id) => {
      await prisma.propostaCanal.updateMany({ where: { id, cliente_id, estado: 'executando', updatedAt: { lt: new Date(Date.now() - GRAVANDO_PRESA_MS) } }, data: { estado: 'incerta' } });
      const p = await prisma.propostaCanal.findFirst({ where: { id, cliente_id } });
      return p ? deBanco(p) : null;
    },
    propostaPendente: async (pessoa, canal) => {
      const abertas = await prisma.propostaCanal.findMany({ where: { cliente_id, usuario_id: pessoa, canal, estado: { in: [...EM_ABERTO] }, expira_em: { gt: new Date() } }, take: 2 });
      return abertas.length === 1 ? deBanco(abertas[0]) : null;
    },
    mudarEstado: async (p, estado) => {
      const { count } = await prisma.propostaCanal.updateMany({ where: { id: p.id, cliente_id, versao: p.versao, estado: p.estado }, data: { estado } });
      if (count && estado === 'cancelada' && EM_ABERTO.includes(p.estado)) await cancelarVales(p.corpo);
      return count === 1;
    },
    executar: async (p, acesso) => {
      const { vales, titulos } = p.corpo;
      const feitos = [];
      for (let i = 0; i < vales.length; i += 1) {
        let r;
        try { r = await chamar(/** @type {AcessoDaqui} */ (acesso), 'POST', '/assistente/lancamentos/confirmar', { vale: vales[i] }); } catch (e) {
          if (!(e instanceof RecusaDaRota)) { if (!feitos.length) throw e; await anotarFalha(/** @type {any} */ ({ id: p.id }), e); return { situacao: 'incerta' }; }
          r = { lancado: false, mensagem: e.message };
        }
        if (r.code === 'ASSISTENTE_CARTAO_EM_ANDAMENTO' || r.status >= 500) return { situacao: 'incerta' };
        if (!r.lancado) {
          const motivo = frase(r.mensagem);
          for (const v of vales.slice(i + 1)) await cancelarCartao(quem, v, requestId).catch(() => {});
          if (!feitos.length) return { situacao: 'recusada', motivo };
          return { situacao: 'feita', texto: [...feitos, `${titulos[i]}: não gravei. ${motivo}`, ...(i + 1 < vales.length ? ['O que vinha depois também não foi gravado.'] : [])].join('\n') };
        }
        const numero = r.registro?.numero;
        feitos.push(`${titulos[i]}: ${r.ja_lancado ? 'já estava gravado' : 'gravado'}${numero !== undefined && numero !== null && numero !== '' ? ` (nº ${numero})` : ''}.`);
      }
      return { situacao: 'feita', texto: feitos.join('\n') };
    },
    responder, anotarFalha,
    agora: () => new Date().toISOString(),
  };
};

/** O nome que o arquivo ganha quando o canal não manda um. @param {Buffer} bytes @param {any} midia */
const extensaoDe = (bytes, midia) => { try { return FORMATOS[formatoDoArquivo(bytes, midia.nome ?? '')].extensao; } catch { return midia.mime.split('/')[1].replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin'; } };
