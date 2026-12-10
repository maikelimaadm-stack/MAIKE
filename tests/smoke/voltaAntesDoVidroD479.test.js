/**
 * D-PROD-479 — o visual volta ao de antes do vidro líquido (desfaz as D-PROD-473, D-PROD-476 e D-PROD-478).
 *   R1: os arquivos do toque e do movimento do DS saíram, e ninguém os chama.
 *   R2: os tokens do vidro líquido saíram; ficam os do Design System da D-PROD-462.
 *   R3: desfoque (backdrop-filter) só no arquivo das barras; botões, menus e opções são sólidos.
 *   R4: o movimento das telas de cadastro é o da D-PROD-165 (sem as marcas da gota).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(__dirname, "../..");
const existe = (/** @type {string} */ f) => fs.existsSync(path.join(RAIZ, f));
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const ESTILOS = fs
  .readdirSync(path.join(RAIZ, "src/styles"))
  .filter((f) => f.startsWith("ds-") && f.endsWith(".css"))
  .map((f) => `src/styles/${f}`);

describe("D-PROD-479 — volta ao visual de antes do vidro líquido", () => {
  it("R1: saem o toque e o movimento do DS, e ninguém os chama", () => {
    expect(existe("src/styles/ds-movimento.css")).toBe(false);
    expect(existe("src/lib/tema/toque.js")).toBe(false);
    expect(ler("src/index.css")).not.toMatch(/ds-movimento/);
    expect(ler("src/lib/tema/index.js")).not.toMatch(/toque/);
    expect(ler("index.html")).not.toMatch(/data-ds-toque/);
  });

  it("R2: os tokens do vidro líquido saíram; os do Design System ficam", () => {
    const tokens = ler("src/styles/ds-tokens.css");
    for (const t of [
      "--ds-vidro-botao",
      "--ds-vidro-menu",
      "--ds-vidro-brilho",
      "--ds-vidro-lente",
      "--ds-vidro-aceso",
      "--ds-blur-botao",
      "--ds-blur-menu",
      "--ds-s-vidro",
      "--ds-s-gota",
      "--ds-dur-gota",
      "--ds-curva-gota",
      "--ds-mola",
    ]) {
      expect(tokens, t).not.toContain(t);
    }
    for (const t of ["--ds-vidro:", "--ds-vidro-barra:", "--ds-vidro-baixo:", "--ds-blur:"]) {
      expect(tokens, t).toContain(t);
    }
  });

  it("R3: desfoque só no arquivo das barras; nenhum estilo do DS usa os tokens que saíram", () => {
    for (const f of ESTILOS) {
      const css = semComentario(ler(f));
      // fora do arquivo das barras, o DS só TIRA o desfoque (backdrop-filter: none), nunca põe
      if (f !== "src/styles/ds-vidro.css") {
        for (const m of css.matchAll(/backdrop-filter\s*:\s*([^;}]+)/g)) expect(m[1].trim(), f).toMatch(/^none( !important)?$/);
      }
      expect(css, f).not.toMatch(/--ds-(vidro-(botao|menu|brilho|lente|aceso)|blur-(botao|menu)|s-(vidro|gota))\b/);
      expect(css, f).not.toMatch(/data-ds-toque|data-mk-nasceu|ds-gota-/);
    }
    // botões redondos, opções e menus não entram no arquivo do vidro
    const vidro = semComentario(ler("src/styles/ds-vidro.css"));
    for (const s of [".mk13-btn", ".mk-dial__fab", ".mk-menu", ".ds-menu", ".mk-topnav-sub"]) {
      expect(vidro, s).not.toContain(s);
    }
  });

  it("R4: o movimento das telas de cadastro é o da D-PROD-165", () => {
    const js = ler("src/components/cadastro/base1/movimentoBase1.js");
    expect(js).not.toMatch(/data-mk-nasceu|botaoDoToque|tema\/toque/);
  });
});
