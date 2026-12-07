/**
 * D-PROD-454 — Design System G3, fase 3: chips, segmentado, filtros, status, avatares e toggles.
 *   S1: ds-selecao.css existe, vem depois de ds-campos.css e antes de ds-legado.css.
 *   S2: sem cor literal, sem `inset` e sem gradiente; toda regra com os cinco ids.
 *   S3: nada de fundo verde em chip ligado nem em opção escolhida do segmentado (inclui "Tabela").
 *   S4: <Badge> vira ponto + texto (.ds-selo + tom); avatar do card neutro; <Checkbox> marcado com .ds-check.
 *   S5: interruptor e caixa de seleção nos tokens (--ds-trilho, --ds-acento, --ds-acento-sobre).
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Badge, tomDoSelo } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

const selecao = ler("src/styles/ds-selecao.css");

/** Bloco de declarações da primeira regra cujo seletor contém todos os trechos pedidos. */
function bloco(/** @type {string} */ css, /** @type {string[]} */ trechos) {
  const limpo = semComentario(css);
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(limpo))) {
    if (trechos.every((t) => m[1].includes(t))) return m[2];
  }
  return "";
}

/** Arquivos do Design System cobertos aqui. */
const ARQUIVOS = [["ds-selecao.css", selecao]];

describe("S1: ordem dos imports", () => {
  it("ds-selecao depois de ds-campos e antes de ds-legado", () => {
    const imports = [...ler("src/index.css").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    const i = (/** @type {string} */ f) => imports.indexOf(`./styles/${f}`);
    expect(i("ds-selecao.css")).toBeGreaterThan(i("ds-campos.css"));
    expect(imports.at(-1)).toBe("./styles/ds-legado.css");
  });
});

describe("S2: arquivos limpos", () => {
  for (const [nome, css] of ARQUIVOS) {
    const limpo = semComentario(css);
    it(`${nome}: sem cor literal`, () => {
      expect(limpo).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![-\w])|rgba?\(|hsla?\(/);
    });
    it(`${nome}: sem inset e sem gradiente`, () => {
      expect(limpo).not.toMatch(/box-shadow:[^;]*\binset\b/);
      expect(limpo).not.toMatch(/gradient\(/);
    });
    it(`${nome}: regras com cinco ids`, () => {
      const seletores = [...limpo.matchAll(/([^{}@]+)\{/g)].map((m) => m[1].trim()).filter((s) => !/^media\b/.test(s));
      expect(seletores.length).toBeGreaterThan(5);
      for (const s of seletores) expect(s).toContain(CINCO_IDS);
    });
  }
});

describe("S3: sem fundo verde em escolhido", () => {
  it("chip ligado: borda e texto --ds-texto, fundo superfície", () => {
    const b = bloco(selecao, [".b1-fr-chip.is-on", ".b1-fr-movel__chip.is-on"]);
    expect(b).toContain("border-color: var(--ds-texto) !important");
    expect(b).toContain("background: var(--ds-superficie) !important");
    expect(b).not.toContain("acento");
  });
  it("segmentado escolhido: superfície + borda + s1, sem acento", () => {
    const b = bloco(selecao, ['.view-seg > button:is([aria-pressed="true"], .is-active)', ".mk-mapa-barra__seg[aria-pressed=\"true\"]", ".mk-ll__seg-op.is-on"]);
    expect(b).toContain("background: var(--ds-superficie) !important");
    expect(b).toContain("box-shadow: var(--ds-s1) !important");
    expect(b).not.toContain("acento");
  });
  it("+ Filtro tracejado", () => {
    expect(bloco(selecao, [":where(.b1-fr-add):not"])).toContain("border: 1px dashed var(--ds-borda-forte) !important");
  });
});

describe("S4: componentes", () => {
  it("Badge vira selo ponto + texto, com o tom vindo da cor pedida", () => {
    const { getByText } = render(
      React.createElement("div", null,
        React.createElement(Badge, { variant: "outline", className: "bg-emerald-100 text-emerald-800" }, "Restrito"),
        React.createElement(Badge, { variant: "outline", className: "bg-orange-100" }, "Acesso total"),
        React.createElement(Badge, { variant: "outline" }, "3"),
        React.createElement(Badge, { tom: "erro" }, "Bloqueada"),
      ),
    );
    expect(getByText("Restrito").className).toMatch(/\bds-selo\b.*\bds-selo--ok\b/);
    expect(getByText("Acesso total").className).toContain("ds-selo--aviso");
    expect(getByText("3").className).toContain("ds-selo--neutro");
    expect(getByText("Bloqueada").className).toContain("ds-selo--erro");
    expect(tomDoSelo("destructive", "")).toBe("erro");
    expect(tomDoSelo(undefined, "bg-violet-100")).toBe("info");
  });
  it("selo: fundo superfície, borda fina e ponto colorido", () => {
    const b = bloco(selecao, [".ds-selo)", CINCO_IDS]);
    expect(b).toContain("background: var(--ds-superficie) !important");
    expect(b).toContain("border: 1px solid var(--ds-borda) !important");
    expect(bloco(selecao, [".ds-selo--ok)"])).toContain("background: var(--ds-acento)");
  });
  it("status de Contas de acesso usa o selo", () => {
    const t = ler("src/components/usuarios/TabelaContasAcesso.jsx");
    expect(t).toMatch(/ds-selo ds-selo--ok[^>]*>Ativa</);
    expect(t).toMatch(/ds-selo ds-selo--neutro[^>]*>Inativa</);
  });
  it("avatar do card neutro", () => {
    expect(ler("src/components/cadastro/base1/Base1Cards.jsx")).toContain('className="b1-card__avatar ');
    const b = bloco(selecao, [".b1-card__avatar)"]);
    expect(b).toContain("background: var(--ds-superficie-3) !important");
  });
  it("Checkbox leva .ds-check", () => {
    const { getByLabelText } = render(React.createElement(Checkbox, { "aria-label": "marcar" }));
    expect(getByLabelText("marcar").className).toContain("ds-check");
  });
});

describe("S5: interruptor e caixa de seleção", () => {
  it("interruptor: trilho, acento e bolinha nos tokens", () => {
    expect(bloco(selecao, [".mk-ios-switch, .b1-switch)"])).toContain("--mk-toggle-track: var(--ds-trilho);");
    expect(bloco(selecao, [".mk-ios-switch.is-on"])).toContain("--mk-toggle-track: var(--ds-acento);");
    const tokens = ler("src/styles/ds-tokens.css");
    expect(tokens).toMatch(/:root\{[\s\S]*--ds-trilho:/);
    expect(tokens).toMatch(/\[data-tema="escuro"\]\{[\s\S]*--ds-trilho:/);
  });
  it("caixa marcada: acento com visto --ds-acento-sobre", () => {
    const b = bloco(selecao, [".mg-check.is-checked", ".ds-check[data-state=\"checked\"]"]);
    expect(b).toContain("background: var(--ds-acento) !important");
    expect(b).toContain("color: var(--ds-acento-sobre) !important");
  });
});
