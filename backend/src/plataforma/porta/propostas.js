/**
 * Propostas: o lançamento que a automação, ou um registro do MAK Studio, deixou pronto. Aqui só se monta e se confere; quem grava é a rota real da operação,
 * com a sessão da pessoa que confirmou.
 */
import { Prisma } from '@prisma/client';

import { CAMPO_RECIBO } from '../../catalogoSistema/contratoCatalogo.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { formatoDaRota } from '../../modules/assistente/assistenteEnsaio.js';
import { pedidosEmLinhas } from '../../modules/assistente/assistenteLancamentos.js';
import { registrarEvento } from '../../modules/auditoria/auditService.js';
import { AppError } from '../../shared/errors/AppError.js';
import { ORIGENS, comOrigem } from '../../shared/request/origemDaRequisicao.js';
import { moduloDaOperacao } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { ErroPlataforma } from '../../../../compartilhado/plataforma/index.js';
import { seguraPorDesligado, semOsDesligados } from './destinosDoStudio.js';
import { EXECUTAVEIS, campoDoRecibo, executarPedido, montarPedido, pedidoConfere } from './executorDeOperacoes.js';
import { CRIAR_REGISTRO, modulosParaLancar, montarRegistro, podeDecidirRegistro, registroEmLinhas } from './lancarNoModulo.js';
import { origemVisivel, veOrigem } from './visibilidade.js';

/** Só criar coisa nova: mudar, cancelar ou excluir o que existe pede a pessoa desde o começo. E automação não cria automação. */
export const PROPONIVEIS = Object.freeze(EXECUTAVEIS.filter((op) => op.rota.metodo === 'POST' && !op.rota.url.includes(':id') && !['exclusao', 'cancelamento'].includes(op.tipo) && !/^(automacoes|studio)\./.test(op.id)));

/** Os campos que a operação aceita, lidos do schema da rota. @param {any} op @returns {Record<string, { obrigatorio: boolean }>|null} */
export const camposDaOperacao = (op) => {
  const corpo = formatoDaRota(op.rota.metodo, op.rota.url)?.body;
  if (!corpo?.properties || corpo.additionalProperties !== false) return null;
  const doSistema = new Set(['empresa_id', CAMPO_RECIBO, campoDoRecibo(op), ...Object.keys(op.corpo_fixo ?? {})]);
  return Object.fromEntries(Object.keys(corpo.properties).filter((k) => !doSistema.has(k)).map((k) => [k, { obrigatorio: Boolean(corpo.required?.includes(k)) }]));
};

/** @param {any} db @param {string} operacao @param {any} corpo @param {string} empresaId @param {any} pessoa quem publicou, com os módulos que vê */
export const montarProposta = async (db, operacao, corpo, empresaId, pessoa) => {
  const modulo = moduloDaOperacao(operacao);
  if (modulo) {
    const { url, pedido } = montarPedido(CRIAR_REGISTRO, { corpo: await montarRegistro(db, pessoa, modulo, corpo, empresaId), empresaId, origem: 'automacao' });
    return { operacao: CRIAR_REGISTRO.id, url, corpo: pedido };
  }
  const op = PROPONIVEIS.find((x) => x.id === operacao);
  if (!op || !pessoa.podeFazer(op)) throw new ErroPlataforma('REGRA_NAO_VALE', `quem publicou não pode fazer: ${operacao}`);
  const { url, pedido } = montarPedido(op, { corpo, empresaId, origem: 'automacao' });
  return { operacao, url, corpo: pedido };
};

// ── A decisão da pessoa ──────────────────────────────────────────────────────────────────────────────

/**
 * Confirmação que ficou pelo meio (queda do servidor) volta para a lista depois disto, e qualquer pessoa que possa fazer a
 * operação termina: o recibo é sempre o mesmo, então não grava duas vezes.
 */
const PRESA_MS = 2 * 60_000;
const publica = (/** @type {any} */ p, /** @type {any} */ op) => ({
  id: p.id, titulo: p.titulo, operacao: p.operacao, operacao_nome: op?.descricao ?? p.operacao, situacao: p.situacao, automacao_id: p.automacao_id,
  corpo: Object.fromEntries(Object.entries(p.corpo).filter(([k]) => k !== 'empresa_id' && k !== campoDoRecibo(op))), resultado: p.resultado ?? null,
  vence_em: p.vence_em.toISOString(), criado_em: p.createdAt.toISOString(), decidida_por: p.decidida_por, decidida_em: p.decidida_em?.toISOString() ?? null,
});
const recusar = (/** @type {string} */ motivo, /** @type {string} */ mensagem, /** @type {'nao_encontrado'|'conflito'} */ especie) => new AppError(especie === 'conflito' ? 'PLATAFORMA_CONFLITO' : 'PLATAFORMA_NAO_ENCONTRADO', mensagem, { details: { motivo } });

const presaDesde = () => new Date(Date.now() - PRESA_MS);

/** @typedef {import('./visibilidade.js').OQueVe} OQueVe */
/**
 * As propostas que a pessoa pode decidir: das operações que ela pode fazer e feitas com dados que ela pode ver.
 * @param {any} pessoa @param {OQueVe} visivel @param {string} empresaId @param {{ situacao?: string, limite?: number, modulo_id?: string, registro_id?: string }} o `modulo_id`, `registro_id`: só o que saiu deste módulo criado, ou deste registro dele
 */
export const listarPropostas = async (pessoa, visivel, empresaId, { situacao = 'PENDENTE', limite = 50, modulo_id: modulo, registro_id: registro } = {}) => {
  const ops = new Map(PROPONIVEIS.filter((op) => pessoa.podeFazer(op)).map((op) => [op.id, op]));
  const modulos = modulosParaLancar(pessoa);
  if (modulos.size) ops.set(CRIAR_REGISTRO.id, CRIAR_REGISTRO);
  if (!ops.size) return [];
  const qual = situacao === 'PENDENTE'
    ? Prisma.sql`((a.situacao = 'PENDENTE' AND a.vence_em > ${new Date()}) OR (a.situacao = 'CONFIRMANDO' AND a.decidida_em < ${presaDesde()}))`
    : Prisma.sql`a.situacao = ${situacao}`;
  // Dentro da consulta, antes do limite: com muitos esperando, os de um registro não podem sumir atrás dos outros.
  const deOnde = modulo || registro ? Prisma.sql`AND a.automacao_id IS NULL ${modulo ? Prisma.sql`AND a.fonte = ${`studio.${modulo}`}` : Prisma.empty} ${registro ? Prisma.sql`AND a.origem = ${registro}` : Prisma.empty}` : Prisma.empty;
  const linhas = /** @type {any[]} */ (await getPrismaClient().$queryRaw(Prisma.sql`
    SELECT a.* FROM "PropostaAutomacao" a
     WHERE a.cliente_id = ${pessoa.clienteId} AND a.empresa_id = ${empresaId} AND a.operacao = ANY(${[...ops.keys()]}::text[]) AND (a.operacao <> ${CRIAR_REGISTRO.id} OR a.corpo->>'modulo_id' = ANY(${[...modulos.keys()]}::text[])) AND ${qual} AND ${origemVisivel(visivel)} ${deOnde} ${semOsDesligados()}
     ORDER BY a."createdAt" DESC, a.id DESC LIMIT ${limite}`)).filter((p) => p.operacao !== CRIAR_REGISTRO.id || podeDecidirRegistro(p, modulos));
  const publicas = linhas.map((p) => publica(p, ops.get(p.operacao)));
  const doSistema = await pedidosEmLinhas(pessoa.clienteId, empresaId, publicas.filter((p) => p.operacao !== CRIAR_REGISTRO.id));
  const escritas = publicas.map((p) => (p.operacao === CRIAR_REGISTRO.id ? registroEmLinhas(p.corpo, modulos) : /** @type {any} */ (doSistema.shift())));
  // Quem confere lê nomes, não códigos.
  return publicas.map((p, i) => ({ ...p, operacao_nome: escritas[i].nome ?? p.operacao_nome, linhas: escritas[i].linhas }));
};

/** @param {any} pessoa @param {OQueVe} visivel @param {string} empresaId @param {string} id */
const abrir = async (pessoa, visivel, empresaId, id) => {
  const p = await getPrismaClient().propostaAutomacao.findUnique({ where: { cliente_id_id: { cliente_id: pessoa.clienteId, id } } });
  const doModulo = p?.operacao === CRIAR_REGISTRO.id;
  const op = doModulo ? CRIAR_REGISTRO : PROPONIVEIS.find((x) => x.id === p?.operacao);
  // Quem não pode fazer a operação, ou não vê os dados dela, não fica sabendo que a proposta existe.
  if (!p || p.empresa_id !== empresaId || !op || !(doModulo ? podeDecidirRegistro(p, modulosParaLancar(pessoa)) : pessoa.podeFazer(op)) || !veOrigem(visivel, p) || seguraPorDesligado(p)) throw recusar('proposta_nao_encontrada', 'proposta não encontrada', 'nao_encontrado');
  return { p, op };
};
const jaDecidida = () => recusar('proposta_decidida', 'esta proposta já foi decidida ou venceu', 'conflito');

/** Sem mais nada pendente destas automações, o aviso das propostas fica resolvido. @param {any} tx @param {string} clienteId @param {string[]} automacoes */
const resolverAvisos = (tx, clienteId, automacoes) => (automacoes.length ? tx.$executeRaw(Prisma.sql`
  UPDATE "AvisoInterno" a SET resolvido_em = now(), "updatedAt" = now()
   WHERE a.cliente_id = ${clienteId} AND a.automacao_id = ANY(${automacoes}::text[]) AND a.registro_tipo = 'PropostaAutomacao' AND a.resolvido_em IS NULL
     AND NOT EXISTS (SELECT 1 FROM "PropostaAutomacao" p WHERE p.cliente_id = a.cliente_id AND p.automacao_id = a.automacao_id AND p.situacao IN ('PENDENTE', 'CONFIRMANDO'))`) : 0);

/** A situação que pediu a proposta acabou: a que ninguém decidiu é encerrada. @param {any} tx @param {{ cliente_id: string, id: string }} automacao @param {string[]} valendo */
export const encerrarPropostas = async (tx, { cliente_id, id }, valendo) => {
  const { count } = await tx.propostaAutomacao.updateMany({ where: { cliente_id, automacao_id: id, situacao: 'PENDENTE', origem: { notIn: valendo } }, data: { situacao: 'ENCERRADA' } });
  if (count) await resolverAvisos(tx, cliente_id, [id]);
};

/**
 * A pessoa confirmou: a rota real grava, com a sessão, a permissão e o recibo de sempre. Se a rota recusar, a proposta
 * continua pendente, com o motivo.
 * @param {any} contexto @param {any} pessoa @param {OQueVe} visivel @param {string} empresaId @param {string} id @param {import('./executorDeOperacoes.js').EscreverRota} escreverRota
 */
export const confirmarProposta = async (contexto, pessoa, visivel, empresaId, id, escreverRota) => {
  const { p, op } = await abrir(pessoa, visivel, empresaId, id);
  const corpo = /** @type {any} */ (p.corpo);
  if (!pedidoConfere(op, { url: p.url, corpo, empresaId })) throw recusar('proposta_antiga', 'a operação mudou desde que a proposta foi feita; recuse esta e espere a próxima', 'conflito');
  const agora = new Date();
  const onde = { cliente_id: p.cliente_id, id: p.id };
  const { count } = await getPrismaClient().propostaAutomacao.updateMany({
    where: { ...onde, OR: [{ situacao: 'PENDENTE', vence_em: { gt: agora } }, { situacao: 'CONFIRMANDO', decidida_em: { lt: presaDesde() } }] },
    data: { situacao: 'CONFIRMANDO', decidida_por: pessoa.usuarioId, decidida_em: agora },
  });
  if (!count) throw jaDecidida();
  const r = /** @type {any} */ (await comOrigem(ORIGENS.AUTOMACAO, () => executarPedido(op, { url: p.url, corpo }, escreverRota)));
  // Fica presa, para refazer com o mesmo recibo, quando não dá para saber se gravou: 5xx, recibo em disputa, ou quem retomou
  // uma presa foi barrado antes de a rota olhar o recibo. Nos outros 4xx, nada foi gravado.
  const incerta = !r.lancado && (r.status >= 500 || String(r.code ?? '').startsWith('IDEMPOTENCY') || (p.situacao === 'CONFIRMANDO' && [401, 403].includes(r.status)));
  if (incerta) throw recusar('confirmacao_incerta', 'o sistema não respondeu; tente de novo em dois minutos (não grava duas vezes)', 'conflito');
  // Com vários itens, a pessoa precisa saber qual deles o destino recusou.
  const motivo = !r.lancado && Number.isInteger(r.indice) && corpo.itens?.length > 1 ? `item ${r.indice + 1}: ${r.mensagem}` : r.mensagem;
  await getPrismaClient().$transaction(async (tx) => {
    await tx.propostaAutomacao.update({
      where: { cliente_id_id: onde },
      data: r.lancado ? { situacao: 'CONFIRMADA', resultado: { registro: r.registro ?? null } } : { situacao: 'PENDENTE', decidida_por: null, decidida_em: null, resultado: { recusa: motivo } },
    });
    if (!r.lancado) return;
    await registrarEvento(contexto, { acao: 'automacao.proposta_confirmada', entidade: 'PropostaAutomacao', entidadeId: p.id, dadosNovos: { operacao: p.operacao, registro: r.registro ?? null } }, tx);
    await resolverAvisos(tx, p.cliente_id, [p.automacao_id].filter(Boolean));
  });
  return r.lancado ? { confirmada: true, registro: r.registro ?? null } : { confirmada: false, motivo };
};

/** @param {any} contexto @param {any} pessoa @param {OQueVe} visivel @param {string} empresaId @param {string} id */
export const recusarProposta = async (contexto, pessoa, visivel, empresaId, id) => {
  const { p } = await abrir(pessoa, visivel, empresaId, id);
  await getPrismaClient().$transaction(async (tx) => {
    const { count } = await tx.propostaAutomacao.updateMany({ where: { cliente_id: p.cliente_id, id: p.id, situacao: 'PENDENTE' }, data: { situacao: 'RECUSADA', decidida_por: pessoa.usuarioId, decidida_em: new Date() } });
    if (!count) throw jaDecidida();
    await registrarEvento(contexto, { acao: 'automacao.proposta_recusada', entidade: 'PropostaAutomacao', entidadeId: p.id }, tx);
    await resolverAvisos(tx, p.cliente_id, [p.automacao_id].filter(Boolean));
  });
  return { recusada: true };
};

/** Proposta que ninguém decidiu a tempo: vence, sem gravar nada, e o aviso dela fica resolvido. @returns {Promise<number>} */
export const vencerPropostas = () => getPrismaClient().$transaction(async (tx) => {
  const vencidas = /** @type {any[]} */ (await tx.$queryRaw(Prisma.sql`
    UPDATE "PropostaAutomacao" SET situacao = 'VENCIDA', "updatedAt" = now() WHERE situacao = 'PENDENTE' AND vence_em <= ${new Date()} RETURNING cliente_id, automacao_id`));
  /** @type {Map<string, Set<string>>} */
  const por = new Map();
  for (const v of vencidas) if (v.automacao_id) por.set(v.cliente_id, (por.get(v.cliente_id) ?? new Set()).add(v.automacao_id));
  for (const [clienteId, ids] of por) await resolverAvisos(tx, clienteId, [...ids]);
  return vencidas.length;
});
