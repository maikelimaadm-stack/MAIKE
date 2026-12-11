/**
 * D-PROD-462 — Design System G3, fase 5: vidro nas barras flutuantes e a barra de baixo do celular.
 *   V1: ds-vidro.css vem depois de ds-navegacao.css e antes de ds-legado.css; sem cor literal, sem `inset`,
 *       sem gradiente; toda regra com os cinco ids.
 *   V2: vidro (backdrop-filter) só nas barras: cabeçalho, menu superior e as do celular (cabeçalho, o da casca e
 *       o da tela inteira do "Novo" — D-PROD-494 —, e navegação de baixo). Valores = tokens do G3.
 *   V3: sólido sem backdrop-filter, com prefers-reduced-transparency e em html.ds-sem-vidro.
 *   V4: aparelho fraco (memória/núcleos/Android antigo) → html.ds-sem-vidro, também antes do primeiro desenho.
 *   V5: Cancelar/Salvar do computador sem a cápsula do DS. No celular, o par de baixo saiu (D-PROD-467):
 *       salvar e descartar ficam só no ✓ e no ✕ do cabeçalho (tests/smoke/salvarNoTopoCelularD467.test.js).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CLASSE_SEM_VIDRO, aparelhoSemVidro, aplicarVidro } from "@/lib/tema";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

const vidro = ler("src/styles/ds-vidro.css");
const limpo = semComentario(vidro);

/** Regras folha (seletor + declarações), ignorando @media/@supports. */
function regras(/** @type {string} */ css) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) out.push({ seletor: m[1].replace(/@[^{]*$/, "").trim(), corpo: m[2] });
  return out;
}

describe("V1: arquivo e higiene", () => {
  it("import entre ds-navegacao.css e ds-legado.css", () => {
    const imports = [...ler("src/index.css").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    const i = imports.indexOf("./styles/ds-vidro.css");
    expect(i).toBeGreaterThan(imports.indexOf("./styles/ds-navegacao.css"));
    expect(i).toBeLessThan(imports.indexOf("./styles/ds-legado.css"));
  });
  it("sem cor literal, sem inset, sem gradiente", () => {
    expect(limpo).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(limpo).not.toMatch(/box-shadow:[^;]*\binset\b/);
    expect(limpo).not.toMatch(/gradient\(/);
  });
  it("toda regra leva os cinco ids", () => {
    for (const { seletor } of regras(limpo)) expect(seletor).toContain(CINCO_IDS);
  });
});

describe("V2: vidro só nas barras flutuantes", () => {
  const PERMITIDOS = [
    "header.mk-topnav-header",
    // D-PROD-564: o menu superior (nav.mk-topnav) saiu; o menu lateral é sólido.
    // D-PROD-524: o cabeçalho do celular saiu da lista; ficou sem cartão e sem desfoque, como a barra do iPhone.
    ".mk-tabbar",
    // D-PROD-559: a pesquisa em cima do teclado (a cápsula e o X redondo) também é barra flutuante de vidro.
    ".mk-pesquisa-teclado__pilula",
  ];
  it("todo backdrop-filter que desfoca está numa das barras", () => {
    const comVidro = regras(limpo).filter((r) => /backdrop-filter:\s*var\(--ds-blur/.test(r.corpo));
    expect(comVidro.length).toBeGreaterThanOrEqual(PERMITIDOS.length);
    for (const { seletor } of comVidro) {
      expect(PERMITIDOS.some((p) => seletor.includes(`:where(${p})`) || seletor.includes(`:where(${p}.`) || seletor.includes(`:where(${p}, `))).toBe(true);
    }
  });
  it("valores do G3: cabeçalho/menu --ds-vidro, cabeçalho do celular sem cartão (D-PROD-524); o par Cancelar/Salvar sem fundo atrás", () => {
    const corpo = (/** @type {string} */ trecho) => regras(limpo).find((r) => r.seletor.includes(trecho))?.corpo ?? "";
    expect(corpo(":where(header.mk-topnav-header)")).toContain("background: var(--ds-vidro) !important");
    // D-PROD-462 (ajuste do topo): cabeçalho colado no topo e nas laterais (raio 0). D-PROD-564: o menu de baixo
    // dele (o menu superior) saiu — o menu do computador é lateral e sólido.
    expect(corpo(":where(header.mk-topnav-header)")).toContain("border-radius: 0 !important");
    expect(corpo(":where(header.mk-topnav-header)")).toContain("margin: 0 !important");
    expect(limpo).not.toContain("nav.mk-topnav");
    // sem a pílula atrás do par Cancelar/Salvar no computador e no tablet (pedido do proprietário)
    expect(limpo).not.toContain(".ds-barra-acoes");
    expect(ler("src/components/cadastro/base1/CadastroListaChrome.jsx")).not.toContain("ds-barra-acoes");
    // D-PROD-524: cabeçalho do celular sem cartão (sem borda, fundo, sombra e desfoque) — sem a faixa clara no topo do site.
    expect(corpo("> .mk-mhdr")).toContain("background: transparent !important");
    expect(corpo("> .mk-mhdr")).toContain("border: 0 !important");
    expect(corpo("> .mk-mhdr")).toContain("backdrop-filter: none !important");
  });
});

describe("V3: fallbacks sólidos", () => {
  const solido = (/** @type {string} */ corpo) => {
    for (const t of ["--ds-vidro", "--ds-vidro-barra", "--ds-vidro-baixo"]) expect(corpo).toContain(`${t}: var(--ds-superficie)`);
    for (const t of ["--ds-blur", "--ds-blur-barra"]) expect(corpo).toContain(`${t}: none`);
  };
  it("html.ds-sem-vidro", () => {
    solido(regras(limpo).find((r) => r.seletor.startsWith("html.ds-sem-vidro"))?.corpo ?? "");
  });
  it("@supports not (backdrop-filter) e prefers-reduced-transparency", () => {
    for (const abre of ["@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))", "@media (prefers-reduced-transparency: reduce)"]) {
      const i = limpo.indexOf(abre);
      expect(i).toBeGreaterThanOrEqual(0);
      const trecho = limpo.slice(i, limpo.indexOf("}\n}", i) + 1);
      solido(trecho);
    }
  });
});

describe("V4: aparelho fraco", () => {
  afterEach(() => document.documentElement.classList.remove(CLASSE_SEM_VIDRO));
  it("memória ou núcleos até 4, ou Android até o 9 sem informação de memória", () => {
    expect(aparelhoSemVidro({ deviceMemory: 4, hardwareConcurrency: 8 })).toBe(true);
    expect(aparelhoSemVidro({ deviceMemory: 8, hardwareConcurrency: 4 })).toBe(true);
    expect(aparelhoSemVidro({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false);
    expect(aparelhoSemVidro({ hardwareConcurrency: 8, userAgent: "Mozilla/5.0 (Linux; Android 9; X)" })).toBe(true);
    expect(aparelhoSemVidro({ hardwareConcurrency: 8, userAgent: "Mozilla/5.0 (Linux; Android 14; X)" })).toBe(false);
    expect(aparelhoSemVidro({ deviceMemory: 8, hardwareConcurrency: 8, userAgent: "Mozilla/5.0 (Linux; Android 9; X)" })).toBe(false);
    expect(aparelhoSemVidro({})).toBe(false);
  });
  it("aplicarVidro põe e tira html.ds-sem-vidro", () => {
    expect(aplicarVidro({ deviceMemory: 2 })).toBe(true);
    expect(document.documentElement.classList.contains(CLASSE_SEM_VIDRO)).toBe(true);
    expect(aplicarVidro({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false);
    expect(document.documentElement.classList.contains(CLASSE_SEM_VIDRO)).toBe(false);
  });
  it("index.html aplica a classe antes do primeiro desenho, com a mesma regra", () => {
    const html = ler("index.html");
    expect(html).toContain('classList.add("ds-sem-vidro")');
    expect(html).toMatch(/mem <= 4/);
    expect(html).toMatch(/nuc <= 4/);
    expect(ler("src/lib/tema/index.js")).toMatch(/aplicarTema\(\);\s*aplicarVidro\(\);/);
  });
});

describe("V5: Cancelar/Salvar", () => {
  it("Cancelar/Salvar do computador sem a cápsula do DS: o grupo é o de antes", () => {
    expect(ler("src/components/cadastro/base1/CadastroListaChrome.jsx")).toContain(
      '<div className="mg-fluid-slot__cluster">{recordToolbar}</div>',
    );
  });
});
