/**
 * Folha com detentes médio/grande (apoio do `MobileSheet`).
 *
 * A folha já tem alça, detentes, arraste e fundo escuro (D-PROD-95/96). Aqui ficam as regras testáveis:
 * (1) a escolha do detente ao soltar o dedo (lógica pura) e (2) o teclado: campo focado dentro da folha
 * abre em "grande" e não deixa o gesto arrastá-la. Vale igual no app e no site no celular (R14, D-PROD-461):
 * o que decide é a largura da tela, não a plataforma.
 */
import React from "react";
import { CONSULTAS_DE_TELA } from "@/lib/tela/faixas";

/** Mesma largura do celular do `MobileSheet`. */
export const CONSULTA_CELULAR = CONSULTAS_DE_TELA.pecasDeCelular;
/** Alvos de digitação: não começam arraste e, focados, abrem a folha em "grande". */
export const SELETOR_CAMPO = "input, textarea, select, [contenteditable='true']";
/** Velocidade (px/ms) a partir da qual o gesto vale como "arremesso". */
export const VELOCIDADE_ARREMESSO = 0.6;

/** Tela de celular (largura), igual no app e no site. */
export function telaDeCelular(win = typeof window !== "undefined" ? window : null) {
  return Boolean(win?.matchMedia?.(CONSULTA_CELULAR)?.matches);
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

/** `true` quando há um campo de digitação em foco dentro da folha (o teclado do celular está aberto). */
export function campoEmFoco(folha) {
  const ativo = typeof document !== "undefined" ? document.activeElement : null;
  return Boolean(folha && ativo instanceof Element && folha.contains(ativo) && ativo.matches(SELETOR_CAMPO));
}

/**
 * Celular: ao focar um campo dentro da folha, abre em "grande" (o teclado cobriria a média).
 * @param {React.RefObject<HTMLElement | null>} folhaRef
 * @param {boolean} aberto
 * @param {(grande: boolean) => void} definirGrande
 */
export function useAbrirGrandeAoFocar(folhaRef, aberto, definirGrande) {
  React.useEffect(() => {
    const folha = folhaRef.current;
    if (!aberto || !folha || !telaDeCelular()) return undefined;
    const aoFocar = (e) => {
      if (e.target instanceof Element && e.target.matches(SELETOR_CAMPO)) definirGrande(true);
    };
    folha.addEventListener("focusin", aoFocar);
    return () => folha.removeEventListener("focusin", aoFocar);
  }, [folhaRef, aberto, definirGrande]);
}
