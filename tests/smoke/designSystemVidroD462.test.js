/**
 * D-PROD-462 — Design System G3, fase 5: vidro nas barras flutuantes e a barra de baixo do celular.
 *   V1: ds-vidro.css vem depois de ds-navegacao.css e antes de ds-legado.css; sem cor literal, sem `inset`,
 *       sem gradiente; toda regra com os cinco ids.
 *   V2: vidro (backdrop-filter) só nas quatro barras: cabeçalho, menu superior, barra de ações e as do celular
 *       (cabeçalho, navegação de baixo e barra Cancelar/Salvar). Valores = tokens do G3.
 *   V3: sólido sem backdrop-filter, com prefers-reduced-transparency e em html.ds-sem-vidro.
 *   V4: aparelho fraco (memória/núcleos/Android antigo) → html.ds-sem-vidro, também antes do primeiro desenho.
 *   V5: a barra de baixo Cancelar/Salvar chama os mesmos ✕/✓ do cabeçalho e reserva espaço embaixo.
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
    "nav.mk-topnav",
    "header.mk-topnav-header > .mk-mhdr",
    ".mk-tabbar",
  ];
  it("todo backdrop-filter que desfoca está numa das barras", () => {
    const comVidro = regras(limpo).filter((r) => /backdrop-filter:\s*var\(--ds-blur/.test(r.corpo));
    expect(comVidro.length).toBeGreaterThanOrEqual(PERMITIDOS.length);
    for (const { seletor } of comVidro) {
      expect(PERMITIDOS.some((p) => seletor.includes(`:where(${p})`) || seletor.includes(`:where(${p}.`))).toBe(true);
    }
  });
  it("valores do G3: cabeçalho/menu --ds-vidro, cabeçalho do celular --ds-vidro-barra; o par Cancelar/Salvar sem fundo atrás", () => {
    const corpo = (/** @type {string} */ trecho) => regras(limpo).find((r) => r.seletor.includes(trecho))?.corpo ?? "";
    expect(corpo(":where(header.mk-topnav-header)")).toContain("background: var(--ds-vidro) !important");
    // D-PROD-462 (ajuste do topo): cabeçalho colado no topo e nas laterais (raio 0); menu colado embaixo,
    // cantos de cima retos e os de baixo arredondados com --ds-r-nav.
    expect(corpo(":where(header.mk-topnav-header)")).toContain("border-radius: 0 !important");
    expect(corpo(":where(header.mk-topnav-header)")).toContain("margin: 0 !important");
    expect(corpo(":where(nav.mk-topnav)")).toContain("border-radius: 0 0 var(--ds-r-nav) var(--ds-r-nav) !important");
    // sem a pílula atrás do par Cancelar/Salvar no computador e no tablet (pedido do proprietário)
    expect(limpo).not.toContain(".ds-barra-acoes");
    expect(ler("src/components/cadastro/base1/CadastroListaChrome.jsx")).not.toContain("ds-barra-acoes");
    expect(corpo("> .mk-mhdr")).toContain("background: var(--ds-vidro-barra) !important");
    expect(corpo("> .mk-mhdr")).toContain("border-radius: var(--ds-r-header-cel)");
    // no celular o par flutua sem faixa atrás: cada botão tem o seu fundo
    const barra = corpo(":where(.ds-barra-baixo)");
    expect(barra).toContain("background: transparent");
    expect(barra).toContain("border: 0");
    expect(barra).toContain("box-shadow: none");
    expect(barra).not.toMatch(/backdrop-filter/);
  });
  it("Salvar da barra de baixo: acento com texto --ds-acento-sobre e peso 700", () => {
    const salvar = regras(limpo).find((r) => r.seletor === `:where(.ds-barra-baixo__salvar)${CINCO_IDS}`)?.corpo ?? "";
    expect(salvar).toContain("background: var(--ds-acento)");
    expect(salvar).toContain("color: var(--ds-acento-sobre)");
    expect(salvar).toContain("font-weight: var(--ds-peso-salvar)");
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

describe("V5: barra de baixo Cancelar/Salvar do celular", () => {
  const layout = ler("src/Layout.jsx");
  it("aparece no registro em edição com formulário, só no celular", () => {
    expect(layout).toMatch(/const mostrarBarraDeBaixo = Boolean\(mobileRecord\?\.editing && mobileRecord\.formId\)/);
    expect(layout).toContain('className="ds-barra-baixo md:hidden"');
  });
  it("Cancelar = ✕ Descartar; Salvar = ✓ (submit do mesmo formulário, mesmo bloqueio)", () => {
    const i = layout.indexOf('className="ds-barra-baixo md:hidden"');
    const barra = layout.slice(i, layout.indexOf("</div>", i));
    expect(barra).toContain("onClick={() => mobileRecord.onBack?.()}");
    expect(barra).toContain('type="submit"');
    expect(barra).toContain("form={mobileRecord.formId}");
    expect(barra).toContain("disabled={mobileRecord.saving}");
    expect(barra).toContain('data-permissao-explicita={mobileRecord.permissaoExplicita ? "" : undefined}');
    // o ✕ e o ✓ do cabeçalho continuam
    expect(layout).toContain('aria-label="Descartar"');
    expect(layout).toMatch(/className="mk-mhdr__round mk-mhdr__round--salvar"/);
  });
  it("reserva espaço embaixo para não cobrir o último campo", () => {
    expect(layout).toContain('mostrarBarraDeBaixo ? " ds-com-barra-baixo" : ""');
    const corpo = regras(limpo).find((r) => r.seletor.includes("main.ds-com-barra-baixo"))?.corpo ?? "";
    expect(corpo).toMatch(/padding-bottom: calc\(76px \+ env\(safe-area-inset-bottom, 0px\)\)/);
  });
  it("Cancelar/Salvar do computador sem a cápsula do DS: o grupo é o de antes", () => {
    expect(ler("src/components/cadastro/base1/CadastroListaChrome.jsx")).toContain(
      '<div className="mg-fluid-slot__cluster">{recordToolbar}</div>',
    );
  });
});
