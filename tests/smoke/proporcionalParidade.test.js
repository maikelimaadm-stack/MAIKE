/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — paridade do PROPORCIONAL entre o app e o servidor.
 *
 * O app (src/domain/rebanho/proporcional.js) e o servidor (backend/src/modules/rebanhoLedger/proporcional.js) têm de
 * repartir as cabeças entre as origens do MESMO jeito — o arquivo é o mesmo, byte a byte.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as app from "@/domain/rebanho/proporcional";

const servidor = await import("../../backend/src/modules/rebanhoLedger/proporcional.js");

/** Gerador com semente fixa (mulberry32): o mesmo sorteio em toda execução. */
const sorteador = (semente) => {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const resultado = (mod, origens, q) => {
  try {
    return { ok: mod.repartirProporcional(origens, q) };
  } catch (e) {
    return { codigo: e.codigo, detalhes: e.detalhes };
  }
};

describe("proporcional — o app e o servidor dão o mesmo resultado", () => {
  it("o arquivo é o mesmo, byte a byte", () => {
    const a = readFileSync(resolve(process.cwd(), "src/domain/rebanho/proporcional.js"), "utf8");
    const s = readFileSync(resolve(process.cwd(), "backend/src/modules/rebanhoLedger/proporcional.js"), "utf8");
    expect(a).toBe(s);
  });

  it("o exemplo do plano: 100 / 50 / 1 e tirar 10 → 7 / 3 / 0, nos dois", () => {
    const origens = [
      { origem_id: "A", saldo: 100, data_entrada: "2026-01-10" },
      { origem_id: "B", saldo: 50, data_entrada: "2026-02-10" },
      { origem_id: "N", saldo: 1, data_entrada: "2026-03-10" },
    ];
    for (const mod of [app, servidor]) {
      expect(mod.repartirProporcional(origens, 10).map((p) => p.quantidade)).toEqual([7, 3, 0]);
    }
  });

  it("casos-limite e erros: mesmo resultado e mesmo código", () => {
    const casos = [
      [[{ origem_id: "a", saldo: 5 }], 5],
      [[{ origem_id: "a", saldo: 5 }], 6],
      [[{ origem_id: "a", saldo: 5 }], 0],
      [[{ origem_id: "a", saldo: -1 }], 1],
      [[{ origem_id: "a", saldo: 1 }, { origem_id: "a", saldo: 1 }], 1],
      [[{ origem_id: "a", saldo: 1, data_entrada: null }, { origem_id: "b", saldo: 1, data_entrada: "2026-01-01" }], 1],
      [[{ origem_id: "x", saldo: 1, numero_entrada: "10" }, { origem_id: "y", saldo: 1, numero_entrada: "9" }], 1],
      [[], 1],
    ];
    for (const [origens, q] of casos) expect(resultado(app, origens, q)).toEqual(resultado(servidor, origens, q));
  });

  it("1000 casos sorteados (semente fixa): soma = Q, ninguém acima do saldo, servidor = app", () => {
    const rnd = sorteador(397);
    let conferidos = 0;
    for (let caso = 0; caso < 1000; caso += 1) {
      const n = 1 + Math.floor(rnd() * 8);
      const origens = Array.from({ length: n }, (_, i) => ({
        origem_id: `o${caso}-${i}`,
        saldo: Math.floor(rnd() * 4) === 0 ? 0 : 1 + Math.floor(rnd() * 500),
        data_entrada: rnd() < 0.15 ? null : `2026-0${1 + Math.floor(rnd() * 9)}-1${Math.floor(rnd() * 9)}`,
        numero_entrada: rnd() < 0.1 ? null : String(1 + Math.floor(rnd() * 40)),
      }));
      const total = origens.reduce((t, o) => t + o.saldo, 0);
      if (!total) continue;
      const q = 1 + Math.floor(rnd() * total);
      const a = app.repartirProporcional(origens, q);
      const s = servidor.repartirProporcional(origens, q);
      expect(a).toEqual(s);
      expect(a.reduce((t, p) => t + p.quantidade, 0)).toBe(q);
      for (const p of a) expect(p.quantidade).toBeLessThanOrEqual(p.saldo);
      conferidos += 1;
    }
    expect(conferidos).toBeGreaterThan(900);
  });
});
