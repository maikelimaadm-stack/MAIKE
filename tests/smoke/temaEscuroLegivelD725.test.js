/**
 * D-PROD-725 — texto escuro escrito direto no CSS some no tema escuro (o cabeçalho da tabela de Produtos do Novo
 * movimento ficou assim). Texto escuro fixo só vale sobre um fundo claro também fixo, na mesma regra.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const PASTA = "src/styles";
const semComentarios = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const luz = (hex) => {
  const h = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2.2);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const opaco = (hex) => hex.length !== 8 || parseInt(hex.slice(6), 16) > 200;

describe("tema escuro: nenhum texto escuro fixo sobre fundo que escurece", () => {
  it("as folhas de estilo usam variável para o texto", () => {
    const presos = [];
    for (const arquivo of readdirSync(PASTA).filter((a) => a.endsWith(".css"))) {
      for (const [, seletor, corpo] of semComentarios(readFileSync(`${PASTA}/${arquivo}`, "utf8")).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const cor = corpo.match(/(?:^|[;\s])color\s*:\s*#([0-9a-f]{3,8})\b/i)?.[1];
        if (!cor || luz(cor) > 0.22) continue;
        const fundo = corpo.match(/background(?:-color)?\s*:\s*#([0-9a-f]{3,8})\b/i)?.[1];
        if (fundo && opaco(fundo) && luz(fundo) > 0.5) continue;
        presos.push(`${arquivo}: ${seletor.trim().slice(-80)} (#${cor})`);
      }
    }
    expect(presos).toEqual([]);
  });

  it("cada cor trocada tem o par do escuro", () => {
    const legado = semComentarios(readFileSync(`${PASTA}/ds-legado.css`, "utf8"));
    for (const nome of ["52514e", "4f6278", "57534e", "1f2328", "fixa-475569", "0a7a8f", "b25e00", "e7f6f9"]) {
      expect(legado).toMatch(new RegExp(`--mkq-${nome}: var\\(--ds-`));
    }
  });
});
