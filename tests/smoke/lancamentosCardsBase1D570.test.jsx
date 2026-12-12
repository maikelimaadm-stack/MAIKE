/**
 * D-PROD-570 — lançamentos do Mapa Geral e do Manejo com os cartões do modelo Base1, e pesquisa/listas das folhas
 * no padrão do iPhone.
 *  C1: no celular o cartão do lançamento tem a borda e o canto do cartão do cadastro, sem sombra, e o título por cima.
 *  C2: toda pesquisa tem a lupa à esquerda e o ✕ de limpar à direita, depois do campo.
 *  C3: a pesquisa da folha "Entrando em" é a pílula do Base1, sem caixa dentro do campo.
 *  C4: listas das folhas com texto de corpo, linha alta e linha fina; setas ↑ ↓ das colunas fora da vista.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, cleanup, fireEvent } from "@testing-library/react";
import CadastroSearchPill from "@/components/cadastro/base1/CadastroSearchPill";
import FiltroPorCampo from "@/components/cadastro/base1/FiltroPorCampo";

const ler = (/** @type {string} */ p) => readFileSync(join(process.cwd(), p), "utf8");
const CSS_LANC = ler("src/styles/lancamento-lote.css");
const CSS_FILTROS = ler("src/styles/mk-filtros.css");
const blocoD570 = (/** @type {string} */ css) => css.slice(css.indexOf("D-PROD-570"));

afterEach(() => cleanup());

describe("C1 — cartões dos lançamentos no estilo do Base1", () => {
  const css = blocoD570(CSS_LANC);
  it("cartão com borda e canto do cadastro, sem sombra", () => {
    expect(css).toMatch(/\.mk-ll\.cadastro-b1 \.mk-mv__card[^{]*\{[^}]*border: 1px solid var\(--ds-borda-cartao\)[^}]*border-radius: var\(--ds-r-card\)[^}]*box-shadow: none/);
  });
  it("título do grupo por cima do cartão, maiúsculo e cinza", () => {
    expect(css).toMatch(/bottom: 100%/);
    expect(css).toMatch(/text-transform: uppercase/);
    expect(css).toMatch(/color: var\(--ds-texto-2\)/);
  });
});

describe("C2 — lupa à esquerda, ✕ à direita", () => {
  it("CadastroSearchPill mantém a lupa e põe o ✕ depois do campo", () => {
    const { container } = render(<CadastroSearchPill value="pasto" onChange={() => {}} onApply={() => {}} />);
    const pilula = container.querySelector(".mg-search-pill");
    const filhos = Array.from(pilula.children);
    const iInput = filhos.findIndex((el) => el.tagName === "INPUT");
    const iLimpar = filhos.findIndex((el) => el.classList.contains("mg-search-pill-clear"));
    expect(filhos[0].classList.contains("mg-search-pill-icon")).toBe(true);
    expect(iLimpar).toBeGreaterThan(iInput);
  });
  it("FiltroPorCampo: lupa continua com texto e o ✕ vem depois", () => {
    const { container } = render(<FiltroPorCampo colunas={[{ id: "a", label: "Nome" }]} filtros={{}} ancora={null} onEscolher={() => {}} onFechar={() => {}} />);
    const campo = container.ownerDocument.querySelector("input[aria-label='Procurar campo']");
    fireEvent.change(campo, { target: { value: "no" } });
    const filhos = Array.from(campo.parentElement.children);
    expect(filhos[0].classList.contains("mk-pill__icon")).toBe(true);
    expect(filhos.findIndex((el) => el.classList.contains("mk-pill__clear"))).toBeGreaterThan(filhos.indexOf(campo));
  });
  it("nenhuma pesquisa troca a lupa pelo ✕ no código", () => {
    for (const f of [
      "src/components/cadastro/base1/B1Select.jsx",
      "src/components/cadastro/base1/MgSelect.jsx",
      "src/components/cadastro/base1/ConfiguracaoColunasB1Dialog.jsx",
      "src/components/cadastro/base1/FiltroPorCampo.jsx",
      "src/components/financeiroGestao/SeletorPaginadoGestao.jsx",
      "src/components/navigation/MobileModulesView.jsx",
    ]) expect(ler(f), f).not.toMatch(/mk-pill__clear[\s\S]{0,200}\) : \(\s*<span className="mk-pill__icon"/);
  });
});

describe("C3/C4 — folhas no padrão do iPhone", () => {
  it("pesquisa 'Entrando em' em pílula sem caixa interna", () => {
    const css = blocoD570(CSS_LANC);
    expect(css).toMatch(/\.mk-mv__busca:not\(#mk-padrao\) \{[^}]*border-radius: 999px/);
    expect(css).toMatch(/\.mk-mv__busca[^{]*input[^{]*\{[^}]*border: 0 !important[^}]*box-shadow: none !important/);
  });
  it("listas das folhas com texto de corpo, linha alta, linha fina e setas fora da vista", () => {
    const css = blocoD570(CSS_FILTROS);
    expect(css).toMatch(/min-height: 48px/);
    expect(css).toMatch(/font-size: var\(--ds-t-campo-mobile\)/);
    expect(css).toMatch(/inset 0 1px 0 var\(--ds-linha\)/);
    expect(css).toMatch(/\.mk-colcfg__ordem[^{]*\{[^}]*clip-path: inset\(50%\)/);
  });
});
