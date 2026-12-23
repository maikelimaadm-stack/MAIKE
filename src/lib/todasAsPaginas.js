/** Teto de páginas lidas numa lista de escolha: protege contra um cursor que não termina. */
export const MAX_PAGINAS = 100;

/**
 * TODAS as linhas de uma lista paginada do servidor (`{ itens | items, has_more, next_cursor }`), seguindo o cursor. É para
 * lista de escolha, em que a janela filtra só o que chegou: parar na primeira página esconde o que vem depois da centésima.
 * @param {(cursor: string|null) => Promise<any>} buscar @param {number} [teto] páginas
 * @returns {Promise<any[]>}
 */
export const todasAsPaginas = async (buscar, teto = MAX_PAGINAS) => {
  /** @type {any[]} */
  const linhas = [];
  /** @type {string|null} */
  let cursor = null;
  for (let pagina = 0; pagina < teto; pagina += 1) {
    const r = await buscar(cursor);
    const daPagina = r?.itens ?? r?.items;
    if (Array.isArray(daPagina)) linhas.push(...daPagina);
    const proximo = r?.has_more && typeof r?.next_cursor === "string" && r.next_cursor ? r.next_cursor : null;
    if (!proximo || proximo === cursor) break;
    cursor = proximo;
  }
  return linhas;
};
