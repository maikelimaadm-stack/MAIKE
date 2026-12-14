/**
 * D-PROD-538 — datas e peso dos lançamentos de manejo.
 *
 *  R1. A data padrão do lançamento no bebedouro é o dia do relógio do aparelho: às 22h30 no Brasil não abre com
 *      o dia seguinte (o dia em UTC do `toISOString`).
 *  R2. O histórico de suplementação lê o dia pelos números do texto (sem fuso): "2026-12-01" é 01/12 e cai em
 *      dezembro; o consumo esperado do gráfico vem do lançamento do mesmo dia (ano incluído); o histórico do
 *      depósito mostra 01/12/2026.
 *  R3. Mover: o peso médio da categoria é a média ponderada pelas cabeças (sem os grupos sem peso); a quantidade
 *      de cabeças só aceita número inteiro.
 *  R4. Mudança de categoria: linha marcada incompleta e quantidade com casa decimal recusam com aviso.
 */
import React from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import FormularioLancamentoBebedouro from "@/components/bebedouros/FormularioLancamentoBebedouro";
import HistoricoDepositoSuplementacao from "@/components/suplementacao/HistoricoDepositoSuplementacao";
import {
  diaDoLancamento,
  juntarConsumoEsperado,
  montarSerieConsumoDiario,
  montarSerieMensal,
  rotuloDiaMes,
  rotuloMesAno,
} from "@/components/suplementacao/suplementacaoResumoUtils";
import {
  agruparCategoriasParaMover,
  pesoMedioPonderadoDaCategoria,
  quantidadeDeCabecasDigitada,
} from "@/components/lotes/FormularioMovimentacaoLote";
import { conferirLinhasDaMudanca } from "@/components/lotes/FormularioMudancaCategoria";

vi.mock("@/services/mapaCacheService", () => ({
  getMapaCachedData: vi.fn(async () => [
    { id: "m1", empresa_id: "emp-1", local_estoque_destino: "loc-1", data_movimentacao: "2026-12-01", tipo_detalhado: "transferencia_recebida", quantidade: 100, produto_nome: "SAL" },
  ]),
  refreshMapaCacheEntry: vi.fn(async () => []),
}));

const TZ_ORIGINAL = process.env.TZ;
beforeAll(() => { process.env.TZ = "America/Sao_Paulo"; });
afterAll(() => {
  if (TZ_ORIGINAL === undefined) delete process.env.TZ;
  else process.env.TZ = TZ_ORIGINAL;
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("empresa_selecionada_id", "emp-1");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const comQuery = (ui) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

describe("R1 — data padrão do bebedouro no dia local", () => {
  it("às 22h30 de 11/12 no Brasil (01h30 UTC de 12/12) abre com 2026-12-11", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-12T01:30:00.000Z"));
    const { container } = comQuery(<FormularioLancamentoBebedouro bebedouro={{ id: "beb-1", nome: "B1" }} onSaved={() => {}} onCancel={() => {}} />);
    const oculto = container.querySelector('input[type="hidden"]');
    expect(oculto).not.toBeNull();
    expect(oculto.value).toBe("2026-12-11");
  });
});

describe("R2 — dias da suplementação sem fuso", () => {
  it("lê o dia pelos números do texto", () => {
    expect(diaDoLancamento("2026-12-01")).toBe("2026-12-01");
    expect(diaDoLancamento("2026-12-01T12:00:00.000Z")).toBe("2026-12-01");
    expect(diaDoLancamento("")).toBe("");
    expect(rotuloDiaMes("2026-12-01")).toBe("01/12");
    expect(rotuloMesAno("2026-12-01")).toBe(rotuloMesAno("2026-12-31"));
    expect(rotuloMesAno("2026-12-01")).not.toBe(rotuloMesAno("2026-11-30"));
  });

  it("a série diária mostra 01/12 e o mês do dia 1 é dezembro", () => {
    const registros = [
      { data_lancamento: "2026-11-30", consumo_por_cabeca_dia_kg: 0.1, consumo_total_lote_periodo_kg: 10 },
      { data_lancamento: "2026-12-01", consumo_por_cabeca_dia_kg: 0.2, consumo_total_lote_periodo_kg: 20 },
    ];
    const serie = montarSerieConsumoDiario(registros);
    expect(serie.map((p) => p.data)).toEqual(["30/11", "01/12"]);
    expect(serie.map((p) => p.dia)).toEqual(["2026-11-30", "2026-12-01"]);
    const mensal = montarSerieMensal(registros);
    expect(mensal).toHaveLength(2);
    const dez = mensal.find((m) => m.mes === rotuloMesAno("2026-12-15"));
    expect(dez?.totalKg).toBe(20);
  });

  it("o esperado do gráfico vem do lançamento do mesmo dia, não do mesmo dd/mm de outro ano", () => {
    const registros = [
      { data_lancamento: "2025-12-01", consumo_esperado_pv_lote_kg: 900, cabecas_na_area: 100 },
      { data_lancamento: "2026-12-01", consumo_esperado_pv_lote_kg: 300, cabecas_na_area: 100 },
    ];
    const serie = montarSerieConsumoDiario(registros);
    const comEsperado = juntarConsumoEsperado(serie, registros);
    expect(comEsperado.map((p) => p.esperado)).toEqual([9, 3]);
  });

  it("o histórico do depósito mostra 01/12/2026 (não 30/11)", async () => {
    const { findByText, queryByText } = comQuery(<HistoricoDepositoSuplementacao deposito={{ id: "dep-1", local_estoque_id: "loc-1" }} />);
    expect(await findByText("01/12/2026")).toBeInTheDocument();
    expect(queryByText("30/11/2026")).toBeNull();
  });
});

describe("R3 — Mover: peso ponderado e cabeças inteiras", () => {
  it("média ponderada pelas cabeças, ignorando grupo sem peso", () => {
    const lotes = [
      { quantidade_cabecas: 10, peso_medio_kg: 300 },
      { quantidade_cabecas: 30, peso_medio_kg: 400 },
      { quantidade_cabecas: 20, peso_medio_kg: 0 },
      { quantidade_cabecas: 5 },
    ];
    expect(pesoMedioPonderadoDaCategoria(lotes)).toBe(375);
    expect(pesoMedioPonderadoDaCategoria([{ quantidade_cabecas: 5 }])).toBe(0);
    expect(pesoMedioPonderadoDaCategoria([{ quantidade_cabecas: 1, peso_medio_kg: 300 }, { quantidade_cabecas: 2, peso_medio_kg: 301 }])).toBe(300.67);
  });

  it("o agrupamento por categoria usa a média ponderada, não o peso do primeiro grupo", () => {
    const grupos = agruparCategoriasParaMover([
      { categoria: "BOI", quantidade_cabecas: 10, peso_medio_kg: 300 },
      { categoria: "BOI", quantidade_cabecas: 30, peso_medio_kg: 400 },
    ]);
    const boi = Object.values(grupos)[0];
    expect(boi.quantidade_total).toBe(40);
    expect(boi.peso_medio).toBe(375);
  });

  it("a quantidade de cabeças só aceita inteiro até o máximo", () => {
    expect(quantidadeDeCabecasDigitada("", 10)).toBe("");
    expect(quantidadeDeCabecasDigitada("7", 10)).toBe(7);
    expect(quantidadeDeCabecasDigitada("10", 10)).toBe(10);
    expect(quantidadeDeCabecasDigitada("2.5", 10)).toBeNull();
    expect(quantidadeDeCabecasDigitada("2,5", 10)).toBeNull();
    expect(quantidadeDeCabecasDigitada("-1", 10)).toBeNull();
    expect(quantidadeDeCabecasDigitada("11", 10)).toBeNull();
  });
});

describe("R4 — Mudança de categoria recusa linha incompleta e decimal", () => {
  const boi = { chave: "boi", nome: "BOI", total: 10 };
  const vaca = { chave: "vaca", nome: "VACA", total: 5 };

  it("nenhuma marcada → aviso", () => {
    expect(conferirLinhasDaMudanca([], {}).erro).toMatch(/Marque pelo menos uma categoria/);
  });

  it("linha marcada sem destino ou sem quantidade não é descartada: recusa tudo", () => {
    const r = conferirLinhasDaMudanca([boi, vaca], { boi: { quantidade: "3", para: "c1" }, vaca: { quantidade: "", para: "c2" } });
    expect(r.validos).toBeNull();
    expect(r.erro).toMatch(/Complete a linha de VACA/);
    expect(conferirLinhasDaMudanca([boi], { boi: { quantidade: "3", para: "" } }).erro).toMatch(/Complete a linha de BOI/);
  });

  it("2,5 e 2.5 não viram 2: recusa", () => {
    expect(conferirLinhasDaMudanca([boi], { boi: { quantidade: "2.5", para: "c1" } }).erro).toMatch(/número inteiro/);
    expect(conferirLinhasDaMudanca([boi], { boi: { quantidade: "2,5", para: "c1" } }).erro).toMatch(/número inteiro/);
  });

  it("zero e acima do total recusam; linhas completas seguem com a quantidade inteira", () => {
    expect(conferirLinhasDaMudanca([boi], { boi: { quantidade: "0", para: "c1" } }).erro).toMatch(/maior que zero/);
    expect(conferirLinhasDaMudanca([boi], { boi: { quantidade: "11", para: "c1" } }).erro).toMatch(/passa do total/);
    const ok = conferirLinhasDaMudanca([boi, vaca], { boi: { quantidade: "3", para: "c1" }, vaca: { quantidade: "5", para: "c2" } });
    expect(ok.erro).toBeNull();
    expect(ok.validos.map((v) => [v.grupo.chave, v.quantidade])).toEqual([["boi", 3], ["vaca", 5]]);
  });
});
