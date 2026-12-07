/**
 * Tema claro/escuro do Design System G3 (D-PROD-454).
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

let ligado = false;

/**
 * Aplica o tema e passa a seguir o aparelho (quando a preferência é 'sistema') e as outras abas.
 * Chamar uma vez na abertura; chamadas repetidas não duplicam os ouvintes.
 */
export function iniciarTema() {
  aplicarTema();
  if (ligado || typeof window === "undefined") return;
  ligado = true;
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
