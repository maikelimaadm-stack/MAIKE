/**
 * D-PROD-449 — o proprietário: "os botões de + etc., efeitos do speed dial etc. não estão iguais" (Mapa Geral × cadastros).
 *
 *  S1. O "+" do editor do mapa abre as opções no desenho do botão flutuante dos cadastros (`.mk-dial__item`, etiqueta
 *      `.mk-dial__rotulo`, botão `.mk-dial__ic`), subindo uma a uma (`--d`), sobre o véu do `.mk-dial`.
 *  S2. Aberto, o "+" continua o mesmo ícone (gira até virar ✕ pelo CSS), com aria-expanded.
 *  S3. O CSS do mapa usa o verde, a sombra e os efeitos do `.mk-dial__fab` (sem o verde antigo #3fbf5f), e o véu com desfoque.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/mapa/FormularioArea", () => ({ FORMULARIO_AREA_ID: "f-area", default: () => null }));
vi.mock("@/components/mapa/FormularioPonto", () => ({ FORMULARIO_PONTO_ID: "f-ponto", default: () => null }));
vi.mock("@/components/mapa/FormularioLinha", () => ({ FORMULARIO_LINHA_ID: "f-linha", default: () => null }));
vi.mock("@/services/mapaService", () => ({}));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));

import EditorNoMapa from "@/components/mapa/EditorNoMapa.jsx";

const mapa = {
  centro: () => ({ lat: -15, lng: -47 }),
  centrar: vi.fn(),
  aoMudarCamera: (f) => { f({ final: true, largura: 400, altura: 800, projetar: () => ({ x: 0, y: 0 }) }); return () => {}; },
};
const montar = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <EditorNoMapa mapa={mapa} onFechar={vi.fn()} onDesenho={vi.fn()} toqueNoDesenhoRef={{ current: null }} pode={{ novo: true, editar: true, excluir: true }} />
  </QueryClientProvider>,
);
const RAIZ = path.resolve(__dirname, "../..");
const css = (f) => readFileSync(path.join(RAIZ, "src/styles", f), "utf8");

describe("S1/S2 — o + do editor no desenho do botão flutuante", () => {
  it("opções com etiqueta e botão do .mk-dial, subindo uma a uma; o véu do .mk-dial", () => {
    const { container } = montar();
    const mais = screen.getByTestId("editor-mais");
    const icone = mais.innerHTML;
    expect(mais.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(mais);
    expect(mais.getAttribute("aria-expanded")).toBe("true");
    expect(mais.getAttribute("aria-label")).toBe("Fechar");
    // o mesmo ícone: o CSS gira o + até virar ✕
    expect(mais.innerHTML).toBe(icone);
    const itens = screen.getAllByRole("menuitem");
    expect(itens.map((b) => b.textContent)).toEqual(["Área", "Ponto", "Linha"]);
    for (const b of itens) {
      expect(b.classList.contains("mk-dial__item")).toBe(true);
      expect(b.querySelector(".mk-dial__rotulo")).toBeTruthy();
      expect(b.querySelector(".mk-dial__ic svg")).toBeTruthy();
    }
    // a de cima sobe por último, como no .mk-dial
    expect(itens.map((b) => b.style.getPropertyValue("--d"))).toEqual(["76ms", "38ms", "0ms"]);
    expect(container.querySelector(".mk-dial-mapa.is-open")).toBeTruthy();
    expect(container.querySelector(".mk-editor-mapa__fundo.mk-dial-mapa__veu")).toBeTruthy();
  });
});

describe("S3 — o CSS do mapa segue o .mk-dial", () => {
  it("verde, sombra, giro e véu do botão flutuante; nada do verde antigo", () => {
    const geral = css("mapa-geral.css");
    expect(geral).not.toMatch(/#3fbf5f/i);
    expect(geral).toMatch(/\.mk-mapa-novo-ponto \{[^}]*background: #3fd95f;[^}]*box-shadow: 0 6px 16px rgba\(22, 163, 74, 0\.35\)/s);
    expect(geral).toMatch(/\.mk-mapa-novo-ponto\[aria-expanded="true"\] svg \{ transform: rotate\(135deg\); \}/);
    const editor = css("editor-no-mapa.css");
    expect(editor).toMatch(/\.mk-editor-mapa__fundo\.mk-dial-mapa__veu \{[^}]*rgba\(15, 23, 42, 0\.4\)[^}]*blur\(2px\)/s);
    expect(editor).toMatch(/@keyframes mk-dial-mapa-sobe/);
    expect(editor).not.toMatch(/\.mk-editor-mapa__opcao span \{/);
  });
});
