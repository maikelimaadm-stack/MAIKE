/**
 * D-PROD-462 — Design System G3, fase 8: guarda dos CSS do DS e do tema.
 *   G1: cor literal (#hex, rgb(), hsl()) só em src/styles/ds-tokens.css; os outros ds-*.css usam var(--ds-*).
 *   G2: nenhuma sombra com `inset` (box-shadow e tokens de sombra), em nenhum ds-*.css.
 *   G3: nenhum gradiente em botão (regras de botão dos ds-*.css e tokens de botão).
 *   G4: o verificador pega o erro de verdade (CSS de exemplo com cada violação).
 *   G5: tema — preferência, localStorage, data-tema (complementa temaDesignSystemD462).
 *
 * Só olha valores de declaração: `.text-\[\#16a34a\]` no seletor é nome de classe, não cor.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CHAVE_TEMA,
  aplicarTema,
  iniciarTema,
  lerPreferenciaTema,
  salvarPreferenciaTema,
} from "@/lib/tema";

const DIR = join(process.cwd(), "src/styles");
const ARQUIVOS_DS = readdirSync(DIR).filter((f) => /^ds-.*\.css$/.test(f)).sort();
const ler = (/** @type {string} */ f) => readFileSync(join(DIR, f), "utf8");

const COR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
const SELETOR_BOTAO = /btn|button|botao|bot[aã]o|__round|redondo|__new|__close|mk-dial|mg-act-|pill-?btn|\[role="?button/i;

/**
 * Regras do CSS: seletor (já com os @media/@supports de fora) e declarações.
 * @param {string} css
 * @returns {{ seletor: string, decls: { prop: string, valor: string }[] }[]}
 */
function regras(css) {
  const limpo = css.replace(/\/\*[\s\S]*?\*\//g, "");
  /** @type {{ seletor: string, decls: { prop: string, valor: string }[] }[]} */
  const out = [];
  /** @type {string[]} */
  const pilha = [];
  let buf = "";
  for (const ch of limpo) {
    if (ch === "{") {
      pilha.push(buf.trim());
      buf = "";
    } else if (ch === "}") {
      const seletor = pilha.pop() ?? "";
      const decls = buf
        .split(";")
        .map((d) => d.trim())
        .filter((d) => d.includes(":"))
        .map((d) => {
          const i = d.indexOf(":");
          return { prop: d.slice(0, i).trim().toLowerCase(), valor: d.slice(i + 1).trim() };
        });
      if (decls.length) out.push({ seletor, decls });
      buf = "";
    } else {
      buf += ch;
    }
  }
  return out;
}

/** @param {string} css @param {{ tokens?: boolean }} [opcoes] @returns {string[]} */
function violacoes(css, { tokens = false } = {}) {
  /** @type {string[]} */
  const erros = [];
  for (const { seletor, decls } of regras(css)) {
    for (const { prop, valor } of decls) {
      const onde = `${seletor} { ${prop}: ${valor} }`;
      if (!tokens && COR_LITERAL.test(valor)) erros.push(`cor literal: ${onde}`);
      const ehSombra = prop === "box-shadow" || /^--[\w-]*-s\d$|^--[\w-]*sombra|^--[\w-]*shadow/.test(prop);
      if (ehSombra && /\binset\b/.test(valor)) erros.push(`inset na sombra: ${onde}`);
      const ehBotao = SELETOR_BOTAO.test(seletor) || /^--[\w-]*(?:btn|botao)/.test(prop);
      if (ehBotao && /gradient\(/i.test(valor)) erros.push(`gradiente em botão: ${onde}`);
    }
  }
  return erros;
}

describe("G1–G3: CSS do Design System", () => {
  it("existem os arquivos do DS, com ds-tokens.css entre eles", () => {
    expect(ARQUIVOS_DS).toContain("ds-tokens.css");
    expect(ARQUIVOS_DS.length).toBeGreaterThanOrEqual(5);
  });
  for (const arquivo of ARQUIVOS_DS) {
    it(`${arquivo}: sem cor literal fora dos tokens, sem inset, sem gradiente em botão`, () => {
      expect(violacoes(ler(arquivo), { tokens: arquivo === "ds-tokens.css" })).toEqual([]);
    });
  }
  it("os tokens de sombra existem e não têm inset", () => {
    const tokens = ler("ds-tokens.css");
    for (const s of ["s1", "s2", "s3"]) expect(tokens).toMatch(new RegExp(`--ds-${s}:`));
    const sombras = tokens.match(/--ds-s\d:[^;]+;/g) ?? [];
    expect(sombras.length).toBeGreaterThanOrEqual(3);
    for (const s of sombras) expect(s).not.toMatch(/\binset\b/);
  });
});

describe("G4: o verificador pega a violação", () => {
  it("cor literal em valor (mas não em seletor escapado)", () => {
    expect(violacoes(".x { color: #40DE63; }")).toHaveLength(1);
    expect(violacoes(".x { background: rgba(0, 0, 0, .1); }")).toHaveLength(1);
    expect(violacoes(".x { border-color: hsl(120 50% 50%); }")).toHaveLength(1);
    expect(violacoes("@media (min-width: 1px) { .x { color: #fff } }")).toHaveLength(1);
    expect(violacoes(".text-\\[\\#16a34a\\] { color: var(--ds-acento-texto); }")).toEqual([]);
    expect(violacoes(":root { --ds-acento: #40DE63; }", { tokens: true })).toEqual([]);
  });
  it("inset na sombra (a propriedade `inset:` de posição é permitida)", () => {
    expect(violacoes(".x { box-shadow: inset 0 1px 0 var(--ds-borda); }")).toHaveLength(1);
    expect(violacoes(":root { --ds-s1: inset 0 1px 0 var(--ds-borda); }", { tokens: true })).toHaveLength(1);
    expect(violacoes(".x { inset: 0 auto auto 0; }")).toEqual([]);
  });
  it("gradiente em botão", () => {
    expect(violacoes(".tb-btn--primary { background: linear-gradient(var(--ds-acento), var(--ds-acento-anel)); }")).toHaveLength(1);
    expect(violacoes(".mk-mhdr__round { background-image: radial-gradient(var(--ds-bg), transparent); }")).toHaveLength(1);
    expect(violacoes(":root { --b1-btn-salvar-grad: linear-gradient(var(--a), var(--b)); }")).toHaveLength(1);
    expect(violacoes(":root { --b1-btn-salvar-grad: none; }")).toEqual([]);
  });
});

describe("G5: tema", () => {
  /** @param {boolean} escuro */
  function simularSistema(escuro) {
    /** @type {Set<Function>} */
    const ouvintes = new Set();
    const mq = {
      matches: escuro,
      addEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => ouvintes.add(fn),
      removeEventListener: (/** @type {string} */ _t, /** @type {Function} */ fn) => ouvintes.delete(fn),
    };
    window.matchMedia = /** @type {any} */ (vi.fn(() => mq));
    return mq;
  }
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-tema");
    document.documentElement.removeAttribute("data-tema-preferencia");
  });
  afterEach(() => window.localStorage.clear());

  it("sem nada guardado: 'sistema', e o data-tema segue o aparelho", () => {
    simularSistema(false);
    expect(lerPreferenciaTema()).toBe("sistema");
    expect(aplicarTema()).toBe("claro");
    expect(document.documentElement.getAttribute("data-tema")).toBe("claro");
    expect(document.documentElement.getAttribute("data-tema-preferencia")).toBe("sistema");
  });
  it("escolha guardada no localStorage vale na próxima abertura", () => {
    simularSistema(false);
    window.localStorage.setItem(CHAVE_TEMA, "escuro");
    iniciarTema();
    expect(document.documentElement.getAttribute("data-tema")).toBe("escuro");
    expect(document.documentElement.getAttribute("data-tema-preferencia")).toBe("escuro");
  });
  it("valor inválido ao salvar vira 'sistema' e limpa a chave", () => {
    simularSistema(true);
    window.localStorage.setItem(CHAVE_TEMA, "claro");
    expect(salvarPreferenciaTema("roxo")).toBe("sistema");
    expect(window.localStorage.getItem(CHAVE_TEMA)).toBeNull();
    expect(document.documentElement.getAttribute("data-tema")).toBe("escuro");
  });
  it("troca feita em outra aba (evento storage) chega a esta", () => {
    simularSistema(false);
    iniciarTema();
    expect(document.documentElement.getAttribute("data-tema")).toBe("claro");
    window.localStorage.setItem(CHAVE_TEMA, "escuro");
    window.dispatchEvent(new StorageEvent("storage", { key: CHAVE_TEMA, newValue: "escuro" }));
    expect(document.documentElement.getAttribute("data-tema")).toBe("escuro");
  });
  it("o data-tema é sempre 'claro' ou 'escuro', nunca a preferência crua", () => {
    simularSistema(true);
    for (const p of ["sistema", "claro", "escuro"]) {
      salvarPreferenciaTema(p);
      expect(["claro", "escuro"]).toContain(document.documentElement.getAttribute("data-tema"));
    }
  });
});
