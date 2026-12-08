/**
 * D-PROD-478 — efeito líquido: as opções abrem como uma gota que sai do botão e os botões que flutuam são líquidos,
 * em todos os aparelhos (R14). Pedido do proprietário: "não quero o estilo vidro, quero o líquido".
 *   Q1: tokens: gota bem redonda, vidro das opções mais translúcido, tempos e curva da gota, sombra da gota.
 *   Q2: a gota do CSS: nasce pequena no ponto de origem, estica (largura e altura trocam) e assenta; fecha voltando;
 *       o que está escrito aparece depois da forma. Só `scale` e `opacity`.
 *   Q3: uma gota só: a janela que nasce do botão pelo script (telas de cadastro) leva `data-mk-nasceu` e nela a gota
 *       do CSS e as animações antigas não rodam.
 *   Q4: o submenu do topo (computador) abre em gota quando o mouse chega, e não uma vez só, escondido.
 *   Q5: cabeçalho do celular sem barra: o título solto e cada botão uma gota de vidro; o ✓ Salvar continua verde.
 *   Q6: botões líquidos: incham achatando e, ao soltar, balançam; quem encolhia sozinho deixa a gota mandar; a lente
 *       da aba ativa cai como gota.
 *   Q7: o script das telas de cadastro: a janela inteira cresce a partir do botão, sem `filter` (com ele o vidro
 *       perdia o desfoque enquanto abria), e o botão não encolhe por lá (o toque do DS cuida dele).
 *   Q8: reduzir movimento: nada disso anima. Nada pergunta pela plataforma.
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
const navegacao = semComentario(ler("src/styles/ds-navegacao.css"));
const movimento = semComentario(ler("src/styles/ds-movimento.css"));
const script = ler("src/components/cadastro/base1/movimentoBase1.js");
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

/** Corpo da primeira regra cujo seletor contém todos os trechos. */
function bloco(/** @type {string} */ css, /** @type {string[]} */ trechos) {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css))) if (trechos.every((t) => m[1].includes(t))) return m[2];
  return "";
}
const quadro = (/** @type {string} */ n) => movimento.match(new RegExp(`@keyframes ${n} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
const alfa = (/** @type {string} */ css, /** @type {string} */ token) => Number(css.match(new RegExp(`${token}:rgba\\(\\d+,\\d+,\\d+,(\\.\\d+)\\)`))?.[1]);

describe("Q1: tokens", () => {
  it("gota bem redonda; vidro das opções mais translúcido e ainda legível, nos dois temas", () => {
    expect(claro).toMatch(/--ds-r-menu:22px;/);
    for (const css of [claro, escuro]) {
      expect(alfa(css, "--ds-vidro-menu")).toBeLessThanOrEqual(0.7);
      expect(alfa(css, "--ds-vidro-menu")).toBeGreaterThanOrEqual(0.6);
      expect(css).toMatch(/--ds-s-gota:[^;]+;/);
      expect(css).not.toMatch(/--ds-s-gota:[^;]*inset/);
    }
  });
  it("tempos e curva da gota; a marca do botão solto dura até o balanço acabar", () => {
    for (const t of ["--ds-dur-gota:", "--ds-dur-gota-fechar:", "--ds-dur-gota-soltar:", "--ds-curva-gota:"]) expect(claro).toContain(t);
    const abrir = Number(claro.match(/--ds-dur-gota:(\d+)ms/)?.[1]);
    const fechar = Number(claro.match(/--ds-dur-gota-fechar:(\d+)ms/)?.[1]);
    const soltar = Number(claro.match(/--ds-dur-gota-soltar:(\d+)ms/)?.[1]);
    expect(fechar).toBeLessThan(abrir / 2);
    expect(VOLTA_MS).toBeGreaterThanOrEqual(soltar);
  });
});

describe("Q2: a gota do CSS", () => {
  it("nasce pequena, estica (largura e altura trocam de vez) e assenta", () => {
    const q = quadro("ds-gota-abrir");
    expect(q).toMatch(/0% \{\s*opacity: 0;\s*scale: 0\.2 0\.12;/);
    // largura passa do tamanho com a altura aquém, depois o contrário
    const pares = [...q.matchAll(/scale: ([\d.]+) ([\d.]+);/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(pares.some(([x, y]) => x > 1 && y < 1)).toBe(true);
    expect(pares.some(([x, y]) => x < 1 && y > 1)).toBe(true);
    expect(q).toMatch(/100% \{\s*opacity: 1;\s*scale: 1 1;/);
  });
  it("fecha voltando para o ponto de origem; o que está escrito aparece depois da forma", () => {
    expect(quadro("ds-gota-fechar")).toMatch(/to \{\s*opacity: 0;\s*scale: 0\.28 0\.16;/);
    expect(quadro("ds-gota-conteudo")).toMatch(/0%,\s*22% \{\s*opacity: 0;/);
    const conteudo = bloco(movimento, [":where(.ds-menu, .mk-menu)", "> *"]);
    expect(conteudo).toContain("animation: ds-gota-conteudo var(--ds-dur-gota) ease-out both");
  });
  it("só scale e opacity mexem (o transform de cada componente não é tocado)", () => {
    const todos = [...movimento.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
    expect(todos).not.toMatch(/\btransform:/);
    expect(todos).not.toMatch(/\bfilter:/);
    // os antigos saíram
    for (const n of ["ds-abrir-opcoes", "ds-fechar-opcoes", "ds-inchar", "ds-desinchar"]) expect(movimento).not.toContain(n);
  });
});

describe("Q3: uma gota só", () => {
  it("a gota do CSS não roda na janela que nasce do botão pelo script", () => {
    const abre = bloco(movimento, [".ds-menu", ".mk-menu", ".mk-map-multi-popup", "ds-g3"]);
    expect(abre).toContain("animation: ds-gota-abrir var(--ds-dur-gota) var(--ds-curva-gota) both !important");
    const seletor = movimento.slice(0, movimento.indexOf(abre)).split("}").pop() ?? "";
    expect(seletor).toContain(":not([data-mk-nasceu])" + CINCO_IDS);
    expect(movimento).toMatch(/\[data-state="closed"\]:not\(\[data-mk-nasceu\]\)[^{]*\{\s*animation: ds-gota-fechar/);
  });
  it("nela nenhuma animação de CSS roda por cima, nem as antigas; o texto surge enquanto o script abre", () => {
    expect(bloco(movimento, [".mk-menu", "[data-mk-nasceu]" + CINCO_IDS])).toContain("animation: none !important");
    expect(bloco(movimento, [":where([data-mk-nasceu][data-mk-abre])", "> *"])).toContain("animation: ds-gota-conteudo");
    // a lista do <Select> no celular é folha de baixo: lá a subida dela não é desligada
    const sem640 = movimento.slice(0, movimento.indexOf("@media (min-width: 640px)"));
    expect(sem640).not.toMatch(/\.mk-select[,)]/);
  });
});

describe("Q4: submenu do topo (computador)", () => {
  it("abre em gota quando o mouse chega no item, e não uma vez só com ele escondido", () => {
    const sub = bloco(movimento, [":where(.group:hover > .mk-topnav-sub)" + CINCO_IDS + " {"].map((t) => t.replace(" {", "")));
    expect(sub).toContain("animation: ds-gota-abrir var(--ds-dur-gota) var(--ds-curva-gota) both !important");
    // fora do passar do mouse, o submenu não tem animação de abrir
    const sempre = bloco(movimento, [".ds-menu", ".mk-menu", ".mk-map-multi-popup", "ds-g3"]);
    const seletor = movimento.slice(0, movimento.indexOf(sempre)).split("}").pop() ?? "";
    expect(seletor).not.toContain(".mk-topnav-sub");
  });
});

describe("Q5: cabeçalho do celular sem barra", () => {
  it("o cabeçalho não tem fundo, borda, sombra nem camada de desfoque", () => {
    const cab = bloco(vidro, [":where(header.mk-topnav-header > .mk-mhdr)" + CINCO_IDS]);
    expect(cab).toContain("background: transparent !important");
    expect(cab).toContain("border: 0 !important");
    expect(cab).toContain("box-shadow: none !important");
    expect(cab).not.toMatch(/backdrop-filter/);
    expect(vidro).not.toContain(":where(header.mk-topnav-header > .mk-mhdr)" + CINCO_IDS + "::before");
  });
  it("cada botão é uma gota de vidro: fundo translúcido, borda de luz, sombra do vidro e desfoque próprio", () => {
    const b = bloco(vidro, [".mk-mhdr__back > span", ".mk-mhdr .mk-ui-button", ".mk-mhdr__round:not(.mk-mhdr__round--salvar)"]);
    expect(b).toContain("background: var(--ds-vidro-botao) !important");
    expect(b).toContain("border: 1px solid var(--ds-vidro-brilho) !important");
    expect(b).toContain("box-shadow: var(--ds-s-vidro) !important");
    expect(b).toContain("backdrop-filter: var(--ds-blur-botao)");
  });
  it("o ✓ Salvar continua verde: ganha só a borda de luz e a sombra", () => {
    const s = bloco(vidro, [":where(.mk-mhdr__round--salvar)"]);
    expect(s).not.toMatch(/background/);
    expect(s).toContain("box-shadow: var(--ds-s-vidro) !important");
  });
  it("as opções: borda de luz, sombra da gota e itens acompanhando a curva", () => {
    const menu = bloco(navegacao, [".mk-menu", ".mk-topnav-sub", ".b1ref .fpop"]);
    expect(menu).toContain("border: 1px solid var(--ds-vidro-brilho) !important");
    expect(menu).toContain("box-shadow: var(--ds-s-gota) !important");
    expect(bloco(navegacao, [".mg-b1-menuitem", ".mk-topnav-sub__item", "ds-g3"])).toContain("border-radius: calc(var(--ds-r-menu) - 6px) !important");
  });
});

describe("Q6: botões líquidos", () => {
  const LIQUIDOS = [".mk13-btn", ".mk-mhdr__back", ".mk-mhdr__round", ".mk-tabbar__item", ".mk-dial__fab", ".tb-btn.tb-btn-icon", ".mk-sheet__close", ".b1-fr-add"];
  it("incham achatando um pouco e, ao soltar, balançam como gota até assentar", () => {
    const aperta = movimento.slice(0, movimento.indexOf("animation: ds-gota-apertar")).split("}").pop() ?? "";
    const solta = movimento.slice(0, movimento.indexOf("animation: ds-gota-soltar")).split("}").pop() ?? "";
    for (const c of LIQUIDOS) {
      expect(aperta).toContain(c);
      expect(solta).toContain(c);
    }
    expect(aperta).toContain('[data-ds-toque="aperta"]' + CINCO_IDS);
    expect(solta).toContain('[data-ds-toque="solta"]' + CINCO_IDS);
    const q = quadro("ds-gota-soltar");
    const pares = [...q.matchAll(/scale: ([\d.]+) ([\d.]+);/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(pares.some(([x, y]) => x < 1 && y > 1)).toBe(true);
    expect(pares.some(([x, y]) => x > 1 && y < 1)).toBe(true);
    expect(pares.at(-1)).toEqual([1, 1]);
  });
  it("os compridos incham menos; quem encolhia sozinho ao apertar deixa a gota mandar", () => {
    expect(bloco(movimento, [":where(.mk-tabbar__item, .b1-fr-add)"])).toContain("--ds-escala-inchar: 1.07");
    const ativo = bloco(movimento, [".mk-mhdr__round", ".mk-dial:not(.is-recolhido) .mk-dial__fab", ":active"]);
    expect(ativo).toContain("transform: none !important");
  });
  it("a pílula de filtro incha inteira pelo script; os botões de dentro ficam parados", () => {
    expect(bloco(movimento, [":where(.b1-fr-chip__btn, .b1-fr-chip__x)[data-ds-toque]"])).toContain("animation: none !important");
    expect(script).toContain('const GOTA_APERTADA = "1.1 1.04";');
    expect(script).toContain('A.gota = A.el.classList.contains("b1-fr-chip");');
  });
  it("a lente da aba ativa cai como gota", () => {
    expect(bloco(movimento, [":where(.mk-tabbar__item.is-active)", "::before"])).toContain("animation: ds-gota-lente var(--ds-dur-gota) var(--ds-curva-gota) both");
    expect(quadro("ds-gota-lente")).toMatch(/0% \{\s*opacity: 0;\s*scale: 0\.4 0\.6;/);
  });
});

describe("Q7: o script das telas de cadastro", () => {
  it("marca a janela antes de medir (a gota do CSS encolhia a medida)", () => {
    const abrir = script.slice(script.indexOf("const abrir = (el, tent = 0) => {"), script.indexOf("const camada = () => {"));
    const marca = abrir.indexOf('p.setAttribute("data-mk-nasceu", "")');
    expect(marca).toBeGreaterThan(0);
    expect(marca).toBeLessThan(abrir.indexOf("p.getBoundingClientRect()"));
  });
  it("a janela inteira cresce a partir do botão, sem filter", () => {
    const codigo = script.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(codigo).not.toMatch(/filter/);
    expect(codigo).toContain("transform: F.gota");
    expect(codigo).toContain("clipPath: F.redonda");
    expect(codigo).toContain("F.em(1.045, 0.93)");
    expect(codigo).toContain("F.em(0.982, 1.035)");
  });
  it("o botão que o toque do Design System cobre não encolhe pelo script", () => {
    expect(script).toContain('import { botaoDoToque } from "@/lib/tema/toque";');
    expect(script).toContain("if (botaoDoToque(A.el) === A.el) return;");
  });
});

describe("Q8: reduzir movimento e R14", () => {
  it("com reduzir movimento nada disso anima", () => {
    const reduz = movimento.slice(movimento.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduz).toMatch(/\[data-ds-toque\][\s\S]*animation: none !important;/);
    expect(reduz).toMatch(/\[data-mk-abre\]\)[^{]*> \*,\s*:where\(\.mk-tabbar__item\.is-active\)[^{]*::before \{\s*animation: none !important;/);
    expect(reduz).toContain(".mk-topnav-sub");
  });
  it("nada pergunta pela plataforma", () => {
    for (const fonte of [vidro, navegacao, movimento, script]) expect(fonte).not.toMatch(/plataforma-ios|plataforma-android|\.ios\b|\.android\b|Capacitor|userAgent/);
  });
});
