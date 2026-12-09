/**
 * D-PROD-502 — Base1 no padrão do iPhone, peça 2.
 *   C1: a chave desenhada pela página tem as medidas da chave do iPhone (51×31, bolinha redonda a 2px da borda);
 *       as telas Base1 não têm medida própria.
 *   C2: a barra de cima do sistema só aceita um cabeçalho no alto da tela (o teste de comportamento é o T3b de
 *       `topoDosEditoresD484`).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CENTRO_MAXIMO_DO_TOPO } from "@/lib/nativo/useTopoNativoIos";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

describe("D-PROD-502 — Base1 no padrão do iPhone", () => {
  it("C1: a chave da página tem as medidas da chave do iPhone, igual em toda tela", () => {
    const css = ler("src/styles/mk-toggles.css");
    expect(css).toMatch(/:root \{ --mk-toggle-w: 51px; --mk-toggle-h: 31px; \}/);
    expect(css).toMatch(/--mk-toggle-inset: 2px;/);
    expect(css).toMatch(/--mk-toggle-thumb-w: calc\(var\(--mk-toggle-h\) - var\(--mk-toggle-inset\) \* 2\);/);
    expect(css).toMatch(/height: var\(--mk-toggle-thumb-w\) !important;/);
    expect(ler("src/styles/base1-design-tokens.css")).not.toMatch(/--mk-toggle-[wh]:/);
  });

  it("C2: o limite do meio da barra de cima fica no alto da tela", () => {
    expect(CENTRO_MAXIMO_DO_TOPO).toBeGreaterThanOrEqual(110);
    expect(CENTRO_MAXIMO_DO_TOPO).toBeLessThanOrEqual(200);
  });
});
