/**
 * Contagem da lista em palavras (D-PROD-164): "12 lotes", "5 de 12 lotes", "1 selecionado".
 * O nome vem da tela (`{ um, varios }`) ou, sem ele, da pesquisa da barra ("Buscar lotes…" → lote/lotes).
 */
import { numeroNaTela } from "../../../lib/regional/formato.js";
import { idiomaAtual, t } from "@/lib/i18n";
import { oQueSeBusca } from "@/lib/i18n/frases";
import { IDIOMA_PADRAO } from "@/lib/i18n/idiomas";

/** @typedef {{ um: string, varios: string }} NomesDaContagem */

const PADRAO = Object.freeze({
  get um() { return t("common.registroMinusculo", "registro"); },
  get varios() { return t("common.registrosMinusculo", "registros"); },
});

/** Em inglês a palavra que varia é a última: "gain curves" → "gain curve". @param {string} frase */
function nomesEmIngles(frase) {
  const um = /ies$/.test(frase) ? frase.replace(/ies$/, "y") : /(?:ss|x|ch|sh)es$/.test(frase) ? frase.replace(/es$/, "") : frase.replace(/s$/, "");
  if (um !== frase) return { um, varios: frase };
  return { um: frase, varios: /[^aeiou]y$/.test(frase) ? frase.replace(/y$/, "ies") : /(?:s|x|ch|sh)$/.test(frase) ? `${frase}es` : `${frase}s` };
}

/** "ubicaciones" → "ubicación"; "sectores" → "sector"; "lotes" → "lote". @param {string} p */
const singularEmEspanhol = (p) => (/iones$/.test(p) ? p.replace(/iones$/, "ión") : /[aeiouáéíóú][lrnd]es$/.test(p) ? p.replace(/es$/, "") : p.replace(/s$/, ""));
/** @param {string} s */
const pluralEmEspanhol = (s) => (/ión$/.test(s) ? s.replace(/ión$/, "iones") : /[aeiouáéó]$/.test(s) ? `${s}s` : `${s}es`);

/** Em espanhol variam as palavras até o primeiro "de": "socios comerciales" → "socio comercial". @param {string} frase */
function nomesEmEspanhol(frase) {
  const palavras = frase.split(" ");
  const ate = palavras.findIndex((p) => /^(?:de|del|por|en|o)$/.test(p));
  const varia = (/** @type {(p: string) => string} */ fn) => palavras.map((p, i) => (ate === -1 || i < ate ? fn(p) : p)).join(" ");
  return /s$/.test(palavras[0]) ? { um: varia(singularEmEspanhol), varios: frase } : { um: frase, varios: varia(pluralEmEspanhol) };
}

/** @param {string} p plural de uma palavra */
function singularDe(p) {
  if (/ns$/.test(p)) return p.replace(/ns$/, "m");
  if (/ões$/.test(p)) return p.replace(/ões$/, "ão");
  if (/ais$/.test(p)) return p.replace(/ais$/, "al");
  if (/éis$/.test(p)) return p.replace(/éis$/, "el");
  if (/(r|z)es$/.test(p)) return p.replace(/es$/, "");
  return p.replace(/s$/, "");
}

/** @param {string} s singular de uma palavra */
function pluralDe(s) {
  if (/ão$/.test(s)) return s.replace(/ão$/, "ões");
  if (/m$/.test(s)) return s.replace(/m$/, "ns");
  if (/al$/.test(s)) return s.replace(/al$/, "ais");
  if (/[rz]$/.test(s)) return `${s}es`;
  return `${s}s`;
}

/**
 * @param {string | undefined} placeholder texto da pesquisa da barra ("Buscar lotes…")
 * @param {Partial<NomesDaContagem> | undefined} [nomes] nomes informados pela tela (vencem)
 * @returns {NomesDaContagem}
 */
export function nomesDaContagem(placeholder, nomes) {
  if (nomes?.um && nomes?.varios) return { um: nomes.um, varios: nomes.varios };
  if (idiomaAtual() !== IDIOMA_PADRAO) {
    const busca = oQueSeBusca(placeholder).toLowerCase();
    if (!/^\p{L}[\p{L}\s-]*$/u.test(busca) || /^(?:by|por|en) /.test(busca)) return PADRAO;
    return idiomaAtual() === "en-US" ? nomesEmIngles(busca) : nomesEmEspanhol(busca);
  }
  const m = String(placeholder || "").match(/^\s*(?:buscar|pesquisar)\s+([a-zà-ú][a-zà-ú\s]*?)\s*(?:…|\.\.\.)?\s*$/i);
  if (!m) return PADRAO;
  const [primeira, ...resto] = m[1].toLowerCase().split(/\s+/);
  const cauda = resto.length ? ` ${resto.join(" ")}` : "";
  if (/s$/.test(primeira)) return { um: `${singularDe(primeira)}${cauda}`, varios: `${primeira}${cauda}` };
  return { um: `${primeira}${cauda}`, varios: `${pluralDe(primeira)}${cauda}` };
}

/** @param {number} n */
const fmt = (n) => numeroNaTela(Number(n || 0));

/**
 * @param {{ mostrados: number, totais: number, nomes: NomesDaContagem }} p
 * @returns {string} "12 lotes" quando tudo aparece; "5 de 12 lotes" quando há filtro ou falta carregar
 */
export function textoDoTotal({ mostrados, totais, nomes }) {
  if (mostrados === totais) return `${fmt(totais)} ${totais === 1 ? nomes.um : nomes.varios}`;
  return t("settings.de", "{{mostrados}} de {{totais}} {{varios}}", { mostrados: fmt(mostrados), totais: fmt(totais), varios: nomes.varios });
}

/** @param {number} n @returns {string} "" quando nada está marcado */
export function textoDaSelecao(n) {
  if (!n) return "";
  return t("settings.selecionados", { one: "{{n}} selecionado", other: "{{n}} selecionados" }, { count: n, n: fmt(n) });
}
