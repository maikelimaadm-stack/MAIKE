/**
 * Tema claro/escuro do Design System G3 (D-PROD-462).
 *
 * Preferência do usuário: 'sistema' (padrão, segue o aparelho), 'claro' ou 'escuro'.
 * A escolha fica guardada no aparelho (localStorage) e vale igual no app e no site (R14).
 * O tema resolvido vai para o atributo data-tema do <html> ("claro" ou "escuro"); as cores
 * vêm de src/styles/ds-tokens.css.
 *
 * O script inline de index.html repete a leitura antes do primeiro desenho da tela (sem piscar).
 * Se mudar a chave ou os valores aqui, mude lá também (o teste de fumaça confere).
 */
import { useEffect, useState } from "react";
import { ligarToque } from "./toque.js";

export const CHAVE_TEMA = "mk-tema";
export const PREFERENCIAS_TEMA = /** @type {const} */ (["sistema", "claro", "escuro"]);
export const PREFERENCIA_PADRAO = "sistema";
export const EVENTO_TEMA = "mk:tema";

const CONSULTA_ESCURO = "(prefers-color-scheme: dark)";

/** @param {unknown} valor @returns {valor is "sistema"|"claro"|"escuro"} */
export function preferenciaValida(valor) {
  return typeof valor === "string" && /** @type {readonly string[]} */ (PREFERENCIAS_TEMA).includes(valor);
}

/** @returns {"sistema"|"claro"|"escuro"} */
export function lerPreferenciaTema() {
  try {
    const v = window.localStorage.getItem(CHAVE_TEMA);
    return preferenciaValida(v) ? v : PREFERENCIA_PADRAO;
  } catch {
    return PREFERENCIA_PADRAO;
  }
}

/** O aparelho está no escuro? */
export function sistemaEscuro() {
  try {
    return Boolean(window.matchMedia?.(CONSULTA_ESCURO)?.matches);
  } catch {
    return false;
  }
}

/**
 * @param {string} preferencia
 * @param {boolean} [escuroNoSistema]
 * @returns {"claro"|"escuro"}
 */
export function resolverTema(preferencia, escuroNoSistema = sistemaEscuro()) {
  if (preferencia === "claro" || preferencia === "escuro") return preferencia;
  return escuroNoSistema ? "escuro" : "claro";
}

/** Põe o tema resolvido no <html>. @param {string} [preferencia] */
export function aplicarTema(preferencia = lerPreferenciaTema()) {
  const tema = resolverTema(preferencia);
  const raiz = document.documentElement;
  if (raiz.getAttribute("data-tema") !== tema) raiz.setAttribute("data-tema", tema);
  raiz.setAttribute("data-tema-preferencia", preferenciaValida(preferencia) ? preferencia : PREFERENCIA_PADRAO);
  return tema;
}

/** Guarda a escolha (o padrão 'sistema' apaga a chave) e aplica. @param {string} preferencia */
export function salvarPreferenciaTema(preferencia) {
  const p = preferenciaValida(preferencia) ? preferencia : PREFERENCIA_PADRAO;
  try {
    if (p === PREFERENCIA_PADRAO) window.localStorage.removeItem(CHAVE_TEMA);
    else window.localStorage.setItem(CHAVE_TEMA, p);
  } catch {
    /* sem armazenamento: vale só nesta abertura */
  }
  const tema = aplicarTema(p);
  try {
    window.dispatchEvent(new CustomEvent(EVENTO_TEMA, { detail: { preferencia: p, tema } }));
  } catch {
    /* ambiente sem CustomEvent */
  }
  return p;
}

/*
 * Vidro das barras flutuantes (D-PROD-462, fase 5). O desfoque custa GPU: em aparelho fraco as barras
 * ficam com a superfície sólida. A classe vai no <html> e src/styles/ds-vidro.css troca os tokens
 * --ds-vidro-* / --ds-blur-* por sólidos. Vale igual no app e no site (é o aparelho, não a plataforma — R14).
 * O script inline de index.html repete a mesma regra antes do primeiro desenho.
 */
export const CLASSE_SEM_VIDRO = "ds-sem-vidro";

/**
 * Aparelho fraco para o vidro? Até 2 GB de memória ou até 2 núcleos; Android antigo (até o 9) sem
 * informação de memória também conta como fraco.
 *
 * D-PROD-472: era "até 4". O navegador do iPhone (e do Mac) informa 4 núcleos para qualquer aparelho com menos de
 * 8, e o Android arredonda a memória para baixo (6 GB viram 4): com "até 4", o iPhone e a maioria dos Android
 * ficavam sem vidro.
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number, userAgent?: string } | undefined} [nav]
 */
export function aparelhoSemVidro(nav = typeof navigator === "undefined" ? undefined : navigator) {
  if (!nav) return false;
  const memoria = Number(nav.deviceMemory);
  const nucleos = Number(nav.hardwareConcurrency);
  if (Number.isFinite(memoria) && memoria > 0 && memoria <= 2) return true;
  if (Number.isFinite(nucleos) && nucleos > 0 && nucleos <= 2) return true;
  const android = /Android\s+(\d+)/i.exec(String(nav.userAgent || ""));
  if (android && !(Number.isFinite(memoria) && memoria > 0) && Number(android[1]) <= 9) return true;
  return false;
}

/** Põe (ou tira) html.ds-sem-vidro conforme o aparelho. @param {Parameters<typeof aparelhoSemVidro>[0]} [nav] */
export function aplicarVidro(nav) {
  const semVidro = aparelhoSemVidro(nav === undefined && typeof navigator !== "undefined" ? navigator : nav);
  try {
    document.documentElement.classList.toggle(CLASSE_SEM_VIDRO, semVidro);
  } catch {
    /* sem documento */
  }
  return semVidro;
}

let ligado = false;

/**
 * Aplica o tema e passa a seguir o aparelho (quando a preferência é 'sistema') e as outras abas.
 * Chamar uma vez na abertura; chamadas repetidas não duplicam os ouvintes.
 */
export function iniciarTema() {
  aplicarTema();
  aplicarVidro();
  if (ligado || typeof window === "undefined") return;
  ligado = true;
  // D-PROD-472: o toque dos botões (encolhe ao apertar, volta com mola), igual em todos os aparelhos.
  ligarToque(document);
  const aoMudarSistema = () => {
    if (lerPreferenciaTema() === "sistema") aplicarTema("sistema");
  };
  try {
    const mq = window.matchMedia?.(CONSULTA_ESCURO);
    if (mq?.addEventListener) mq.addEventListener("change", aoMudarSistema);
    else mq?.addListener?.(aoMudarSistema);
  } catch {
    /* navegador sem matchMedia */
  }
  window.addEventListener("storage", (e) => {
    if (e.key === CHAVE_TEMA || e.key === null) {
      const p = lerPreferenciaTema();
      aplicarTema(p);
      window.dispatchEvent(new CustomEvent(EVENTO_TEMA, { detail: { preferencia: p, tema: resolverTema(p) } }));
    }
  });
}

/** Preferência atual e a função para trocar (seletor de tema do menu do usuário). */
export function useTema() {
  const [preferencia, setPreferencia] = useState(lerPreferenciaTema);
  useEffect(() => {
    const ao = () => setPreferencia(lerPreferenciaTema());
    window.addEventListener(EVENTO_TEMA, ao);
    return () => window.removeEventListener(EVENTO_TEMA, ao);
  }, []);
  /** @param {string} p */
  const trocar = (p) => setPreferencia(salvarPreferenciaTema(p));
  return { preferencia, trocar };
}
