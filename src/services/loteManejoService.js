/**
 * Service do manejo de lote iniciado pelo mapa (P1.2, D-PROD-18).
 *
 * Só delega: os comandos do rebanho, o cancelamento e a exclusão de movimento
 * rodam no servidor (D-PROD-389); o navegador não valida ordem temporal nem
 * grava movimento solto (a validação antiga e o `criarMovimentacao` saíram,
 * sem chamador, na limpeza do código morto do rebanho).
 *
 * Não conhece React, React Query nem toast: a UI continua dona de
 * `invalidateQueries`, `setQueryData` e diálogos (seção 15.4).
 */

import {
  listTodasMovimentacoes,
  listHistoricoMovimentacoesPagina,
  cancelarMovimentacao,
  excluirMovimentacaoDefinitiva,
  consultarElegibilidadeExclusaoMovimentacao,
  removerMovimentacaoExcluidaDosCaches,
  pendenciasOfflineDeMovimentacao,
  eventoFilaOfflineMovimentacoes,
  registrarManejoRebanhoServidor,
  registrarBaixaRebanhoServidor,
  registrarTransferenciaLedgerServidor,
  editarInformacaoPosicaoServidor,
  registrarIdentificadorRebanhoServidor,
  listarLotesOperacionaisServidor,
  registrarLoteOperacionalServidor,
  createSuplementacaoEvento,
  listSuplementacaoEventos,
  bulkCreateSuplementacaoLote,
} from '@/apis/lotes';
import { filterProdutos } from '@/apis/estoque';

// ── Leitura ───────────────────────────────────────────────────────────────

export const listarProdutosDaEmpresa = (empresaId) => filterProdutos({ empresa_id: empresaId });
/** Sem teto — usada onde o legado listava tudo para localizar um registro. */
export const listarTodasMovimentacoes = () => listTodasMovimentacoes();
/** Página do histórico filtrada no servidor (D-PROD-94); `total` diz quanto existe. */
export const listarHistoricoMovimentacoesPagina = (filtros) => listHistoricoMovimentacoesPagina(filtros);
/** Eventos de suplementação, usados pela conferência de sobras na movimentação. */
export const listarEventosSuplementacao = () => listSuplementacaoEventos();

// ── Escrita ───────────────────────────────────────────────────────────────

/**
 * R2A (D-PROD-99): movimento do mapa não se apaga nem se reescreve — o servidor
 * recusa com MOVIMENTO_CANCELAMENTO_OBRIGATORIO. O caminho é o cancelamento.
 */
export const cancelarMovimentacaoMapa = (id, corpo) => cancelarMovimentacao(id, corpo);
/**
 * D-PROD-110: a correção de um movimento confirmado é EXCLUIR (definitivo,
 * server-side, só online) e lançar a operação certa. Não há edição.
 */
export const excluirMovimentacaoMapa = (id, corpo) => excluirMovimentacaoDefinitiva(id, corpo);
export const consultarExclusaoMovimentacao = (id, opcoes) => consultarElegibilidadeExclusaoMovimentacao(id, opcoes);
export const removerMovimentacaoExcluidaDoCacheOffline = (id) => removerMovimentacaoExcluidaDosCaches(id);
export const pendenciasOfflineDaMovimentacao = (id) => pendenciasOfflineDeMovimentacao(id);
export const eventoMudancaFilaOffline = () => eventoFilaOfflineMovimentacoes();
/**
 * Comandos atômicos do rebanho no servidor (só no ledger; empresa não migrada
 * recebe 409 REBANHO_LEDGER_INATIVO). O navegador não cria lote derivado.
 */
export const registrarManejoRebanho = (corpo) => registrarManejoRebanhoServidor(corpo);
export const registrarBaixaRebanho = (corpo) => registrarBaixaRebanhoServidor(corpo);
export const registrarTransferenciaLedger = (corpo) => registrarTransferenciaLedgerServidor(corpo);
export const editarInformacaoPosicaoNoServidor = (posicaoId, corpo) => editarInformacaoPosicaoServidor(posicaoId, corpo);
export const registrarIdentificadorRebanho = (corpo) => registrarIdentificadorRebanhoServidor(corpo);
/**
 * @param {string} empresaId
 * @param {{ updatedAfter?: string }} [opcoes]
 * @returns {Promise<{ empresa_id: string, sincronizado_em?: string, incremental?: boolean, itens: Array<{ id: string, nome: string, nome_normalizado?: string, ativo?: boolean, cabecas_ativas?: number, posicoes_ativas_count?: number, pastos_ativos_count?: number, updated_date?: string }>, sem_lote?: Record<string, any> }>}
 */
export const listarLotesOperacionais = (empresaId, opcoes) => /** @type {any} */ (listarLotesOperacionaisServidor(empresaId, opcoes));
export const registrarLoteOperacional = (corpo) => registrarLoteOperacionalServidor(corpo);
export const criarEventoSuplementacao = (dados) => createSuplementacaoEvento(dados);
export const registrarSuplementacaoEmLote = (registros) => bulkCreateSuplementacaoLote(registros);
