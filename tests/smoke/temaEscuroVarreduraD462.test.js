// D-PROD-462, fase 7 — varredura de cores fixas para tokens --ds-* (tema escuro em todas as telas).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "src/styles");
const ler = (/** @type {string} */ f) => readFileSync(join(DIR, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const antigos = readdirSync(DIR).filter((f) => f.endsWith(".css") && !f.startsWith("ds-"));
const todos = antigos.map((f) => semComentario(ler(f))).join("\n");

describe("fase 7 — CSS antigos com tokens", () => {
  it("os verdes viram --ds-acento / --ds-acento-texto / --ds-acento-anel (sobra só o que está em var de reserva ou degradê)", () => {
    // Verdes do sistema que não podem mais aparecer como cor direta de fundo/texto/borda.
    const verdes = /(?:background(?:-color)?|color|border(?:-[a-z]+)*)\s*:\s*(?:#40de63|#15803d|#16a34a|#32d65e|#36c956|#22c55e|#00a859|#166534)\b/gi;
    expect(todos.match(verdes) ?? []).toEqual([]);
  });
  it("os tokens novos existem nos dois temas", () => {
    const tokens = ler("ds-tokens.css");
    for (const nome of ["texto-forte", "superficie-suave", "aviso-fundo", "aviso-texto", "aviso-borda", "info-fundo", "info-borda", "realce"]) {
      expect(tokens.match(new RegExp(`--ds-${nome}:`, "g"))?.length, nome).toBe(2);
    }
    expect(tokens).toMatch(/\[data-tema="escuro"\]\s*\{[^}]*--ds-tw-500:/);
  });
});

describe("fase 7 — classes de cor do Tailwind no escuro", () => {
  const escuro = semComentario(ler("ds-tema-escuro.css"));
  it("sem cor literal, só var(--ds-*)", () => {
    // `\#` escapado no nome da classe (ex.: .bg-\[\#FAFCFE\]) é seletor, não cor.
    expect(escuro).not.toMatch(/(?<!\\)#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });
  it("toda regra só vale com data-tema=\"escuro\" (o claro não muda)", () => {
    const seletores = escuro.match(/[^{}]+(?=\{)/g) ?? [];
    expect(seletores.length).toBeGreaterThan(20);
    for (const s of seletores.flatMap((x) => x.split(","))) expect(s.trim()).toMatch(/^html\[data-tema="escuro"\] /);
    expect(escuro).toMatch(/\.bg-white\s*[,{]/);
  });
  it("slate/gray do Tailwind e os neutros --mkq-* seguem a escala escura (ds-legado.css)", () => {
    const legado = ler("ds-legado.css");
    expect(legado).toMatch(/--mkq-tw-slate-500: var\(--ds-tw-500\);/);
    expect(legado).toMatch(/--mkq-tw-gray-900: var\(--ds-tw-900\);/);
    expect(legado).toMatch(/--mkq-0f172a: var\(--ds-texto\);/);
  });
  it("fundo escuro com texto branco (bg-slate-600/800/900) continua escuro no tema escuro", () => {
    const regra = escuro.match(/([^{}]*\.bg-slate-600,[^{}]*)\{([^}]*)\}/);
    expect(regra, "regra com .bg-slate-600").toBeTruthy();
    for (const cls of [".bg-slate-600", ".bg-slate-800", ".bg-slate-900"]) {
      expect(regra[1]).toContain(`html[data-tema="escuro"] ${cls}`);
    }
    expect(regra[2]).toMatch(/background-color:\s*var\(--ds-superficie-3\)/);
  });

  it("index.css importa ds-tema-escuro.css antes da ponte ds-legado.css", () => {
    const index = readFileSync(join(process.cwd(), "src/index.css"), "utf8");
    expect(index.indexOf("ds-tema-escuro.css")).toBeGreaterThan(0);
    expect(index.indexOf("ds-tema-escuro.css")).toBeLessThan(index.indexOf("ds-legado.css"));
  });
});
