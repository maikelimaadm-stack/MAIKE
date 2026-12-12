/**
 * D-PROD-462 — Design System G3, fase 6: painéis do Mapa Geral sólidos (V2) e o cromo do mapa em tokens.
 *   M1: ds-mapa.css vem depois de ds-vidro.css e antes de ds-legado.css; sem cor literal, sem `inset`, sem gradiente,
 *       sem vidro (backdrop-filter só para desligar); toda regra com os cinco ids.
 *   M2: o lançamento é o painel (não o só leitura nem o amplo): classe no diálogo e no véu.
 *   M3: computador = à direita, abaixo da barra do mapa, 400 px, sólido, borda, raio 16, --ds-s3, sem escurecer;
 *       celular = folha de baixo sólida com alça, até 78% da altura.
 *   M4: os botões do mapa saem de baixo do painel; o editor (janela dos dados) segue o mesmo desenho.
 *   M5: --ds-painel-topo = borda de cima da área do mapa + 10 px e a classe do painel no <html> (sem html:has()),
 *       só enquanto um painel está aberto.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CLASSE_PAINEL_EDITOR, CLASSE_PAINEL_ESCOLHENDO, CLASSE_PAINEL_FOLHA, CLASSE_PAINEL_LADO, VAR_TOPO_PAINEL, aplicarTopoDoPainel, topoDoPainel, usePainelDoMapa } from "@/lib/painelDoMapa";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

const limpo = semComentario(ler("src/styles/ds-mapa.css"));

/** Regras folha (seletor + declarações), ignorando @media/@supports. */
function regras(/** @type {string} */ css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) out.push({ seletor: m[1].replace(/@[^{]*$/, "").trim(), corpo: m[2] });
  return out;
}
const corpo = (/** @type {string} */ seletor) => regras(limpo).find((r) => r.seletor === `${seletor}${CINCO_IDS}`)?.corpo ?? "";

describe("M1: arquivo e higiene", () => {
  it("import entre ds-vidro.css e ds-legado.css", () => {
    const imports = [...ler("src/index.css").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    const i = imports.indexOf("./styles/ds-mapa.css");
    expect(i).toBeGreaterThan(imports.indexOf("./styles/ds-vidro.css"));
    expect(i).toBeLessThan(imports.indexOf("./styles/ds-legado.css"));
  });
  it("sem cor literal, sem inset, sem gradiente, sem vidro", () => {
    expect(limpo).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(limpo).not.toMatch(/box-shadow:[^;]*\binset\b/);
    expect(limpo).not.toMatch(/gradient\(/);
    expect(limpo).not.toMatch(/backdrop-filter:(?!\s*none\b)/);
  });
  it("toda regra leva os cinco ids", () => {
    const todas = regras(limpo);
    expect(todas.length).toBeGreaterThan(20);
    for (const { seletor } of todas) expect(seletor).toContain(CINCO_IDS);
  });
});

describe("M2: o lançamento é o painel", () => {
  const ui = ler("src/components/lotes/LancamentoLoteUi.jsx");
  it("só o lançamento (não só leitura, não amplo, não a folha de consulta)", () => {
    // D-PROD-540: o lançamento em tela cheia (atividades, opt-in `telaCheia`) também não é painel.
    // D-PROD-565: painel só no desktop (popup); no celular/tablet é tela cheia.
    expect(ui).toContain("const painel = popup && !somenteLeitura && !amplo && !folhaConsulta && !telaCheia;");
    expect(ui).toContain('painel && "mk-ll-dlg--painel"');
    expect(ui).toContain('painel && "mk-ll-scrim--painel"');
    expect(ui).toContain("usePainelDoMapa(open && painel, popup ? CLASSE_PAINEL_LADO : CLASSE_PAINEL_FOLHA);");
  });
});

describe("M3: desenho V2", () => {
  it("véu do painel transparente (o mapa não escurece)", () => {
    expect(corpo(":where(.mk-ll-scrim--painel)")).toContain("background: transparent !important");
  });
  it("sólido, borda --ds-borda", () => {
    const c = corpo(":where(.mk-ll-dlg.mk-ll-dlg--painel)");
    expect(c).toContain("background: var(--ds-superficie) !important");
    expect(c).toContain("border: 1px solid var(--ds-borda) !important");
    expect(c).toContain("backdrop-filter: none !important");
  });
  it("computador: à direita, abaixo da barra do mapa, 400 px, raio 16, --ds-s3", () => {
    const c = corpo(":where(.mk-ll-dlg.mk-ll-dlg--painel.is-desktop)");
    expect(c).toContain("inset: var(--ds-painel-topo, var(--ds-painel-margem)) var(--ds-painel-margem) auto auto !important");
    expect(c).toContain("width: min(var(--ds-painel-largura)");
    expect(c).toContain("border-radius: var(--ds-r-card) !important");
    expect(c).toContain("box-shadow: var(--ds-s3) !important");
    expect(limpo).toContain("--ds-painel-largura: 400px;");
    expect(ler("src/styles/ds-tokens.css")).toMatch(/--ds-r-card:16px/);
  });
  it("celular: folha de baixo com alça, até 78% da altura", () => {
    const c = corpo(":where(.mk-ll-dlg.mk-ll-dlg--painel.is-tela)");
    expect(c).toContain("inset: auto 0 0 0 !important");
    expect(c).toContain("max-height: calc(78 * var(--mk-dvh, 1dvh)) !important");
    expect(c).toContain("box-shadow: var(--ds-s-folha) !important");
    expect(regras(limpo).some((r) => r.seletor.includes(".is-tela)") && r.seletor.endsWith("::before") && r.corpo.includes("background: var(--ds-borda-hover)"))).toBe(true);
  });
});

describe("M4: botões do mapa e editor", () => {
  it("computador: localização e coluna de ações andam para a esquerda do painel", () => {
    const r = regras(limpo).find((x) => x.seletor.includes(`html.${CLASSE_PAINEL_LADO} `) && x.seletor.includes(".mk-mapa-dir, .mk-mapa-local"));
    expect(r?.corpo).toContain("right: calc(var(--ds-painel-margem) + var(--ds-painel-largura) + var(--ds-painel-folga)) !important");
  });
  it("celular: com a folha aberta, os botões de baixo saem da frente", () => {
    const r = regras(limpo).find((x) => x.seletor.includes(`html.${CLASSE_PAINEL_FOLHA} `));
    expect(r?.corpo).toContain("visibility: hidden !important");
  });
  it("editor: a janela dos dados usa o topo do painel; no celular é folha com véu", () => {
    expect(limpo).toContain("inset: var(--ds-painel-topo, var(--ds-painel-margem)) var(--ds-painel-margem) var(--ds-painel-margem) auto !important");
    // D-PROD-471: o véu sai enquanto se escolhe no mapa (pastos do cocho, depósito), senão o toque não chega ao mapa
    expect(regras(limpo).some((r) => r.seletor.includes(`html.${CLASSE_PAINEL_EDITOR}:not(.${CLASSE_PAINEL_ESCOLHENDO}) body`) && r.corpo.includes("z-index: 54"))).toBe(true);
    expect(regras(limpo).some((r) => r.seletor.includes(`html.${CLASSE_PAINEL_EDITOR} :is(`) && r.corpo.includes("var(--ds-painel-largura-editor)"))).toBe(true);
    expect(ler("src/components/mapa/EditorNoMapa.jsx")).toContain("usePainelDoMapa(Boolean(janela), CLASSE_PAINEL_EDITOR);");
  });
  it("cromo do mapa em tokens (escuro funciona)", () => {
    expect(corpo(":where(.mk-mapa--v13 .mk-mapa-faixa, .mk-editor-mapa__cab)")).toContain("background: var(--ds-superficie) !important");
    expect(corpo(":where(.mk-mapa--v13 .mk13-btn, .mk-mapa-regua)")).toContain("box-shadow: var(--ds-s-flutuante) !important");
    expect(ler("src/styles/ds-tokens.css")).toMatch(/\[data-tema="escuro"\][\s\S]*--ds-s-flutuante:/);
  });
});

describe("M5: --ds-painel-topo", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    document.documentElement.style.removeProperty(VAR_TOPO_PAINEL);
    document.documentElement.className = "";
  });
  const comArea = (/** @type {number} */ top) => {
    const area = document.createElement("div");
    area.className = "mk-mapa-area";
    area.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: top, toJSON() {} });
    document.body.appendChild(area);
  };
  it("sem o Mapa Geral: nada", () => {
    expect(topoDoPainel()).toBeNull();
    aplicarTopoDoPainel();
    expect(document.documentElement.style.getPropertyValue(VAR_TOPO_PAINEL)).toBe("");
  });
  it("com a área do mapa: topo + 10 px", () => {
    comArea(169);
    expect(topoDoPainel()).toBe(179);
  });
  it("o hook põe a classe e o topo ao abrir; tira ao fechar o último", () => {
    comArea(169);
    /** @param {{ ativo: boolean, classe: string }} props */
    function Painel({ ativo, classe }) {
      usePainelDoMapa(ativo, classe);
      return null;
    }
    const raiz = document.documentElement;
    const a = render(React.createElement(Painel, { ativo: true, classe: CLASSE_PAINEL_LADO }));
    const b = render(React.createElement(Painel, { ativo: true, classe: CLASSE_PAINEL_LADO }));
    expect(raiz.classList.contains(CLASSE_PAINEL_LADO)).toBe(true);
    expect(raiz.style.getPropertyValue(VAR_TOPO_PAINEL)).toBe("179px");
    a.rerender(React.createElement(Painel, { ativo: false, classe: CLASSE_PAINEL_LADO }));
    expect(raiz.classList.contains(CLASSE_PAINEL_LADO)).toBe(true);
    b.unmount();
    expect(raiz.classList.contains(CLASSE_PAINEL_LADO)).toBe(false);
    expect(raiz.style.getPropertyValue(VAR_TOPO_PAINEL)).toBe("");
    a.unmount();
  });
});
