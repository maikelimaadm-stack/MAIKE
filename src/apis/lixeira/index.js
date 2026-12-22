/** API da lixeira (D-PROD-730): ver o que foi excluído e restaurar. Só online; a organização vem da sessão. */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { runProviderCall, assertArgument } from '../_core/normalizeApiError.js';

const RESOURCE = 'Lixeira';
const ctx = (/** @type {string} */ operation) => ({ operation, resource: RESOURCE });

/**
 * @typedef {{ id: string, tipo: string, tipo_nome: string, registro_id: string, nome: string, empresa_id: string|null,
 *   situacao: 'NA_LIXEIRA'|'RESTAURADO', como_volta: 'volta_igual'|'lancado_de_novo'|'sem_volta', pode_restaurar: boolean,
 *   porque_nao_volta: string|null, excluido_em: string, excluido_por: { id: string, nome: string }|null, expira_em: string,
 *   dias_restantes: number|null, restaurado_em: string|null, restaurado_por: { id: string, nome: string }|null }} ItemDaLixeira
 * @typedef {{ itens: ItemDaLixeira[], tipos: { tipo: string, nome: string }[], proximo_cursor: string|null, total: number|null, dias: number }} PaginaDaLixeira
 */

/**
 * Só chaves com valor: o servidor tem querystring fechada.
 * @param {{ empresa_id?: string, tipo?: string, busca?: string, situacao?: string, cursor?: string, limite?: number }} [filtros]
 * @returns {Promise<PaginaDaLixeira>}
 */
export const listLixeira = async (filtros = {}) => {
  const params = new URLSearchParams();
  for (const [chave, valor] of Object.entries(filtros)) {
    if (valor !== undefined && valor !== null && valor !== '') params.set(chave, String(valor));
  }
  const qs = params.toString();
  const contexto = ctx('listLixeira');
  const r = /** @type {any} */ (await runProviderCall(() => nativeRequest(`/lixeira${qs ? `?${qs}` : ''}`, { autenticado: true }, contexto), contexto)) ?? {};
  return {
    itens: Array.isArray(r.itens) ? r.itens : [],
    tipos: Array.isArray(r.tipos) ? r.tipos : [],
    proximo_cursor: typeof r.proximo_cursor === 'string' ? r.proximo_cursor : null,
    total: Number.isFinite(r.total) ? r.total : null,
    dias: Number.isFinite(r.dias) ? r.dias : 30,
  };
};

/** Repetir (toque duplo, resposta perdida) não faz de novo. @param {string} id @returns {Promise<{ item: ItemDaLixeira, avisos: string[], repetido: boolean }>} */
export const restaurarItem = (id) => {
  const contexto = ctx('restaurarItem');
  assertArgument(typeof id === 'string' && id.trim().length > 0, 'id', contexto);
  const pedido = runProviderCall(() => nativeRequest(`/lixeira/${encodeURIComponent(id)}/restaurar`, { method: 'POST', autenticado: true }, contexto), contexto);
  return /** @type {Promise<any>} */ (pedido);
};
