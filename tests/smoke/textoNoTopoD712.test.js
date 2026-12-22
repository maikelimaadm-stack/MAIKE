// @vitest-environment jsdom
/**
 * D-PROD-712 — nenhum módulo lê `t()` ao ser carregado: o texto ficaria preso no idioma daquele instante, e trocar o
 * idioma não mudaria a tela. Rótulo de lista fixa é getter (`get label() { return t(...) }`) ou função.
 */
import { expect, it, vi } from "vitest";

const lidos = vi.hoisted(() => ({ lista: /** @type {string[]} */ ([]) }));

vi.mock("@/lib/i18n/estado", async (original) => {
  const real = /** @type {any} */ (await original());
  return {
    ...real,
    t: (/** @type {any[]} */ ...args) => {
      const linha = (new Error().stack ?? "").split("\n").find((l) => l.includes("/src/")) ?? "";
      lidos.lista.push(`${args[0]} em ${linha.replace(/.*\/src\//, "src/").replace(/\)$/, "")}`);
      return real.t(...args);
    },
  };
});

it("carregar todos os módulos da interface não lê nenhum texto", async () => {
  const modulos = import.meta.glob(["../../src/**/*.{js,jsx}", "!../../src/main.jsx"]);
  const comErro = [];
  for (const [nome, carregar] of Object.entries(modulos)) {
    try {
      await carregar();
    } catch (e) {
      comErro.push(`${nome}: ${String(e).slice(0, 120)}`);
    }
  }
  expect(comErro).toEqual([]);
  expect(lidos.lista).toEqual([]);
}, 300_000);
