/**
 * Limpeza técnica do CSS mobile (sem mudança visual em retrato nem sem área segura):
 *  Z1. .mk-selbar (barra do modo de seleção) fica acima da barra de abas (z-45) e abaixo das camadas 49/50.
 *  Z2. Área segura horizontal (esquerda/direita) como variáveis; com inset 0 as medidas são as mesmas de antes.
 *  Z3. Alturas `100vh` órfãs ganham a versão `var(--mk-dvh, 1dvh)` logo depois, mantendo o `100vh` como fallback.
 *  Z4. index.html continua com o meta viewport original (fora desta mudança).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentarios = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const bloco = (/** @type {string} */ css, /** @type {string} */ seletorInicio) => {
  const m = semComentarios(css).match(new RegExp(`^${seletorInicio}\\s*\\{([^}]*)\\}`, "m"));
  return m?.[1] ?? "";
};

const SHELL = ler("src/styles/maike-mobile-shell.css");
const D503 = ler("src/styles/base1-iphone-d503.css");

describe("Z1 — z-index da barra do modo de seleção", () => {
  it("a barra de abas (z-[45]) é a mesma camada que a barra de seleção tinha; a seleção sobe para 46", () => {
    expect(ler("src/Layout.jsx")).toContain("z-[45] mk-tabbar");
    const z = Number(bloco(D503, "\\.mk-selbar").match(/z-index:\s*(\d+);/)?.[1]);
    expect(z).toBe(46);
    expect(z).not.toBe(45);
    expect(z).toBeGreaterThan(45);
    expect(z).toBeLessThan(49);
  });
});

describe("Z2 — área segura horizontal", () => {
  it(":root define --mk-safe-left e --mk-safe-right a partir do env(), com 0px de fallback", () => {
    const raiz = semComentarios(SHELL).match(/:root\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(raiz).toContain("--mk-safe-left: env(safe-area-inset-left, 0px)");
    expect(raiz).toContain("--mk-safe-right: env(safe-area-inset-right, 0px)");
  });

  it(".mk-mhdr: padding horizontal mínimo de 6px, somado à área segura", () => {
    const corpo = bloco(SHELL, "\\.mk-mhdr");
    expect(corpo).toContain("padding: 4px 6px;");
    expect(corpo).toContain("padding-left: max(6px, var(--mk-safe-left, 0px))");
    expect(corpo).toContain("padding-right: max(6px, var(--mk-safe-right, 0px))");
  });

  it(".mk-tabbar: a linha do padding fica igual e o horizontal usa max(8px, área segura) sem env() no bloco", () => {
    const corpo = bloco(SHELL, "\\.mk-tabbar");
    expect(corpo).toContain("padding: 6px 8px var(--mk-tabbar-fundo)");
    expect(corpo).toContain("padding-left: max(8px, var(--mk-safe-left, 0px))");
    expect(corpo).toContain("padding-right: max(8px, var(--mk-safe-right, 0px))");
    expect(corpo).not.toContain("env(");
  });

  it(".mk-selbar: esquerda e direita de 10px, respeitando a área segura", () => {
    const corpo = bloco(D503, "\\.mk-selbar");
    expect(corpo).toContain("left: max(10px, var(--mk-safe-left, 0px))");
    expect(corpo).toContain("right: max(10px, var(--mk-safe-right, 0px))");
  });

  it("overrides do cabeçalho do Base1 não apagam a área segura", () => {
    const base1 = ler("src/styles/base1-design.css");
    expect(base1).toContain(
      "body.b1-tela .mk-mhdr:not(#mk-padrao){padding-left:max(14px, var(--mk-safe-left, 0px));padding-right:max(14px, var(--mk-safe-right, 0px))}",
    );
    expect(base1).toContain(
      "body.b1-tela .mk-mhdr:not(#mk-a):not(#mk-b){padding-left:max(8px, var(--mk-safe-left, 0px));padding-right:max(8px, var(--mk-safe-right, 0px))}",
    );
    expect(ler("src/styles/base1-modelo-linhas.css")).toContain(
      "padding-left: max(var(--b1l-borda), var(--mk-safe-left, 0px)) !important; padding-right: max(var(--b1l-borda), var(--mk-safe-right, 0px)) !important;",
    );
  });

  it("barra de baixo flutuante do celular (d521): laterais de 12px, respeitando a área segura", () => {
    const d521 = ler("src/styles/ds-celular-d521.css");
    expect(d521).toContain("right: max(12px, var(--mk-safe-right, 0px)) !important;");
    expect(d521).toContain("left: max(12px, var(--mk-safe-left, 0px)) !important;");
  });
});

describe("Z3 — 100vh órfãs com a versão dvh logo depois", () => {
  const pares = [
    ["src/index.css", "min-height: 100vh;\\s*min-height: calc\\(100 \\* var\\(--mk-dvh, 1dvh\\)\\);"],
    ["src/styles/mk-detalhes-lote.css", "height: calc\\(100vh - 64px\\);\\s*height: calc\\(100 \\* var\\(--mk-dvh, 1dvh\\) - 64px\\);"],
    ["src/styles/mk-detalhes-lote.css", "max-height: calc\\(100vh - 64px\\);\\s*max-height: calc\\(100 \\* var\\(--mk-dvh, 1dvh\\) - 64px\\);"],
    ["src/styles/lancamento-lote.css", "max-height: calc\\(100vh - 64px\\);\\s*max-height: calc\\(100 \\* var\\(--mk-dvh, 1dvh\\) - 64px\\);"],
    ["src/styles/lancamento-lote.css", "max-height: min\\(780px, calc\\(100vh - 64px\\)\\);\\s*max-height: min\\(780px, calc\\(100 \\* var\\(--mk-dvh, 1dvh\\) - 64px\\)\\);"],
    ["src/styles/ds-modelo-janelas.css", "height: min\\(760px, calc\\(100vh - 64px\\)\\) !important;\\s*height: min\\(760px, calc\\(100 \\* var\\(--mk-dvh, 1dvh\\) - 64px\\)\\) !important;"],
    ["src/styles/atividades-artefato.css", "height:min\\(760px,calc\\(100vh - 64px\\)\\)!important;height:min\\(760px,calc\\(100 \\* var\\(--mk-dvh, 1dvh\\) - 64px\\)\\)!important;"],
    ["src/styles/base1-design-ajustes.css", "max-height: calc\\(100vh - 24px\\) !important;\\s*max-height: calc\\(100 \\* var\\(--mk-dvh, 1dvh\\) - 24px\\) !important;"],
    ["src/styles/maike-mobile-shell.css", "max-height: calc\\(100vh - 64px\\);\\s*max-height: calc\\(100 \\* var\\(--mk-dvh, 1dvh\\) - 64px\\);"],
  ];
  for (const [arquivo, padrao] of pares) {
    it(`${arquivo}: 100vh seguido da versão dvh (${padrao.slice(0, 40)}…)`, () => {
      expect(ler(arquivo)).toMatch(new RegExp(padrao));
    });
  }
});

describe("Z4 — viewport do index.html inalterado", () => {
  it("o meta viewport continua o original (viewport-fit fica só no app do iPhone)", () => {
    expect(ler("index.html")).toContain(
      '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1, user-scalable=no" />',
    );
  });
});
