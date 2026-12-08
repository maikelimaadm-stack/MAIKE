/*
 * D-PROD-462 (Design System G3, fase 6) — painéis do Mapa Geral sólidos (V2).
 *
 * No computador os lançamentos e a janela dos dados do editor abrem num painel à direita, ancorado logo abaixo da
 * barra do mapa (Lotes · Pontos · Tarefas); no celular, numa folha de baixo. Enquanto um painel está aberto:
 *  - `--ds-painel-topo` no <html> guarda a borda de cima de `.mk-mapa-area` + 10 px (a mesma folga dos botões do
 *    mapa). Os painéis são `position: fixed` e a altura do cabeçalho do sistema muda (menu superior escondido pelo
 *    olho, tamanho da tela), então o topo vem da própria área do mapa. Fora do Mapa Geral a variável não existe e o
 *    CSS usa o valor padrão;
 *  - uma classe no <html> diz qual painel está aberto (os botões do mapa saem de baixo dele em ds-mapa.css). Classe,
 *    não `html:has(…)`: o :has() no <html> recalcula a página inteira a cada mudança (base1Desempenho).
 * Só posição: nada muda no comportamento. Vale igual no app e no site (R14).
 */
import React from "react";

export const VAR_TOPO_PAINEL = "--ds-painel-topo";
/** Lançamento no computador (painel à direita). */
export const CLASSE_PAINEL_LADO = "ds-painel-lado";
/** Lançamento no celular/tablet (folha de baixo). */
export const CLASSE_PAINEL_FOLHA = "ds-painel-folha";
/** Janela dos dados do editor no mapa (à direita no computador, folha no celular — ds-mapa.css decide pela largura). */
export const CLASSE_PAINEL_EDITOR = "ds-painel-editor";
/** D-PROD-469: a janela dos dados do editor escolhendo no mapa (pastos do cocho, depósito): o véu do celular sai, para o mapa pegar o toque. */
export const CLASSE_PAINEL_ESCOLHENDO = "ds-painel-escolhendo";

const FOLGA = 10;
/** @type {Map<string, number>} quantos painéis de cada tipo estão abertos */
const abertos = new Map();

/** Borda de cima da área do mapa + folga, em px; `null` sem o Mapa Geral na tela. */
export function topoDoPainel(doc = typeof document !== "undefined" ? document : null) {
  const area = doc?.querySelector(".mk-mapa-area");
  if (!area) return null;
  const topo = Math.round(area.getBoundingClientRect().top);
  return topo > 0 ? topo + FOLGA : null;
}

/** Grava (ou apaga) `--ds-painel-topo` no <html>. */
export function aplicarTopoDoPainel(doc = typeof document !== "undefined" ? document : null) {
  if (!doc) return;
  const topo = topoDoPainel(doc);
  if (topo == null) doc.documentElement.style.removeProperty(VAR_TOPO_PAINEL);
  else doc.documentElement.style.setProperty(VAR_TOPO_PAINEL, `${topo}px`);
}

/**
 * Enquanto `ativo`: a classe `classe` no <html> e `--ds-painel-topo` atualizado (abre e redimensiona). Ao fechar o
 * último painel daquele tipo, tira a classe; ao fechar o último de todos, apaga a variável.
 * @param {boolean} ativo
 * @param {string} classe CLASSE_PAINEL_LADO | CLASSE_PAINEL_FOLHA | CLASSE_PAINEL_EDITOR | CLASSE_PAINEL_ESCOLHENDO
 */
export function usePainelDoMapa(ativo, classe) {
  React.useLayoutEffect(() => {
    if (!ativo || typeof window === "undefined") return undefined;
    const raiz = document.documentElement;
    abertos.set(classe, (abertos.get(classe) || 0) + 1);
    raiz.classList.add(classe);
    const medir = () => aplicarTopoDoPainel();
    medir();
    window.addEventListener("resize", medir);
    return () => {
      window.removeEventListener("resize", medir);
      const resta = Math.max(0, (abertos.get(classe) || 0) - 1);
      if (resta) abertos.set(classe, resta);
      else {
        abertos.delete(classe);
        raiz.classList.remove(classe);
      }
      if (!abertos.size) raiz.style.removeProperty(VAR_TOPO_PAINEL);
    };
  }, [ativo, classe]);
}
