/**
 * D-PROD-466 — no iPhone, o topo, a barra de baixo e o mapa no lugar certo.
 *
 * Com `viewport-fit=cover` (D-PROD-461), a área segura embaixo (barra de início, 34pt) passou a valer. Três coisas
 * ficaram fora do lugar:
 * - a barra de baixo somava 8px à área segura e ficava mais alta que as barras do sistema;
 * - o resumo e os botões do mapa somavam a área segura de novo, embora o mapa já pare acima da barra de baixo;
 * - com o botão da sincronização (sempre no app), o topo tinha 4 itens e o avatar caía numa 2ª linha.
 * Sem área segura (site, Android) as medidas continuam as mesmas de antes.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ler = (p) => readFileSync(resolve(process.cwd(), p), "utf8");
const semComentarios = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Corpo do bloco `@media (max-width: 767px)` que contém `trecho`. */
function mediaCelularCom(css, trecho) {
  const limpo = semComentarios(css);
  let i = limpo.indexOf("@media (max-width: 767px)");
  while (i !== -1) {
    const abre = limpo.indexOf("{", i);
    let nivel = 0;
    let fim = abre;
    for (; fim < limpo.length; fim += 1) {
      if (limpo[fim] === "{") nivel += 1;
      if (limpo[fim] === "}") nivel -= 1;
      if (nivel === 0) break;
    }
    const corpo = limpo.slice(abre + 1, fim);
    if (corpo.includes(trecho)) return corpo;
    i = limpo.indexOf("@media (max-width: 767px)", fim);
  }
  return "";
}

const SHELL = ler("src/styles/maike-mobile-shell.css");

describe("D-PROD-466 — barra de baixo", () => {
  it("a folga embaixo dos ícones é uma variável: 8px + área segura fora do celular; no celular, a área segura - 6px (mínimo 8px)", () => {
    const raiz = semComentarios(SHELL).match(/:root\s*\{([^}]*)\}/);
    expect(raiz?.[1]).toContain("--mk-tabbar-fundo: calc(8px + env(safe-area-inset-bottom, 0px))");
    expect(mediaCelularCom(SHELL, "--mk-tabbar-fundo")).toContain(
      "--mk-tabbar-fundo: max(8px, calc(env(safe-area-inset-bottom, 0px) - 6px))",
    );
    const barra = semComentarios(SHELL).match(/\.mk-tabbar\s*\{([^}]*)\}/)?.[1] || "";
    expect(barra).toContain("padding: 6px 8px var(--mk-tabbar-fundo)");
    expect(barra).not.toContain("env(");
  });

  it("o conteúdo e o que flutua acima da barra acompanham a altura dela (sem área segura: 66, 78 e 82px, como antes)", () => {
    const layout = ler("src/Layout.jsx");
    expect(layout).toContain('"mk-main--nav pb-[calc(58px+var(--mk-tabbar-fundo))]"');
    expect(layout).not.toContain("pb-[calc(66px+env(safe-area-inset-bottom))]");
    expect(ler("src/components/assistente/AssistenteFlutuante.jsx")).toContain(
      "bottom-[calc(70px+var(--mk-tabbar-fundo))]",
    );
    expect(ler("src/styles/base1-design-ajustes.css")).toContain("bottom: calc(74px + var(--mk-tabbar-fundo));");
    // Sem área segura a folga é 8px: 58 + 8 = 66, 70 + 8 = 78, 74 + 8 = 82 (os valores de antes).
    expect([58 + 8, 70 + 8, 74 + 8]).toEqual([66, 78, 82]);
  });
});

describe("D-PROD-466 — resumo e botões do mapa", () => {
  it("não somam a área segura de novo quando a barra de baixo está na tela", () => {
    const raiz = semComentarios(SHELL).match(/:root\s*\{([^}]*)\}/);
    expect(raiz?.[1]).toContain("--mk-area-baixo-livre: env(safe-area-inset-bottom, 0px)");
    expect(mediaCelularCom(SHELL, "mk-main--nav")).toMatch(/main\.mk-main--nav\s*\{\s*--mk-area-baixo-livre:\s*0px;?\s*\}/);
    for (const arquivo of ["src/styles/mapa-controles-v13.css", "src/styles/mapa-geral.css"]) {
      const css = semComentarios(ler(arquivo));
      expect(css, arquivo).not.toContain("env(safe-area-inset-bottom");
    }
    const v13 = semComentarios(ler("src/styles/mapa-controles-v13.css"));
    expect(v13.match(/var\(--mk-area-baixo-livre\)/g)).toHaveLength(4);
    expect(semComentarios(ler("src/styles/mapa-geral.css"))).toContain(
      "bottom: calc(var(--mk-mapa-gap, 10px) + 28px + var(--mk-area-baixo-livre));",
    );
  });
});

describe("D-PROD-466 — topo com o botão da sincronização", () => {
  it("o avatar fica na mesma linha e a coluna da esquerda tem a largura dos dois botões da direita", () => {
    const css = semComentarios(ler("src/styles/base1-design.css"));
    expect(css).toContain(
      'body.b1-tela .mk-mhdr:has(> [data-testid="botao-sincronizacao"] ~ [data-testid="botao-da-conta"]):not(#mk-padrao){grid-template-columns:90px minmax(0, 1fr) auto auto}',
    );
    expect(css).toContain('body.b1-tela .mk-mhdr > [data-testid="botao-sincronizacao"]:not(#mk-padrao){width:36px;min-width:36px}');
    // 36 (sincronização) + 10 (espaço) + 44 (avatar) = 90: o título continua no meio.
    expect(36 + 10 + 44).toBe(90);
    // D-PROD-524: o seletor usa o botão da conta; o antigo [aria-haspopup="menu"] não casava e o avatar descia.
    expect(css).not.toContain('~ [aria-haspopup="menu"]');
    expect(ler("src/Layout.jsx")).toContain('data-testid="botao-da-conta"');
    // A ordem no topo: sincronização antes do avatar (o seletor depende dela).
    const layout = ler("src/Layout.jsx");
    expect(layout.indexOf("<BotaoSincronizacao />\n          {botaoDaConta}")).toBeGreaterThan(-1);
  });
});
