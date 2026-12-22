/**
 * D-PROD-462 — Design System G3, fase 0: tokens e tema claro/escuro.
 *   T1: ds-tokens.css tem o claro em :root e o escuro em [data-tema="escuro"], e vem primeiro em index.css;
 *       ds-legado.css vem por último e não tem cor literal.
 *   T2: preferência 'sistema' | 'claro' | 'escuro', padrão 'sistema', guardada no localStorage, data-tema no <html>.
 *   T3: index.html aplica o data-tema antes do primeiro desenho, com a mesma chave.
 *   T4: o seletor de tema está no menu do usuário (o mesmo no celular e no computador).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAVE_TEMA,
  PREFERENCIA_PADRAO,
  aplicarTema,
  iniciarTema,
  lerPreferenciaTema,
  resolverTema,
  salvarPreferenciaTema,
} from "@/lib/tema";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

/** Simula o prefers-color-scheme do aparelho. */
function simularSistema(/** @type {boolean} */ escuro) {
  /** @type {Set<Function>} */
  const ouvintes = new Set();
  const mq = {
    matches: escuro,
    addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => ouvintes.add(fn),
    removeEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => ouvintes.delete(fn),
  };
  vi.stubGlobal("matchMedia", vi.fn(() => mq));
  window.matchMedia = /** @type {any} */ (globalThis).matchMedia;
  return {
    mudar(/** @type {boolean} */ novo) {
      mq.matches = novo;
      ouvintes.forEach((fn) => fn({ matches: novo }));
    },
  };
}

describe("T1: tokens", () => {
  const tokens = ler("src/styles/ds-tokens.css");
  const legado = ler("src/styles/ds-legado.css");
  const index = ler("src/index.css");

  it("claro em :root e escuro em [data-tema=\"escuro\"]", () => {
    expect(tokens).toMatch(/:root\s*\{[^}]*--ds-acento:#34C759/);
    expect(tokens).toMatch(/\[data-tema="escuro"\]\s*\{[^}]*--ds-bg:#000000/);
    for (const nome of ["bg", "superficie", "borda", "texto", "acento", "acento-sobre", "s1", "vidro"]) {
      expect(tokens).toContain(`--ds-${nome}:`);
    }
  });
  it("ds-tokens é o primeiro import e ds-legado o último", () => {
    const imports = [...index.matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    expect(imports[0]).toBe("./styles/ds-tokens.css");
    expect(imports.at(-1)).toBe("./styles/ds-legado.css");
  });
  it("ds-legado.css sem cor literal", () => {
    const semComentario = legado.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(semComentario).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
});

describe("T2: preferência e data-tema", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-tema");
  });
  afterEach(() => window.localStorage.clear());

  it("padrão é 'sistema' e segue o aparelho", () => {
    simularSistema(true);
    expect(PREFERENCIA_PADRAO).toBe("sistema");
    expect(lerPreferenciaTema()).toBe("sistema");
    expect(aplicarTema()).toBe("escuro");
    expect(document.documentElement.getAttribute("data-tema")).toBe("escuro");
  });
  it("resolverTema", () => {
    expect(resolverTema("claro", true)).toBe("claro");
    expect(resolverTema("escuro", false)).toBe("escuro");
    expect(resolverTema("sistema", false)).toBe("claro");
    expect(resolverTema("sistema", true)).toBe("escuro");
  });
  it("escolha manual fica guardada e vence o aparelho", () => {
    simularSistema(false);
    salvarPreferenciaTema("escuro");
    expect(window.localStorage.getItem(CHAVE_TEMA)).toBe("escuro");
    expect(document.documentElement.getAttribute("data-tema")).toBe("escuro");
    salvarPreferenciaTema("claro");
    expect(document.documentElement.getAttribute("data-tema")).toBe("claro");
    salvarPreferenciaTema("sistema");
    expect(window.localStorage.getItem(CHAVE_TEMA)).toBeNull();
  });
  it("valor estranho no armazenamento vira 'sistema'", () => {
    window.localStorage.setItem(CHAVE_TEMA, "roxo");
    expect(lerPreferenciaTema()).toBe("sistema");
  });
  it("com 'sistema', acompanha a troca do aparelho; com escolha manual, não", () => {
    const sis = simularSistema(false);
    iniciarTema();
    expect(document.documentElement.getAttribute("data-tema")).toBe("claro");
    sis.mudar(true);
    expect(document.documentElement.getAttribute("data-tema")).toBe("escuro");
    salvarPreferenciaTema("claro");
    sis.mudar(true);
    expect(document.documentElement.getAttribute("data-tema")).toBe("claro");
  });
});

describe("T3: index.html sem piscar", () => {
  const html = ler("index.html");
  it("script inline no <head> põe o data-tema com a mesma chave", () => {
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toContain(`localStorage.getItem("${CHAVE_TEMA}")`);
    expect(head).toContain("prefers-color-scheme: dark");
    expect(head).toContain('setAttribute("data-tema"');
    expect(head.indexOf("data-tema")).toBeLessThan(html.indexOf("/src/main.jsx"));
  });
});

describe("T4: seletor no menu do usuário", () => {
  const layout = ler("src/Layout.jsx");
  it("Sistema / Claro / Escuro na folha da Conta e em Configurações", () => {
    // D-PROD-729: a folha do celular traz o tema; no computador ele fica em Configurações › Aparência, com as mesmas opções.
    const menuDaConta = ler("src/lib/conta/menuDaConta.js");
    expect(layout).toMatch(/itens=\{itensDaConta\}/);
    expect(ler("src/lib/configuracoes/categorias.js")).toContain("...OPCOES_DO_TEMA.map(");
    expect(menuDaConta).toContain('testId: "seletor-tema"');
    expect(menuDaConta).toContain("OPCOES_DO_TEMA");
    expect(menuDaConta).toMatch(/valor: "sistema", [^\n]*"Sistema"[\s\S]*valor: "claro", [^\n]*"Claro"[\s\S]*valor: "escuro", [^\n]*"Escuro"/);
    expect(layout).not.toMatch(/isAppNativo\(\)[^\n]*tema/);
  });
});
