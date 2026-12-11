/**
 * D-PROD-522 — o proprietário: "os tipos de visualizações … tem que tirar eles de lado … você vai deixar junto com
 * o botão de novo" e "na pesquisa … aparece com o menu junto … parece que ele afasta a tela".
 *
 * D-PROD-523 — "tinha que ser ações e visualizações … em cima do botão de +".
 *
 *  N1. O botão de Novo leva em cima, numa cápsula em pé, os botões que a lista manda (visualização e ⚡).
 *  N2. Sem ações e sem esses botões, nada aparece; só com os botões, a cápsula aparece sem o "+".
 *  N3. A cápsula sai do caminho ao abrir o leque; na seleção fica acima da barra. D-PROD-530: ao rolar ela fica
 *      fixa (o recolher saiu).
 *  N4. A pesquisa (D-PROD-530: em cima do teclado) não esconde a barra de baixo nem mexe na rolagem da página.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import CadastroMobileDial from "@/components/cadastro/base1/CadastroMobileDial";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

afterEach(cleanup);

const acao = (label) => ({ key: label, label, icon: <span />, onSelect: vi.fn() });

describe("N1/N2 — os botões da lista junto do Novo", () => {
  it("a cápsula fica em cima do + e os botões funcionam", () => {
    const trocar = vi.fn();
    render(
      <CadastroMobileDial
        acoes={[acao("Novo")]}
        extras={<button type="button" className="mk-dial__extra" aria-label="Ver em cartões" onClick={trocar} />}
      />,
    );
    const base = document.querySelector(".mk-dial__base");
    const extras = screen.getByTestId("mk-dial-extras");
    expect(base?.contains(extras)).toBe(true);
    expect(base?.querySelector(".mk-dial__fab")).toBeTruthy();
    // a cápsula vem antes do +, em cima dele (a base é uma coluna)
    expect(base?.firstElementChild).toBe(extras);
    fireEvent.click(within(extras).getByRole("button", { name: "Ver em cartões" }));
    expect(trocar).toHaveBeenCalledTimes(1);
  });

  it("sem ações e sem botões não aparece nada; só com botões, sem o +", () => {
    const { container, rerender } = render(<CadastroMobileDial acoes={[]} />);
    expect(container.innerHTML).toBe("");
    rerender(<CadastroMobileDial acoes={[]} extras={<button type="button" aria-label="Mais opções" />} />);
    expect(screen.getByTestId("mk-dial-extras")).toBeTruthy();
    expect(document.querySelector(".mk-dial__fab")).toBeNull();
  });
});

describe("N3/N4 — a cápsula em pé em cima do + e a pesquisa no topo", () => {
  const css = ler("src/styles/ds-celular-d521.css");
  it("a base é uma coluna e a cápsula fica em pé", () => {
    expect(css).toMatch(/\.mk-dial__base:not\([^)]*\) \{[^}]*flex-direction: column;[^}]*align-items: center;/);
    expect(css).toMatch(/\.mk-dial__extras:not\([^)]*\) \{[^}]*flex-direction: column;/);
  });
  it("a cápsula sai do caminho ao abrir o leque e some junto com o + ao rolar para baixo (D-PROD-549)", () => {
    expect(css).toMatch(/\.mk-dial\.is-open \.mk-dial__extras:not\([^)]*\) \{\s*display: none;/);
    expect(css).toMatch(/\.mk-dial\.is-recolhido \.mk-dial__base:not\([^)]*\) \{[^}]*opacity: 0;/);
    render(<CadastroMobileDial acoes={[acao("Novo")]} extras={<button type="button" aria-label="Mais opções" />} />);
    const corpo = document.createElement("div");
    document.body.appendChild(corpo);
    corpo.scrollTop = 600;
    fireEvent.scroll(corpo);
    expect(screen.getByTestId("mk-dial").classList.contains("is-recolhido")).toBe(true);
    corpo.remove();
  });
  it("na seleção a cápsula fica acima da barra de seleção", () => {
    expect(css).toMatch(/\.mk-dial\.is-acima-da-selecao \.mk-dial__pilha:not\([^)]*\) \{\s*bottom: calc\(132px \+ var\(--mk-tabbar-fundo\)\);/);
    render(<CadastroMobileDial acoes={[]} extras={<button type="button" aria-label="Mais opções" />} acimaDaSelecao />);
    expect(screen.getByTestId("mk-dial").classList.contains("is-acima-da-selecao")).toBe(true);
  });
  it("a pesquisa não esconde a barra de baixo nem mexe na rolagem", () => {
    expect(css).not.toMatch(/mk-busca-aberta/);
    expect(css).not.toMatch(/mk-busca-baixo/);
    const chrome = ler("src/components/cadastro/base1/CadastroListaChrome.jsx");
    expect(chrome).not.toMatch(/mk-busca-aberta/);
    expect(chrome).not.toMatch(/useAlturaDoTeclado/);
    expect(fs.existsSync(path.join(RAIZ, "src/hooks/useAlturaDoTeclado.js"))).toBe(false);
  });
});
