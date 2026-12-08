/**
 * Folha com detentes médio/grande no iOS (apoio do `MobileSheet`).
 *
 * A folha já tem alça, detentes, arraste e fundo escuro (D-PROD-95/96). Aqui ficam só as regras que o iOS
 * acrescenta e que precisam ser testáveis: (1) a escolha do detente ao soltar o dedo (lógica pura) e
 * (2) o teclado: campo focado dentro da folha abre em "grande" e não deixa o gesto arrastá-la.
 * Fora do iOS (sem a classe `plataforma-ios` no <html>) nada daqui age.
 */
import React from "react";

export const CLASSE_IOS = "plataforma-ios";
/** Alvos de digitação: não começam arraste e, focados, abrem a folha em "grande". */
export const SELETOR_CAMPO = "input, textarea, select, [contenteditable='true']";
/** Velocidade (px/ms) a partir da qual o gesto vale como "arremesso". */
export const VELOCIDADE_ARREMESSO = 0.6;

export function folhaIos(doc = typeof document !== "undefined" ? document : null) {
  return Boolean(doc?.documentElement?.classList?.contains(CLASSE_IOS));
}

/**
 * Decide para onde a folha vai ao soltar o dedo.
 * @param {{ visivel: number, media: number, max: number, velocidade: number, grande: boolean }} p
 *   `visivel`: altura da folha ainda visível (px); `media`/`max`: alturas dos detentes; `velocidade`: px/ms
 *   (positiva = descendo); `grande`: se a folha estava no detente grande ao começar o arraste.
 * @returns {"grande" | "media" | "fechar"}
 */
export function escolherDetente({ visivel, media, max, velocidade, grande }) {
  const rapidoBaixo = velocidade > VELOCIDADE_ARREMESSO;
  const rapidoCima = velocidade < -VELOCIDADE_ARREMESSO;
  if (rapidoCima || visivel > (media + max) / 2) return "grande";
  const abaixo = rapidoBaixo ? !grande || visivel < media * 0.9 : visivel < media * 0.72;
  if (abaixo) return grande && !rapidoBaixo && visivel > media * 0.7 ? "media" : "fechar";
  return "media";
}

/** `true` quando há um campo de digitação em foco dentro da folha (no iOS: o teclado está aberto). */
export function campoEmFoco(folha) {
  const ativo = typeof document !== "undefined" ? document.activeElement : null;
  return Boolean(folha && ativo instanceof Element && folha.contains(ativo) && ativo.matches(SELETOR_CAMPO));
}

/**
 * iOS: ao focar um campo dentro da folha, abre em "grande" (o teclado cobriria a média).
 * @param {React.RefObject<HTMLElement | null>} folhaRef
 * @param {boolean} aberto
 * @param {(grande: boolean) => void} definirGrande
 */
export function useAbrirGrandeAoFocarIos(folhaRef, aberto, definirGrande) {
  React.useEffect(() => {
    const folha = folhaRef.current;
    if (!aberto || !folha || !folhaIos()) return undefined;
    const aoFocar = (e) => {
      if (e.target instanceof Element && e.target.matches(SELETOR_CAMPO)) definirGrande(true);
    };
    folha.addEventListener("focusin", aoFocar);
    return () => folha.removeEventListener("focusin", aoFocar);
  }, [folhaRef, aberto, definirGrande]);
}
