/**
 * Quais consultas mostram o estoque físico. Fica separado de `invalidarEstoque.js`, que carrega o cache do mapa, para os
 * gatilhos da sincronização usarem a mesma lista sem carregar o mapa junto.
 */

/** Primeiro pedaço das chaves antigas do Mapa e da suplementação. */
const CHAVES_ANTIGAS = [
  "estoque-lotes-transferencia",
  "saldo-deposito",
  "lotes-nota-suplementacao",
  "movimentacoes",
  "historico-deposito",
  "movimentacoes-deposito-detalhe",
  "mapa-estoque-lotes",
];

/**
 * A consulta mostra algo do estoque físico?
 * @param {unknown} chave
 */
export const ehConsultaDeEstoque = (chave) => {
  if (!Array.isArray(chave)) return false;
  const [a, b] = chave;
  if (a === "estoque" || a === "produtos") return true;
  if (CHAVES_ANTIGAS.includes(/** @type {string} */ (a))) return true;
  if (a === "lancamentos-financeiros-gestao" && (b === "opcoes" || b === "saldos")) return true;
  return a === "mapa-cache" && b === "estoqueLotes";
};
