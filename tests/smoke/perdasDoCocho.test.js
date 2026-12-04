/**
 * D-PROD-443 — cocho, fatia 6: a perda (descarte da sobra) por cocho e por motivo no período
 * (domínio puro do app, src/domain/suplementacao/perdasDoCocho.js).
 *
 * Os campos `perda_*` são os que o servidor grava no lançamento (o custo/kg do ciclo anterior);
 * o motivo é o `sobra_motivo_descarte` do lançamento.
 */
import { describe, it, expect } from "vitest";
import { perdasDoPeriodo } from "@/domain/suplementacao/perdasDoCocho";

/** Lançamento com perda (formato da tela: campos no topo). */
const lanc = (id, ponto, dia, kg, motivo, custoKg, extra = {}) => ({
  id,
  ponto_suplementacao_id: ponto,
  ponto_nome: ponto === "c1" ? "Cocho 1" : ponto === "c2" ? "Cocho 2" : null,
  data_lancamento: dia,
  sobra_descartada_kg: kg,
  sobra_motivo_descarte: motivo,
  perda_descarte_kg: kg,
  perda_custo_kg: custoKg,
  perda_valor: custoKg === null ? null : Number((kg * custoKg).toFixed(4)),
  situacao: "ativo",
  ...extra,
});

const EVENTOS = [
  lanc("e1", "c1", "2027-06-01", 30, "MOLHADO", 2),
  lanc("e2", "c1", "2027-06-10", 10, "MOFADO", 2.5),
  lanc("e3", "c2", "2027-06-05", 20, "MOLHADO", 1.5),
  lanc("e4", "c2", "2027-06-20T10:00:00.000Z", 5, "SUJO", 3),
];

describe("D-PROD-443 — perdasDoPeriodo", () => {
  it("sem perda nenhuma: tudo zero", () => {
    expect(perdasDoPeriodo([])).toEqual({ totalKg: 0, totalValor: 0, semCustoKg: 0, porCocho: [], porMotivo: [] });
    expect(perdasDoPeriodo(null)).toEqual({ totalKg: 0, totalValor: 0, semCustoKg: 0, porCocho: [], porMotivo: [] });
    // Lançamento sem descarte (ou com 0) não entra.
    expect(perdasDoPeriodo([{ id: "x", ponto_suplementacao_id: "c1", data_lancamento: "2027-06-01", perda_descarte_kg: 0 }, { id: "y" }]).totalKg).toBe(0);
  });

  it("dois cochos e três motivos, ordenados por kg (depois id / motivo)", () => {
    const r = perdasDoPeriodo(EVENTOS);
    expect(r.totalKg).toBe(65);
    expect(r.totalValor).toBe(60 + 25 + 30 + 15);
    expect(r.semCustoKg).toBe(0);
    expect(r.porCocho).toEqual([
      { ponto_suplementacao_id: "c1", ponto_nome: "Cocho 1", kg: 40, valor: 85, semCustoKg: 0 },
      { ponto_suplementacao_id: "c2", ponto_nome: "Cocho 2", kg: 25, valor: 45, semCustoKg: 0 },
    ]);
    expect(r.porMotivo).toEqual([
      { motivo: "MOLHADO", kg: 50, valor: 90, semCustoKg: 0 },
      { motivo: "MOFADO", kg: 10, valor: 25, semCustoKg: 0 },
      { motivo: "SUJO", kg: 5, valor: 15, semCustoKg: 0 },
    ]);
  });

  it("empate de kg: id do cocho e motivo em ordem crescente", () => {
    const r = perdasDoPeriodo([lanc("a", "c2", "2027-06-01", 10, "SUJO", 1), lanc("b", "c1", "2027-06-01", 10, "EMPEDRADO", 1)]);
    expect(r.porCocho.map((c) => c.ponto_suplementacao_id)).toEqual(["c1", "c2"]);
    expect(r.porMotivo.map((m) => m.motivo)).toEqual(["EMPEDRADO", "SUJO"]);
  });

  it("período inclusive pelo dia de data_lancamento", () => {
    const r = perdasDoPeriodo(EVENTOS, { de: "2027-06-05", ate: "2027-06-20" });
    expect(r.totalKg).toBe(35);
    expect(r.porCocho).toEqual([
      { ponto_suplementacao_id: "c2", ponto_nome: "Cocho 2", kg: 25, valor: 45, semCustoKg: 0 },
      { ponto_suplementacao_id: "c1", ponto_nome: "Cocho 1", kg: 10, valor: 25, semCustoKg: 0 },
    ]);
    expect(perdasDoPeriodo(EVENTOS, { de: "2027-06-11" }).totalKg).toBe(5);
    expect(perdasDoPeriodo(EVENTOS, { ate: "2027-06-04" }).totalKg).toBe(30);
    // Com período, o lançamento sem dia válido fica fora; sem período, entra.
    const semDia = lanc("z", "c1", null, 7, "SUJO", 1);
    expect(perdasDoPeriodo([semDia], { ate: "2027-12-31" }).totalKg).toBe(0);
    expect(perdasDoPeriodo([semDia]).totalKg).toBe(7);
  });

  it("cancelado fica fora", () => {
    const r = perdasDoPeriodo([...EVENTOS, lanc("e5", "c1", "2027-06-12", 100, "MOLHADO", 2, { situacao: "cancelado" })]);
    expect(r.totalKg).toBe(65);
    expect(r.porCocho[0]).toEqual({ ponto_suplementacao_id: "c1", ponto_nome: "Cocho 1", kg: 40, valor: 85, semCustoKg: 0 });
  });

  it("sem custo: kg em semCustoKg, valor soma só o conhecido (null quando nada tem custo)", () => {
    const r = perdasDoPeriodo([lanc("a", "c1", "2027-06-01", 12, "EMPEDRADO", null), lanc("b", "c1", "2027-06-02", 8, "MOLHADO", 2), lanc("c", "c2", "2027-06-03", 3, "EMPEDRADO", null)]);
    expect(r.totalKg).toBe(23);
    expect(r.totalValor).toBe(16);
    expect(r.semCustoKg).toBe(15);
    expect(r.porCocho).toEqual([
      { ponto_suplementacao_id: "c1", ponto_nome: "Cocho 1", kg: 20, valor: 16, semCustoKg: 12 },
      { ponto_suplementacao_id: "c2", ponto_nome: "Cocho 2", kg: 3, valor: null, semCustoKg: 3 },
    ]);
    expect(r.porMotivo).toEqual([
      { motivo: "EMPEDRADO", kg: 15, valor: null, semCustoKg: 15 },
      { motivo: "MOLHADO", kg: 8, valor: 16, semCustoKg: 0 },
    ]);
    expect(perdasDoPeriodo([lanc("a", "c1", "2027-06-01", 12, "SUJO", null)]).totalValor).toBeNull();
  });

  it("sem perda_valor usa kg × perda_custo_kg; aceita texto (Decimal) e a linha do banco { id, dados }", () => {
    const r = perdasDoPeriodo([
      { id: "r1", dados: { ponto_suplementacao_id: "c1", ponto_nome: "Cocho 1", data_lancamento: "2027-06-01", perda_descarte_kg: "2.5", perda_custo_kg: "1.2", sobra_motivo_descarte: "MOFADO" } },
      { id: "r2", ponto_suplementacao_id: "c1", data_lancamento: "2027-06-02", perda_descarte_kg: 1, perda_valor: "4", sobra_motivo_descarte: null },
      { id: "r3", dados: { ponto_suplementacao_id: "c1", data_lancamento: "2027-06-03", perda_descarte_kg: 9, situacao: "cancelado" } },
    ]);
    expect(r.totalKg).toBe(3.5);
    expect(r.totalValor).toBe(7);
    expect(r.porCocho).toEqual([{ ponto_suplementacao_id: "c1", ponto_nome: "Cocho 1", kg: 3.5, valor: 7, semCustoKg: 0 }]);
    expect(r.porMotivo).toEqual([
      { motivo: "MOFADO", kg: 2.5, valor: 3, semCustoKg: 0 },
      { motivo: null, kg: 1, valor: 4, semCustoKg: 0 },
    ]);
  });

  it("arredonda kg e valor em 4 casas", () => {
    const r = perdasDoPeriodo([lanc("a", "c1", "2027-06-01", 0.1, "SUJO", null, { perda_custo_kg: 1 / 3, perda_valor: null }), lanc("b", "c1", "2027-06-01", 0.2, "SUJO", null, { perda_custo_kg: 1 / 3, perda_valor: null })]);
    expect(r.totalKg).toBe(0.3);
    expect(r.totalValor).toBe(0.1);
  });
});
