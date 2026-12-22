/**
 * D-PROD-462 — Design System G3, fases 1 e 2: campos, seleção e busca; botões no desenho de antes do DS.
 *   B1: ds-campos.css vem depois dos CSS antigos e antes de ds-legado.css; ds-botoes.css não existe mais (a família
 *       de botões do celular, D-PROD-496, mora em ds-botoes-celular.css e só vale até 767px).
 *   B2: sem cor literal, sem `inset` e sem gradiente em ds-campos.css; tudo em var(--ds-*).
 *   B3: as regras levam os cinco ids (`:not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)`) que vencem os CSS antigos.
 *   B4: botões voltaram ao desenho de antes do DS (pedido do proprietário); o texto no verde é escuro
 *       (--ds-acento-sobre, escolha do proprietário: o branco no verde dá 1,77:1).
 *   B5: <Button> sem o marcador antigo `ds-btn--` (o papel do celular é `ds-botao--*`, D-PROD-496);
 *       <Input>/<Textarea>/<SelectTrigger> levam .ds-campo.
 *   B6: seletor de empresa no topo, logo acima do menu lateral; Buscar telas = busca única (.ds-busca).
 *   B7: os tokens F1 do campo apontam para --ds-*; os dos botões (--b1-btn-*) ficam os de antes do DS.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { semTraducao } from "./helpers/semTraducao";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => semTraducao(fs.readFileSync(path.join(RAIZ, f), "utf8"));
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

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
  it("ds-campos depois dos CSS antigos e antes de ds-legado; ds-botoes saiu", () => {
    const imports = [...ler("src/index.css").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    const i = (/** @type {string} */ f) => imports.indexOf(`./styles/${f}`);
    expect(i("ds-campos.css")).toBeGreaterThan(i("base1-tipografia.css"));
    expect(i("ds-botoes.css")).toBe(-1);
    expect(fs.existsSync(path.join(RAIZ, "src/styles/ds-botoes.css"))).toBe(false);
    expect(imports.at(-1)).toBe("./styles/ds-legado.css");
  });
});

describe("B2/B3: arquivos do Design System limpos", () => {
  for (const [nome, css] of [["ds-campos.css", campos]]) {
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

describe("B4: botões no desenho de antes do DS, com texto escuro no verde", () => {
  const tokens = ler("src/styles/ds-tokens.css");
  it("o texto sobre o verde é escuro no claro e no escuro", () => {
    const claro = tokens.slice(0, tokens.indexOf('[data-tema="escuro"]{'));
    expect(claro).toMatch(/--ds-acento-sobre:#0B2412;/);
    expect(tokens).toMatch(/\[data-tema="escuro"\][^}]*--ds-acento-sobre:#0B2412;/);
  });
  it("os botões verdes antigos usam o texto sobre o verde", () => {
    expect(ler("src/styles/base1-design-tokens.css")).toMatch(/--mk-action-positive-fg: var\(--ds-acento-sobre\);/);
    expect(ler("src/styles/ds-legado.css")).toMatch(/--mk-action-positive-fg: var\(--ds-acento-sobre\);/);
    expect(bloco(ler("src/styles/base1-design-ajustes.css"), [".mk-dial__fab"])).toContain("color: var(--ds-acento-sobre)");
    expect(bloco(ler("src/styles/mk-detalhes-pasto.css"), [".mk-dp .mk-dp-botao--verde"])).toContain("color: var(--ds-acento-sobre)");
  });
  it("nenhum CSS antigo põe texto branco literal sobre o verde", () => {
    const pastas = fs.readdirSync(path.join(RAIZ, "src/styles")).filter((f) => f.endsWith(".css") && !f.startsWith("ds-"));
    const ruins = [];
    for (const f of pastas) {
      const css = semComentario(ler(`src/styles/${f}`));
      for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const verde = /background(-color)?:\s*var\(--(ds-acento|mk-action-positive-bg|mg-accent)\b/.test(m[2]);
        const branco = /(^|[;\s])color:\s*(#fff\b|#ffffff\b|white\b)/i.test(m[2]);
        if (verde && branco) ruins.push(`${f}: ${m[1].trim().slice(0, 80)}`);
      }
    }
    expect(ruins).toEqual([]);
  });
});

describe("B5: componentes de UI", () => {
  it("Button sem o marcador antigo do DS (no computador o desenho é o de antes)", () => {
    const { getByText } = render(React.createElement(Button, { variant: "destructive" }, "Excluir"));
    expect(getByText("Excluir").className).not.toMatch(/\bds-btn--/);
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
  // Um seletor só, no topo do computador e do tablet, como menu suspenso com o ✓ na empresa atual (o mesmo da folha da
  // conta e do menu da conta).
  it("seletor de empresa no topo, como menu suspenso com ✓", () => {
    expect(layout).not.toMatch(/<SelectTrigger/);
    expect(layout).toMatch(/<SeletorDeEmpresa\s+empresas=\{empresas\}/);
    const seletor = ler("src/components/navigation/SeletorDeEmpresa.jsx");
    expect(seletor).toMatch(/className="mk-topo__empresa"/);
    expect(seletor).toMatch(/<ItemMarcado[\s\S]{0,120}checked=\{empresa\.id === empresaSelecionada\}/);
  });
  it("Buscar telas usa a busca única", () => {
    expect(layout).toMatch(/placeholder="Digite para buscar paginas\.\.\."[\s\S]{0,80}className="[^"]*\bds-busca\b/);
  });
});

describe("B7: tokens F1", () => {
  const legado = semComentario(ler("src/styles/ds-legado.css"));
  const raiz = legado.match(/:root\s*\{([^}]*)\}/)?.[1] ?? "";
  it("campo: rótulo cinza no foco e anel do DS", () => {
    expect(raiz).toContain("--b1-rotulo-cor-foco: var(--ds-texto-2);");
    expect(raiz).toContain("--b1-campo-foco-anel: 0 0 0 3px var(--ds-acento-anel), var(--ds-s-campo);");
  });
  it("botões: o DS não troca os --b1-btn-*; o Salvar é a ação principal escura, sem brilho (D-PROD-551)", () => {
    expect(legado).not.toMatch(/--b1-btn-/);
    const tokens = ler("src/styles/base1-design-tokens.css");
    expect(tokens).toMatch(/--b1-btn-salvar-bg: var\(--ds-primario\);/);
    expect(tokens).toMatch(/--b1-btn-salvar-grad: none;/);
    expect(tokens).toMatch(/--b1-btn-salvar-cor: var\(--ds-primario-sobre\);/);
  });
});
