/**
 * D-PROD-710 — o motor de tradução, puro: sem React, sem rede e sem estado. Formato dos catálogos: um JSON por domínio,
 * chave plana, `{{variavel}}` e plural pelas categorias do `Intl.PluralRules` (`chave_one`, `chave_other`...).
 *
 * O texto em português fica junto da chave, no código; é ele que aparece em pt-BR e quando falta tradução. Uma chave
 * sem tradução nunca aparece crua para a pessoa.
 */

/** @typedef {Record<string, Record<string, string>>} Catalogo domínio → chave → texto */
/** @typedef {string | { one: string, other: string }} TextoPadrao */
/** @typedef {Record<string, string | number | null | undefined> & { count?: number }} Variaveis */

/** @type {Map<string, Intl.PluralRules>} */
const regrasDePlural = new Map();

/** A categoria de plural da quantidade no idioma. @param {string} idioma @param {number} quantidade */
export function categoriaDePlural(idioma, quantidade) {
  let regra = regrasDePlural.get(idioma);
  if (!regra) {
    try {
      regra = new Intl.PluralRules(idioma);
    } catch {
      regra = new Intl.PluralRules("pt-BR");
    }
    regrasDePlural.set(idioma, regra);
  }
  return regra.select(quantidade);
}

/** Troca `{{nome}}` pelo valor; variável que não veio vira vazio. @param {string} texto @param {Variaveis} [vars] */
export const interpolar = (texto, vars) =>
  texto.includes("{{") ? texto.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, nome) => (vars?.[nome] == null ? "" : String(vars[nome]))) : texto;

/**
 * O texto padrão (português). No plural, o código sempre escreveu "1 registro / 0 registros": só o 1 é singular.
 * @param {TextoPadrao} padrao @param {number|undefined} quantidade
 */
const textoPadrao = (padrao, quantidade) => (typeof padrao === "string" ? padrao : quantidade === 1 ? padrao.one : padrao.other);

/**
 * @param {string} idioma
 * @param {Catalogo|null|undefined} catalogo o do idioma; `null` em pt-BR
 * @param {string} chave "dominio.chave"
 * @param {TextoPadrao} padrao o texto em português do Brasil
 * @param {Variaveis} [vars]
 * @param {(chave: string) => void} [aoFaltar]
 * @returns {string}
 */
export function traduzir(idioma, catalogo, chave, padrao, vars, aoFaltar) {
  if (catalogo) {
    const ponto = chave.indexOf(".");
    const dominio = catalogo[chave.slice(0, ponto)];
    const nome = chave.slice(ponto + 1);
    /** @type {string|undefined} */
    let texto;
    if (dominio) {
      texto = typeof padrao === "string"
        ? dominio[nome]
        : dominio[`${nome}_${categoriaDePlural(idioma, Number(vars?.count ?? 0))}`] ?? dominio[`${nome}_other`];
    }
    if (texto) return interpolar(texto, vars);
    aoFaltar?.(chave);
  }
  return interpolar(textoPadrao(padrao, vars?.count), vars);
}
