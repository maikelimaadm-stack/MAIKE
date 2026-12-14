/**
 * D-PROD-503 — Base1 no jeito do iPhone, peça 3: barra do modo de seleção, folhas e pílulas de filtro, lista de
 * condições, caixa de marcar (redonda até a D-PROD-564, que deixou um formato só) e "⋯" no cabeçalho da tabela. Vale no app, no site do celular e no Android: só
 * a largura decide (R14).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const CSS = ler("src/styles/base1-iphone-d503.css");
const regra = (/** @type {string} */ seletor) => {
  const i = CSS.indexOf(seletor);
  expect(i, seletor).toBeGreaterThan(-1);
  return CSS.slice(i, CSS.indexOf("}", i));
};

describe("S1 — o CSS da peça entra depois dos ajustes do Base1", () => {
  it("index.css importa o arquivo logo depois de base1-design-ajustes.css", () => {
    const idx = ler("src/index.css");
    const a = idx.indexOf('"./styles/base1-design-ajustes.css"');
    const b = idx.indexOf('"./styles/base1-iphone-d503.css"');
    expect(a).toBeGreaterThan(-1);
    expect(b).toBeGreaterThan(a);
  });
});

describe("S2 — barra do modo de seleção", () => {
  it("fica presa embaixo, acima da barra de abas", () => {
    const r = regra(".mk-selbar {");
    expect(r).toMatch(/position: fixed/);
    expect(r).toMatch(/bottom: calc\(66px \+ var\(--mk-tabbar-fundo\)\)/);
  });
  it("Excluir em vermelho", () => {
    expect(regra(".mk-selbar__btn--red {")).toMatch(/color: var\(--ds-erro\)/);
  });
});

describe("S3 — folhas de filtro no modelo da folha de menu", () => {
  it("as opções num cartão agrupado", () => {
    const r = regra(".mk-sheet .b1-fr-lista:not(");
    expect(r).toMatch(/border-radius: var\(--ds-r-card\)/);
    expect(r).toMatch(/background: var\(--ds-superficie\)/);
  });
  it("a lista longa continua rolando dentro do cartão", () => {
    const r = regra(".mk-sheet .b1-fr-lista:not(");
    expect(r).toMatch(/overflow-y: auto/);
    expect(r).not.toMatch(/overflow: hidden/);
  });
  it("linhas de 48px com texto de 16px", () => {
    expect(regra(".mk-sheet .b1-fr-lista .mk-sel-op.b1-fr-op:not(")).toMatch(/min-height: 48px/);
    expect(regra(".mk-sheet .b1-fr-lista .b1-fr-op__txt:not(")).toMatch(/font-size: var\(--ds-t-campo-mobile\)/);
  });
  it("a marca vai para a direita, no quadrado arredondado de todas as caixas (D-PROD-564)", () => {
    const r = regra(".mk-sheet .b1-fr-lista .b1-fr-op .b1-fr-box:not(");
    expect(r).toMatch(/order: 3/);
    expect(r).toMatch(/border-radius: 6px/);
    expect(r).not.toMatch(/50%/);
  });
  it("pesquisa cinza sem borda", () => {
    const r = regra(".mk-sheet .b1-fr-campos > .b1-pq:not(");
    expect(r).toMatch(/border: 0 !important/);
    expect(r).toMatch(/background: var\(--ds-busca-fundo\)/);
  });
  it("lista de condições no modelo do menu do aparelho", () => {
    const r = regra(".mk-sheet .b1-fr-regra__lista:not(");
    expect(r).toMatch(/border-radius: 14px/);
    expect(regra(".mk-sheet .b1-fr-regra__lista .mk-sel-op.b1-fr-regra__opt:not(")).toMatch(/min-height: 44px/);
  });
});

describe("S4 — pílulas da faixa", () => {
  it("cápsula cinza sem borda nem sombra, 34px e texto de 15px", () => {
    const r = regra(".cadastro-b1 .b1-fr__faixa--cel :is(.b1-fr-add, .b1-fr-chip):not(");
    expect(r).toMatch(/height: 34px/);
    expect(r).toMatch(/border: 0 !important/);
    expect(r).toMatch(/box-shadow: none !important/);
    expect(regra(".cadastro-b1 .b1-fr__faixa--cel :is(.b1-fr-add > span")).toMatch(/font-size: 15px/);
  });
  it("ligada: verde cheio com o texto escuro", () => {
    expect(CSS).toMatch(/\.b1-fr-chip\.is-on[^{]*\{[^}]*background: var\(--ds-acento\)/);
    expect(CSS).toMatch(/\.b1-fr-chip\.is-on[^{]*:is\(\.b1-fr-chip__btn[^{]*\{[^}]*color: var\(--ds-acento-sobre\)/);
  });
});

describe("S5 — tabela", () => {
  it("D-PROD-564: a caixa de marcar da tabela é a mesma no celular e no computador (a redonda saiu)", () => {
    expect(CSS).not.toMatch(/\.mg-check[^{]*\{[^}]*border-radius: 50%/);
  });
  it("o menu da coluna usa o ⋯ deitado", () => {
    const grid = ler("src/components/cadastro/base1/Base1Grid.jsx");
    expect(grid).not.toMatch(/MoreVertical/);
    expect(grid).toMatch(/<MoreHorizontal /);
  });
});

describe("S6 — um 'Limpar' só no celular", () => {
  it("o link 'Limpar filtros' embaixo da faixa só aparece fora do celular", () => {
    expect(ler("src/components/cadastro/base1/FiltrosRapidos.jsx")).toMatch(/temFiltro && !celular \? \(\s*<button type="button" className="b1-fr__limpar"/);
  });
});

describe("S7 — todo campo de pesquisa do celular é a busca do iPhone", () => {
  it("cápsula cinza translúcida, sem borda e sem sombra, também no foco", () => {
    const i = CSS.indexOf("Todos os campos de pesquisa no celular");
    expect(i).toBeGreaterThan(-1);
    const bloco = CSS.slice(i);
    expect(bloco).toMatch(/@media \(max-width: 767px\)/);
    for (const c of [".mg-search-pill", ".b1-pq", ".mk-pill", ".mgs__busca", ".fpc__busca", ".cfgb", ".ds-busca", ".b1-panel-sidebar__busca"]) {
      expect(bloco).toContain(c);
    }
    expect(bloco).toMatch(/:focus-within \{[^}]*background: var\(--ds-busca-fundo\) !important;[^}]*border: 0 !important;[^}]*box-shadow: none !important;/);
  });
});
