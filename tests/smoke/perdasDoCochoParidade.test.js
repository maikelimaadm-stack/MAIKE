/**
 * D-PROD-443 (fatia 6 do cocho) — paridade da PERDA do cocho no período.
 *
 * A tela (src/domain/suplementacao/perdasDoCocho.js) e o servidor
 * (backend/src/modules/suplementacaoEventos/perdasDoCocho.js) têm cópias idênticas de `perdasDoPeriodo`
 * (o servidor não importa de src/). As duas têm de dar o MESMO resultado. Mesmo padrão de
 * leituraComoAjusteParidade.
 */
import { describe, it, expect } from "vitest";
import * as app from "@/domain/suplementacao/perdasDoCocho";

const srv = await import("../../backend/src/modules/suplementacaoEventos/perdasDoCocho.js");

const EVENTOS = [
  { id: "e1", ponto_suplementacao_id: "c1", ponto_nome: "Cocho 1", data_lancamento: "2027-06-01", perda_descarte_kg: 30, perda_custo_kg: 2, perda_valor: 60, sobra_motivo_descarte: "MOLHADO" },
  { id: "e2", ponto_suplementacao_id: "c1", data_lancamento: "2027-06-10T08:00:00.000Z", perda_descarte_kg: "10", perda_custo_kg: "2.5", perda_valor: null, sobra_motivo_descarte: "MOFADO" },
  { id: "e3", dados: { ponto_suplementacao_id: "c2", ponto_nome: "Cocho 2", data_lancamento: "2027-06-05", perda_descarte_kg: 20, perda_custo_kg: null, perda_valor: null, sobra_motivo_descarte: "EMPEDRADO" } },
  { id: "e4", ponto_suplementacao_id: "c2", data_lancamento: "2027-06-20", perda_descarte_kg: 5, perda_valor: 15, sobra_motivo_descarte: "SUJO", situacao: "cancelado" },
  { id: "e5", ponto_suplementacao_id: null, data_lancamento: null, perda_descarte_kg: 1 / 3, perda_custo_kg: 1 / 7 },
  { id: "e6", ponto_suplementacao_id: "c3", data_lancamento: "2027-06-07", perda_descarte_kg: 0, perda_valor: 0 },
  { id: "e7", ponto_suplementacao_id: "c3", data_lancamento: "2027-06-07", perda_descarte_kg: -4 },
  { id: "e8", ponto_suplementacao_id: "c3", data_lancamento: "2027-06-07", perda_descarte_kg: "abc" },
  null,
  "x",
];

describe("perdasDoCocho — o app e o servidor dão o mesmo resultado", () => {
  it("exporta as mesmas funções e o arquivo é o mesmo", async () => {
    expect(Object.keys(srv).sort()).toEqual(Object.keys(app).sort());
    const { readFileSync } = await import("node:fs");
    const { fileURLToPath } = await import("node:url");
    const ler = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
    expect(ler("../../backend/src/modules/suplementacaoEventos/perdasDoCocho.js")).toBe(ler("../../src/domain/suplementacao/perdasDoCocho.js"));
  });

  it("perdasDoPeriodo (com e sem período, cancelado, sem custo, linha do banco, entradas ruins)", () => {
    const periodos = [undefined, {}, { de: "2027-06-05" }, { ate: "2027-06-05" }, { de: "2027-06-01", ate: "2027-06-10" }, { de: "2027-07-01", ate: "2027-07-31" }, { de: null, ate: null }];
    for (const lista of [EVENTOS, EVENTOS.slice(0, 3), [], null, undefined, "x"]) {
      for (const periodo of periodos) {
        expect(app.perdasDoPeriodo(lista, periodo), JSON.stringify({ lista, periodo })).toEqual(srv.perdasDoPeriodo(lista, periodo));
      }
    }
  });
});
