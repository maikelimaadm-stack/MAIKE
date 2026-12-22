/** O que o Mapa Geral e as telas de atividade dividem, sem carregar as telas (D-PROD-701). */

/** Chave de todas as consultas da tela (o prefixo que as invalida juntas). */
export const RAIZ_ATIVIDADES = "lancar-atividade";

/** A lista de uma resposta (a lista, ou `{ itens }` / `{ items }`). @param {any} resposta @returns {any[]} */
export const comoLista = (resposta) => {
  if (Array.isArray(resposta)) return resposta;
  if (Array.isArray(resposta?.itens)) return resposta.itens;
  if (Array.isArray(resposta?.items)) return resposta.items;
  return [];
};
