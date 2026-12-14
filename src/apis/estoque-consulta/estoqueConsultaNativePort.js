/**
 * Porta nativa das consultas de Estoque (D-PROD-255): saldo por produto × depósito,
 * movimentos (kardex) e as opções dos filtros. SOMENTE LEITURA, só online; o tenant
 * vem só do JWT e a fazenda (`empresa_id`) vai na query.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';

const RESOURCE = 'Estoque';

/** @param {string} operation @param {Record<string, unknown>} [details] */
const ctx = (operation, details) => ({ operation, resource: RESOURCE, ...(details ? { details } : {}) });

/** Só chaves com valor: o servidor tem querystring fechada. @param {Record<string, unknown>} filtros */
const comQuery = (caminho, filtros) => {
  const params = new URLSearchParams();
  for (const [chave, valor] of Object.entries(filtros)) {
    if (valor === undefined || valor === null || valor === '') continue;
    params.set(chave, String(valor));
  }
  const qs = params.toString();
  return qs ? `${caminho}?${qs}` : caminho;
};

export const operacoesNativas = Object.freeze({
  /** @param {Record<string, unknown>} filtros */
  saldo: (filtros) => nativeRequest(comQuery('/estoque/saldo', filtros), { autenticado: true }, ctx('listSaldoEstoque')),
  /** D-PROD-282: lotes disponíveis (FEFO) de um produto num depósito. @param {Record<string, unknown>} filtros */
  lotesDisponiveis: (filtros) => nativeRequest(comQuery('/estoque/lotes-disponiveis', filtros), { autenticado: true }, ctx('listLotesDisponiveis')),
  /** @param {Record<string, unknown>} filtros */
  movimentos: (filtros) => nativeRequest(comQuery('/estoque/movimentos', filtros), { autenticado: true }, ctx('listMovimentosEstoque')),
  /** D-PROD-418: os movimentos agrupados por documento, com os produtos. @param {Record<string, unknown>} filtros */
  documentos: (filtros) => nativeRequest(comQuery('/estoque/documentos', filtros), { autenticado: true }, ctx('listDocumentosEstoque')),
  /** @param {string} id @param {string} empresaId */
  movimento: (id, empresaId) =>
    nativeRequest(comQuery(`/estoque/movimentos/${encodeURIComponent(id)}`, { empresa_id: empresaId }), { autenticado: true }, ctx('getMovimentoEstoque', { id })),
  /** D-PROD-273: prévia (somente leitura) da exclusão com recálculo. @param {string} id @param {string} empresaId */
  previaExclusao: (id, empresaId) =>
    nativeRequest(comQuery(`/estoque/movimentos/${encodeURIComponent(id)}/exclusao/previa`, { empresa_id: empresaId }), { autenticado: true }, ctx('getPreviaExclusaoMovimento', { id })),
  /** @param {Record<string, unknown>} filtros */
  opcoesProdutos: (filtros) => nativeRequest(comQuery('/estoque/opcoes/produtos', filtros), { autenticado: true }, ctx('listOpcoesProdutosEstoque')),
  /** D-PROD-386/388: relatório do estoque atual, com os filtros da aba Saldo. @param {Record<string, unknown>} filtros */
  relatorioEstoqueAtual: (filtros) => nativeRequest(comQuery('/estoque/relatorio/estoque-atual', filtros), { autenticado: true }, ctx('getRelatorioEstoqueAtual')),
  /** D-PROD-577/580: a reserva de insumos pelo planejamento. @param {Record<string, unknown>} filtros */
  reservas: (filtros) => nativeRequest(comQuery('/estoque/reservas', filtros), { autenticado: true }, ctx('listReservasEstoque')),
  /** D-PROD-578/580: os pontos de reposição, com o saldo. @param {Record<string, unknown>} filtros */
  reposicao: (filtros) => nativeRequest(comQuery('/estoque/reposicao', filtros), { autenticado: true }, ctx('listReposicaoEstoque')),
  /** @param {Record<string, unknown>} corpo */
  gravarReposicao: (corpo) => nativeRequest('/estoque/reposicao', { method: 'PUT', body: corpo, autenticado: true }, ctx('saveReposicaoEstoque')),
  /** @param {string} id @param {string} empresaId */
  excluirReposicao: (id, empresaId) =>
    nativeRequest(comQuery(`/estoque/reposicao/${encodeURIComponent(id)}`, { empresa_id: empresaId }), { method: 'DELETE', autenticado: true }, ctx('deleteReposicaoEstoque', { id })),
  /** @param {Record<string, unknown>} filtros */
  opcoesLocais: (filtros) => nativeRequest(comQuery('/estoque/opcoes/locais', filtros), { autenticado: true }, ctx('listOpcoesLocaisEstoque')),
});

// D-PROD-294: leituras que as telas deste módulo fazem ao abrir — baixadas antes
// de o app abrir pela primeira vez (o caminho fica aqui, na porta do módulo).
registrarLeiturasOffline([
  '/estoque/opcoes/locais?limit=100',
  '/estoque/saldo?empresa_id={empresa}&limit=100',
]);
