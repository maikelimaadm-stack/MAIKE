/**
 * Comando transacional de lançamento de suplementação (ESTAB-P0-01).
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';

const ctx = (operation) => ({ operation, resource: 'SuplementacaoEventoComando' });

/**
 * D-PROD-268: `evento_anterior_id` é o último lançamento ATIVO do cocho que a tela viu (409
 * `LANCAMENTO_DESATUALIZADO` se mudou).
 *
 * D-PROD-437: `fechamento_anterior` (opcional) fecha o período do lançamento anterior na MESMA
 * transação: `evento_id` igual a `evento_anterior_id`, `patch_evento` (campos do fechamento, com
 * `sobra_kg` igual à do evento novo; a origem — `fechado_por_tipo`/`fechado_por_evento_id` — quem põe
 * é o servidor) e `patches_lote` (lotes ativos do anterior). Anterior já fechado: o servidor não mexe
 * (`fechamento: 'ja_fechado'`). Erro no fechamento desfaz o lançamento também. No replay, ignorado.
 * Os campos da sobra do evento (`sobra_medida_kg`, `sobra_descartada_kg`, `sobra_motivo_descarte`,
 * `sobra_devolvida_estoque_kg`, `vazio_dias`, `cocho_precisa`, `dias_ate_voltar`,
 * `quantidade_sugerida_kg`) vão dentro de `evento`, todos opcionais.
 *
 * `saida` (opcional): a baixa do depósito na MESMA transação (o corpo de `comandoSaidaSuplementacao` sem `operation_id`).
 * Lançamento recusado não baixa o estoque; o servidor põe no evento a baixa e o custo dela, e a resposta traz
 * `saida { movimentacao, rateio, avisos? }`. Recusa com a baixa já gravada antes (app antigo): `details.baixa_gravada`.
 * @param {{
 *   operation_id: string,
 *   evento: object,
 *   lotes?: object[],
 *   saida?: object,
 *   evento_anterior_id?: string | null,
 *   fechamento_anterior?: { evento_id: string, patch_evento: object, patches_lote: Array<{ id: string, patch: object }> },
 * }} body
 * @returns {Promise<{ committed?: boolean; evento?: object; operation_id?: string; replay?: boolean; fechamento?: 'feito' | 'ja_fechado' | 'nenhum'; saida?: { movimentacao: any, rateio?: object[], avisos?: object[] } }>}
 */
export const comandoLancamentoComLotes = (body) =>
  nativeRequest('/suplementacao-eventos/comandos/lancamento-com-lotes', {
    method: 'POST',
    body,
    autenticado: true,
  }, ctx('comandoLancamentoSuplementacaoComLotes'));

/**
 * Devolve ao depósito a baixa de um lançamento que o servidor recusou (formato antigo, em dois pedidos). O código é o do
 * lançamento recusado. Nada a devolver → 409 `SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO` (`sem_baixa`, `lancamento_gravado`,
 * `movimento_estornado`). Só com internet.
 * @param {{ empresa_id: string, operation_id: string }} body
 * @returns {Promise<any>}
 */
export const devolverBaixaDoCocho = (body) =>
  nativeRequest('/suplementacao-eventos/comandos/devolver-baixa', { method: 'POST', body, autenticado: true, timeoutMs: 60000 }, ctx('devolverBaixaDoCocho'));

/**
 * D-PROD-268 — cancela o lançamento de cocho no servidor (estorno exato da baixa, rateio
 * cancelado, período anterior reaberto quando provado). Só online, nunca pela fila offline;
 * idempotente por `operation_id`.
 * @param {string} id
 * @param {{ empresa_id: string, operation_id: string, motivo: string }} body
 * @returns {Promise<any>} `{ committed, operation_id, replay, evento, lotes_cancelados, estorno|null, periodo_reaberto|null }`
 */
export const cancelarLancamentoCochoNativo = (id, body) =>
  nativeRequest(`/suplementacao-eventos/${encodeURIComponent(id)}/cancelamento`, {
    method: 'POST',
    body,
    autenticado: true,
  }, ctx('cancelarLancamentoCocho'));

/**
 * D-PROD-268 — elegibilidade do cancelamento (ensaio no servidor, nada gravado).
 * @param {string} id
 * @param {string} empresaId
 * @param {{ signal?: AbortSignal }} [opcoes]
 * @returns {Promise<any>} `{ elegivel, pode_cancelar_permissao, codigo|null, reason|null, mensagem|null, detalhes, efeitos: { estorno, periodo_reaberto, lotes_a_cancelar } }`
 */
export const elegibilidadeCancelamentoCochoNativo = (id, empresaId, opcoes = {}) =>
  nativeRequest(`/suplementacao-eventos/${encodeURIComponent(id)}/elegibilidade-cancelamento?empresa_id=${encodeURIComponent(empresaId)}`, {
    autenticado: true,
    ...(opcoes.signal ? { signal: opcoes.signal } : {}),
  }, ctx('elegibilidadeCancelamentoCocho'));
