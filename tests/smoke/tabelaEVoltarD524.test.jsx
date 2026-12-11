/**
 * D-PROD-524 — tabela do celular presa no eixo do arrasto, voltar arrastando sem competir com o do sistema.
 *   T1 (D-PROD-527): sem a trava de eixo em JS, coluna fixa limitada no celular, sem o puxador no toque e folga embaixo.
 *   T2: o gesto de voltar não começa num toque dentro de algo rolado para o lado (a tabela larga).
 *   T3: no iPhone o "voltar do histórico" do WKWebView fica desligado (o voltar do app é o gesto da página).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { roladoParaOLado } from "@/hooks/useDeslizarParaVoltar";

const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(process.cwd(), f), "utf8");

describe("T1: tabela do celular sem brigar com a rolagem do aparelho (D-PROD-527)", () => {
  it("sem a trava que reescrevia a rolagem a cada quadro (tremia e parava o embalo)", () => {
    expect(fs.existsSync(path.join(process.cwd(), "src/hooks/useTravaDeEixo.js"))).toBe(false);
    const grade = ler("src/components/cadastro/base1/Base1Grid.jsx");
    expect(grade).not.toContain("useTravaDeEixo");
    expect(ler("src/styles/cadastro-base1.css")).toMatch(/\.mg-grid-wrap[^{]*\{[^}]*overscroll-behavior:\s*contain/);
  });
  it("no celular, no máximo uma coluna fixa além da seleção", () => {
    expect(ler("src/components/cadastro/base1/Base1Grid.jsx")).toContain("celular ? 1 : columns.length");
  });
  it("no toque, o puxador de largura sai (não prende o arrasto do cabeçalho)", () => {
    expect(ler("src/styles/cadastro-base1.css")).toMatch(/@media \(pointer: coarse\) \{\s*\.cadastro-b1 \.mg-grid-resize-handle \{\s*display: none;/);
  });
  it("folga embaixo da tabela com a barra de ferramentas atual, na altura do + com a cápsula", () => {
    const css = ler("src/styles/base1-design-ajustes.css");
    expect(css).toContain(":has(> :is(.mk-v2-linha, .mk-ferr)) > .mg-shell__body .mg-grid-wrap::after");
    // D-PROD-559: a folga é a variável --mk-folga-grade (0 sem a barra de seleção, 64px com ela)
    expect(css).toMatch(/\.mk-ferr\)\) > \.mg-shell__body \.mg-grid-wrap::after \{[^}]*height: var\(--mk-folga-grade\)/);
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
