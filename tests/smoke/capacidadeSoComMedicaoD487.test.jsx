/**
 * D-PROD-487 — a capacidade estimada pelo capim só aparece depois da 1ª medição do pasto pela régua.
 *  - pasto nunca medido: sem capacidade (nem estimada), só o aviso para medir (`TEXTO_SEM_CAPACIDADE`);
 *  - 1 medição pela régua no último ano (365 dias): a estimada (D-PROD-475);
 *  - não contam: medição de outro pasto, de mais de 1 ano, do futuro, ou que não é pela régua;
 *  - a digitada no cadastro e a medida (par de medições) continuam valendo como antes;
 *  - vale no plano do pasto, nos Detalhes e nas cores de ocupação do mapa.
 * D-PROD-490: a estimada usa o número do cadastro da cultura para a situação do capim marcada (aqui, verde: 51).
 * Contas conferidas à mão. Dados sintéticos.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const {
  TEXTO_SEM_CAPACIDADE, capacidadeDoPasto, capacidadesDaFazenda, faltaParaCapacidade, medicoesDoPasto,
} = await import("@/domain/pastagem/capacidadeDoPasto");
const { planoDoPasto } = await import("@/domain/pastagem/planejamentoPastejo");
const { statusOcupacaoPorArea } = await import("@/domain/mapa/mapaGeralDerivados");
const { marcacoesDasEstacoes } = await import("@/domain/pastagem/situacaoDoCapim");
const { montarModeloDetalhes } = await import("@/components/mapa/detalhes-lote/catalogo");
const { default: PlanoPastejoLinhas } = await import("@/components/pastagem/PlanoPastejoLinhas");

afterEach(() => cleanup());

const HOJE = "2026-12-08";
// O pré-cadastro do Marandu (lista de referência): 51 com o capim verde, 35 mais ou menos e 8 seco.
const MARANDU = Object.freeze({
  id: "c1", nome: "BRACHIARIA BRIZANTHA CV. MARANDU", especie: "Urochloa brizantha", cultivar: "Marandu", tipo: "PASTAGEM",
  crescimento_aguas: 51, crescimento_transicao: 35, crescimento_seca: 8,
});
// A fazenda marcou o capim verde em 04/11/2026.
const MARCACOES = marcacoesDasEstacoes([{ id: "e1", nome: "TESTE", tipo: "AGUAS", data_inicio: "2026-11-04", data_fim: "2026-11-04", ativo: true }]);
const pasto = (o = {}) => ({ id: "p16", nome: "PASTO 16", tipo_cultura: "Pastagem", tamanho_hectares: 57.18, cultura_id: "c1", ...o });
const regua = (o = {}) => ({ id: "m1", area_id: "p16", cultura_id: "c1", metodo: "REGUA", data_medicao: "2026-12-07", altura_media_cm: 35, created_date: "2026-12-07T10:00:00Z", ...o });
const LOTE = Object.freeze({ id: "l1", area_atual_id: "p16", quantidade_cabecas: 100, peso_medio_kg: 450, categoria: "BOI", data_entrada: "2026-12-07" });
const cap = (medicoes, o = {}) => capacidadeDoPasto({ area: pasto(o), cultura: MARANDU, medidos: [], medicoes, marcacoes: MARCACOES, hoje: HOJE });

describe("MED — a estimada só com medição do pasto", () => {
  it("MED-1 — nunca medido: sem capacidade e o aviso para medir; com 1 medição pela régua: a estimada (51 × 50% ÷ 10 = 2,55 UA/ha)", () => {
    expect(cap([])).toBeNull();
    expect(capacidadeDoPasto({ area: pasto(), cultura: MARANDU, medidos: [], marcacoes: MARCACOES, hoje: HOJE })).toBeNull();
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: [], hoje: HOJE })).toEqual({ texto: TEXTO_SEM_CAPACIDADE, medicoes: 0, ultima: null, motivo: "SEM_MEDICAO" });
    expect(cap([regua()])).toMatchObject({ origem: "ESTIMADA", uaHa: 2.55, crescimentoKgHaDia: 51, pares: 0, digitada: null, situacao: "AGUAS" });
    expect(cap([regua()]).ua).toBeCloseTo(145.809, 3);
  });

  it("MED-2 — não contam: outro pasto, mais de 1 ano, do futuro, sem dia, nem medição que não é pela régua", () => {
    expect(cap([regua({ area_id: "p17" })])).toBeNull();
    expect(cap([regua({ data_medicao: "2025-12-07" })])).toBeNull();
    expect(cap([regua({ data_medicao: "2025-12-08" })])).toMatchObject({ origem: "ESTIMADA" });
    expect(cap([regua({ data_medicao: "2026-12-09" })])).toBeNull();
    expect(cap([regua({ data_medicao: null })])).toBeNull();
    expect(cap([regua({ metodo: "VISUAL" })])).toBeNull();
    expect(cap([null, undefined, regua({ area_id: "p17" }), regua({ id: "m2", data_medicao: "2026-11-20" })])).toMatchObject({ origem: "ESTIMADA" });
    expect(medicoesDoPasto({ areaId: "p16", medicoes: [regua(), regua({ id: "m2", data_medicao: "2026-11-20" }), regua({ area_id: "p17" })], hoje: HOJE })).toEqual({ medicoes: 2, ultima: "2026-12-07" });
    expect(medicoesDoPasto({ areaId: "p16", medicoes: [regua()], hoje: "x" })).toEqual({ medicoes: 0, ultima: null });
    expect(medicoesDoPasto({ areaId: null, medicoes: [regua()], hoje: HOJE })).toEqual({ medicoes: 0, ultima: null });
  });

  it("MED-3 — a digitada no cadastro e a medida não dependem da regra: valem sem medição pela régua", () => {
    expect(cap([], { capacidade_maxima: 80 })).toMatchObject({ origem: "CADASTRO", ua: 80 });
    const par = { area_id: "p16", cultura_id: "c1", ate: "2026-12-01", dias: 20, bruto: 49 };
    expect(capacidadeDoPasto({ area: pasto(), cultura: MARANDU, medidos: [par], medicoes: [], marcacoes: MARCACOES, hoje: HOJE })).toMatchObject({ origem: "MEDIDO" });
  });

  it("MED-4 — a da fazenda: só o pasto medido (ou com a digitada) entra; o nunca medido fica de fora", () => {
    const areas = [pasto(), pasto({ id: "p17" }), pasto({ id: "p18", capacidade_maxima: 30 })];
    const caps = capacidadesDaFazenda({ areas, culturas: [MARANDU], medidos: [], medicoes: [regua()], marcacoes: MARCACOES, hoje: HOJE });
    expect(Object.keys(caps)).toEqual(["p16", "p18"]);
    expect(caps.p16).toMatchObject({ origem: "ESTIMADA" });
    expect(caps.p18).toMatchObject({ origem: "CADASTRO", ua: 30 });
    expect(capacidadesDaFazenda({ areas, culturas: [MARANDU], medidos: [], marcacoes: MARCACOES, hoje: HOJE })).toEqual({ p18: expect.objectContaining({ origem: "CADASTRO" }) });
  });
});

describe("TELAS — o pasto nunca medido no plano, nos Detalhes e no mapa", () => {
  it("TELA-1 — plano: sem capacidade nem % ocupada; a linha pede a medição; sem a linha 'Ajustar ao seu pasto'", () => {
    const plano = planoDoPasto({ area: pasto(), cultura: MARANDU, medicoes: [], lotesDaArea: [LOTE], hoje: HOJE, marcacoes: MARCACOES });
    expect(plano).toMatchObject({ capacidade: null, pctCapacidade: null, pasto: true });
    expect(plano.faltaCapacidade).toEqual({ texto: TEXTO_SEM_CAPACIDADE, medicoes: 0, ultima: null, motivo: "SEM_MEDICAO" });
    render(<PlanoPastejoLinhas plano={plano} hoje={HOJE} />);
    expect(screen.getByTestId("plano-capacidade").textContent).toContain(TEXTO_SEM_CAPACIDADE);
    expect(screen.getByTestId("plano-capacidade").textContent).not.toContain("estimada");
    expect(screen.queryByTestId("plano-ajustar")).toBeNull();
  });

  it("TELA-2 — Detalhes: a célula da capacidade em branco, com o aviso para medir; nenhum alerta de lotação", () => {
    const falta = faltaParaCapacidade({ areaId: "p16", medicoes: [], hoje: HOJE });
    const area = montarModeloDetalhes({ area: pasto(), lotes: [{ ...LOTE, quantidade_cabecas: 300 }], hoje: new Date(2026, 11, 8), capacidade: null, faltaCapacidade: falta }).area;
    expect(area.lotacao.find((c) => c.chave === "capacidade")).toMatchObject({ texto: "—", dica: TEXTO_SEM_CAPACIDADE });
    expect(area.alertas).toEqual([]);
  });

  it("TELA-3 — cores do mapa: o medido usa a estimada; o nunca medido fica sem capacidade (como antes da estimada)", () => {
    const areas = [pasto(), pasto({ id: "p17" })];
    const caps = capacidadesDaFazenda({ areas, culturas: [MARANDU], medidos: [], medicoes: [regua()], marcacoes: MARCACOES, hoje: HOJE });
    const lotes = [LOTE, { ...LOTE, id: "l2", area_atual_id: "p17" }, { ...LOTE, id: "l3", quantidade_cabecas: 70 }];
    // p16: 170 UA ÷ 145,8 = 117% → Sobrepastoreado; p17: sem capacidade → Médio.
    expect(statusOcupacaoPorArea(areas, lotes, caps)).toEqual({ p16: "Sobrepastoreado", p17: "Médio" });
  });
});
