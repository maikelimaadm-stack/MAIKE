/**
 * D-PROD-498 — Celular: a cor cheia com os efeitos (sem o modelo claro e transparente).
 *   C1: no celular (até 767px) os tokens de vidro viram a superfície cheia e o desfoque some; o computador
 *       continua com o vidro de antes.
 *   C2: barras do mapa com vidro próprio (desenho, depósito, seleção de áreas, legenda, mover lotes) ficam
 *       cheias no celular pela classe `ds-cor-cheia` e `max-md:`.
 *   C3: o menu antigo de "mais opções" fica cheio no celular.
 *   C4: o movimento da chave continua com o vidro (o efeito fica no gesto).
 *   C5: o pacote da folha de ações antiga saiu do app (package.json, lock e Package.swift) e nada no código o usa;
 *       o menu do topo sem uso (useMenuDoTopo) saiu.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

function arquivos(/** @type {string} */ dir) {
  const out = [];
  for (const e of fs.readdirSync(path.join(RAIZ, dir), { withFileTypes: true })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...arquivos(rel));
    else if (/\.(jsx?|tsx?)$/.test(e.name)) out.push(rel);
  }
  return out;
}

describe("D-PROD-498 — cor cheia no celular", () => {
  it("C1: tokens de vidro viram superfície cheia só abaixo de 768px", () => {
    const css = semComentario(ler("src/styles/ds-vidro.css"));
    const bloco = css.match(/@media \(max-width: 767px\)\s*\{\s*html:not\(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3\)\s*\{([^}]*)\}/);
    expect(bloco).not.toBeNull();
    const corpo = bloco[1];
    for (const t of ["--ds-vidro", "--ds-vidro-barra", "--ds-vidro-baixo", "--ds-vidro-forte"]) {
      expect(corpo).toMatch(new RegExp(`${t}:\\s*var\\(--ds-superficie\\)`));
    }
    for (const t of ["--ds-blur", "--ds-blur-barra", "--ds-blur-cartao"]) {
      expect(corpo).toMatch(new RegExp(`${t}:\\s*none`));
    }
    expect(corpo).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });

  it("C2: barras do mapa com vidro próprio ficam cheias no celular", () => {
    const casos = [
      "src/components/mapa/MapaDesenho.jsx",
      "src/components/mapa/SelecaoDepositoMapa.jsx",
      "src/components/mapa/SelecaoAreasMapa.jsx",
      "src/components/mapa/MapaLegenda.jsx",
    ];
    for (const f of casos) {
      const fonte = ler(f);
      expect(fonte, f).toMatch(/ds-cor-cheia max-md:bg-\[var\(--ds-superficie\)\] max-md:backdrop-blur-none/);
    }
    expect(ler("src/pages/MapaGeral.jsx")).toMatch(/ds-cor-cheia max-md:bg-slate-900/);
  });

  it("C3: o menu antigo de mais opções fica cheio no celular", () => {
    const css = semComentario(ler("src/styles/maike-mobile-shell.css"));
    const regra = css.match(/\.mg-b1-glass-pop\.mg-mais-opcoes,\s*\.mk-menu[^{]*\{([^}]*)\}/);
    expect(regra).not.toBeNull();
    expect(regra[1]).toMatch(/background:\s*var\(--ds-superficie\)\s*!important/);
    expect(regra[1]).toMatch(/backdrop-filter:\s*none\s*!important/);
  });

  it("C4: o vidro continua no movimento da chave", () => {
    expect(ler("src/styles/maike-mobile-shell.css")).toMatch(/mk-sw-vidro/);
  });

  it("C5: o pacote da folha de ações antiga e o menu do topo sem uso saíram", () => {
    const pkg = JSON.parse(ler("package.json"));
    expect({ ...pkg.dependencies, ...pkg.devDependencies }).not.toHaveProperty("@capacitor/action-sheet");
    const lock = JSON.parse(ler("package-lock.json"));
    expect(lock.packages["node_modules/@capacitor/action-sheet"]).toBeUndefined();
    expect(ler("ios/App/CapApp-SPM/Package.swift")).not.toMatch(/CapacitorActionSheet/);
    const usam = arquivos("src").filter((f) => /@capacitor\/action-sheet|useMenuDoTopo/.test(semComentario(ler(f))));
    expect(usam).toEqual([]);
  });
});
