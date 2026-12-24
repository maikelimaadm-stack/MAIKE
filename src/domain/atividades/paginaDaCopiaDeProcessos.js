/**
 * D-PROD-874 — a página dos planejamentos feita com a lista inteira que está no aparelho (sem internet): a mesma conta e a
 * mesma resposta de `GET /processos-area/pagina`, inclusive o cursor, para a internet poder cair ou voltar no meio.
 */
import { casaNaBusca, casaNoAtraso, casaNosFiltros, comecoDaPagina, diasDeInicio, lugarDoProcesso, naOrdemPedida, resumoDosProcessos } from "./paginaDeProcessos.js";

/** @typedef {import("./paginaDeProcessos.js").FiltrosDeProcesso & { ordem?: string, limit?: number, cursor?: string|null }} PedidoDePagina */

/** @param {import("./paginaDeProcessos.js").CursorDeProcesso} lugar */
export const codificarLugar = (lugar) => {
  let bytes = "";
  for (const b of new TextEncoder().encode(JSON.stringify(lugar))) bytes += String.fromCharCode(b);
  return btoa(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** @param {string|null|undefined} cursor @returns {import("./paginaDeProcessos.js").CursorDeProcesso|null} */
export const lerLugar = (cursor) => {
  if (!cursor) return null;
  try {
    const bytes = atob(cursor.replace(/-/g, "+").replace(/_/g, "/"));
    const lugar = JSON.parse(new TextDecoder().decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0))));
    return typeof lugar?.i === "string" ? { i: lugar.i, a: String(lugar.a ?? ""), d: String(lugar.d ?? "") } : null;
  } catch {
    return null;
  }
};

/**
 * @param {any[]} processos todos os da fazenda, na ordem da lista @param {PedidoDePagina} [pedido]
 */
export const paginaDaCopiaDeProcessos = (processos, pedido = {}) => {
  const todos = Array.isArray(processos) ? processos : [];
  const { ordem, limit = 100, q, atraso } = pedido;
  const filtradas = todos.filter((p) => casaNosFiltros(p, pedido) && casaNoAtraso(p, atraso));
  const ordenadas = naOrdemPedida(filtradas.filter((p) => casaNaBusca(p, q)), ordem);
  const lugar = lerLugar(pedido.cursor);
  const comeco = comecoDaPagina(ordenadas, lugar, ordem);
  const items = ordenadas.slice(comeco, comeco + limit);
  const temMais = comeco + items.length < ordenadas.length;
  return {
    items,
    next_cursor: temMais ? codificarLugar(lugarDoProcesso(items[items.length - 1])) : null,
    has_more: temMais,
    total: ordenadas.length,
    total_sem_busca: filtradas.length,
    limit,
    ...(lugar ? {} : { dias_de_inicio: diasDeInicio(ordenadas), resumo: { ...resumoDosProcessos(todos), custo: todos.some((p) => p?.custo && typeof p.custo === "object") } }),
  };
};
