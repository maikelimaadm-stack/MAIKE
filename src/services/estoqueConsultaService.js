/**
 * Service das consultas de Estoque (D-PROD-255): saldo e movimentos, somente
 * leitura. Sem fazenda real selecionada, nada é lido (página vazia).
 */
import {
  listLotesDisponiveis,
  listSaldoEstoque,
  listMovimentosEstoque, listDocumentosEstoque,
  getMovimentoEstoque,
  getPreviaExclusaoMovimento,
  listOpcoesProdutosEstoque,
  listOpcoesLocaisEstoque,
  getRelatorioEstoqueAtual,
  listReservasEstoque,
  listReposicaoEstoque,
  saveReposicaoEstoque,
  deleteReposicaoEstoque,
} from '@/apis/estoque-consulta';
import { paginaVazia } from './gestaoCadastroComum.js';
import { todasAsPaginas } from '@/lib/todasAsPaginas';
import { semAcento } from '@/lib/estoqueConsultaRegras';

/** Página padrão das listas. */
export const POR_PAGINA_ESTOQUE = 100;

/** @param {unknown} v */
const textoOuIndefinido = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/**
 * @param {string|null} empresaId
 * @param {{ limit?: number, cursor?: string|null, q?: string, produtoId?: string|null, localId?: string|null, somenteComSaldo?: boolean }} [opts]
 */
export const listarSaldoEstoque = async (empresaId, opts = {}) => {
  const limit = opts.limit ?? POR_PAGINA_ESTOQUE;
  if (!empresaId) return paginaVazia(limit);
  return listSaldoEstoque({
    empresa_id: empresaId,
    produto_id: textoOuIndefinido(opts.produtoId),
    local_estoque_id: textoOuIndefinido(opts.localId),
    q: textoOuIndefinido(opts.q),
    somente_com_saldo: opts.somenteComSaldo === false ? 'false' : undefined,
    limit,
    cursor: textoOuIndefinido(opts.cursor),
  });
};

/**
 * @param {string|null} empresaId
 * @param {{ limit?: number, cursor?: string|null, q?: string, produtoId?: string|null, localId?: string|null, origem?: string|null,
 *   tipo?: string|null, dataDe?: string|null, dataAte?: string|null, incluirExcluidos?: boolean }} [opts]
 *   `incluirExcluidos` (D-PROD-273): traz o par excluído (marcado `excluido`); sem ele, o servidor o esconde.
 */
export const listarMovimentosEstoque = async (empresaId, opts = {}) => {
  const limit = opts.limit ?? POR_PAGINA_ESTOQUE;
  if (!empresaId) return paginaVazia(limit);
  return listMovimentosEstoque({
    empresa_id: empresaId,
    produto_id: textoOuIndefinido(opts.produtoId),
    local_estoque_id: textoOuIndefinido(opts.localId),
    origem_sistema: textoOuIndefinido(opts.origem),
    tipo_movimentacao: textoOuIndefinido(opts.tipo),
    data_de: textoOuIndefinido(opts.dataDe),
    data_ate: textoOuIndefinido(opts.dataAte),
    q: textoOuIndefinido(opts.q),
    incluir_excluidos: opts.incluirExcluidos === true ? 'true' : undefined,
    limit,
    cursor: textoOuIndefinido(opts.cursor),
  });
};

/**
 * D-PROD-418: os movimentos agrupados por documento (uma linha por entrada, saída, ajuste ou transferência, com os
 * produtos dentro). Os mesmos filtros de `listarMovimentosEstoque`.
 * @param {string|null} empresaId @param {any} [opts]
 */
export const listarDocumentosEstoque = async (empresaId, opts = {}) => {
  const limit = opts.limit ?? POR_PAGINA_ESTOQUE;
  if (!empresaId) return paginaVazia(limit);
  return listDocumentosEstoque({
    empresa_id: empresaId,
    produto_id: textoOuIndefinido(opts.produtoId),
    local_estoque_id: textoOuIndefinido(opts.localId),
    origem_sistema: textoOuIndefinido(opts.origem),
    tipo_movimentacao: textoOuIndefinido(opts.tipo),
    data_de: textoOuIndefinido(opts.dataDe),
    data_ate: textoOuIndefinido(opts.dataAte),
    q: textoOuIndefinido(opts.q),
    incluir_excluidos: opts.incluirExcluidos === true ? 'true' : undefined,
    limit,
    cursor: textoOuIndefinido(opts.cursor),
  });
};

/** @param {string|null} empresaId @param {string} id */
export const detalharMovimentoEstoque = async (empresaId, id) => {
  if (!empresaId) throw new Error('detalharMovimentoEstoque: empresa obrigatória');
  return getMovimentoEstoque(id, empresaId);
};

/** D-PROD-567: produtos da fazenda para o filtro (todos, por nome). @param {string|null} empresaId */
export const listarProdutosDoFiltro = async (empresaId) => {
  if (!empresaId) return [];
  const itens = await todasAsPaginas((cursor) => listOpcoesProdutosEstoque({ empresa_id: empresaId, limit: 100, cursor: cursor ?? undefined }));
  // D-PROD-531: os depósitos com registro do produto (o filtro de depósito acompanha o de produto).
  return itens.map((p) => ({ id: String(p.id), nome: String(p.nome ?? ''), ...(Array.isArray(p.locais_estoque_ids) ? { locais_estoque_ids: p.locais_estoque_ids.map(String) } : {}) }));
};

/** Uma página dos produtos da fazenda, para quem só vê o estoque. @param {string} empresaId @param {{ q?: string, cursor?: string|null, limit?: number }} [p] */
export const paginaDeProdutosDoEstoque = (empresaId, { q, cursor, limit } = {}) => listOpcoesProdutosEstoque({ empresa_id: empresaId, q: textoOuIndefinido(q), cursor: textoOuIndefinido(cursor), limit });
/**
 * Uma página dos depósitos, para quem só vê o estoque. Com um produto, só os que têm registro dele, mesmo com saldo zero (D-PROD-531).
 * @param {string} empresaId @param {{ q?: string, cursor?: string|null, limit?: number }} [p] @param {string|null} [produtoId]
 */
export const paginaDeDepositosDoEstoque = async (empresaId, { q, cursor, limit } = {}, produtoId = null) => {
  if (!produtoId) return listOpcoesLocaisEstoque({ q: textoOuIndefinido(q), cursor: textoOuIndefinido(cursor), limit });
  const saldos = await todasAsPaginas((c) => listarSaldoEstoque(empresaId, { produtoId, somenteComSaldo: false, cursor: c }));
  const nomes = new Map(saldos.map((s) => [String(s.local_estoque_id), String(s.local_estoque_nome ?? '')]));
  const procura = semAcento(q ?? '');
  return { itens: [...nomes].map(([id, nome]) => ({ id, nome })).filter((l) => semAcento(l.nome).includes(procura)), has_more: false, next_cursor: null };
};

/** Depósitos para o filtro (todos, por nome). */
export const listarDepositosDoFiltro = async () => {
  const itens = await todasAsPaginas((cursor) => listOpcoesLocaisEstoque({ limit: 100, cursor: cursor ?? undefined }));
  return itens.map((l) => ({ id: String(l.id), nome: String(l.nome ?? '') }));
};

/**
 * D-PROD-273 (fatia 4): prévias da exclusão (uma por movimento), somente leitura.
 * @param {string|null} empresaId @param {string[]} movimentoIds
 */
export const previasDaExclusao = async (empresaId, movimentoIds) => {
  const ids = [...new Set((movimentoIds ?? []).filter((v) => typeof v === 'string' && v))];
  if (!empresaId || !ids.length) return [];
  return Promise.all(ids.map((id) => getPreviaExclusaoMovimento(id, empresaId)));
};

/**
 * D-PROD-282 — lotes disponíveis de um produto num depósito, já na ordem FEFO (a sugestão da saída). Sem fazenda,
 * produto ou depósito, nada é lido.
 * @param {string|null} empresaId @param {string|null|undefined} produtoId @param {string|null|undefined} localId
 * @returns {Promise<Record<string, any>>}
 */
export const listarLotesDisponiveis = async (empresaId, produtoId, localId) => {
  if (!empresaId || !produtoId || !localId) return { lotes: [], controla_lote: false, controla_validade: false };
  return listLotesDisponiveis({ empresa_id: empresaId, produto_id: produtoId, local_estoque_id: localId });
};

/**
 * D-PROD-386/388: relatório do estoque atual da fazenda, com os filtros da aba Saldo (sem fazenda real, nada é lido).
 * @param {string|null} empresaId
 * @param {{ q?: string|null, localId?: string|null, somenteComSaldo?: boolean }} [opts]
 */
export const obterRelatorioEstoqueAtual = async (empresaId, opts = {}) =>
  empresaId
    ? getRelatorioEstoqueAtual({
        empresa_id: empresaId,
        local_estoque_id: textoOuIndefinido(opts.localId),
        q: textoOuIndefinido(opts.q),
        somente_com_saldo: opts.somenteComSaldo === false ? 'false' : undefined,
      })
    : null;

// ─── reserva de insumos e ponto de reposição (D-PROD-580) ─────────────────

/** A reserva de insumos pelo planejamento (D-PROD-577). Sem fazenda, nada. @param {string|null} empresaId */
export const listarReservasEstoque = async (empresaId) => (empresaId ? listReservasEstoque({ empresa_id: empresaId }) : { items: [], hoje: null, faltando: 0 });

/**
 * Os pontos de reposição (D-PROD-578). Sem fazenda, nada.
 * @param {string|null} empresaId @param {{ soPedindo?: boolean, localId?: string|null }} [opts]
 */
export const listarReposicaoEstoque = async (empresaId, opts = {}) =>
  empresaId
    ? listReposicaoEstoque({ empresa_id: empresaId, so_pedindo: opts.soPedindo ? 'true' : undefined, local_estoque_id: textoOuIndefinido(opts.localId) })
    : { items: [], pedindo: 0 };

/**
 * Grava o ponto de reposição (e o máximo, opcional) de um produto num depósito.
 * @param {string} empresaId @param {{ produtoId: string, localId: string, ponto: string, maximo: string|null }} dados (texto canônico)
 */
export const gravarReposicaoEstoque = async (empresaId, dados) =>
  saveReposicaoEstoque({ empresa_id: empresaId, produto_id: dados.produtoId, local_estoque_id: dados.localId, ponto_reposicao: dados.ponto, estoque_maximo: dados.maximo });

/** Tira o ponto de reposição. @param {string} empresaId @param {string} id */
export const excluirReposicaoEstoque = async (empresaId, id) => deleteReposicaoEstoque(id, empresaId);
