/**
 * D-PROD-476 — vidro líquido bem visível e toque dos botões como no iPhone, em todos os aparelhos (R14).
 *   L1: tokens: vidro mais transparente nas barras; botões de vidro, borda de luz, lente e sombra do vidro, no claro
 *       e no escuro; os três casos sem vidro trocam também os novos.
 *   L2: barras: o desfoque fica numa camada ::before atrás do conteúdo (barra com desfoque prendia o desfoque do
 *       submenu do topo, que deixava ver nítido o que estava atrás dele). A barra de baixo vira cápsula solta das
 *       bordas, sem mudar a caixa da barra (folga da área segura, D-PROD-466).
 *   L3: botões de vidro: redondos do mapa, resumo do mapa e opções do +; ligados continuam verdes e sólidos.
 *   L4: toque: escurece na hora e clareia devagar; vidro cresce e clareia e volta com a mola; grande escurece menos;
 *       com "reduzir movimento" só escurece. Só `scale` e `opacity` mexem.
 *   L5: nada pergunta pela plataforma.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { VOLTA_MS } from "@/lib/tema/toque";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = ler("src/styles/ds-tokens.css");
const INICIO_ESCURO = tokens.indexOf('[data-tema="escuro"]{\n  color-scheme:dark;');
const claro = tokens.slice(0, INICIO_ESCURO);
const escuro = tokens.slice(INICIO_ESCURO);
const vidro = semComentario(ler("src/styles/ds-vidro.css"));
const mapa = semComentario(ler("src/styles/ds-mapa.css"));
const navegacao = semComentario(ler("src/styles/ds-navegacao.css"));
const movimento = semComentario(ler("src/styles/ds-movimento.css"));
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

/** Corpo da primeira regra cujo seletor contém todos os trechos. */
function bloco(/** @type {string} */ css, /** @type {string[]} */ trechos) {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) if (trechos.every((t) => m[1].includes(t))) return m[2];
  return "";
}
const alfa = (/** @type {string} */ css, /** @type {string} */ token) => {
  const m = css.match(new RegExp(`${token}:rgba\\(\\d+,\\d+,\\d+,(\\.\\d+)\\)`));
  return m ? Number(m[1]) : NaN;
};

describe("L1: tokens", () => {
  it("barras bem mais transparentes no claro e no escuro (menus legíveis; mais líquidos desde a D-PROD-478)", () => {
    for (const css of [claro, escuro]) {
      expect(alfa(css, "--ds-vidro")).toBeLessThanOrEqual(0.6);
      expect(alfa(css, "--ds-vidro-barra")).toBeLessThanOrEqual(0.5);
      expect(alfa(css, "--ds-vidro-baixo")).toBeLessThanOrEqual(0.56);
      expect(alfa(css, "--ds-vidro-menu")).toBeGreaterThanOrEqual(0.6);
    }
  });
  it("botões de vidro, borda de luz, lente e sombra do vidro nos dois temas", () => {
    for (const t of ["--ds-vidro-botao:", "--ds-vidro-aceso:", "--ds-vidro-brilho:", "--ds-vidro-lente:", "--ds-s-vidro:"]) {
      expect(claro).toContain(t);
      expect(escuro).toContain(t);
    }
    expect(claro).toMatch(/--ds-blur-botao:blur\(\d+px\) saturate\(\d+%\)/);
    expect(claro).toMatch(/--ds-blur:blur\(\d+px\) saturate\(\d+%\)/);
    expect(claro).not.toMatch(/--ds-s-vidro:[^;]*inset/);
  });
  it("sem vidro (aparelho fraco, sem backdrop-filter, menos transparência): os novos viram sólidos", () => {
    expect(vidro.match(/--ds-vidro-botao: var\(--ds-superficie\);/g)).toHaveLength(3);
    expect(vidro.match(/--ds-vidro-aceso: var\(--ds-superficie-2\);/g)).toHaveLength(3);
    expect(vidro.match(/--ds-vidro-brilho: var\(--ds-borda\);/g)).toHaveLength(3);
    expect(vidro.match(/--ds-blur-botao: none;/g)).toHaveLength(3);
  });
});

describe("L2: barras", () => {
  it("cabeçalho e menu do computador: desfoque numa camada atrás (::before)", () => {
    for (const s of [":where(header.mk-topnav-header)", ":where(nav.mk-topnav)"]) {
      const corpo = bloco(vidro, [s, CINCO_IDS]);
      expect(corpo).toContain("isolation: isolate");
      expect(corpo).not.toMatch(/backdrop-filter:\s*var/);
    }
    const camadaTopo = bloco(vidro, [":where(header.mk-topnav-header, nav.mk-topnav)", "::before"]);
    expect(camadaTopo).toContain("z-index: -1");
    expect(camadaTopo).toContain("inset: 0");
    expect(camadaTopo).toContain("border-radius: inherit");
    expect(camadaTopo).toContain("pointer-events: none");
    expect(camadaTopo).toContain("backdrop-filter: var(--ds-blur)");
    // D-PROD-478: o cabeçalho do celular deixou de ser um cartão de vidro (tests/smoke/efeitoLiquidoD478.test.js)
    expect(vidro).not.toContain(":where(header.mk-topnav-header > .mk-mhdr):not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)::before");
  });
  it("barra de baixo: cápsula de vidro solta das bordas, a caixa da barra não muda", () => {
    const barra = bloco(vidro, [":where(.mk-tabbar)", CINCO_IDS + " {"].map((t) => t.replace(" {", "")));
    expect(barra).toContain("background: transparent !important");
    expect(barra).toContain("backdrop-filter: none !important");
    expect(barra).not.toMatch(/padding|height|margin/);
    const capsula = bloco(vidro, [":where(.mk-tabbar)", "::before"]);
    expect(capsula).toContain("bottom: max(2px, calc(var(--mk-tabbar-fundo) - 6px))");
    expect(capsula).toContain("border-radius: var(--ds-r-pill)");
    expect(capsula).toContain("border: 1px solid var(--ds-vidro-brilho)");
    expect(capsula).toContain("background: var(--ds-vidro-baixo)");
    expect(capsula).toContain("backdrop-filter: var(--ds-blur)");
    expect(capsula).toContain("z-index: -1");
  });
  it("aba ativa: verde com a lente atrás", () => {
    const lente = bloco(navegacao, ["(.mk-tabbar__item.is-active)", "::before"]);
    expect(lente).toContain("background: var(--ds-vidro-lente)");
    expect(lente).toContain("z-index: -1");
  });
});

describe("L3: botões de vidro", () => {
  it("redondos do mapa: vidro com a borda de luz; ligados verdes; desfoque em ds-vidro.css", () => {
    const b = bloco(mapa, [":where(.mk-mapa--v13 .mk13-btn, .mk-mapa-regua)", CINCO_IDS]);
    expect(b).toContain("background: var(--ds-vidro-botao) !important");
    expect(b).toContain("border: 1px solid var(--ds-vidro-brilho) !important");
    expect(bloco(mapa, [".mk13-btn:is([aria-pressed=\"true\"], .is-on)"])).toContain("background: var(--ds-acento) !important");
    expect(bloco(vidro, [":where(.mk-mapa--v13 .mk13-btn, .mk-mapa-regua)"])).toContain("backdrop-filter: var(--ds-blur-botao)");
  });
  it("resumo do mapa e opções do +: vidro", () => {
    expect(bloco(mapa, [":where(.mk-mapa--v13 .mk-mapa-resumo)", CINCO_IDS])).toContain("background: var(--ds-vidro) !important");
    expect(bloco(vidro, [":where(.mk-mapa--v13 .mk-mapa-resumo)"])).toContain("backdrop-filter: var(--ds-blur)");
    const dial = bloco(vidro, [":where(.mk-dial__rotulo, .mk-dial__ic)"]);
    expect(dial).toContain("background: var(--ds-vidro-forte) !important");
    expect(dial).toContain("backdrop-filter: var(--ds-blur-botao)");
  });
});

describe("L4: toque como no iPhone", () => {
  it("só scale e opacity nos quadros; os novos voltam para o valor do próprio botão", () => {
    const quadro = (/** @type {string} */ n) => movimento.match(new RegExp(`@keyframes ${n} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
    expect(quadro("ds-apagar")).toMatch(/to \{\s*opacity: var\(--ds-toque-opacidade, 0\.4\);/);
    expect(quadro("ds-acender")).toMatch(/from \{\s*opacity: var\(--ds-toque-opacidade, 0\.4\);/);
    expect(quadro("ds-acender")).not.toMatch(/\bto \{/);
    // D-PROD-478: o botão de vidro passou a inchar e balançar como gota (ds-gota-apertar / ds-gota-soltar)
    expect(quadro("ds-gota-apertar")).toMatch(/to \{\s*scale: calc\(var\(--ds-escala-inchar, 1\.12\) \+ 0\.03\) calc\(var\(--ds-escala-inchar, 1\.12\) - 0\.03\);/);
    expect(quadro("ds-gota-soltar")).toMatch(/100% \{\s*scale: 1 1;/);
    for (const n of ["ds-apagar", "ds-acender", "ds-gota-apertar", "ds-gota-soltar"]) expect(quadro(n)).not.toMatch(/transform:/);
  });
  it("todo botão escurece na hora e clareia devagar", () => {
    expect(bloco(movimento, [':where([data-ds-toque="aperta"])'])).toContain("animation: ds-apagar var(--ds-dur-apagar) ease-out forwards !important");
    expect(bloco(movimento, [':where([data-ds-toque="solta"])'])).toContain("animation: ds-acender var(--ds-dur-acender) ease-out both !important");
    expect(claro).toMatch(/--ds-dur-apagar:\d+ms; --ds-dur-acender:(\d+)ms;/);
    const acender = Number(claro.match(/--ds-dur-acender:(\d+)ms/)?.[1]);
    const soltar = Number(claro.match(/--ds-dur-soltar:(\d+)ms/)?.[1]);
    const gota = Number(claro.match(/--ds-dur-gota-soltar:(\d+)ms/)?.[1]);
    expect(VOLTA_MS).toBeGreaterThanOrEqual(Math.max(acender, soltar, gota));
  });
  it("grande escurece menos e encolhe um pouco", () => {
    const leve = bloco(movimento, [":where([data-ds-toque-leve])", CINCO_IDS]);
    expect(leve).toContain("--ds-toque-opacidade: 0.7");
    expect(leve).toContain("--ds-escala-apertar: 0.98");
    expect(bloco(movimento, [':where([data-ds-toque-leve][data-ds-toque="aperta"])'])).toMatch(/ds-apagar[\s\S]*ds-apertar/);
  });
  it("vidro: incha como gota e clareia; ao soltar balança até assentar (D-PROD-478)", () => {
    const aperta = bloco(movimento, [".mk13-btn", '[data-ds-toque="aperta"]' + CINCO_IDS]);
    expect(aperta).toContain("animation: ds-gota-apertar var(--ds-dur-apertar) ease-out forwards !important");
    expect(bloco(movimento, [".mk13-btn", '[data-ds-toque="solta"]'])).toContain("animation: ds-gota-soltar var(--ds-dur-gota-soltar) var(--ds-curva-gota) both !important");
    expect(bloco(movimento, [".mk13-btn", ':not([aria-pressed="true"]):not(.is-on)'])).toContain("background: var(--ds-vidro-aceso) !important");
    for (const c of [".mk-mhdr__back", ".mk-tabbar__item", ".mk-mapa-regua"]) expect(movimento).toContain(c);
  });
  it("reduzir movimento: nada anima, mas o botão apertado ainda escurece", () => {
    const reduz = movimento.slice(movimento.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduz).toMatch(/\[data-ds-toque\][\s\S]*animation: none !important;/);
    expect(reduz).toMatch(/:where\(\[data-ds-toque="aperta"\]\)[^{]*\{\s*opacity: var\(--ds-toque-opacidade, 0\.4\);/);
  });
});

describe("L5: igual em todos os aparelhos (R14)", () => {
  it("nenhum arquivo do vidro e do toque pergunta pela plataforma", () => {
    for (const css of [vidro, mapa, navegacao, movimento]) expect(css).not.toMatch(/plataforma-ios|plataforma-android|\.ios\b|\.android\b/);
  });
});
