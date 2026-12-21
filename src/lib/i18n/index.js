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

import { useSyncExternalStore } from "react";
import { IDIOMA_PADRAO } from "./idiomas";
import { traduzir } from "./motor";
import { acompanharPreferenciasRegionais, lerPreferenciasRegionais, salvarPreferenciaRegional } from "@/lib/regional/preferencias";

/** @typedef {import("./motor").Catalogo} Catalogo */

/** Cada idioma é um pedaço próprio do pacote. @type {Record<string, () => Promise<{ default: Catalogo }>>} */
const CARREGADORES = {
  "en-US": () => import("./catalogos/en-US.js"),
  "es-419": () => import("./catalogos/es-419.js"),
};

/** @type {{ idioma: string, catalogo: Catalogo|null }} */
let estado = { idioma: IDIOMA_PADRAO, catalogo: null };
/** @type {Map<string, Catalogo>} */
const carregados = new Map();
/** @type {Set<() => void>} */
const ouvintes = new Set();
/** Chaves pedidas e não encontradas nesta abertura (para conferência e testes). @type {Set<string>} */
export const chavesSemTraducao = new Set();

/**
 * @param {string} chave "dominio.chave", sempre literal (o `gate:i18n` lê o código)
 * @param {import("./motor").TextoPadrao} padrao o texto em português do Brasil
 * @param {import("./motor").Variaveis} [vars]
 * @returns {string}
 */
export const t = (chave, padrao, vars) =>
  traduzir(estado.idioma, estado.catalogo, chave, padrao, vars, (c) => chavesSemTraducao.add(`${estado.idioma}:${c}`));

/** O idioma que está na tela. */
export const idiomaAtual = () => estado.idioma;

/** @param {string} idioma @param {Catalogo|null} catalogo */
function assumir(idioma, catalogo) {
  if (estado.idioma === idioma && estado.catalogo === catalogo) return;
  estado = { idioma, catalogo };
  try {
    document.documentElement.setAttribute("lang", idioma);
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
      if (idioma !== estado.idioma) void aplicarIdioma(idioma);
    });
  }
  const { idioma } = lerPreferenciasRegionais();
  return idioma === estado.idioma ? null : aplicarIdioma(idioma);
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
