/** ios-nativo.css: toda regra vive sob `html.plataforma-ios` (Web e Android não mudam). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(process.cwd(), "src/styles/ios-nativo.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Preâmbulos (antes de cada `{`) das regras. */
const preambulos = css
  .split("{")
  .slice(0, -1)
  .map((trecho) => trecho.split("}").pop().trim())
  .filter(Boolean);

/** Separa por vírgula só no nível zero (ignora as de dentro de :is(...) / :not(...)). */
function separar(seletor) {
  const partes = [];
  let nivel = 0;
  let atual = "";
  for (const c of seletor) {
    if (c === "(") nivel++;
    if (c === ")") nivel--;
    if (c === "," && nivel === 0) {
      partes.push(atual.trim());
      atual = "";
    } else atual += c;
  }
  partes.push(atual.trim());
  return partes.filter(Boolean);
}

describe("ios-nativo.css", () => {
  it("tem regras", () => {
    expect(preambulos.length).toBeGreaterThan(20);
  });

  it("não usa at-rules (nada fora do escopo html.plataforma-ios)", () => {
    expect(preambulos.filter((p) => p.startsWith("@"))).toEqual([]);
  });

  it("todo seletor começa por html.plataforma-ios", () => {
    const fora = preambulos.flatMap(separar).filter((s) => !/^html\.plataforma-ios(?![\w-])/.test(s));
    expect(fora).toEqual([]);
  });

  it("não força fundo nos contêineres do mapa nem em html/body/#root/main", () => {
    const proibidos = /(^|[\s>+~,])(#root|main|\.mk-mapa(-area)?|\[data-mapa-vivo\])(?![\w-])/;
    const seletores = preambulos.flatMap(separar).map((s) => s.replace(/^html\.plataforma-ios\s*/, ""));
    expect(seletores.filter((s) => proibidos.test(` ${s}`))).toEqual([]);
    // html / body só carregam fonte, nunca fundo.
    expect(css).not.toMatch(/(?:^|\n)html\.plataforma-ios(?:\s+body)?\s*\{[^}]*background/);
  });
});
