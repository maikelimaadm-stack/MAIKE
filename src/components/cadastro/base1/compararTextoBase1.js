/**
 * D-PROD-701 — a ordem da lista é a mesma de `localeCompare(b, "pt-BR", …)`, com o comparador criado uma vez só:
 * `localeCompare` monta um a cada comparação, e ordenar 2.000 linhas travava a tela por mais de 100 ms.
 */

/** Texto das linhas: os números contam pelo valor ("Lote 2" antes de "Lote 10"). */
export const compararTexto = new Intl.Collator("pt-BR", { numeric: true }).compare;

/** Opções da janela de filtro antiga (sem a conta dos números). */
export const compararOpcao = new Intl.Collator("pt-BR").compare;

/**
 * "Criado em" e "Atualizado em" em qualquer lista: pela data gravada (ISO 8601, a ordem do texto é a do tempo), não
 * pelo dia escrito na tela. Vazio vai para o fim. Outra coluna, ou linha sem essas datas: `null` (a regra de sempre).
 * @param {any} a @param {any} b @param {string} colId
 * @returns {number | null}
 */
export const compararDatasDoRegistro = (a, b, colId) => {
  if (colId !== "created_date" && colId !== "updated_date") return null;
  const va = typeof a?.[colId] === "string" && a[colId] ? a[colId] : null;
  const vb = typeof b?.[colId] === "string" && b[colId] ? b[colId] : null;
  if (va === null && vb === null) return null;
  if (va === null || vb === null) return va === null ? 1 : -1;
  return va < vb ? -1 : va > vb ? 1 : 0;
};
