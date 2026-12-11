/**
 * D-PROD-549 — no celular, nas listas de cadastros e lançamentos, o botão de Novo e a cápsula em cima dele somem ao
 * rolar para baixo e voltam ao rolar para cima ou ao chegar no topo. Com o leque aberto, nada some.
 *  R1. Rolar para baixo recolhe; rolar para cima mostra de novo.
 *  R2. Voltar ao topo mostra de novo.
 *  R3. Com o leque aberto, a pilha não recolhe.
 *  R4. O CSS desce e apaga a base, e sem movimento quando a pessoa pede menos movimento.
 *  R5. Rolar devagar, de pouco em pouco, também conta: a distância soma desde a última troca.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import CadastroMobileDial from "@/components/cadastro/base1/CadastroMobileDial";

const acao = (label) => ({ key: label, label, icon: <span />, onSelect: () => {} });
const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

function montarComCorpo() {
  render(
    <div>
      <div data-testid="corpo" style={{ overflow: "auto", height: 100 }} />
      <CadastroMobileDial acoes={[acao("Novo")]} extras={<button type="button" aria-label="Mais opções" />} />
    </div>,
  );
  return { corpo: screen.getByTestId("corpo"), dial: screen.getByTestId("mk-dial") };
}

afterEach(cleanup);

describe("D-PROD-549 — botões somem ao rolar para baixo", () => {
  it("R1: rolar para baixo recolhe e para cima mostra", () => {
    const { corpo, dial } = montarComCorpo();
    corpo.scrollTop = 300;
    fireEvent.scroll(corpo);
    expect(dial.classList.contains("is-recolhido")).toBe(true);
    corpo.scrollTop = 250;
    fireEvent.scroll(corpo);
    expect(dial.classList.contains("is-recolhido")).toBe(false);
  });
  it("R2: voltar ao topo mostra de novo", () => {
    const { corpo, dial } = montarComCorpo();
    corpo.scrollTop = 300;
    fireEvent.scroll(corpo);
    corpo.scrollTop = 0;
    fireEvent.scroll(corpo);
    expect(dial.classList.contains("is-recolhido")).toBe(false);
  });
  it("R5: rolar devagar soma a distância nos dois sentidos", () => {
    const { corpo, dial } = montarComCorpo();
    const rolar = (/** @type {number} */ y) => {
      corpo.scrollTop = y;
      fireEvent.scroll(corpo);
    };
    rolar(4);
    rolar(8);
    expect(dial.classList.contains("is-recolhido")).toBe(true);
    rolar(12);
    rolar(16);
    rolar(13);
    rolar(9);
    expect(dial.classList.contains("is-recolhido")).toBe(false);
  });
  it("R3: com o leque aberto, nada some", () => {
    const { corpo, dial } = montarComCorpo();
    fireEvent.click(screen.getByRole("button", { name: "Ações" }));
    corpo.scrollTop = 300;
    fireEvent.scroll(corpo);
    expect(dial.classList.contains("is-open")).toBe(true);
    expect(dial.classList.contains("is-recolhido")).toBe(false);
  });
  it("R4: o CSS desce e apaga a base, sem movimento com menos movimento", () => {
    const css = ler("src/styles/ds-celular-d521.css");
    expect(css).toMatch(/\.mk-dial\.is-recolhido \.mk-dial__base:not\([^)]*\) \{\s*transform: translateY\(120px\);\s*opacity: 0;/);
    expect(css).toMatch(/\.mk-dial\.is-recolhido \.mk-dial__base:not\([^)]*\) > \* \{\s*pointer-events: none;/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.mk-dial\.is-recolhido \.mk-dial__base:not\([^)]*\) \{\s*transform: none;/);
  });
});
