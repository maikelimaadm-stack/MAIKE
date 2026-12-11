/**
 * D-PROD-522 — o proprietário: "os tipos de visualizações … tem que tirar eles de lado … você vai deixar junto com
 * o botão de novo" e "na pesquisa … aparece com o menu junto … parece que ele afasta a tela".
 *
 *  N1. O botão de Novo leva ao lado, numa cápsula, os botões que a lista manda (troca de visualização e ⚡).
 *  N2. Sem ações e sem esses botões, nada aparece; só com os botões, a cápsula aparece sem o "+".
 *  N3. Com a pesquisa à vista, a barra de baixo e o botão de Novo saem (CSS por classe no body), a pesquisa desce
 *      para o pé da tela, e a cápsula some junto com o "+" ao abrir o leque ou ao rolar.
 *  N4. Com o teclado aberto, a página volta para onde estava (não é empurrada para cima).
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
  it("a cápsula fica ao lado do + e os botões funcionam", () => {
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
    // a cápsula vem antes do +, à esquerda dele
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

describe("N3/N4 — a pesquisa sozinha embaixo, sem empurrar a tela", () => {
  const css = ler("src/styles/ds-celular-d521.css");
  it("a barra de baixo e o botão de Novo saem enquanto a pesquisa está à vista", () => {
    expect(css).toMatch(/body\.mk-busca-aberta \.mk-tabbar:not\([^)]*\),\s*body\.mk-busca-aberta \.mk-dial:not\([^)]*\) \{\s*display: none !important;/);
    expect(ler("src/components/cadastro/base1/CadastroListaChrome.jsx")).toMatch(/classList\.add\("mk-busca-aberta"\)/);
    // a pesquisa desce para o pé da tela (não fica mais acima da barra de baixo)
    expect(css).toMatch(/\.mk-busca-baixo:not\([^)]*\) \{\s*position: fixed;\s*right: 12px;\s*bottom: calc\(10px \+ var\(--mk-tabbar-fundo\)\);/);
  });
  it("a cápsula some com o + ao abrir o leque e ao rolar", () => {
    expect(css).toMatch(/\.mk-dial\.is-open \.mk-dial__extras:not\([^)]*\),\s*\.mk-dial\.is-recolhido \.mk-dial__extras/);
  });
  it("na seleção a cápsula fica acima da barra de seleção", () => {
    expect(css).toMatch(/\.mk-dial\.is-acima-da-selecao \.mk-dial__pilha:not\([^)]*\) \{\s*bottom: calc\(132px \+ var\(--mk-tabbar-fundo\)\);/);
    render(<CadastroMobileDial acoes={[]} extras={<button type="button" aria-label="Mais opções" />} acimaDaSelecao />);
    expect(screen.getByTestId("mk-dial").classList.contains("is-acima-da-selecao")).toBe(true);
  });
  it("com o teclado aberto a página volta para onde estava", () => {
    const src = ler("src/hooks/useAlturaDoTeclado.js");
    expect(src).toMatch(/const rolagemAntes = window\.scrollY;/);
    expect(src).toMatch(/window\.scrollTo\(window\.scrollX, rolagemAntes\)/);
  });
});
