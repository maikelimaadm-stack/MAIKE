/**
 * D-PROD-710 — idioma da interface.
 *
 *   t("common.salvar", "Salvar")
 *   t("sync.aguardando", { one: "{{count}} registro", other: "{{count}} registros" }, { count: n })
 *
 * - pt-BR é o texto escrito no código: sai idêntico, sem catálogo, sem provedor e sem internet.
 * - Os outros idiomas são carregados só quando escolhidos (`catalogos/<idioma>.js`). No app já vêm no pacote; no site
 *   a troca só acontece depois de o catálogo chegar. Se ele não chegar, a tela continua em português.
 * - Trocar o idioma redesenha a árvore inteira (`RaizDoIdioma`), por isso `t()` serve em qualquer lugar chamado durante
 *   o desenho: componente, regra, erro ou aviso. Nunca chame `t()` no topo de um arquivo: ali o idioma ainda não foi
 *   lido e o texto congelaria (`gate:i18n` reprova).
 * - Não se traduz identificador, enum gravado, nome cadastrado ou dado de negócio; a situação gravada se traduz só ao
 *   mostrar.
 */

import { Fragment, createElement, useSyncExternalStore } from "react";
import { IDIOMA_PADRAO } from "./idiomas";
import { assumirIdioma, idiomaAtual, t } from "./estado";
import { textosDoCss } from "./textosDoCss";
import { acompanharPreferenciasRegionais, lerPreferenciasRegionais, salvarPreferenciaRegional } from "@/lib/regional/preferencias";

/** @typedef {import("./motor").Catalogo} Catalogo */

export { chavesSemTraducao, idiomaAtual, t, textoEmPortugues } from "./estado";

/** Cada idioma é um pedaço próprio do pacote. @type {Record<string, () => Promise<{ default: Catalogo }>>} */
const CARREGADORES = {
  "en-US": () => import("./catalogos/en-US.js"),
  "es-419": () => import("./catalogos/es-419.js"),
};

/** @type {Map<string, Catalogo>} */
const carregados = new Map();
/** @type {Set<() => void>} */
const ouvintes = new Set();
/**
 * A frase do JSX com valores no meio. Valor simples (texto, número) sai como texto; peça (`<strong>`, ícone) fica no lugar
 * que a tradução der a ela.
 * @param {string} chave @param {import("./motor").TextoPadrao} padrao
 * @param {Record<string, React.ReactNode> & { count?: number }} vars
 * @returns {React.ReactNode}
 */
export function tn(chave, padrao, vars) {
  // Só com valor simples, a frase inteira passa pelo `t()`: é por ela que `textoEmPortugues` acha o rótulo de um botão.
  if (!Object.values(vars).some((v) => v !== null && typeof v === "object")) {
    t(chave, padrao, /** @type {import("./motor").Variaveis} */ (Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, typeof v === "boolean" ? "" : v]))));
  }
  // Cada valor continua sendo um pedaço próprio, como no JSX que a frase substituiu: o navegador desenha as letras igual.
  const pecas = Object.entries(vars).filter(([k]) => k !== "count");
  const marca = (/** @type {string} */ k) => `\u0000${k}\u0000`;
  const texto = t(chave, padrao, /** @type {import("./motor").Variaveis} */ ({ ...vars, ...Object.fromEntries(pecas.map(([k]) => [k, marca(k)])) }));
  return createElement(Fragment, null, ...texto.split("\u0000").map((parte, i) => (i % 2 ? vars[parte] : parte)));
}

/** @param {string} idioma @param {Catalogo|null} catalogo */
function assumir(idioma, catalogo) {
  if (!assumirIdioma(idioma, catalogo)) return;
  try {
    document.documentElement.setAttribute("lang", idioma);
    for (const [variavel, texto] of Object.entries(textosDoCss())) {
      if (catalogo) document.documentElement.style.setProperty(variavel, JSON.stringify(texto));
      else document.documentElement.style.removeProperty(variavel);
    }
  } catch {
    /* sem documento */
  }
  for (const fn of [...ouvintes]) fn();
}

/** O último pedido vale: uma carga lenta não desfaz a escolha seguinte. */
let pedido = 0;

/**
 * Põe o idioma na tela, carregando o catálogo antes.
 * @param {string} idioma
 * @returns {Promise<boolean>} `false` se o catálogo não chegou (a tela continua como estava)
 */
export async function aplicarIdioma(idioma) {
  const meu = ++pedido;
  const carregar = CARREGADORES[idioma];
  if (!carregar) {
    assumir(IDIOMA_PADRAO, null);
    return true;
  }
  let catalogo = carregados.get(idioma);
  if (!catalogo) {
    try {
      catalogo = (await carregar()).default;
      carregados.set(idioma, catalogo);
    } catch {
      return false;
    }
  }
  if (meu === pedido) assumir(idioma, catalogo);
  return true;
}

/**
 * Troca o idioma da pessoa: só guarda a escolha quando o catálogo está na mão.
 * @param {string} idioma
 * @returns {Promise<boolean>}
 */
export async function trocarIdioma(idioma) {
  if (!(await aplicarIdioma(idioma))) return false;
  salvarPreferenciaRegional("idioma", idioma);
  return true;
}

let ligado = false;

/**
 * Na abertura: aplica o idioma guardado e passa a acompanhar a troca de pessoa e as outras abas.
 * @returns {Promise<boolean>|null} `null` quando não há o que esperar (português)
 */
export function iniciarIdioma() {
  if (!ligado) {
    ligado = true;
    acompanharPreferenciasRegionais(() => {
      const { idioma } = lerPreferenciasRegionais();
      if (idioma !== idiomaAtual()) void aplicarIdioma(idioma);
    });
  }
  const { idioma } = lerPreferenciasRegionais();
  return idioma === idiomaAtual() ? null : aplicarIdioma(idioma);
}

/** @param {() => void} fn */
const assinar = (fn) => {
  ouvintes.add(fn);
  return () => {
    ouvintes.delete(fn);
  };
};

/** O idioma da tela e a troca dele. */
export function useIdioma() {
  const idioma = useSyncExternalStore(assinar, idiomaAtual, idiomaAtual);
  return { idioma, trocar: trocarIdioma };
}
