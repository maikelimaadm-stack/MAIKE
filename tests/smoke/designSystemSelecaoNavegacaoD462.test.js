/**
 * D-PROD-462 — Design System G3, fases 3 e 4.
 * Fase 3: status, avatares e toggles (chips de filtro e segmentados voltaram ao desenho de antes do DS).
 *   S1: ds-selecao.css existe, vem depois de ds-campos.css e antes de ds-legado.css.
 *   S2: sem cor literal, sem `inset` e sem gradiente; toda regra com os cinco ids.
 *   S3: ds-selecao.css não redesenha chips de filtro nem segmentados (pedido do proprietário).
 *   S4: <Badge> vira ponto + texto (.ds-selo + tom); avatar do card neutro; <Checkbox> marcado com .ds-check.
 *   S5: interruptor e caixa de seleção nos tokens (--ds-trilho, --ds-acento, --ds-acento-sobre).
 * Fase 4: menus, popovers, folhas, navegação e cabeçalhos.
 *   N1: ds-navegacao.css depois de ds-selecao.css; limpo como os outros (só .ds-menu/.ds-janela sem ids).
 *   N2: um cartão de menu só (borda, raio --ds-r-menu, --ds-s2; fundo de vidro desde a D-PROD-473); item escolhido
 *       neutro; destrutivo --ds-erro. Submenu do topo sem verde de fundo.
 *   N3: menu superior ativo = texto 600 + sublinhado verde de 2px; abas = cápsula --ds-superficie-3;
 *       barra de baixo ativa = traço verde em cima.
 *   N4: folha de baixo (vidro desde a D-PROD-473); <PopoverContent> e <DialogContent> com a caixa do DS (.ds-menu/.ds-janela).
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { Badge, tomDoSelo } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

const selecao = ler("src/styles/ds-selecao.css");
const navegacao = ler("src/styles/ds-navegacao.css");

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

/** Arquivos do Design System cobertos aqui. */
const ARQUIVOS = [["ds-selecao.css", selecao], ["ds-navegacao.css", navegacao]];

describe("S1: ordem dos imports", () => {
  it("ds-selecao depois de ds-campos e antes de ds-legado", () => {
    const imports = [...ler("src/index.css").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    const i = (/** @type {string} */ f) => imports.indexOf(`./styles/${f}`);
    expect(i("ds-selecao.css")).toBeGreaterThan(i("ds-campos.css"));
    expect(i("ds-navegacao.css")).toBeGreaterThan(i("ds-selecao.css"));
    expect(imports.at(-1)).toBe("./styles/ds-legado.css");
  });
});

describe("S2: arquivos limpos", () => {
  for (const [nome, css] of ARQUIVOS) {
    const limpo = semComentario(css);
    it(`${nome}: sem cor literal`, () => {
      expect(limpo).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![-\w])|rgba?\(|hsla?\(/);
    });
    it(`${nome}: sem inset e sem gradiente`, () => {
      expect(limpo).not.toMatch(/box-shadow:[^;]*\binset\b/);
      expect(limpo).not.toMatch(/gradient\(/);
    });
    it(`${nome}: regras com cinco ids`, () => {
      const seletores = [...limpo.matchAll(/([^{}@]+)\{/g)].map((m) => m[1].trim()).filter((s) => !/^media\b/.test(s) && !/^\.ds-(menu|janela)$/.test(s));
      expect(seletores.length).toBeGreaterThan(5);
      for (const s of seletores) expect(s).toContain(CINCO_IDS);
    });
  }
});

describe("S3: chips de filtro e segmentados no desenho de antes do DS", () => {
  it("ds-selecao.css não toca em chips, + Filtro nem segmentados", () => {
    const limpo = semComentario(selecao);
    for (const classe of [".b1-fr-chip", ".b1-fr-add", ".b1-fr-movel__chip", ".b1-fr-periodo__atalho", ".view-seg", ".mk-mapa-barra", ".mk-ll__seg"]) {
      expect(limpo).not.toContain(classe);
    }
  });
});

describe("S4: componentes", () => {
  it("Badge vira selo ponto + texto, com o tom vindo da cor pedida", () => {
    const { getByText } = render(
      React.createElement("div", null,
        React.createElement(Badge, { variant: "outline", className: "bg-emerald-100 text-emerald-800" }, "Restrito"),
        React.createElement(Badge, { variant: "outline", className: "bg-orange-100" }, "Acesso total"),
        React.createElement(Badge, { variant: "outline" }, "3"),
        React.createElement(Badge, { tom: "erro" }, "Bloqueada"),
      ),
    );
    expect(getByText("Restrito").className).toMatch(/\bds-selo\b.*\bds-selo--ok\b/);
    expect(getByText("Acesso total").className).toContain("ds-selo--aviso");
    expect(getByText("3").className).toContain("ds-selo--neutro");
    expect(getByText("Bloqueada").className).toContain("ds-selo--erro");
    expect(tomDoSelo("destructive", "")).toBe("erro");
    expect(tomDoSelo(undefined, "bg-violet-100")).toBe("info");
  });
  it("selo: fundo superfície, borda fina e ponto colorido", () => {
    const b = bloco(selecao, [".ds-selo)", CINCO_IDS]);
    expect(b).toContain("background: var(--ds-superficie) !important");
    expect(b).toContain("border: 1px solid var(--ds-borda) !important");
    expect(bloco(selecao, [".ds-selo--ok)"])).toContain("background: var(--ds-acento)");
  });
  it("status de Contas de acesso usa o selo", () => {
    const t = ler("src/components/usuarios/TabelaContasAcesso.jsx");
    expect(t).toMatch(/ds-selo ds-selo--ok[^>]*>Ativa</);
    expect(t).toMatch(/ds-selo ds-selo--neutro[^>]*>Inativa</);
  });
  it("avatar do card neutro", () => {
    expect(ler("src/components/cadastro/base1/Base1Cards.jsx")).toContain('className="b1-card__avatar ');
    const b = bloco(selecao, [".b1-card__avatar)"]);
    expect(b).toContain("background: var(--ds-superficie-3) !important");
  });
  it("Checkbox leva .ds-check", () => {
    const { getByLabelText } = render(React.createElement(Checkbox, { "aria-label": "marcar" }));
    expect(getByLabelText("marcar").className).toContain("ds-check");
  });
});

describe("S5: interruptor e caixa de seleção", () => {
  it("interruptor: trilho, acento e bolinha nos tokens", () => {
    expect(bloco(selecao, [".mk-ios-switch, .b1-switch)"])).toContain("--mk-toggle-track: var(--ds-trilho);");
    expect(bloco(selecao, [".mk-ios-switch.is-on"])).toContain("--mk-toggle-track: var(--ds-acento);");
    const tokens = ler("src/styles/ds-tokens.css");
    expect(tokens).toMatch(/:root\{[\s\S]*--ds-trilho:/);
    expect(tokens).toMatch(/\[data-tema="escuro"\]\{[\s\S]*--ds-trilho:/);
  });
  it("caixa marcada: acento com visto --ds-acento-sobre", () => {
    const b = bloco(selecao, [".mg-check.is-checked", ".ds-check[data-state=\"checked\"]"]);
    expect(b).toContain("background: var(--ds-acento) !important");
    expect(b).toContain("color: var(--ds-acento-sobre) !important");
  });
});

describe("N2: menus e popovers", () => {
  it("um cartão só: borda de luz, raio de menu, sombra da gota (D-PROD-478); o fundo é o vidro das opções (D-PROD-473, em ds-vidro.css)", () => {
    const b = bloco(navegacao, [".mk-menu", ".mk-topnav-sub", ".mg-b1-glass-pop:not(.mg-pill-select-panel)", ".b1ref .fpop"]);
    expect(b).not.toContain("background: var(--ds-superficie) !important");
    expect(b).toContain("border: 1px solid var(--ds-vidro-brilho) !important");
    expect(b).toContain("border-radius: var(--ds-r-menu) !important");
    expect(b).toContain("box-shadow: var(--ds-s-gota) !important");
    expect(b).not.toContain("backdrop-filter: none !important");
    const vidro = ler("src/styles/ds-vidro.css");
    expect(vidro).toContain("background: var(--ds-vidro-menu) !important");
    expect(vidro).toContain("backdrop-filter: var(--ds-blur-menu) !important");
  });
  it("escolhido neutro em 650; destrutivo em --ds-erro", () => {
    const esc = bloco(navegacao, ['[data-state="checked"]', ".mk-topnav-sub__item.is-on"]);
    expect(esc).toContain("var(--ds-superficie-3)");
    expect(esc).toContain("font-weight: 650 !important");
    expect(esc).not.toContain("acento");
    expect(bloco(navegacao, [".mg-b1-menuitem.is-danger"])).toContain("color: var(--ds-erro) !important");
  });
  it("submenu do topo marcado sem verde de fundo", () => {
    const layout = ler("src/Layout.jsx");
    expect(layout).toContain('className="mk-topnav-sub absolute');
    expect(layout).toMatch(/mk-topnav-sub__item[\s\S]{0,160}'is-on'/);
    expect(layout).not.toContain("bg-emerald-50 text-emerald-800");
    expect(layout).not.toContain("hover:bg-emerald-50");
  });
});

describe("N3: navegação", () => {
  it("menu superior: ativo 600 com sublinhado verde de 2px a 3px do pé", () => {
    expect(bloco(navegacao, ['.mk-topnav .mk-topnav-item[data-active="true"])'])).toContain("font-weight: 600 !important");
    const traco = bloco(navegacao, ['.mk-topnav-item[data-active="true"]):not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)::after']);
    expect(traco).toContain("height: 2px !important");
    expect(traco).toContain("bottom: 3px !important");
    expect(traco).toContain("background: var(--ds-acento) !important");
  });
  it("abas: cápsula, ativa em --ds-superficie-3 (sem verde, sem sublinhado)", () => {
    const b = bloco(navegacao, [".b1-panel-tab.is-active, .b1-panel-list__tab.is-active"]);
    expect(b).toContain("background: var(--ds-superficie-3) !important");
    expect(b).not.toContain("acento");
    expect(bloco(navegacao, [".b1-panel-tab.is-active):not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)::after"])).toContain("content: none !important");
  });
  // D-PROD-476: na barra de baixo (cápsula de vidro) a aba ativa fica verde, com a lente atrás; o traço verde saiu.
  // Na barra lateral do tablet o ativo continua em texto escuro.
  it("barra de baixo: ativo verde com a lente atrás (D-PROD-476); tablet em texto escuro", () => {
    expect(bloco(navegacao, [".mk-tabbar__item.is-active, .mk-rail__item.is-active"])).toContain("color: var(--ds-texto) !important");
    expect(bloco(navegacao, ["(.mk-tabbar__item.is-active):not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)"])).toContain("color: var(--ds-acento-texto) !important");
    const lente = bloco(navegacao, [".mk-tabbar__item.is-active):not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)::before"]);
    expect(lente).toContain("background: var(--ds-vidro-lente)");
    expect(lente).toContain("border-radius: var(--ds-r-pill)");
    expect(lente).not.toContain("--ds-acento");
  });
});

describe("N4: folhas e caixas padrão", () => {
  it("folha de baixo de vidro (D-PROD-473, em ds-vidro.css), raio 20 em cima, alça --ds-trilho", () => {
    const b = bloco(navegacao, [":where(.mk-sheet):not"]);
    expect(b).not.toContain("background: var(--ds-superficie) !important");
    expect(b).toContain("border-radius: var(--ds-r-painel) var(--ds-r-painel) 0 0 !important");
    expect(b).not.toContain("backdrop-filter: none !important");
    expect(ler("src/styles/ds-vidro.css")).toMatch(/:where\(\.mk-sheet, \.ds-janela\)[^{]*\{\s*background: var\(--ds-vidro-forte\) !important;/);
    expect(bloco(navegacao, [".mk-sheet__handle > span"])).toContain("var(--ds-trilho)");
  });
  it("PopoverContent e DialogContent com a caixa do DS", () => {
    const pop = ler("src/components/ui/popover.jsx");
    expect(pop).toContain('"ds-menu ');
    expect(pop).not.toMatch(/border-slate-200 bg-white/);
    const dlg = ler("src/components/ui/dialog.jsx");
    expect(dlg).toContain('"ds-janela ');
    expect(dlg).not.toMatch(/sm:rounded-lg|\bshadow-lg\b/);
    expect(dlg).toContain("font-bold leading-none tracking-[-0.02em] text-[color:var(--ds-texto)]");
    expect(bloco(navegacao, [".ds-janela"])).toContain("box-shadow: var(--ds-s3)");
    expect(bloco(navegacao, [".ds-menu"])).toContain("box-shadow: var(--ds-s2)");
  });
  it("tokens novos nos dois temas", () => {
    const tokens = ler("src/styles/ds-tokens.css");
    expect(tokens).toMatch(/:root\{[\s\S]*--ds-s-folha:/);
    expect(tokens).toMatch(/\[data-tema="escuro"\]\{[\s\S]*--ds-s-folha:/);
  });
});
