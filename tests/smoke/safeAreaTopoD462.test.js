/**
 * D-PROD-462 — Área segura do topo no aparelho com entalhe (combinado com a equipe do app nativo).
 *   S1: o viewport-fit=cover, que faz env(safe-area-inset-*) valer, é ligado só no app do iPhone
 *       (src/lib/nativo/areaSeguraIos.js, D-PROD-461); o index.html fica sem ele, então site e Android não mudam.
 *   S2: a casca do app (Layout) continua com a classe safe-area-top e a regra
 *       `.safe-area-top { padding-top: env(safe-area-inset-top) }`, que empurra o cabeçalho para baixo do entalhe.
 *   S3: a barra de baixo Cancelar/Salvar do celular continua respeitando a área segura de baixo.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const raiz = path.resolve(__dirname, "../..");
const ler = (f) => fs.readFileSync(path.join(raiz, f), "utf8");

describe("Área segura do topo (D-PROD-462)", () => {
  it("S1: viewport-fit=cover só no app do iPhone (D-PROD-461), fora do index.html", () => {
    const html = ler("index.html");
    const meta = html.match(/<meta\s+name="viewport"\s+content="([^"]*)"/);
    expect(meta).not.toBeNull();
    expect(meta[1]).not.toMatch(/viewport-fit/);
    expect(ler("src/lib/nativo/areaSeguraIos.js")).toMatch(/viewport-fit=cover/);
  });

  it("S2: casca do app com padding-top da área segura do topo", () => {
    const layout = ler("src/Layout.jsx");
    expect(layout).toMatch(/safe-area-top flex flex-col/);
    expect(layout).toMatch(/\.safe-area-top\s*\{\s*padding-top:\s*env\(safe-area-inset-top\)/);
  });

  it("S3: barra de baixo Cancelar/Salvar respeita a área segura de baixo", () => {
    const css = ler("src/styles/ds-vidro.css");
    const i = css.indexOf(":where(.ds-barra-baixo):");
    expect(i).toBeGreaterThan(-1);
    expect(css.slice(i, i + 400)).toMatch(/bottom:\s*calc\([^)]*env\(safe-area-inset-bottom/);
  });
});
