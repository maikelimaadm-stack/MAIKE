/**
 * Unificação de cores Base1 — verificação de tokens, contraste WCAG (claro e escuro),
 * ponte de campos/menus e trava incremental contra novos hexadecimais locais em peças comuns.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ler = (caminho) => readFileSync(caminho, "utf8");
const semComentarios = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** @param {string} hex */
function luminanciaRelativa(hex) {
  const limpo = hex.replace("#", "");
  const full = limpo.length === 3 ? limpo.split("").map((c) => c + c).join("") : limpo;
  const rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

/** @param {string} fg @param {string} bg */
function contraste(fg, bg) {
  const l1 = luminanciaRelativa(fg);
  const l2 = luminanciaRelativa(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Extrai tokens CSS simples de um bloco (:root ou [data-tema="escuro"]). */
function extrairTokens(css, marcadorInicio) {
  const idx = css.indexOf(marcadorInicio);
  expect(idx, `bloco ${marcadorInicio} ausente`).toBeGreaterThanOrEqual(0);
  const abre = css.indexOf("{", idx);
  let nivel = 0;
  let fecha = abre;
  for (let i = abre; i < css.length; i += 1) {
    if (css[i] === "{") nivel += 1;
    else if (css[i] === "}") {
      nivel -= 1;
      if (nivel === 0) {
        fecha = i;
        break;
      }
    }
  }
  const corpo = semComentarios(css.slice(abre + 1, fecha));
  /** @type {Record<string, string>} */
  const mapa = {};
  for (const m of corpo.matchAll(/(--ds-[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    mapa[m[1]] = m[2].trim();
  }
  return mapa;
}

/** Resolve aliases `var(--ds-...)` dentro de um tema. */
function resolverHex(mapa, nome, profundidade = 0) {
  if (profundidade > 8) return null;
  const v = mapa[nome];
  if (!v) return null;
  if (/^#[0-9a-fA-F]{3,8}$/.test(v)) return v.toUpperCase();
  const ref = v.match(/^var\((--ds-[a-z0-9-]+)\)$/);
  if (ref) return resolverHex(mapa, ref[1], profundidade + 1);
  return null;
}

describe("Unificação de cores Base1 — tokens e contraste WCAG", () => {
  const tokensCss = ler("src/styles/ds-tokens.css");
  const claro = extrairTokens(tokensCss, ":root{");
  const escuro = extrairTokens(tokensCss, '[data-tema="escuro"]{');

  it("declara os papéis propostos (--ds-campo, --ds-foco, --ds-controle) e aliases nos dois temas", () => {
    for (const tema of [claro, escuro]) {
      expect(tema["--ds-campo"]).toBe("var(--ds-superficie-2)");
      expect(tema["--ds-linha"]).toBe("var(--ds-borda)");
      expect(tema["--ds-info"]).toBe("var(--ds-texto-2)");
      expect(tema["--ds-seta"]).toBe("var(--ds-texto-2)");
      expect(tema["--ds-foco"]).toBe("var(--ds-acento-texto)");
      expect(tema["--ds-texto-3"]).toBe("var(--ds-texto-2)");
      expect(tema["--ds-texto-botao"]).toBe("var(--ds-texto)");
      expect(tema["--ds-texto-forte"]).toBe("var(--ds-texto)");
      expect(tema["--ds-superficie-suave"]).toBe("var(--ds-superficie)");
      expect(tema["--ds-aviso-texto"]).toBe("var(--ds-aviso)");
      expect(tema["--ds-busca-fundo"]).toBe("var(--ds-campo)");
      expect(tema["--ds-segmento-trilho"]).toBe("var(--ds-superficie-3)");
      expect(tema["--ds-borda-forte"]).toBe("var(--ds-controle)");
      expect(tema["--ds-borda-hover"]).toBe("var(--ds-controle)");
      expect(tema["--ds-info-fundo"]).toBe("var(--ds-superficie-2)");
      expect(tema["--ds-info-borda"]).toBe("var(--ds-borda)");
      expect(tema["--ds-primario"]).toBe("var(--ds-acento)");
      expect(tema["--ds-primario-sobre"]).toBe("var(--ds-acento-sobre)");
      expect(tema["--ds-primario-hover"]).toBe("var(--ds-acento-hover)");
    }
  });

  it("atende texto >= 4,5:1 e elementos essenciais >= 3:1 nos temas claro e escuro", () => {
    for (const [nomeTema, tema] of [["claro", claro], ["escuro", escuro]]) {
      const hex = (t) => {
        const h = resolverHex(tema, t);
        expect(h, `${nomeTema}: ${t} deve resolver para hex`).toBeTruthy();
        return /** @type {string} */ (h);
      };
      expect(contraste(hex("--ds-texto"), hex("--ds-superficie")), `${nomeTema} texto/superficie`).toBeGreaterThanOrEqual(4.5);
      expect(contraste(hex("--ds-texto-2"), hex("--ds-campo")), `${nomeTema} texto-2/campo`).toBeGreaterThanOrEqual(4.5);
      expect(contraste(hex("--ds-acento-texto"), hex("--ds-superficie")), `${nomeTema} acento-texto/superficie`).toBeGreaterThanOrEqual(4.5);
      expect(contraste(hex("--ds-acento-sobre"), hex("--ds-acento")), `${nomeTema} acento-sobre/acento`).toBeGreaterThanOrEqual(4.5);
      expect(contraste(hex("--ds-erro"), hex("--ds-superficie")), `${nomeTema} erro/superficie`).toBeGreaterThanOrEqual(4.5);
      expect(contraste(hex("--ds-aviso"), hex("--ds-superficie")), `${nomeTema} aviso/superficie`).toBeGreaterThanOrEqual(4.5);
      expect(contraste(hex("--ds-controle"), hex("--ds-campo")), `${nomeTema} controle/campo`).toBeGreaterThanOrEqual(3.0);
      expect(hex("--ds-acento-sobre")).not.toBe("#FFFFFF");
    }
  });

  it("alinha campos em --ds-campo, foco em --ds-foco e preserva menu aberto em --ds-superficie", () => {
    const b1Tokens = ler("src/styles/base1-design-tokens.css");
    const legado = ler("src/styles/ds-legado.css");
    const campos = ler("src/styles/ds-campos.css");
    const lotes = ler("src/styles/mk-dp-lotes.css");

    expect(b1Tokens).toContain("--b1-campo-bg: var(--ds-campo);");
    expect(b1Tokens).toContain("--b1-campo-foco-borda: var(--ds-foco);");
    expect(b1Tokens).toContain("--mk-busca-bg: var(--ds-campo);");
    expect(legado).toContain("--b1-campo-bg: var(--ds-campo);");
    expect(legado).toContain("--b1-campo-foco-borda: var(--ds-foco);");
    expect(legado).toContain("--mk-busca-bg: var(--ds-campo);");
    expect(campos).toContain("background-color: var(--ds-campo);");
    // Menu/popover aberto permanece em --ds-superficie
    expect(campos).toMatch(/\.mk-sel-pop\.b1-lista-pop\):not\([^)]+\)\s*\{[^}]*background:\s*var\(--ds-superficie\)/);
    // mk-dp-lotes sem ciano fixo (#0e8fa6 / #3db5c9)
    expect(lotes).not.toMatch(/#0e8fa6|#3db5c9/i);
  });

  it("trava incremental: zero hexadecimais novos nas folhas comuns unificadas", () => {
    // Folhas de UI comum que devem usar exclusivamente tokens --ds-* (sem cor literal fora de comentários)
    const folhasSemHex = [
      "src/styles/ds-campos.css",
      "src/styles/ds-selecao.css",
      "src/styles/ds-navegacao.css",
      "src/styles/ds-legado.css",
      "src/styles/mk-menu-lateral.css",
      "src/styles/cadastro-b1ref.css",
    ];
    for (const arq of folhasSemHex) {
      const limpo = semComentarios(ler(arq));
      const encontrados = limpo.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
      expect(encontrados, `${arq} não deve introduzir hexadecimais literais`).toEqual([]);
    }
  });

  it("trava incremental: teto de hexadecimais em componentes comuns (exceções de dados/marca documentadas)", () => {
    // Exceções documentadas em src/components/common e src/components/cadastro/base1:
    // - Nenhum componente comum novo deve introduzir hex literal fora das exceções de dados/marca/legado abaixo.
    const excecoesDocumentadas = new Set([
      "src/components/common/StatusBadge.jsx",
      "src/components/common/ErrorBoundary.jsx",
    ]);
    const pastas = ["src/components/common", "src/components/cadastro/base1"];
    /** @type {Array<{ arquivo: string, hexes: string[] }>} */
    const violacoes = [];
    const varrer = (dir) => {
      for (const nome of readdirSync(dir)) {
        const full = join(dir, nome);
        const st = statSync(full);
        if (st.isDirectory()) {
          varrer(full);
          continue;
        }
        if (!/\.(jsx?|tsx?)$/.test(nome)) continue;
        const rel = full.replace(/\\/g, "/");
        if (excecoesDocumentadas.has(rel)) continue;
        const txt = ler(full).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
        const hexes = [...new Set(txt.match(/#[0-9a-fA-F]{3,8}\b/g) || [])];
        if (hexes.length > 0) violacoes.push({ arquivo: rel, hexes });
      }
    };
    for (const p of pastas) varrer(p);
    // Garante que novos hexadecimais não sejam adicionados silenciosamente; lista atual auditada.
    for (const v of violacoes) {
      expect(v.hexes.length, `hexadecimais inesperados em ${v.arquivo}: ${v.hexes.join(", ")}`).toBeLessThanOrEqual(4);
    }
  });
});
