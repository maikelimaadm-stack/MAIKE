/**
 * D-PROD-462 — Design System G3, fases 1 e 2: botões unificados, campos, seleção e busca.
 *   B1: ds-botoes.css e ds-campos.css existem, vêm depois dos CSS antigos e antes de ds-legado.css.
 *   B2: sem cor literal, sem `inset` e sem gradiente nesses arquivos; tudo em var(--ds-*).
 *   B3: as regras levam os cinco ids (`:not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)`) que vencem os CSS antigos.
 *   B4: primário = --ds-acento + --ds-acento-sobre + peso 700; secundário = superfície + --ds-borda-forte;
 *       destrutivo = texto --ds-erro; tudo cápsula com sombra --ds-s1.
 *   B5: <Button> marca a variante (ds-btn--*); <Input>/<Textarea>/<SelectTrigger> levam .ds-campo.
 *   B6: seletor de empresa = seletor compacto; Buscar telas = busca única (.ds-busca).
 *   B7: os tokens F1 antigos apontam para --ds-* (sem gradiente nem brilho no Salvar).
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

const botoes = ler("src/styles/ds-botoes.css");
const campos = ler("src/styles/ds-campos.css");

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

describe("B1: ordem dos imports", () => {
  it("ds-botoes e ds-campos depois dos CSS antigos e antes de ds-legado", () => {
    const imports = [...ler("src/index.css").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    const i = (/** @type {string} */ f) => imports.indexOf(`./styles/${f}`);
    expect(i("ds-botoes.css")).toBeGreaterThan(i("base1-tipografia.css"));
    expect(i("ds-campos.css")).toBeGreaterThan(i("ds-botoes.css"));
    expect(imports.at(-1)).toBe("./styles/ds-legado.css");
  });
});

describe("B2/B3: arquivos do Design System limpos", () => {
  for (const [nome, css] of [["ds-botoes.css", botoes], ["ds-campos.css", campos]]) {
    const limpo = semComentario(css);
    it(`${nome}: sem cor literal`, () => {
      expect(limpo).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![-\w])|rgba?\(|hsla?\(/);
    });
    it(`${nome}: sem inset e sem gradiente`, () => {
      expect(limpo).not.toMatch(/box-shadow:[^;]*\binset\b/);
      expect(limpo).not.toMatch(/gradient\(/);
    });
    it(`${nome}: regras com cinco ids`, () => {
      const seletores = [...limpo.matchAll(/([^{}@]+)\{/g)].map((m) => m[1].trim()).filter((s) => !/^media\b/.test(s) && !/^\.ds-campo/.test(s));
      expect(seletores.length).toBeGreaterThan(5);
      for (const s of seletores) expect(s).toContain(CINCO_IDS);
    });
  }
});

describe("B4: desenho dos botões", () => {
  it("primário: acento, texto sobre o acento, peso 700, cápsula, s1", () => {
    const b = bloco(botoes, [".tb-btn.tb-btn-green", ".mk-mhdr__round--salvar", CINCO_IDS]);
    expect(b).toContain("background: var(--ds-acento) !important");
    expect(b).toContain("color: var(--ds-acento-sobre) !important");
    expect(b).toContain("font-weight: var(--ds-peso-salvar) !important");
    expect(b).toContain("border-radius: var(--ds-r-pill) !important");
    expect(b).toContain("box-shadow: var(--ds-s1) !important");
    expect(b).toContain("background-image: none !important");
  });
  it("secundário: superfície e borda forte", () => {
    const b = bloco(botoes, [".mk-ui-button.ds-btn--secundario", ".mk-sheet__close"]);
    expect(b).toContain("background: var(--ds-superficie) !important");
    expect(b).toContain("border: 1px solid var(--ds-borda-forte) !important");
    expect(b).toContain("box-shadow: var(--ds-s1) !important");
  });
  it("destrutivo: texto --ds-erro sobre a superfície", () => {
    const b = bloco(botoes, [".tb-btn.tb-btn-red", ".mk-ui-button.ds-btn--destrutivo"]);
    expect(b).toContain("color: var(--ds-erro) !important");
    expect(b).toContain("background: var(--ds-superficie) !important");
  });
  it("selecionado é neutro (superfície 3), nunca verde", () => {
    const b = bloco(botoes, [".is-filter-on", "[aria-pressed=\"true\"]"]);
    expect(b).toContain("var(--ds-superficie-3)");
    expect(b).not.toContain("acento");
  });
});

describe("B5: componentes de UI marcados", () => {
  it("Button marca a variante", () => {
    const { getByText } = render(
      React.createElement("div", null,
        React.createElement(Button, null, "Padrão"),
        React.createElement(Button, { variant: "destructive" }, "Excluir"),
        React.createElement(Button, { variant: "outline" }, "Contorno"),
        React.createElement(Button, { variant: "ghost" }, "Fantasma"),
      ),
    );
    expect(getByText("Padrão").className).toContain("ds-btn--secundario");
    expect(getByText("Excluir").className).toContain("ds-btn--destrutivo");
    expect(getByText("Contorno").className).toContain("ds-btn--secundario");
    expect(getByText("Fantasma").className).toContain("ds-btn--fantasma");
  });
  it("Input e Textarea levam .ds-campo, sem a caixa antiga", () => {
    const { getByLabelText } = render(
      React.createElement("div", null,
        React.createElement(Input, { "aria-label": "campo" }),
        React.createElement(Textarea, { "aria-label": "texto" }),
      ),
    );
    for (const el of [getByLabelText("campo"), getByLabelText("texto")]) {
      expect(el.className).toContain("ds-campo");
      expect(el.className).not.toMatch(/\brounded-md\b|\bborder-input\b|\bshadow-sm\b/);
    }
  });
  it("SelectTrigger leva .ds-campo", () => {
    expect(ler("src/components/ui/select.jsx")).toMatch(/SelectPrimitive\.Trigger[\s\S]*?"ds-campo /);
  });
});

describe("B6: cabeçalho", () => {
  const layout = ler("src/Layout.jsx");
  it("seletor de empresa é o seletor compacto", () => {
    expect(layout).toMatch(/<SelectTrigger className="[^"]*\bds-seletor-compacto\b/);
  });
  it("Buscar telas usa a busca única", () => {
    expect(layout).toMatch(/placeholder="Digite para buscar paginas\.\.\."[\s\S]{0,80}className="[^"]*\bds-busca\b/);
  });
});

describe("B7: tokens F1 apontam para --ds-*", () => {
  const legado = semComentario(ler("src/styles/ds-legado.css"));
  const raiz = legado.match(/:root\s*\{([^}]*)\}/)?.[1] ?? "";
  it("Salvar sem gradiente nem brilho; rótulo cinza no foco", () => {
    expect(raiz).toContain("--b1-btn-salvar-grad: none;");
    expect(raiz).toContain("--b1-btn-salvar-sombra: var(--ds-s1);");
    expect(raiz).toContain("--b1-rotulo-cor-foco: var(--ds-texto-2);");
    expect(raiz).toContain("--b1-campo-foco-anel: 0 0 0 3px var(--ds-acento-anel), var(--ds-s-campo);");
  });
});
