/**
 * D-PROD-458 / D-PROD-465 — quanto o capim cresce COM o gado dentro, e a capacidade de cada pasto.
 *  - gadoNoPasto: o gado de cada pasto dia a dia (cabeças, peso, UA = peso ÷ 450 e o que comeu);
 *  - crescimentoDaFazenda: o crescimento aprendido entre duas medições (7 a 60 dias), somando o que o gado comeu;
 *  - capacidadeDoPasto (D-PROD-465): capacidade = crescimento medido NO PRÓPRIO pasto × 50% de aproveitamento ÷ 10 kg
 *    MS por UA × ha; sem ele, a digitada no cadastro; sem as duas, nenhuma (pasto sem medição não herda número);
 *  - o plano do pasto com o gado de cada dia; a capacidade no Detalhes do pasto, nas cores de Ocupação do mapa e nos
 *    Insights.
 * Contas conferidas à mão. Dados sintéticos.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const { cabecasNoDia, consumoNoPeriodo, gadoNoDia, gruposDoPasto, pesoNoDia } = await import("@/domain/pastagem/gadoNoPasto");
const { crescimentoQueVale, crescimentosMedidos, diasPorMes, hectaresDoPasto } = await import("@/domain/pastagem/crescimentoDaFazenda");
const { DIAS_CAPACIDADE, EFICIENCIA_PASTEJO, TEXTO_SEM_CAPACIDADE, capacidadeDoPasto, capacidadesDaFazenda, crescimentoDoPasto, ehPasto, faixaDaCapacidade } = await import("@/domain/pastagem/capacidadeDoPasto");
const { planoDoPasto } = await import("@/domain/pastagem/planejamentoPastejo");
const { statusOcupacaoDaArea, statusOcupacaoPorArea } = await import("@/domain/mapa/mapaGeralDerivados");
const { montarModeloDetalhes } = await import("@/components/mapa/detalhes-lote/catalogo");
const { default: PlanoPastejoLinhas, textoOrigemCrescimento } = await import("@/components/pastagem/PlanoPastejoLinhas");
const { default: MapaInsights } = await import("@/components/mapa/MapaInsights");

afterEach(() => cleanup());

const CULTURA = Object.freeze({ id: "cu1", nome: "MARANDU", especie: "Urochloa brizantha", kg_ms_por_cm: 100, altura_entrada_cm: 30, altura_saida_cm: 15, crescimento_kg_ms_ha_dia: Array(12).fill(60) });
const grupo = (o) => ({ id: "g1", area_id: "a5", categoria_manejo_id: null, peso_atual: 450, cabecas_inicio: 30, peso_inicio: 450, mudancas: [], pesos: [], ...o });
const regua = (o) => ({ id: "m", area_id: "a5", cultura_id: "cu1", metodo: "REGUA", created_date: "2026-11-01T10:00:00Z", ...o });
const area = (o) => ({ id: "a5", empresa_id: "emp-1", nome: "PASTO 5", tipo_cultura: "Pastagem", tamanho_hectares: 5, cultura_id: "cu1", ...o });
const HOJE = "2026-12-07";
const PAR = [
  regua({ id: "m1", data_medicao: "2026-11-01", altura_media_cm: 20, massa_seca_kg_ha: 2000 }),
  regua({ id: "m2", data_medicao: "2026-11-11", altura_media_cm: 19, massa_seca_kg_ha: 1900, created_date: "2026-11-11T10:00:00Z" }),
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

  it("CRESC-1 — com 30 UA em 5 ha: 2.000 → 1.900 em 10 dias + 600 comidos = 50 kg MS/ha/dia", () => {
    expect(medir({})).toEqual([
      {
        area_id: "a5",
        cultura_id: "cu1",
        de: "2026-11-01",
        ate: "2026-11-11",
        dias: 10,
        massa_de: 2000,
        massa_ate: 1900,
        consumo_kg_ha: 600,
        ua_dias: 300,
        com_gado: true,
        bruto: 50,
        kg_ms_ha_dia: 50,
        meses: { 11: 10 },
      },
    ]);
  });

  it("CRESC-2 — pasto vazio: a diferença das massas; gado que entra e sai no meio conta só nos dias dele", () => {
    const vazio = medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], massa_seca_kg_ha: 2300 }] });
    expect(vazio).toMatchObject([{ consumo_kg_ha: 0, com_gado: false, kg_ms_ha_dia: 30 }]);
    // 10 UA nos dias 06, 07 e 08 (sai no 09): 3 × 10 × 10 ÷ 5 = 60 kg/ha; 2.000 → 2.040: (40 + 60) ÷ 10 = 10.
    const passou = grupo({ cabecas_inicio: 0, mudancas: [{ dia: "2026-11-06", delta: 10 }, { dia: "2026-11-09", delta: -10 }] });
    expect(medir({ ocupacao: [passou], medicoes: [PAR[0], { ...PAR[1], massa_seca_kg_ha: 2040 }] })).toMatchObject([{ consumo_kg_ha: 60, ua_dias: 30, kg_ms_ha_dia: 10 }]);
  });

  it("CRESC-3 — o que não vale: sem a leitura do gado, gado sem UA, intervalo fora de 7–60 dias, cultura trocada, acima de 500, fora de 1 ano", () => {
    expect(medir({ ocupacao: null })).toEqual([]);
    expect(medir({ ocupacao: [grupo({ peso_inicio: null, peso_atual: null })] })).toEqual([]);
    expect(medir({ medicoes: [PAR[0], { ...PAR[1], data_medicao: "2026-11-03" }] })).toEqual([]);
    // D-PROD-465: menos de 7 dias não vale (o erro da régua pesa mais que o crescimento); 7 dias já vale.
    expect(medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], data_medicao: "2026-11-07" }] })).toEqual([]);
    expect(medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], data_medicao: "2026-11-08", massa_seca_kg_ha: 2070 }] })).toMatchObject([{ dias: 7, kg_ms_ha_dia: 10 }]);
    expect(medir({ medicoes: [PAR[0], { ...PAR[1], data_medicao: "2027-01-05" }], hoje: "2027-01-10" })).toEqual([]);
    expect(medir({ medicoes: [PAR[0], { ...PAR[1], cultura_id: "cu2" }] })).toEqual([]);
    expect(medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], massa_seca_kg_ha: 7100 }] })).toEqual([]);
    expect(medir({ hoje: "2027-12-01" })).toEqual([]);
    expect(medir({ medicoes: PAR.map((m) => ({ ...m, metodo: "VISUAL" })) })).toEqual([]);
    expect(medir({ areas: [area({ tamanho_hectares: null })] })).toEqual([]);
  });

  it("CRESC-4 — queda maior que o consumo (seca, pisoteio) vale 0; duas medições no mesmo dia: vale a última lançada", () => {
    const seca = medir({ ocupacao: [], medicoes: [PAR[0], { ...PAR[1], massa_seca_kg_ha: 1000 }] });
    expect(seca).toMatchObject([{ bruto: -100, kg_ms_ha_dia: 0 }]);
    const corrigida = { ...PAR[1], id: "m3", massa_seca_kg_ha: 2200, created_date: "2026-11-11T12:00:00Z" };
    expect(medir({ medicoes: [...PAR, corrigida] })).toMatchObject([{ massa_ate: 2200, kg_ms_ha_dia: 80 }]);
  });

  it("CRESC-5 — o crescimento que vale no mês: o de partida (cadastro) misturado com o medido pelos dias medidos", () => {
    const medidos = medir({});
    // (10 dias × 50 + 15 × 60) ÷ 25 = 56.
    expect(crescimentoQueVale(CULTURA, 11, medidos)).toEqual({ kg_ms_ha_dia: 56, origem: "MEDIDO", partida: 60, origem_partida: "CULTURA", da_fazenda: 50, dias_medidos: 10, pares: 1 });
    expect(crescimentoQueVale(CULTURA, 12, medidos)).toMatchObject({ kg_ms_ha_dia: 60, origem: "CULTURA", dias_medidos: 0 });
    expect(crescimentoQueVale({ ...CULTURA, id: "cu2" }, 11, medidos)).toMatchObject({ kg_ms_ha_dia: 60, origem: "CULTURA" });
    expect(crescimentoQueVale({ especie: "Urochloa brizantha" }, 11, medidos)).toMatchObject({ origem: "SUGESTAO" });
    expect(crescimentoQueVale(CULTURA, 13, medidos)).toBeNull();
    expect(diasPorMes("2026-11-25", "2026-12-05")).toEqual({ 11: 5, 12: 5 });
    expect(hectaresDoPasto({ tamanho_hectares: 10, area_pastejada: 8 })).toBe(8);
    expect(textoOrigemCrescimento(crescimentoQueVale(CULTURA, 11, medidos))).toBe("medido na fazenda: 50 kg em 10 dias de medições, junto com o 60 da cultura");
  });
});

describe("CAP — a capacidade de cada pasto, pelos dados dele (capacidadeDoPasto, D-PROD-465)", () => {
  const par = (o) => ({ area_id: "a5", ate: "2026-11-11", dias: 10, bruto: 50, ...o });

  it("CAP-1 — o crescimento do pasto: só os pares DELE dos últimos 60 dias, na média pelos dias, negativos entram, nunca abaixo de 0", () => {
    expect([EFICIENCIA_PASTEJO, DIAS_CAPACIDADE]).toEqual([0.5, 60]);
    const medidos = [
      par({}),
      par({ ate: "2026-11-25", dias: 14, bruto: -10 }),
      par({ area_id: "a9", ate: "2026-11-20", bruto: 80 }),
      par({ ate: "2026-08-01", dias: 20, bruto: 90 }),
      par({ ate: "2026-12-20", bruto: 90 }),
    ];
    // (10 × 50 + 14 × −10) ÷ 24 = 15; o do outro pasto, o de agosto (128 dias) e o do futuro ficam de fora.
    expect(crescimentoDoPasto({ areaId: "a5", medidos, hoje: HOJE })).toEqual({ kgMsHaDia: 15, pares: 2, dias: 24, ate: "2026-11-25" });
    expect(crescimentoDoPasto({ areaId: "a5", medidos: [par({ bruto: -30 })], hoje: HOJE })).toEqual({ kgMsHaDia: 0, pares: 1, dias: 10, ate: "2026-11-11" });
    expect(crescimentoDoPasto({ areaId: "a7", medidos, hoje: HOJE })).toBeNull();
    expect(crescimentoDoPasto({ areaId: "a5", medidos, hoje: "x" })).toBeNull();
  });

  it("CAP-2 — medida: 50 kg/ha/dia × 50% ÷ 10 = 2,5 UA/ha em 8 ha = 20 UA; sem medição, a digitada; sem as duas, nenhuma", () => {
    const pasto = area({ tamanho_hectares: 10, area_pastejada: 8, capacidade_maxima: 20 });
    expect(capacidadeDoPasto({ area: pasto, medidos: [par({})], hoje: HOJE })).toEqual({
      origem: "MEDIDO", ua: 20, uaHa: 2.5, hectares: 8, crescimentoKgHaDia: 50, pares: 1, dias: 10, ate: "2026-11-11", digitada: 20,
    });
    expect(capacidadeDoPasto({ area: pasto, medidos: [], hoje: HOJE })).toEqual({
      origem: "CADASTRO", ua: 20, uaHa: 2.5, hectares: 8, crescimentoKgHaDia: null, pares: 0, dias: 0, ate: null, digitada: 20,
    });
    // O par velho (fora dos 60 dias) não vale: volta à digitada.
    expect(capacidadeDoPasto({ area: pasto, medidos: [par({ ate: "2026-09-01" })], hoje: HOJE })).toMatchObject({ origem: "CADASTRO" });
    expect(capacidadeDoPasto({ area: area({}), medidos: [], hoje: HOJE })).toBeNull();
    // O capim não cresceu: capacidade medida em zero.
    expect(capacidadeDoPasto({ area: area({}), medidos: [par({ bruto: -30 })], hoje: HOJE })).toMatchObject({ origem: "MEDIDO", ua: 0, uaHa: 0 });
    // Sem hectares: só a digitada, sem UA/ha.
    expect(capacidadeDoPasto({ area: area({ tamanho_hectares: null, capacidade_maxima: 15 }), medidos: [par({})], hoje: HOJE })).toMatchObject({ origem: "CADASTRO", ua: 15, uaHa: null });
    expect(capacidadeDoPasto({ area: area({ tamanho_hectares: null }), medidos: [par({})], hoje: HOJE })).toBeNull();
    expect(capacidadeDoPasto({ area: area({ tipo_cultura: "infraestrutura", capacidade_maxima: 20 }), medidos: [par({})], hoje: HOJE })).toBeNull();
    expect(ehPasto(area({ tipo_cultura: "Infraestrutura " }))).toBe(false);
  });

  it("CAP-3 — a da fazenda: o pasto medido tem a dele; o da MESMA cultura sem medição não herda número (o erro dos 7,6 UA/ha)", () => {
    const medidos = crescimentosMedidos({ medicoes: PAR, areas: [area({})], culturas: [CULTURA], ocupacao: [grupo({})], hoje: HOJE });
    const caps = capacidadesDaFazenda({
      areas: [
        area({}),
        area({ id: "a7", tamanho_hectares: 10 }),
        area({ id: "a8", tamanho_hectares: 10, capacidade_maxima: 18 }),
        area({ id: "curral", tipo_cultura: "infraestrutura", capacidade_maxima: 5 }),
        area({ id: "sem-ha", tamanho_hectares: null }),
      ],
      medidos,
      hoje: "2026-11-20",
    });
    expect(Object.keys(caps)).toEqual(["a5", "a8"]);
    // PASTO 5: 2.000 → 1.900 em 10 dias + 600 comidos = 50 kg/ha/dia × 50% ÷ 10 = 2,5 UA/ha × 5 ha = 12,5 UA.
    expect(caps.a5).toMatchObject({ origem: "MEDIDO", uaHa: 2.5, ua: 12.5, crescimentoKgHaDia: 50 });
    expect(caps.a8).toMatchObject({ origem: "CADASTRO", ua: 18, uaHa: 1.8 });
    expect(capacidadesDaFazenda({ areas: [area({ capacidade_maxima: 20 })], medidos: [], hoje: "x" })).toEqual({});
    expect(TEXTO_SEM_CAPACIDADE).toBe("Sem medição: meça o pasto 2 vezes, de 7 a 60 dias uma da outra, ou digite a capacidade no cadastro do pasto.");
  });

  it("CAP-4 — faixas: até 70% baixa, até 110% ideal, acima superlotação", () => {
    expect([faixaDaCapacidade(70), faixaDaCapacidade(70.1), faixaDaCapacidade(110), faixaDaCapacidade(110.1), faixaDaCapacidade(null)]).toEqual([
      "baixa", "ideal", "ideal", "superlotacao", null,
    ]);
  });
});

describe("PLANO — o plano do pasto com o gado de cada dia", () => {
  const HOJE_P = "2027-01-11";
  const MARANDU = { ...CULTURA, crescimento_kg_ms_ha_dia: Array(12).fill(20) };
  const AREA = area({ id: "a1", tamanho_hectares: 5, area_pastejada: 4 });
  const base = {
    area: AREA,
    cultura: MARANDU,
    medicoes: [regua({ area_id: "a1", data_medicao: "2027-01-01", altura_media_cm: 30, created_date: "2027-01-01T10:00:00Z" })],
    lotesDaArea: [{ id: "l", area_atual_id: "a1", quantidade_cabecas: 20, peso_medio_kg: 450, data_entrada: "2027-01-01" }],
    hoje: HOJE_P,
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

  it("PLANO-3 — a capacidade medida no pasto: 40 kg/ha/dia × 50% ÷ 10 = 2 UA/ha em 4 ha (8 UA); com 20 UA, 250% ocupada", () => {
    const medidos = [{ area_id: "a1", ate: "2027-01-01", dias: 20, bruto: 40 }];
    const plano = planoDoPasto({ ...base, area: { ...AREA, capacidade_maxima: 12 }, ocupacao, medidos });
    expect(plano.capacidade).toEqual({ origem: "MEDIDO", ua: 8, uaHa: 2, hectares: 4, crescimentoKgHaDia: 40, pares: 1, dias: 20, ate: "2027-01-01", digitada: 12 });
    expect(plano.pctCapacidade).toBe(250);
    render(<PlanoPastejoLinhas plano={plano} hoje={HOJE_P} />);
    const linha = screen.getByTestId("plano-capacidade");
    expect(linha.textContent).toContain("Capacidade do pasto");
    expect(linha.textContent).toContain("2,00 UA/ha");
    expect(linha.textContent).toContain(
      "medida: o capim cresceu 40,0 kg MS/ha/dia neste pasto (1 par de medições) × 50% de aproveitamento ÷ 10 kg por UA · 8,0 UA no pasto · 250% ocupada · cadastrada: 12,0 UA",
    );
    expect(screen.getByTestId("plano-crescimento").textContent).toContain("Crescimento esperado em Jan");
    expect(screen.getByTestId("plano-massa-hoje").textContent).toContain("projetada até hoje com o gado de cada dia");
    expect(screen.getByTestId("plano-dias").textContent).toContain("Dias de pastejo (restam)");
  });

  it("PLANO-4 — sem crescimento medido no pasto: a digitada; sem as duas, a linha diz o que falta", () => {
    const cadastrada = planoDoPasto({ ...base, area: { ...AREA, capacidade_maxima: 12 }, ocupacao });
    expect(cadastrada.capacidade).toMatchObject({ origem: "CADASTRO", ua: 12, uaHa: 3 });
    const { unmount } = render(<PlanoPastejoLinhas plano={cadastrada} hoje={HOJE_P} />);
    expect(screen.getByTestId("plano-capacidade").textContent).toContain("cadastrada no pasto (ainda sem crescimento medido nele) · 12,0 UA no pasto · 167% ocupada");
    expect(screen.getByTestId("plano-capacidade").textContent).toContain("3,00 UA/ha");
    unmount();
    const sem = planoDoPasto({ ...base, ocupacao });
    expect(sem).toMatchObject({ capacidade: null, pctCapacidade: null, pasto: true });
    render(<PlanoPastejoLinhas plano={sem} hoje={HOJE_P} />);
    expect(screen.getByTestId("plano-capacidade").textContent).toContain(TEXTO_SEM_CAPACIDADE);
  });
});

describe("TELAS — a capacidade do pasto vale nos detalhes, no mapa e nos Insights", () => {
  const AREA = { id: "aX", nome: "PASTO X", tipo_cultura: "Pastagem", tamanho_hectares: 10, capacidade_maxima: 100, status_ocupacao: "Alto" };
  const lotes = [{ id: "l1", area_atual_id: "aX", quantidade_cabecas: 20, peso_medio_kg: 450, categoria: "BOI", data_entrada: "2026-11-01" }];
  const CAP = { origem: "MEDIDO", ua: 10, uaHa: 1, hectares: 10, crescimentoKgHaDia: 20, pares: 1, dias: 10, ate: "2026-11-11", digitada: 100 };
  const detalhes = (capacidade, area = AREA) => montarModeloDetalhes({ area, lotes, hoje: new Date(2026, 10, 21), capacidade }).area;
  const porRotulo = (a) => Object.fromEntries(a.lotacao.map((c) => [c.rotulo, c]));

  it("TELA-1 — Detalhes do pasto: medida (sub, dica, % e aviso); cadastrada; sem as duas, — com o que falta", () => {
    const medida = detalhes(CAP);
    expect(porRotulo(medida)["Capacidade (UA/ha)"]).toMatchObject({
      texto: "1,00",
      sub: "medida",
      dica: "medida: o capim cresceu 20,0 kg MS/ha/dia neste pasto × 50% de aproveitamento ÷ 10 kg MS por UA · cadastrada: 10,00 UA/ha",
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

    // O capim não cresceu nas medições: capacidade 0 e o aviso de que o gado come o estoque do pasto.
    const parado = detalhes({ ...CAP, ua: 0, uaHa: 0, crescimentoKgHaDia: 0 });
    expect(porRotulo(parado)["Capacidade (UA/ha)"].texto).toBe("0,00");
    expect(porRotulo(parado)["% da capacidade"].texto).toBe("—");
    expect(parado.alertas.map((a) => a.frase)).toEqual(["O capim não cresceu nas medições dos últimos 60 dias: o gado está comendo o estoque do pasto."]);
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
