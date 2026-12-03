/**
 * Etapa 3C (D-PROD-413) — fechamento do cocho com linhas ANTIGAS (só `lote_id`, sem `posicao_id`).
 *
 * A entrada de animais (`/lotes`) não traz mais as cabeças. A ponderação por tempo começaria o rebanho em zero e o
 * fechamento gravaria participação e consumo zero; sem as cabeças, ela não devolve alocação e o fechamento cai no
 * rateio pelas cabeças gravadas na própria linha (`cabecas_na_area`).
 */
import { describe, expect, it } from "vitest";

import { calcularConsumoLotesPonderadoPorTempo, calcularFechamentoDePeriodo } from "@/components/utils/consumoUtils";

const evento = { id: "ev1", empresa_id: "e1", data_lancamento: "2026-10-01", quantidade_total_kg: 1000, sobra_kg: 0, total_cabecas_afetadas: 100, area_id: "a1" };
const lotesDoEvento = [
  { id: "s1", suplementacao_evento_id: "ev1", lote_id: "L1", cabecas_na_area: 60 },
  { id: "s2", suplementacao_evento_id: "ev1", lote_id: "L2", cabecas_na_area: 40 },
];

describe("Etapa 3C — fechamento legado sem as cabeças da entrada", () => {
  it("entrada sem quantidade_cabecas: sem alocação ponderada (lista vazia)", () => {
    const alocacoes = calcularConsumoLotesPonderadoPorTempo({
      evento, diasPeriodo: 10, consumoTotal: 900, todosLotesSupl: lotesDoEvento,
      lotesAtivos: [{ id: "L1", empresa_id: "e1" }, { id: "L2", empresa_id: "e1" }], movimentacoes: [],
    });
    expect(alocacoes).toEqual([]);
  });

  it("o fechamento cai no rateio pelas cabeças da linha: nenhum consumo zero gravado", () => {
    const alocacoes = calcularConsumoLotesPonderadoPorTempo({
      evento, diasPeriodo: 10, consumoTotal: 900, todosLotesSupl: lotesDoEvento,
      lotesAtivos: [{ id: "L1", empresa_id: "e1" }, { id: "L2", empresa_id: "e1" }], movimentacoes: [],
    });
    const f = calcularFechamentoDePeriodo({ evento, diasPeriodo: 10, sobraFinal: 100, lotesDoEvento, alocacoes });
    const porId = Object.fromEntries(f.patchesDeLote.map((p) => [p.id, p.patch]));
    expect(porId.s1.percentual_consumo_lote ?? porId.s1.percentual_participacao ?? null).not.toBe(0);
    const totais = f.patchesDeLote.map((p) => Object.entries(p.patch).filter(([k]) => /consumo/.test(k)).map(([, v]) => Number(v)));
    for (const valores of totais) expect(valores.some((v) => v > 0)).toBe(true);
  });

  it("com as cabeças (dados antigos que ainda as tenham), a ponderação continua", () => {
    const alocacoes = calcularConsumoLotesPonderadoPorTempo({
      evento, diasPeriodo: 10, consumoTotal: 900, todosLotesSupl: lotesDoEvento,
      lotesAtivos: [{ id: "L1", empresa_id: "e1", quantidade_cabecas: 60 }, { id: "L2", empresa_id: "e1", quantidade_cabecas: 40 }], movimentacoes: [],
    });
    expect(alocacoes.length).toBe(2);
    expect(alocacoes.every((a) => a.percentualParticipacao > 0)).toBe(true);
  });
});
