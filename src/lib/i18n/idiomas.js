/**
 * D-PROD-710 — os idiomas da interface. Idioma não é país nem moeda: uma empresa do Brasil em BRL pode ter um usuário
 * em inglês, e o valor na tela continua em reais.
 *
 * O nome de cada idioma aparece sempre escrito nele mesmo, para a pessoa achar o seu em qualquer tela.
 */

export const IDIOMA_PADRAO = "pt-BR";

/** @type {readonly { id: string, nome: string }[]} */
export const IDIOMAS = Object.freeze([
  Object.freeze({ id: "pt-BR", nome: "Português (Brasil)" }),
  Object.freeze({ id: "en-US", nome: "English (United States)" }),
  Object.freeze({ id: "es-419", nome: "Español (Latinoamérica)" }),
]);

/** Língua → idioma atendido (quem pede "es-AR" ou "en-GB" recebe o mais próximo). */
const POR_LINGUA = Object.freeze({ pt: "pt-BR", en: "en-US", es: "es-419" });

/**
 * O idioma atendido mais próximo do pedido; sem nenhum próximo, o padrão.
 * @param {string|readonly string[]|null|undefined} pedido um código BCP 47 ou a lista de preferência do aparelho
 * @returns {string}
 */
export function resolverIdioma(pedido) {
  const lista = Array.isArray(pedido) ? pedido : [pedido];
  for (const codigo of lista) {
    if (typeof codigo !== "string" || !codigo) continue;
    if (IDIOMAS.some((i) => i.id === codigo)) return codigo;
    const lingua = /** @type {keyof typeof POR_LINGUA} */ (codigo.toLowerCase().split(/[-_]/)[0]);
    if (POR_LINGUA[lingua]) return POR_LINGUA[lingua];
  }
  return IDIOMA_PADRAO;
}
