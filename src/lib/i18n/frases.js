/**
 * D-PROD-712 — pedaços de frase que as telas tiram de um texto já escrito, em qualquer idioma. Tradução nova de "Nada foi
 * gravado." ou de "Buscar" entra aqui também: o smoke `frasesD712` confere os catálogos.
 */

const FECHO_DE_COMANDO = /\s*(?:Nada foi (?:gravado|alterado)|Nothing was (?:saved|changed)|No se (?:guardó|modificó|cambió) nada)\.\s*$/;
const VERBO_DE_BUSCA = /^\s*(?:buscar|pesquisar|search)\s+/i;

/** Tira o "Nada foi gravado." do fim: na prévia nada se tentou gravar, e a frase seria falsa. @param {string} texto */
export const semFechoDeComando = (texto) => texto.replace(FECHO_DE_COMANDO, "");

/** "Buscar setor..." → "setor". Texto sem o verbo fica como veio. @param {string} placeholder */
export const semVerboDeBusca = (placeholder) => placeholder.replace(/^(?:buscar|search)\s*/i, "").replace(/\.+$/, "");

/** "Buscar lotes…" → "lotes". Texto sem o verbo volta vazio. @param {string|null|undefined} placeholder */
export const oQueSeBusca = (placeholder) => {
  const texto = String(placeholder ?? "");
  return VERBO_DE_BUSCA.test(texto) ? texto.replace(VERBO_DE_BUSCA, "").replace(/\s*(?:…|\.+)?\s*$/, "") : "";
};
