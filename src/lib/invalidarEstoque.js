/**
 * D-PROD-567 / D-PROD-645 — um lugar só para avisar que o estoque físico mudou.
 *
 * Quem grava estoque (entrada, saída, ajuste, exclusão, despesa posterior do Estoque; confirmar, cancelar, excluir e
 * retificar com mercadoria na Central de Lançamentos; abastecimento) chama esta função. Ela marca como velhas TODAS as
 * consultas que mostram saldo, movimento, lote ou depósito com registro, de qualquer tela:
 *  - as do Estoque (`["estoque", ...]`: saldo, movimentos, documentos, lotes disponíveis);
 *  - a lista de Produtos (`estoque_atual`, `["produtos"]`);
 *  - os seletores paginados e os saldos da Central (`["lancamentos-financeiros-gestao", "opcoes" | "saldos", ...]`);
 *  - as consultas antigas do Mapa e da suplementação (`saldo-deposito`, `estoque-lotes-transferencia`, ...).
 * Com a fazenda, também força o refresh do cache do Mapa e dispara o evento "atualizar-mapa".
 */
import { refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { ehConsultaDeEstoque } from "@/lib/consultasDeEstoque";

export { ehConsultaDeEstoque };

/**
 * @param {{ invalidateQueries: (filtro: { predicate: (q: { queryKey: unknown }) => boolean }) => Promise<unknown> }} queryClient
 * @param {string|null} [empresaId] com ela, o cache do Mapa é relido na hora e o Mapa recebe "atualizar-mapa"
 */
export const invalidarEstoque = (queryClient, empresaId = null) => {
  if (empresaId) {
    Promise.all([
      refreshMapaCacheEntry("estoqueLotes", empresaId, { force: true }),
      refreshMapaCacheEntry("movimentacaoEstoque", empresaId, { force: true }),
    ]).catch(() => {});
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: { cacheKeys: ["estoqueLotes"] } }));
    }
  }
  return queryClient.invalidateQueries({ predicate: (q) => ehConsultaDeEstoque(q.queryKey) });
};
