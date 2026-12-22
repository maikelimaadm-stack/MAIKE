/**
 * Propostas: o lançamento que a automação deixou pronto. Aqui só se monta e se confere; quem grava é a rota real da operação,
 * com a sessão da pessoa que confirmou.
 */
import { CAMPO_RECIBO } from '../../catalogoSistema/contratoCatalogo.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { formatoDaRota } from '../../modules/assistente/assistenteEnsaio.js';
import { registrarEvento } from '../../modules/auditoria/auditService.js';
import { AppError } from '../../shared/errors/AppError.js';
import { ORIGENS, comOrigem } from '../../shared/request/origemDaRequisicao.js';
import { ErroPlataforma } from '../../../../compartilhado/plataforma/index.js';
import { EXECUTAVEIS, campoDoRecibo, executarPedido, montarPedido, pedidoConfere } from './executorDeOperacoes.js';

/** Só criar coisa nova: mudar, cancelar ou excluir o que existe pede a pessoa desde o começo. E automação não cria automação. */
export const PROPONIVEIS = Object.freeze(EXECUTAVEIS.filter((op) => op.rota.metodo === 'POST' && !op.rota.url.includes(':id') && !['exclusao', 'cancelamento'].includes(op.tipo) && !/^(automacoes|studio)\./.test(op.id)));

/** Os campos que a operação aceita, lidos do schema da rota. @param {any} op @returns {Record<string, { obrigatorio: boolean }>|null} */
export const camposDaOperacao = (op) => {
  const corpo = formatoDaRota(op.rota.metodo, op.rota.url)?.body;
  if (!corpo?.properties || corpo.additionalProperties !== false) return null;
  const doSistema = new Set(['empresa_id', CAMPO_RECIBO, campoDoRecibo(op), ...Object.keys(op.corpo_fixo ?? {})]);
  return Object.fromEntries(Object.keys(corpo.properties).filter((k) => !doSistema.has(k)).map((k) => [k, { obrigatorio: Boolean(corpo.required?.includes(k)) }]));
};

/** @param {string} operacao @param {any} corpo @param {string} empresaId @param {{ podeFazer: (op: any) => boolean }} pessoa */
export const montarProposta = (operacao, corpo, empresaId, pessoa) => {
  const op = PROPONIVEIS.find((x) => x.id === operacao);
  if (!op || !pessoa.podeFazer(op)) throw new ErroPlataforma('REGRA_NAO_VALE', `quem publicou não pode fazer: ${operacao}`);
  const { url, pedido } = montarPedido(op, { corpo, empresaId, origem: 'automacao' });
  return { operacao, url, corpo: pedido };
};

// ── A decisão da pessoa ──────────────────────────────────────────────────────────────────────────────

/** Confirmação que ficou pelo meio (queda do servidor) pode ser refeita depois disto: o recibo é o mesmo, então não grava duas vezes. */
const PRESA_MS = 2 * 60_000;
const publica = (/** @type {any} */ p, /** @type {any} */ op) => ({
  id: p.id, titulo: p.titulo, operacao: p.operacao, operacao_nome: op?.descricao ?? p.operacao, situacao: p.situacao, automacao_id: p.automacao_id,
  corpo: Object.fromEntries(Object.entries(p.corpo).filter(([k]) => k !== 'empresa_id' && k !== campoDoRecibo(op))), resultado: p.resultado ?? null,
  vence_em: p.vence_em.toISOString(), criado_em: p.createdAt.toISOString(), decidida_por: p.decidida_por, decidida_em: p.decidida_em?.toISOString() ?? null,
});
const recusar = (/** @type {string} */ motivo, /** @type {string} */ mensagem, /** @type {'nao_encontrado'|'conflito'} */ especie) => new AppError(especie === 'conflito' ? 'PLATAFORMA_CONFLITO' : 'PLATAFORMA_NAO_ENCONTRADO', mensagem, { details: { motivo } });

/** As propostas que a pessoa pode decidir (só das operações que ela pode fazer). @param {any} pessoa @param {string} empresaId @param {{ situacao?: string, limite?: number }} o */
export const listarPropostas = async (pessoa, empresaId, { situacao = 'PENDENTE', limite = 50 } = {}) => {
  const ops = new Map(PROPONIVEIS.filter((op) => pessoa.podeFazer(op)).map((op) => [op.id, op]));
  if (!ops.size) return [];
  const linhas = await getPrismaClient().propostaAutomacao.findMany({
    where: { cliente_id: pessoa.clienteId, empresa_id: empresaId, situacao, operacao: { in: [...ops.keys()] }, ...(situacao === 'PENDENTE' ? { vence_em: { gt: new Date() } } : {}) },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limite,
  });
  return linhas.map((p) => publica(p, ops.get(p.operacao)));
};

/** @param {any} pessoa @param {string} empresaId @param {string} id */
const abrir = async (pessoa, empresaId, id) => {
  const p = await getPrismaClient().propostaAutomacao.findUnique({ where: { cliente_id_id: { cliente_id: pessoa.clienteId, id } } });
  const op = PROPONIVEIS.find((x) => x.id === p?.operacao);
  // Quem não pode fazer a operação não fica sabendo que a proposta existe.
  if (!p || p.empresa_id !== empresaId || !op || !pessoa.podeFazer(op)) throw recusar('proposta_nao_encontrada', 'proposta não encontrada', 'nao_encontrado');
  return { p, op };
};
const jaDecidida = () => recusar('proposta_decidida', 'esta proposta já foi decidida ou venceu', 'conflito');

/** Sem mais nada pendente da automação, o aviso das propostas fica resolvido. @param {any} tx @param {any} p */
const resolverAviso = async (tx, p) => {
  if (!p.automacao_id || await tx.propostaAutomacao.count({ where: { cliente_id: p.cliente_id, automacao_id: p.automacao_id, situacao: { in: ['PENDENTE', 'CONFIRMANDO'] } } })) return;
  await tx.avisoInterno.updateMany({ where: { cliente_id: p.cliente_id, automacao_id: p.automacao_id, registro_tipo: 'PropostaAutomacao', resolvido_em: null }, data: { resolvido_em: new Date() } });
};

/**
 * A pessoa confirmou: a rota real grava, com a sessão, a permissão e o recibo de sempre. Se a rota recusar, a proposta
 * continua pendente, com o motivo.
 * @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id @param {import('./executorDeOperacoes.js').EscreverRota} escreverRota
 */
export const confirmarProposta = async (contexto, pessoa, empresaId, id, escreverRota) => {
  const { p, op } = await abrir(pessoa, empresaId, id);
  const corpo = /** @type {any} */ (p.corpo);
  if (!pedidoConfere(op, { url: p.url, corpo, empresaId })) throw recusar('proposta_antiga', 'a operação mudou desde que a proposta foi feita; recuse esta e espere a próxima', 'conflito');
  const agora = new Date();
  const onde = { cliente_id: p.cliente_id, id: p.id };
  const { count } = await getPrismaClient().propostaAutomacao.updateMany({
    where: { ...onde, OR: [{ situacao: 'PENDENTE', vence_em: { gt: agora } }, { situacao: 'CONFIRMANDO', decidida_por: pessoa.usuarioId, decidida_em: { lt: new Date(agora.getTime() - PRESA_MS) } }] },
    data: { situacao: 'CONFIRMANDO', decidida_por: pessoa.usuarioId, decidida_em: agora },
  });
  if (!count) throw jaDecidida();
  const r = await comOrigem(ORIGENS.AUTOMACAO, () => executarPedido(op, { url: p.url, corpo }, escreverRota));
  // 5xx não diz se gravou: fica presa e a mesma pessoa refaz com o mesmo recibo. 4xx: nada foi gravado.
  if (!r.lancado && r.status >= 500) throw recusar('confirmacao_incerta', 'o sistema não respondeu; tente de novo em dois minutos (não grava duas vezes)', 'conflito');
  await getPrismaClient().$transaction(async (tx) => {
    await tx.propostaAutomacao.update({
      where: { cliente_id_id: onde },
      data: r.lancado ? { situacao: 'CONFIRMADA', resultado: { registro: r.registro ?? null } } : { situacao: 'PENDENTE', decidida_por: null, decidida_em: null, resultado: { recusa: r.mensagem } },
    });
    if (!r.lancado) return;
    await registrarEvento(contexto, { acao: 'automacao.proposta_confirmada', entidade: 'PropostaAutomacao', entidadeId: p.id, dadosNovos: { operacao: p.operacao, registro: r.registro ?? null } }, tx);
    await resolverAviso(tx, p);
  });
  return r.lancado ? { confirmada: true, registro: r.registro ?? null } : { confirmada: false, motivo: r.mensagem };
};

/** @param {any} contexto @param {any} pessoa @param {string} empresaId @param {string} id */
export const recusarProposta = async (contexto, pessoa, empresaId, id) => {
  const { p } = await abrir(pessoa, empresaId, id);
  await getPrismaClient().$transaction(async (tx) => {
    const { count } = await tx.propostaAutomacao.updateMany({ where: { cliente_id: p.cliente_id, id: p.id, situacao: 'PENDENTE' }, data: { situacao: 'RECUSADA', decidida_por: pessoa.usuarioId, decidida_em: new Date() } });
    if (!count) throw jaDecidida();
    await registrarEvento(contexto, { acao: 'automacao.proposta_recusada', entidade: 'PropostaAutomacao', entidadeId: p.id }, tx);
    await resolverAviso(tx, p);
  });
  return { recusada: true };
};

/** Proposta que ninguém decidiu a tempo: vence, sem gravar nada. */
export const vencerPropostas = async () => (await getPrismaClient().propostaAutomacao.updateMany({ where: { situacao: 'PENDENTE', vence_em: { lte: new Date() } }, data: { situacao: 'VENCIDA' } })).count;
