/**
 * D-PROD-458 / D-PROD-465 — quanto o capim cresce COM o gado dentro, e a capacidade de cada pasto.
 *  - gadoNoPasto: o gado de cada pasto dia a dia (cabeças, peso, UA = peso ÷ 450 e o que comeu);
 *  - crescimentoDaFazenda: o crescimento aprendido entre duas medições (14 a 60 dias, D-PROD-470), somando o que o
 *    gado comeu;
 *  - capacidadeDoPasto (D-PROD-465/468/488): capacidade = número do cadastro da cultura para a situação do capim de
 *    hoje × rendimento medido NO PRÓPRIO pasto × 50% de aproveitamento ÷ 10 kg MS por UA × ha; sem ele, a digitada no
 *    cadastro; sem as duas, a estimada pelo número do cadastro (D-PROD-475; pasto sem medição não herda o medido de
 *    outro pasto); sem capim, nenhuma;
 *  - o plano do pasto com o gado de cada dia; a capacidade no Detalhes do pasto, nas cores de Ocupação do mapa e nos
 *    Insights.
 * Contas conferidas à mão. Dados sintéticos.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const { cabecasNoDia, consumoNoPeriodo, gadoNoDia, gruposDoPasto, pesoNoDia } = await import("@/domain/pastagem/gadoNoPasto");
const { crescimentoQueVale, crescimentosMedidos, diasPorSituacao, hectaresDoPasto } = await import("@/domain/pastagem/crescimentoDaFazenda");
const { marcacoesDasEstacoes } = await import("@/domain/pastagem/situacaoDoCapim");
const { EFICIENCIA_PASTEJO, RENDIMENTO_MAXIMO, TEXTO_SEM_CAPACIDADE, TEXTO_SEM_CAPIM, capacidadeDoPasto, capacidadesDaFazenda, ehPasto, faixaDaCapacidade, rendimentoDoPasto } = await import("@/domain/pastagem/capacidadeDoPasto");
const { planoDoPasto } = await import("@/domain/pastagem/planejamentoPastejo");
const { statusOcupacaoDaArea, statusOcupacaoPorArea } = await import("@/domain/mapa/mapaGeralDerivados");
const { montarModeloDetalhes } = await import("@/components/mapa/detalhes-lote/catalogo");
const { default: PlanoPastejoLinhas, textoOrigemCrescimento } = await import("@/components/pastagem/PlanoPastejoLinhas");
const { default: MapaInsights } = await import("@/components/mapa/MapaInsights");

afterEach(() => cleanup());

// D-PROD-490: o mesmo número nas 3 situações do capim (60 kg MS/ha/dia): as contas daqui não dependem da situação.
const CULTURA = Object.freeze({
  id: "cu1", nome: "MARANDU", especie: "Urochloa brizantha", kg_ms_por_cm: 100, altura_entrada_cm: 30, altura_saida_cm: 15,
  crescimento_aguas: 60, crescimento_transicao: 60, crescimento_seca: 60,
});
// A fazenda marcou o capim verde em 01/01/2026.
const MARCACOES = marcacoesDasEstacoes([{ id: "e1", nome: "VERDE", tipo: "AGUAS", data_inicio: "2026-01-01", data_fim: "2026-01-01", ativo: true }]);
const grupo = (o) => ({ id: "g1", area_id: "a5", categoria_manejo_id: null, peso_atual: 450, cabecas_inicio: 30, peso_inicio: 450, mudancas: [], pesos: [], ...o });
const regua = (o) => ({ id: "m", area_id: "a5", cultura_id: "cu1", metodo: "REGUA", created_date: "2026-11-01T10:00:00Z", ...o });
const area = (o) => ({ id: "a5", empresa_id: "emp-1", nome: "PASTO 5", tipo_cultura: "Pastagem", tamanho_hectares: 5, cultura_id: "cu1", ...o });
const HOJE = "2026-12-07";
// D-PROD-470: o par mínimo é de 14 dias.
const PAR = [
  regua({ id: "m1", data_medicao: "2026-11-01", altura_media_cm: 20, massa_seca_kg_ha: 2000 }),
  regua({ id: "m2", data_medicao: "2026-11-15", altura_media_cm: 19, massa_seca_kg_ha: 1860, created_date: "2026-11-15T10:00:00Z" }),
];

describe("GADO — o gado do pasto dia a dia (gadoNoPasto)", () => {
  it("GADO-1 — cabeças: quem entra no dia já conta; quem sai no dia já não conta; nunca abaixo de zero", () => {
    const g = grupo({ cabecas_inicio: 0, mudancas: [{ dia: "2026-11-06", delta: 10 }, { dia: "2026-11-09", delta: -10 }, { dia: "2026-11-20", delta: -5 }] });
    expect(cabecasNoDia(g, "2026-11-05")).toBe(0);
    expect(cabecasNoDia(g, "2026-11-06")).toBe(10);
    expect(cabecasNoDia(g, "2026-11-08")).toBe(10);
    expect(cabecasNoDia(g, "2026-11-09")).toBe(0);
    expect(cabecasNoDia(g, "2026-11-21")).toBe(0);
  });

  it("GADO-2 — peso: a última pesagem até o dia; antes dela o do início; sem nada, o atual", () => {
    const g = grupo({ peso_inicio: 400, pesos: [{ dia: "2026-11-06", peso: 420 }, { dia: "2026-11-20", peso: 440 }] });
    expect(pesoNoDia(g, "2026-11-01")).toBe(400);
    expect(pesoNoDia(g, "2026-11-06")).toBe(420);
    expect(pesoNoDia(g, "2026-11-25")).toBe(440);
    expect(pesoNoDia(grupo({ peso_inicio: null, pesos: [{ dia: "2026-11-06", peso: 420 }] }), "2026-11-01")).toBe(420);
    expect(pesoNoDia(grupo({ peso_inicio: null, peso_atual: 380 }), "2026-11-01")).toBe(380);
    expect(pesoNoDia(grupo({ peso_inicio: null, peso_atual: null }), "2026-11-01")).toBeNull();
  });

  it("GADO-3 — UA do dia = peso ÷ 450; grupo sem peso conta em semUa; só os grupos do pasto", () => {
    const grupos = [grupo({}), grupo({ id: "g2", cabecas_inicio: 4, peso_inicio: null, peso_atual: null }), grupo({ id: "g3", area_id: "outro" })];
    const doPasto = gruposDoPasto(grupos, "a5");
    expect(doPasto.map((g) => g.id)).toEqual(["g1", "g2"]);
    expect(gadoNoDia(doPasto, "2026-11-01")).toEqual({ cabecas: 34, ua: 30, semUa: 4 });
    // A categoria não muda a UA (D-PROD-465: só 1 UA = 450 kg).
    expect(gadoNoDia([grupo({ categoria_manejo_id: "c1" })], "2026-11-01").ua).toBe(30);
    expect(gruposDoPasto(null, "a5")).toEqual([]);
  });

  it("GADO-4 — consumo de (de, ate]: 30 UA em 5 ha por 10 dias = 600 kg MS/ha; a pesagem do meio muda a UA dali em diante", () => {
    expect(consumoNoPeriodo({ grupos: [grupo({})], de: "2026-11-01", ate: "2026-11-11", hectares: 5 })).toEqual({ kgMsHa: 600, uaDias: 300, diasComGado: 10, cabecaDiasSemUa: 0 });
    // 10 cab: 4 dias com 450 kg (10 UA) + 6 dias com 900 kg (20 UA) = 160 UA·dia → 160 × 10 ÷ 5 = 320 kg MS/ha.
    const pesado = grupo({ cabecas_inicio: 10, pesos: [{ dia: "2026-11-06", peso: 900 }] });
    expect(consumoNoPeriodo({ grupos: [pesado], de: "2026-11-01", ate: "2026-11-11", hectares: 5 })).toMatchObject({ kgMsHa: 320, uaDias: 160 });
    expect(consumoNoPeriodo({ grupos: [], de: "2026-11-01", ate: "2026-11-11", hectares: 5 })).toEqual({ kgMsHa: 0, uaDias: 0, diasComGado: 0, cabecaDiasSemUa: 0 });
    expect(consumoNoPeriodo({ grupos: [grupo({})], de: "2026-11-01", ate: "2026-11-11", hectares: null })).toBeNull();
    expect(consumoNoPeriodo({ grupos: [grupo({})], de: "2026-11-11", ate: "2026-11-01", hectares: 5 })).toBeNull();
  });
});

describe("CRESC — o crescimento aprendido entre duas medições (crescimentoDaFazenda)", () => {
  const medir = (o) => crescimentosMedidos({ medicoes: PAR, areas: [area({})], culturas: [CULTURA], ocupacao: [grupo({})], hoje: HOJE, ...o });

  it("CRESC-1 — com 30 UA em 5 ha: 2.000 → 1.860 em 14 dias + 840 comidos = 50 kg MS/ha/dia", () => {
    expect(medir({})).toEqual([
      {
        area_id: "a5",
        cultura_id: "cu1",
        de: "2026-11-01",
        ate: "2026-11-15",
        dias: 14,
        massa_de: 2000,
        massa_ate: 1860,
        consumo_kg_ha: 840,
        ua_dias: 420,
        com_gado: true,
        bruto: 50,
        kg_ms_ha_dia: 50,
      },
    ]);
  });

  it("CRESC-2 — pasto vazio: a diferença das massas; gado que entra e sai no meio conta só nos dias dele", () => {
    const vazio = medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], massa_seca_kg_ha: 2420 }] });
    expect(vazio).toMatchObject([{ consumo_kg_ha: 0, com_gado: false, kg_ms_ha_dia: 30 }]);
    // 10 UA nos dias 06, 07 e 08 (sai no 09): 3 × 10 × 10 ÷ 5 = 60 kg/ha; 2.000 → 2.080: (80 + 60) ÷ 14 = 10.
    const passou = grupo({ cabecas_inicio: 0, mudancas: [{ dia: "2026-11-06", delta: 10 }, { dia: "2026-11-09", delta: -10 }] });
    expect(medir({ ocupacao: [passou], medicoes: [PAR[0], { ...PAR[1], massa_seca_kg_ha: 2080 }] })).toMatchObject([{ consumo_kg_ha: 60, ua_dias: 30, kg_ms_ha_dia: 10 }]);
  });

  it("CRESC-3 — o que não vale: sem a leitura do gado, gado sem UA, intervalo fora de 14–60 dias, cultura trocada, acima de 500, fora de 1 ano", () => {
    expect(medir({ ocupacao: null })).toEqual([]);
    expect(medir({ ocupacao: [grupo({ peso_inicio: null, peso_atual: null })] })).toEqual([]);
    expect(medir({ medicoes: [PAR[0], { ...PAR[1], data_medicao: "2026-11-03" }] })).toEqual([]);
    // D-PROD-470: menos de 14 dias não vale (o erro da régua pesa mais que o crescimento); 14 dias já vale.
    expect(medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], data_medicao: "2026-11-14" }] })).toEqual([]);
    expect(medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], data_medicao: "2026-11-15", massa_seca_kg_ha: 2140 }] })).toMatchObject([{ dias: 14, kg_ms_ha_dia: 10 }]);
    expect(medir({ medicoes: [PAR[0], { ...PAR[1], data_medicao: "2027-01-05" }], hoje: "2027-01-10" })).toEqual([]);
    expect(medir({ medicoes: [PAR[0], { ...PAR[1], cultura_id: "cu2" }] })).toEqual([]);
    expect(medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], massa_seca_kg_ha: 9100 }] })).toEqual([]);
    expect(medir({ hoje: "2027-12-01" })).toEqual([]);
    expect(medir({ medicoes: PAR.map((m) => ({ ...m, metodo: "VISUAL" })) })).toEqual([]);
    expect(medir({ areas: [area({ tamanho_hectares: null })] })).toEqual([]);
  });

  it("CRESC-4 — queda maior que o consumo (seca, pisoteio) vale 0; duas medições no mesmo dia: vale a última lançada", () => {
    const seca = medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], massa_seca_kg_ha: 600 }] });
    expect(seca).toMatchObject([{ bruto: -100, kg_ms_ha_dia: 0 }]);
    // (2.280 − 2.000 + 840) ÷ 14 = 80.
    const corrigida = { ...PAR[1], id: "m3", massa_seca_kg_ha: 2280, created_date: "2026-11-15T12:00:00Z" };
    expect(medir({ medicoes: [...PAR, corrigida] })).toMatchObject([{ massa_ate: 2280, kg_ms_ha_dia: 80 }]);
  });

  it("CRESC-5 — o crescimento que vale na situação: o do cadastro misturado com o medido nos dias daquela situação", () => {
    const medidos = medir({});
    const vale = (/** @type {any} */ o) => crescimentoQueVale({ cultura: CULTURA, situacao: "AGUAS", medidos, marcacoes: MARCACOES, hoje: HOJE, ...o });
    // (14 dias × 50 + 15 × 60) ÷ 29 = 55,2 → 55.
    expect(vale({})).toEqual({
      kg_ms_ha_dia: 55, origem: "MEDIDO", partida: 60, origem_partida: "CULTURA", da_fazenda: 50, dias_medidos: 14, pares: 1, situacao: "AGUAS",
    });
    // Nenhum dia medido com o capim seco: só o cadastro.
    expect(vale({ situacao: "SECA" })).toMatchObject({ kg_ms_ha_dia: 60, origem: "CULTURA", dias_medidos: 0, situacao: "SECA" });
    expect(vale({ cultura: { ...CULTURA, id: "cu2" } })).toMatchObject({ kg_ms_ha_dia: 60, origem: "CULTURA" });
    // Sem os números no cadastro e sem medição da cultura: nada (a lista de referência não entra sozinha).
    expect(vale({ cultura: { especie: "Urochloa brizantha" } })).toBeNull();
    // Sem marcação (situação nula): o medido de todos os dias, sem cadastro.
    expect(vale({ situacao: null, marcacoes: [] })).toMatchObject({ kg_ms_ha_dia: 50, origem: "MEDIDO", partida: null, origem_partida: null, dias_medidos: 14 });
    expect(vale({ situacao: "X" })).toBeNull();
    // Os dias de um par em cada situação: verde até 30/11, seco desde 01/12.
    const comSeco = marcacoesDasEstacoes([
      { id: "e1", tipo: "AGUAS", data_inicio: "2026-01-01", data_fim: "2026-01-01" },
      { id: "e2", tipo: "SECA", data_inicio: "2026-12-01", data_fim: "2026-12-01" },
    ]);
    expect(Object.fromEntries(diasPorSituacao({ de: "2026-11-25", dias: 10 }, comSeco, HOJE))).toEqual({ AGUAS: 5, SECA: 5 });
    expect(Object.fromEntries(diasPorSituacao({ de: "2026-11-25", dias: 10 }, [], HOJE))).toEqual({ null: 10 });
    expect(hectaresDoPasto({ tamanho_hectares: 10, area_pastejada: 8 })).toBe(8);
    expect(textoOrigemCrescimento(vale({}))).toBe("medido na fazenda: 50 kg em 14 dias de medições, junto com o 60 do cadastro da cultura");
  });
});

describe("CAP — a capacidade de cada pasto, pelos dados dele (capacidadeDoPasto, D-PROD-465/468)", () => {
  // Pares de 14 dias; a cultura tem a curva plana de 60 kg/dia (o peso do esperado: 15 dias × 60 = 900 kg).
  const par = (o) => ({ area_id: "a5", cultura_id: "cu1", ate: "2026-11-15", dias: 14, bruto: 50, ...o });

  it("CAP-1 — o rendimento do pasto: (Σ crescido + 900) ÷ (Σ esperado + 900), só os pares DELE, da cultura, no último ano", () => {
    expect([EFICIENCIA_PASTEJO, RENDIMENTO_MAXIMO]).toEqual([0.5, 3]);
    const medidos = [
      par({}),
      par({ ate: "2026-11-29", bruto: -10 }),
      par({ ate: "2026-08-01", dias: 20, bruto: 90 }),
      par({ area_id: "a9", bruto: 80 }),
      par({ cultura_id: "cu2", bruto: 80 }),
      par({ ate: "2025-11-01", dias: 20, bruto: 90 }),
      par({ ate: "2026-12-20", bruto: 90 }),
    ];
    // Crescido: 14 × 50 − 14 × 10 + 20 × 90 = 2.360; esperado: 48 dias × 60 = 2.880; (2.360 + 900) ÷ (2.880 + 900) = 0,86.
    // O de outro pasto, o de outra cultura, o de mais de 1 ano e o do futuro ficam de fora.
    expect(rendimentoDoPasto({ areaId: "a5", cultura: CULTURA, marcacoes: MARCACOES, medidos, hoje: HOJE })).toEqual({
      fator: 0.86, medidoKgHaDia: 49.2, esperadoKgHaDia: 60, pares: 3, dias: 48, ate: "2026-11-29",
    });
    // Nunca abaixo de 0 nem acima de 3.
    expect(rendimentoDoPasto({ areaId: "a5", cultura: CULTURA, marcacoes: MARCACOES, medidos: [par({ bruto: -100 })], hoje: HOJE })).toMatchObject({ fator: 0 });
    expect(rendimentoDoPasto({ areaId: "a5", cultura: CULTURA, marcacoes: MARCACOES, medidos: [par({ dias: 60, bruto: 500 })], hoje: HOJE })).toMatchObject({ fator: 3 });
    expect(rendimentoDoPasto({ areaId: "a7", cultura: CULTURA, marcacoes: MARCACOES, medidos, hoje: HOJE })).toBeNull();
    expect(rendimentoDoPasto({ areaId: "a5", cultura: CULTURA, marcacoes: MARCACOES, medidos, hoje: "x" })).toBeNull();
    // D-PROD-490: sem a situação marcada, não há esperado: vale o medido (sem rendimento).
    expect(rendimentoDoPasto({ areaId: "a5", cultura: CULTURA, medidos, hoje: HOJE })).toEqual({
      fator: null, medidoKgHaDia: 49.2, esperadoKgHaDia: null, pares: 3, dias: 48, ate: "2026-11-29",
    });
  });

  it("CAP-2 — medida: 60 × 0,92 = 55,2 kg/ha/dia × 50% ÷ 10 = 2,76 UA/ha em 8 ha; sem medição, a digitada; sem as duas, a estimada; sem capim, nenhuma", () => {
    const pasto = area({ tamanho_hectares: 10, area_pastejada: 8, capacidade_maxima: 20 });
    // (700 + 900) ÷ (840 + 900) = 0,92.
    const medida = capacidadeDoPasto({ area: pasto, cultura: CULTURA, marcacoes: MARCACOES, medidos: [par({})], hoje: HOJE });
    expect(medida).toMatchObject({
      origem: "MEDIDO", hectares: 8, crescimentoKgHaDia: 55.2, rendimento: 0.92, medidoKgHaDia: 50, esperadoKgHaDia: 60,
      pares: 1, dias: 14, ate: "2026-11-15", digitada: 20,
    });
    expect(medida.uaHa).toBeCloseTo(2.76, 6);
    expect(medida.ua).toBeCloseTo(22.08, 6);
    // D-PROD-490: as 3 situações do capim com o mesmo número no cadastro: cada uma com os mesmos 2,76 UA/ha.
    expect(medida.situacao).toBe("AGUAS");
    expect(medida.situacoes.map((e) => e.situacao)).toEqual(["AGUAS", "TRANSICAO", "SECA"]);
    for (const e of medida.situacoes) expect(e.uaHa).toBeCloseTo(2.76, 6);
    expect(capacidadeDoPasto({ area: pasto, cultura: CULTURA, marcacoes: MARCACOES, medidos: [], hoje: HOJE })).toEqual({
      origem: "CADASTRO", ua: 20, uaHa: 2.5, hectares: 8, crescimentoKgHaDia: null, rendimento: null, medidoKgHaDia: null, esperadoKgHaDia: null,
      pares: 0, dias: 0, ate: null, digitada: 20, situacao: "AGUAS", situacoes: null,
    });
    // D-PROD-470: o par de agosto (dentro do último ano) ainda vale; o de mais de 1 ano não: volta à digitada.
    expect(capacidadeDoPasto({ area: pasto, cultura: CULTURA, marcacoes: MARCACOES, medidos: [par({ ate: "2026-08-01" })], hoje: HOJE })).toMatchObject({ origem: "MEDIDO" });
    expect(capacidadeDoPasto({ area: pasto, cultura: CULTURA, marcacoes: MARCACOES, medidos: [par({ ate: "2025-11-01" })], hoje: HOJE })).toMatchObject({ origem: "CADASTRO" });
    // D-PROD-475/487/488: sem par nem número digitado, com 1 medição pela régua, a estimada pelo número do cadastro para
    // o capim verde: 60 × 50% ÷ 10 = 3 UA/ha × 5 ha.
    expect(capacidadeDoPasto({ area: area({}), cultura: CULTURA, marcacoes: MARCACOES, medidos: [], medicoes: [PAR[1]], hoje: HOJE })).toMatchObject({
      origem: "ESTIMADA", ua: 15, uaHa: 3, crescimentoKgHaDia: 60, rendimento: null, pares: 0, digitada: null,
      estimativa: { rotulo: "MARANDU", situacao: "AGUAS" },
    });
    // D-PROD-487: pasto nunca medido não tem capacidade estimada.
    expect(capacidadeDoPasto({ area: area({}), cultura: CULTURA, marcacoes: MARCACOES, medidos: [], hoje: HOJE })).toBeNull();
    // Sem capim (nem no pasto), nenhuma.
    expect(capacidadeDoPasto({ area: area({}), cultura: null, medidos: [], hoje: HOJE })).toBeNull();
    // O capim não cresceu: capacidade medida em zero.
    expect(capacidadeDoPasto({ area: area({}), cultura: CULTURA, marcacoes: MARCACOES, medidos: [par({ bruto: -100 })], hoje: HOJE })).toMatchObject({ origem: "MEDIDO", ua: 0, uaHa: 0 });
    // Sem hectares: só a digitada, sem UA/ha.
    expect(capacidadeDoPasto({ area: area({ tamanho_hectares: null, capacidade_maxima: 15 }), cultura: CULTURA, marcacoes: MARCACOES, medidos: [par({})], hoje: HOJE })).toMatchObject({ origem: "CADASTRO", ua: 15, uaHa: null });
    expect(capacidadeDoPasto({ area: area({ tamanho_hectares: null }), cultura: CULTURA, marcacoes: MARCACOES, medidos: [par({})], hoje: HOJE })).toBeNull();
    expect(capacidadeDoPasto({ area: area({ tipo_cultura: "infraestrutura", capacidade_maxima: 20 }), cultura: CULTURA, marcacoes: MARCACOES, medidos: [par({})], hoje: HOJE })).toBeNull();
    expect(ehPasto(area({ tipo_cultura: "Infraestrutura " }))).toBe(false);
  });

  it("CAP-3 — a da fazenda: o pasto medido tem a dele, pela cultura dele; o da MESMA cultura sem medição não herda o medido (o erro dos 7,6 UA/ha): fica com a estimada", () => {
    const medidos = crescimentosMedidos({ medicoes: PAR, areas: [area({})], culturas: [CULTURA], ocupacao: [grupo({})], hoje: HOJE });
    const caps = capacidadesDaFazenda({
      areas: [
        area({}),
        area({ id: "a7", tamanho_hectares: 10 }),
        area({ id: "a8", tamanho_hectares: 10, capacidade_maxima: 18 }),
        area({ id: "curral", tipo_cultura: "infraestrutura", capacidade_maxima: 5 }),
        area({ id: "sem-ha", tamanho_hectares: null }),
      ],
      culturas: [CULTURA],
      medidos,
      marcacoes: MARCACOES,
      // D-PROD-487: o a7 tem 1 medição pela régua; o sem-ha não conta (sem hectares).
      medicoes: [...PAR, regua({ id: "m7", area_id: "a7", data_medicao: "2026-11-18" })],
      hoje: "2026-11-20",
    });
    expect(Object.keys(caps)).toEqual(["a5", "a7", "a8"]);
    // PASTO 5: cresceu 50 em 14 dias (esperado 60): rende 0,92; 60 × 0,92 = 55,2 × 50% ÷ 10 = 2,76 UA/ha × 5 ha = 13,8 UA.
    expect(caps.a5).toMatchObject({ origem: "MEDIDO", crescimentoKgHaDia: 55.2, rendimento: 0.92 });
    expect(caps.a5.uaHa).toBeCloseTo(2.76, 6);
    expect(caps.a5.ua).toBeCloseTo(13.8, 6);
    expect(caps.a8).toMatchObject({ origem: "CADASTRO", ua: 18, uaHa: 1.8 });
    // D-PROD-475: o a7 não herda os 2,76 do PASTO 5: a estimada pelo cadastro (60 × 50% ÷ 10 = 3 UA/ha × 10 ha).
    expect(caps.a7).toMatchObject({ origem: "ESTIMADA", ua: 30, uaHa: 3, rendimento: null });
    // D-PROD-487: sem medição do a7, ele fica de fora (só o medido e o digitado aparecem).
    expect(Object.keys(capacidadesDaFazenda({ areas: [area({}), area({ id: "a7", tamanho_hectares: 10 }), area({ id: "a8", tamanho_hectares: 10, capacidade_maxima: 18 })], culturas: [CULTURA], medidos, marcacoes: MARCACOES, hoje: "2026-11-20" }))).toEqual(["a5", "a8"]);
    expect(capacidadesDaFazenda({ areas: [area({ capacidade_maxima: 20 })], medidos: [], hoje: "x" })).toEqual({});
    expect(TEXTO_SEM_CAPACIDADE).toBe("Sem medição: meça na saída do gado e de novo na próxima entrada (de 14 a 60 dias depois), ou digite a capacidade no cadastro do pasto.");
  });

  it("CAP-4 — faixas: até 70% baixa, até 110% ideal, acima superlotação", () => {
    expect([faixaDaCapacidade(70), faixaDaCapacidade(70.1), faixaDaCapacidade(110), faixaDaCapacidade(110.1), faixaDaCapacidade(null)]).toEqual([
      "baixa", "ideal", "ideal", "superlotacao", null,
    ]);
  });
});

describe("PLANO — o plano do pasto com o gado de cada dia", () => {
  const HOJE_P = "2027-01-11";
  const MARANDU = { ...CULTURA, crescimento_aguas: 20, crescimento_transicao: 20, crescimento_seca: 20 };
  const AREA = area({ id: "a1", tamanho_hectares: 5, area_pastejada: 4 });
  const base = {
    area: AREA,
    cultura: MARANDU,
    medicoes: [regua({ area_id: "a1", data_medicao: "2027-01-01", altura_media_cm: 30, created_date: "2027-01-01T10:00:00Z" })],
    lotesDaArea: [{ id: "l", area_atual_id: "a1", quantidade_cabecas: 20, peso_medio_kg: 450, data_entrada: "2027-01-01" }],
    hoje: HOJE_P,
    marcacoes: MARCACOES,
  };
  // O registro do rebanho diz que as 20 cabeças entraram em 06/01 (a data de entrada do lote dizia 01/01).
  const ocupacao = [grupo({ area_id: "a1", cabecas_inicio: 0, mudancas: [{ dia: "2027-01-06", delta: 20 }] })];

  it("PLANO-1 — 3.000 medidos em 01/01, +20/dia por 10 dias, o gado (50/dia) só nos 6 dias em que esteve lá: 2.900", () => {
    const plano = planoDoPasto({ ...base, ocupacao });
    expect(plano).toMatchObject({ massaHoje: 2900, gadoDiaADia: true, ua: 20 });
    // Sem a leitura do gado, o jeito antigo: o gado de hoje desde a data de entrada (10 dias): 3.000 + 200 − 500.
    expect(planoDoPasto(base)).toMatchObject({ massaHoje: 2700, gadoDiaADia: false });
  });

  it("PLANO-2 — leitura que não bate com o gado de hoje (cópia velha) não vale: volta ao jeito antigo", () => {
    const velha = [grupo({ area_id: "a1", cabecas_inicio: 0, mudancas: [{ dia: "2027-01-06", delta: 10 }] })];
    expect(planoDoPasto({ ...base, ocupacao: velha })).toMatchObject({ massaHoje: 2700, gadoDiaADia: false });
  });

  it("PLANO-3 — a capacidade medida no pasto: rende 157% (40 onde o esperado era 20); 20 × 1,57 = 31,4 kg/ha/dia × 50% ÷ 10 = 1,57 UA/ha em 4 ha", () => {
    // Pico 20: o peso do esperado é 15 × 20 = 300. (20 × 40 + 300) ÷ (20 × 20 + 300) = 1.100 ÷ 700 = 1,57.
    const medidos = [{ area_id: "a1", ate: "2027-01-01", dias: 20, bruto: 40 }];
    const plano = planoDoPasto({ ...base, area: { ...AREA, capacidade_maxima: 12 }, ocupacao, medidos });
    expect(plano.capacidade).toMatchObject({ origem: "MEDIDO", hectares: 4, crescimentoKgHaDia: 31.4, rendimento: 1.57, medidoKgHaDia: 40, esperadoKgHaDia: 20, pares: 1, dias: 20, ate: "2027-01-01", digitada: 12 });
    expect(plano.capacidade.ua).toBeCloseTo(6.28, 6);
    expect(plano.pctCapacidade).toBeCloseTo(318.47, 1);
    // O crescimento do mês do pasto: o esperado da cultura × o rendimento dele.
    expect(plano.crescimento).toMatchObject({ kg_ms_ha_dia: 31, origem: "PASTO", partida: 20, rendimento: 1.57 });
    render(<PlanoPastejoLinhas plano={plano} hoje={HOJE_P} />);
    const linha = screen.getByTestId("plano-capacidade");
    expect(linha.textContent).toContain("Capacidade do pasto");
    expect(linha.textContent).toContain("1,57 UA/ha");
    expect(linha.textContent).toContain(
      "medida: rende 157% do esperado para o capim (cresceu 40,0 kg/dia onde o esperado era 20,0, 1 par de medições em 20 dias) · com o capim verde: 31,4 kg MS/ha/dia × 50% de aproveitamento ÷ 10 kg por UA · 6,3 UA no pasto · 318% ocupada · cadastrada: 12,0 UA",
    );
    expect(screen.getByTestId("plano-crescimento").textContent).toContain("Crescimento esperado (capim verde)");
    expect(screen.getByTestId("plano-crescimento").textContent).toContain("deste pasto: rende 157% dos 20 do cadastro da cultura");
    // O mesmo número nas 3 situações: cada uma com 1,57 UA/ha; a de hoje marcada.
    expect(screen.getByTestId("plano-situacao-AGUAS").textContent).toContain("1,57 UA/ha · a de hoje");
    expect(screen.getByTestId("plano-situacao-SECA").textContent).toContain("1,57 UA/ha");
    expect(screen.getByTestId("plano-massa-hoje").textContent).toContain("projetada até hoje com o gado de cada dia");
    expect(screen.getByTestId("plano-dias").textContent).toContain("Dias de pastejo (restam)");
  });

  it("PLANO-4 — sem crescimento medido no pasto: a digitada; sem as duas, a estimada (com 1 medição) e o que medir; nunca medido, nenhuma; sem capim, a linha diz o que falta", () => {
    const cadastrada = planoDoPasto({ ...base, area: { ...AREA, capacidade_maxima: 12 }, ocupacao });
    expect(cadastrada.capacidade).toMatchObject({ origem: "CADASTRO", ua: 12, uaHa: 3 });
    const { unmount } = render(<PlanoPastejoLinhas plano={cadastrada} hoje={HOJE_P} />);
    expect(screen.getByTestId("plano-capacidade").textContent).toContain("cadastrada no pasto (ainda sem crescimento medido nele) · 12,0 UA no pasto · 167% ocupada");
    expect(screen.getByTestId("plano-capacidade").textContent).toContain("3,00 UA/ha");
    unmount();
    // D-PROD-475/488: sem as duas, a estimada pelo cadastro (capim verde): 20 × 50% ÷ 10 = 1 UA/ha × 4 ha = 4 UA; 20 UA dentro = 500%.
    const sem = planoDoPasto({ ...base, ocupacao });
    expect(sem.capacidade).toMatchObject({ origem: "ESTIMADA", ua: 4, uaHa: 1, crescimentoKgHaDia: 20 });
    expect(sem).toMatchObject({ pctCapacidade: 500, pasto: true });
    // Com 1 medição (01/01): medir na próxima entrada do gado, de 14 a 60 dias depois.
    expect(sem.faltaCapacidade).toEqual({
      texto: "Meça na próxima entrada do gado (de 15/01/2027 a 02/03/2027): aí o app sabe quanto o capim cresceu no descanso.",
      medicoes: 1,
      ultima: "2027-01-01",
      motivo: "PROXIMA_ENTRADA",
    });
    const { unmount: fecha } = render(<PlanoPastejoLinhas plano={sem} hoje={HOJE_P} />);
    expect(screen.getByTestId("plano-capacidade").textContent).toContain("Capacidade estimada");
    expect(screen.getByTestId("plano-capacidade").textContent).toContain("1,00 UA/ha");
    expect(screen.getByTestId("plano-capacidade").textContent).toContain(
      "estimativa pelo cadastro de MARANDU, capim verde, ainda sem o crescimento medido neste pasto · 20,0 kg MS/ha/dia × 50% de aproveitamento ÷ 10 kg por UA · 4,0 UA no pasto · 500% ocupada",
    );
    expect(screen.getByTestId("plano-ajustar").textContent).toContain("Ajustar ao seu pasto");
    expect(screen.getByTestId("plano-ajustar").textContent).toContain("Meça na próxima entrada do gado (de 15/01/2027 a 02/03/2027)");
    expect(screen.getByTestId("plano-situacao-AGUAS").textContent).toContain("1,00 UA/ha · a de hoje");
    fecha();
    // A última passou de 60 dias: medir na próxima saída ou entrada do gado e de novo.
    expect(planoDoPasto({ ...base, ocupacao, hoje: "2027-03-10" }).faltaCapacidade.texto).toBe(
      "A última medição (01/01/2027) passou de 60 dias: meça na próxima saída ou entrada do gado e de novo de 14 a 60 dias depois, para o app saber quanto o capim cresce.",
    );
    // Sem nenhuma medição: o texto de sempre.
    // D-PROD-487: pasto nunca medido não tem capacidade (nem estimada): só o aviso para medir.
    const nenhuma = planoDoPasto({ ...base, ocupacao, medicoes: [] });
    expect(nenhuma).toMatchObject({ capacidade: null, pctCapacidade: null, pasto: true });
    expect(nenhuma.faltaCapacidade).toEqual({ texto: TEXTO_SEM_CAPACIDADE, medicoes: 0, ultima: null, motivo: "SEM_MEDICAO" });
    const { unmount: fecha2 } = render(<PlanoPastejoLinhas plano={nenhuma} hoje={HOJE_P} />);
    expect(screen.getByTestId("plano-capacidade").textContent).toContain(TEXTO_SEM_CAPACIDADE);
    expect(screen.queryByTestId("plano-ajustar")).toBeNull();
    fecha2();
    // Sem capim no pasto: sem capacidade, e a linha pede o capim.
    const semCapim = planoDoPasto({ ...base, area: { ...AREA, cultura_id: null }, cultura: null, ocupacao });
    expect(semCapim).toMatchObject({ capacidade: null, pctCapacidade: null, pasto: true });
    expect(semCapim.faltaCapacidade).toMatchObject({ texto: TEXTO_SEM_CAPIM, medicoes: 1 });
    render(<PlanoPastejoLinhas plano={semCapim} hoje={HOJE_P} />);
    expect(screen.getByTestId("plano-capacidade").textContent).toContain(TEXTO_SEM_CAPIM);
    expect(screen.queryByTestId("plano-ajustar")).toBeNull();
  });
});

describe("TELAS — a capacidade do pasto vale nos detalhes, no mapa e nos Insights", () => {
  const AREA = { id: "aX", nome: "PASTO X", tipo_cultura: "Pastagem", tamanho_hectares: 10, capacidade_maxima: 100, status_ocupacao: "Alto" };
  const lotes = [{ id: "l1", area_atual_id: "aX", quantidade_cabecas: 20, peso_medio_kg: 450, categoria: "BOI", data_entrada: "2026-11-01" }];
  const CAP = { origem: "MEDIDO", ua: 10, uaHa: 1, hectares: 10, crescimentoKgHaDia: 20, rendimento: 0.5, pares: 1, dias: 14, ate: "2026-11-15", digitada: 100 };
  const detalhes = (capacidade, area = AREA, faltaCapacidade = null) => montarModeloDetalhes({ area, lotes, hoje: new Date(2026, 10, 21), capacidade, faltaCapacidade }).area;
  const porRotulo = (a) => Object.fromEntries(a.lotacao.map((c) => [c.rotulo, c]));

  it("TELA-1 — Detalhes do pasto: medida (sub, dica, % e aviso); cadastrada; sem as duas, — com o que falta", () => {
    const medida = detalhes(CAP);
    expect(porRotulo(medida)["Capacidade (UA/ha)"]).toMatchObject({
      texto: "1,00",
      sub: "medida",
      dica: "medida: o capim cresce 20,0 kg MS/ha/dia neste pasto (rende 50% do esperado para o capim) × 50% de aproveitamento ÷ 10 kg MS por UA · cadastrada: 10,00 UA/ha",
    });
    expect(porRotulo(medida)["% da capacidade"].texto).toBe("200%");
    expect(medida.alertas.map((a) => a.frase)).toEqual(["Lotação de 2,00 UA/ha acima da capacidade do pasto (1,00 UA/ha)."]);
    expect(medida.avisoCapacidade).toBeNull();
    expect(medida.campos.dias).toMatchObject({ rotulo: "Dias no pasto", texto: "20" });

    const cadastrada = detalhes({ ...CAP, origem: "CADASTRO", ua: 100, uaHa: 10, crescimentoKgHaDia: null, pares: 0, dias: 0, ate: null });
    expect(porRotulo(cadastrada)["Capacidade (UA/ha)"]).toMatchObject({ texto: "10,00", sub: "cadastrada", dica: "cadastrada no pasto (ainda sem crescimento medido nele)" });
    expect(porRotulo(cadastrada)["% da capacidade"].texto).toBe("20%");
    expect(cadastrada.alertas).toEqual([]);

    const sem = detalhes(null);
    expect(porRotulo(sem)["Capacidade (UA/ha)"]).toMatchObject({ texto: "—", sub: "sem medição", dica: TEXTO_SEM_CAPACIDADE });
    expect(porRotulo(sem)["% da capacidade"].texto).toBe("—");
    expect(sem.alertas).toEqual([]);
    expect(sem.avisoCapacidade).toBe(TEXTO_SEM_CAPACIDADE);
    expect(detalhes(null, { ...AREA, tipo_cultura: "infraestrutura" }).avisoCapacidade).toBeNull();
    // D-PROD-470: com medição sem par, o que falta é a 2ª medição.
    const falta = { texto: "Falta a 2ª medição: meça de novo entre 15/11/2026 e 30/12/2026.", medicoes: 1 };
    const comUma = detalhes(null, AREA, falta);
    expect(porRotulo(comUma)["Capacidade (UA/ha)"]).toMatchObject({ texto: "—", sub: "falta a 2ª medição", dica: falta.texto });
    expect(comUma.avisoCapacidade).toBe(falta.texto);

    // O capim não cresceu nas medições: capacidade 0 e o aviso de que o gado come o estoque do pasto.
    const parado = detalhes({ ...CAP, ua: 0, uaHa: 0, crescimentoKgHaDia: 0 });
    expect(porRotulo(parado)["Capacidade (UA/ha)"].texto).toBe("0,00");
    expect(porRotulo(parado)["% da capacidade"].texto).toBe("—");
    expect(parado.alertas.map((a) => a.frase)).toEqual(["O capim não cresceu nas medições deste pasto: o gado está comendo o estoque do pasto."]);
  });

  it("TELA-2 — cores de Ocupação do mapa: valem as de cada pasto; pasto fora delas fica com o que o servidor diz", () => {
    expect(statusOcupacaoPorArea([AREA], lotes, { aX: CAP })).toEqual({ aX: "Sobrepastoreado" });
    expect(statusOcupacaoPorArea([AREA], lotes, { aX: { ...CAP, ua: 25 } })).toEqual({ aX: "Alto" });
    expect(statusOcupacaoPorArea([AREA], lotes, { aX: { ...CAP, ua: 100 } })).toEqual({ aX: "Médio" });
    expect(statusOcupacaoPorArea([AREA], lotes, { aX: { ...CAP, ua: 0 } })).toEqual({ aX: "Sobrepastoreado" });
    // Sem capacidade para o pasto (sem medição nem cadastro): o que o servidor diz.
    expect(statusOcupacaoPorArea([AREA], lotes, {})).toEqual({ aX: "Alto" });
    // Quem não passa as capacidades segue com a cadastrada.
    expect(statusOcupacaoDaArea(AREA, lotes)).toBe("Médio");
  });

  it("TELA-3 — Insights: Capacidade Total e Lotação pela capacidade do pasto", () => {
    render(<MapaInsights lotes={lotes} areas={[AREA]} eventosSupl={[]} pontosSuplementacao={[]} capacidades={{ aX: CAP }} />);
    expect(screen.getByText("10,0 UA")).toBeTruthy();
    expect(screen.queryByText("100,0 UA")).toBeNull();
    expect(screen.getAllByText("200%").length).toBeGreaterThan(0);
  });
});
