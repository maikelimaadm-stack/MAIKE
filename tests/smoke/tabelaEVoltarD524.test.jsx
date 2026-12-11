/**
 * D-PROD-524 — tabela do celular presa no eixo do arrasto, voltar arrastando sem competir com o do sistema.
 *   T1: arrasto na vertical prende o lado; arrasto na horizontal prende a altura; um toque sem arrasto não prende.
 *   T2: o gesto de voltar não começa num toque dentro de algo rolado para o lado (a tabela larga).
 *   T3: no iPhone o "voltar do histórico" do WKWebView fica desligado (o voltar do app é o gesto da página).
 */
import fs from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import useTravaDeEixo from "@/hooks/useTravaDeEixo";
import { roladoParaOLado } from "@/hooks/useDeslizarParaVoltar";

const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(process.cwd(), f), "utf8");

function Tabela() {
  const ref = useRef(null);
  useTravaDeEixo(ref);
  return <div ref={ref} data-testid="tabela" />;
}

const toque = (/** @type {HTMLElement} */ el, /** @type {string} */ tipo, x = 0, y = 0) => {
  const ev = new Event(tipo, { bubbles: true });
  Object.defineProperty(ev, "touches", { value: tipo === "touchend" ? [] : [{ clientX: x, clientY: y }] });
  el.dispatchEvent(ev);
};
const rolar = (/** @type {HTMLElement} */ el, /** @type {number} */ esq, /** @type {number} */ topo) => {
  el.scrollLeft = esq;
  el.scrollTop = topo;
  el.dispatchEvent(new Event("scroll"));
};

describe("T1: trava de eixo da tabela", () => {
  it("arrasto na vertical prende o lado até o embalo acabar", () => {
    vi.useFakeTimers();
    const { getByTestId } = render(<Tabela />);
    const el = getByTestId("tabela");
    el.scrollLeft = 40;
    toque(el, "touchstart", 100, 100);
    toque(el, "touchmove", 103, 140);
    rolar(el, 70, 60);
    expect(el.scrollLeft).toBe(40);
    expect(el.scrollTop).toBe(60);
    toque(el, "touchend");
    rolar(el, 55, 90); // embalo depois de soltar
    expect(el.scrollLeft).toBe(40);
    vi.advanceTimersByTime(200);
    rolar(el, 55, 90); // o embalo acabou: livre de novo
    expect(el.scrollLeft).toBe(55);
    vi.useRealTimers();
  });
  it("arrasto na horizontal prende a altura", () => {
    const { getByTestId } = render(<Tabela />);
    const el = getByTestId("tabela");
    el.scrollTop = 30;
    toque(el, "touchstart", 100, 100);
    toque(el, "touchmove", 150, 104);
    rolar(el, 80, 50);
    expect(el.scrollTop).toBe(30);
    expect(el.scrollLeft).toBe(80);
  });
  it("um toque sem arrasto não prende nada", () => {
    const { getByTestId } = render(<Tabela />);
    const el = getByTestId("tabela");
    toque(el, "touchstart", 100, 100);
    toque(el, "touchmove", 102, 102);
    toque(el, "touchend");
    rolar(el, 20, 20);
    expect([el.scrollLeft, el.scrollTop]).toEqual([20, 20]);
  });
  it("a grade do celular usa a trava e não passa o arrasto para a página", () => {
    expect(ler("src/components/cadastro/base1/Base1Grid.jsx")).toContain("useTravaDeEixo(scrollRef)");
    expect(ler("src/styles/cadastro-base1.css")).toMatch(/\.mg-grid-wrap[^{]*\{[^}]*overscroll-behavior:\s*contain/);
  });
});

describe("T2: voltar arrastando fora da tabela rolada", () => {
  const caixa = (/** @type {number} */ larg, /** @type {number} */ vis, /** @type {number} */ esq) => {
    const el = document.createElement("div");
    Object.defineProperty(el, "scrollWidth", { value: larg });
    Object.defineProperty(el, "clientWidth", { value: vis });
    el.scrollLeft = esq;
    document.body.appendChild(el);
    const filho = document.createElement("span");
    el.appendChild(filho);
    return filho;
  };
  it("dentro de algo rolado para o lado: não volta", () => {
    expect(roladoParaOLado(caixa(900, 360, 120))).toBe(true);
  });
  it("no começo da tabela ou sem rolagem lateral: volta", () => {
    expect(roladoParaOLado(caixa(900, 360, 0))).toBe(false);
    expect(roladoParaOLado(caixa(360, 360, 0))).toBe(false);
  });
  it("trava contra voltar duas vezes durante a animação", () => {
    const src = ler("src/hooks/useDeslizarParaVoltar.js");
    expect(src).toContain("voltando = true");
    expect(src).toMatch(/!t \|\| voltando/);
  });
});

describe("T3: iPhone sem o voltar do histórico do sistema", () => {
  it("allowsBackForwardNavigationGestures desligado", () => {
    const swift = ler("ios/App/App/SceneDelegate.swift");
    expect(swift).toContain("allowsBackForwardNavigationGestures = false");
    expect(swift).not.toContain("allowsBackForwardNavigationGestures = true");
  });
});
