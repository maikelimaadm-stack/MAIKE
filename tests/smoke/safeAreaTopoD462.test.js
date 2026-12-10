/**
 * D-PROD-462 — Área segura do topo no aparelho com entalhe (combinado com a equipe do app nativo).
 *   S1: o viewport-fit=cover, que faz env(safe-area-inset-*) valer, é ligado só no app do iPhone
 *       (src/lib/nativo/areaSeguraIos.js, D-PROD-461); o index.html fica sem ele, então site e Android não mudam.
 *   S2: a casca do app (Layout) continua com a classe safe-area-top e a regra
 *       `.safe-area-top { padding-top: env(safe-area-inset-top) }`, que empurra o cabeçalho para baixo do entalhe.
 *   S3: no celular não há par Cancelar/Salvar embaixo (D-PROD-467): o ✓ e o ✕ ficam no cabeçalho, que já
 *       desce abaixo da área segura do topo (S2).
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

  it("S3: sem par Cancelar/Salvar embaixo; o ✓ e o ✕ ficam no cabeçalho (D-PROD-467)", () => {
    expect(ler("src/styles/ds-vidro.css")).not.toContain("ds-barra-baixo");
    const layout = ler("src/Layout.jsx");
    expect(layout).not.toContain("ds-barra-baixo");
    expect(layout).toMatch(/className="mk-mhdr mk-mhdr--edit md:hidden"/);
  });
});
