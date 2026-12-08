/**
 * D-PROD-458 — quanto o capim cresce COM o gado dentro, e a capacidade calculada.
 *  - gadoNoPasto: o gado de cada pasto dia a dia (cabeças, peso, UA e o que comeu);
 *  - crescimentoDaFazenda: o crescimento aprendido entre duas medições, somando o que o gado comeu;
 *  - capacidadeDoPasto: capacidade = crescimento do mês × ha ÷ 10 kg MS por UA por dia;
 *  - o plano do pasto com o gado de cada dia; a capacidade calculada no Detalhes do pasto, nas cores de Ocupação do
 *    mapa e nos Insights (a digitada no cadastro fica só de referência).
 * Contas conferidas à mão. Dados sintéticos.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const { REGRA_UA_PESO, regraDeUa } = await import("@/domain/pastagem/unidadeAnimal");
const { cabecasNoDia, consumoNoPeriodo, gadoNoDia, gruposDoPasto, pesoNoDia } = await import("@/domain/pastagem/gadoNoPasto");
const { crescimentoQueVale, crescimentosMedidos, diasPorMes, hectaresDoPasto } = await import("@/domain/pastagem/crescimentoDaFazenda");
const { capacidadeDoMes, capacidadesDaFazenda, ehPasto, faixaDaCapacidade } = await import("@/domain/pastagem/capacidadeDoPasto");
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

  it("GADO-3 — UA do dia pela regra da fazenda; grupo sem como medir conta em semUa; só os grupos do pasto", () => {
    const grupos = [grupo({}), grupo({ id: "g2", cabecas_inicio: 4, peso_inicio: null, peso_atual: null }), grupo({ id: "g3", area_id: "outro" })];
    const doPasto = gruposDoPasto(grupos, "a5");
    expect(doPasto.map((g) => g.id)).toEqual(["g1", "g2"]);
    expect(gadoNoDia(doPasto, "2026-11-01", REGRA_UA_PESO)).toEqual({ cabecas: 34, ua: 30, semUa: 4 });
    const touro = { id: "c1", nome: "TOUROS", ua_cabeca: 1.5 };
    expect(gadoNoDia([grupo({ categoria_manejo_id: "c1" })], "2026-11-01", regraDeUa({ ua_modelo: "CATEGORIA" }, [touro])).ua).toBe(45);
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
  const medir = (o) => crescimentosMedidos({ medicoes: PAR, areas: [area({})], culturas: [CULTURA], ocupacao: [grupo({})], regraUa: REGRA_UA_PESO, hoje: HOJE, ...o });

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

  it("CRESC-3 — o que não vale: sem a leitura do gado, gado sem UA, intervalo fora de 3–60 dias, cultura trocada, acima de 500, fora de 1 ano", () => {
    expect(medir({ ocupacao: null })).toEqual([]);
    expect(medir({ ocupacao: [grupo({ peso_inicio: null, peso_atual: null })] })).toEqual([]);
    expect(medir({ medicoes: [PAR[0], { ...PAR[1], data_medicao: "2026-11-03" }] })).toEqual([]);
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

describe("CAP — a capacidade calculada (capacidadeDoPasto)", () => {
  it("CAP-1 — crescimento × ha ÷ 10: 50 kg/ha/dia em 8 ha = 5 UA/ha, 40 UA; a digitada vem junto, só de referência", () => {
    expect(capacidadeDoMes({ area: area({ tamanho_hectares: 10, area_pastejada: 8, capacidade_maxima: 20 }), crescimentoKgHaDia: 50 })).toEqual({
      ua: 40, uaHa: 5, hectares: 8, crescimentoKgHaDia: 50, digitada: 20,
    });
    expect(capacidadeDoMes({ area: area({ tipo_cultura: "infraestrutura" }), crescimentoKgHaDia: 50 })).toBeNull();
    expect(capacidadeDoMes({ area: area({ tamanho_hectares: null }), crescimentoKgHaDia: 50 })).toBeNull();
    expect(capacidadeDoMes({ area: area({}), crescimentoKgHaDia: null })).toBeNull();
    expect(ehPasto(area({ tipo_cultura: "Infraestrutura " }))).toBe(false);
  });

  it("CAP-2 — a da fazenda: cada pasto com a cultura dele e o medido; infraestrutura e pasto sem área ficam de fora", () => {
    const medidos = crescimentosMedidos({ medicoes: PAR, areas: [area({})], culturas: [CULTURA], ocupacao: [grupo({})], regraUa: REGRA_UA_PESO, hoje: HOJE });
    const caps = capacidadesDaFazenda({
      areas: [area({}), area({ id: "curral", tipo_cultura: "infraestrutura" }), area({ id: "sem-ha", tamanho_hectares: null }), area({ id: "a6", cultura_id: null, cultura: { ...CULTURA, id: "cu2" } }), area({ id: "a7", tamanho_hectares: 10 })],
      culturas: [CULTURA],
      medidos,
      hoje: "2026-11-20",
    });
    expect(Object.keys(caps)).toEqual(["a5", "a6", "a7"]);
    // O medido no PASTO 5 vale para a cultura dele (Marandu) em todos os pastos dela: (10 × 50 + 15 × 60) ÷ 25 = 56.
    expect(caps.a5).toMatchObject({ uaHa: 5.6, ua: 28, origem: "MEDIDO" });
    expect(caps.a7).toMatchObject({ uaHa: 5.6, ua: 56, origem: "MEDIDO" });
    // Outra cultura (pela cultura do pasto, sem cadastro): o de partida.
    expect(caps.a6).toMatchObject({ uaHa: 6, ua: 30, origem: "CULTURA" });
    expect(capacidadesDaFazenda({ areas: [area({})], culturas: [], hoje: "x" })).toEqual({});
  });

  it("CAP-3 — faixas: até 70% baixa, até 110% ideal, acima superlotação", () => {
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
    regraUa: REGRA_UA_PESO,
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

  it("PLANO-3 — a capacidade do mês: 20 kg/ha/dia em 4 ha = 2 UA/ha (8 UA); com 20 UA, 250% ocupada", () => {
    const plano = planoDoPasto({ ...base, area: { ...AREA, capacidade_maxima: 12 }, ocupacao });
    expect(plano.capacidade).toEqual({ ua: 8, uaHa: 2, hectares: 4, crescimentoKgHaDia: 20, digitada: 12 });
    expect(plano.pctCapacidade).toBe(250);
    render(<PlanoPastejoLinhas plano={plano} hoje={HOJE_P} />);
    const linha = screen.getByTestId("plano-capacidade");
    expect(linha.textContent).toContain("Capacidade em Jan");
    expect(linha.textContent).toContain("2,00 UA/ha");
    expect(linha.textContent).toContain("8,0 UA no pasto (crescimento × ha ÷ 10 kg) · 250% ocupada · cadastrada: 12,0 UA");
    expect(screen.getByTestId("plano-massa-hoje").textContent).toContain("projetada até hoje com o gado de cada dia");
    expect(screen.getByTestId("plano-dias").textContent).toContain("Dias de pastejo (restam)");
  });
});

describe("TELAS — a capacidade calculada vale nos detalhes, no mapa e nos Insights", () => {
  const AREA = { id: "aX", nome: "PASTO X", tipo_cultura: "Pastagem", tamanho_hectares: 10, capacidade_maxima: 100, status_ocupacao: "Alto" };
  const lotes = [{ id: "l1", area_atual_id: "aX", quantidade_cabecas: 20, peso_medio_kg: 450, categoria: "BOI", data_entrada: "2026-11-01" }];
  const CAP = { ua: 10, uaHa: 1, hectares: 10, crescimentoKgHaDia: 10, digitada: 100 };

  it("TELA-1 — Detalhes do pasto: % da capacidade e aviso pela calculada; a cadastrada só na dica; sem a calculada, —", () => {
    const comCap = montarModeloDetalhes({ area: AREA, lotes, hoje: new Date(2026, 10, 21), capacidade: CAP }).area;
    const por = Object.fromEntries(comCap.lotacao.map((c) => [c.rotulo, c]));
    expect(por["Capacidade (UA/ha)"]).toMatchObject({ texto: "1,00", dica: "o capim cresce 10 kg MS/ha/dia ÷ 10 kg por UA · cadastrada: 10,00 UA/ha" });
    expect(por["% da capacidade"].texto).toBe("200%");
    expect(comCap.alertas.map((a) => a.frase)).toEqual(["Lotação de 2,00 UA/ha acima da capacidade do capim (1,00 UA/ha)."]);
    expect(comCap.campos.dias).toMatchObject({ rotulo: "Dias no pasto", texto: "20" });
    // A cadastrada (100 UA, 20% ocupada) não vale mais para a % nem para o aviso.
    const semCap = montarModeloDetalhes({ area: AREA, lotes, hoje: new Date(2026, 10, 21) }).area;
    const por2 = Object.fromEntries(semCap.lotacao.map((c) => [c.rotulo, c]));
    expect(por2["Capacidade (UA/ha)"].texto).toBe("—");
    expect(por2["% da capacidade"].texto).toBe("—");
    expect(semCap.alertas).toEqual([]);
  });

  it("TELA-2 — cores de Ocupação do mapa: com as calculadas, valem elas (a cadastrada fica de fora)", () => {
    expect(statusOcupacaoPorArea([AREA], lotes, REGRA_UA_PESO, { aX: CAP })).toEqual({ aX: "Sobrepastoreado" });
    expect(statusOcupacaoPorArea([AREA], lotes, REGRA_UA_PESO, { aX: { ...CAP, ua: 25 } })).toEqual({ aX: "Alto" });
    expect(statusOcupacaoPorArea([AREA], lotes, REGRA_UA_PESO, { aX: { ...CAP, ua: 100 } })).toEqual({ aX: "Médio" });
    // Sem calculada para o pasto (infraestrutura, sem área): o que o servidor diz.
    expect(statusOcupacaoPorArea([AREA], lotes, REGRA_UA_PESO, {})).toEqual({ aX: "Alto" });
    // Quem não passa as calculadas (só os testes antigos) segue com a cadastrada.
    expect(statusOcupacaoDaArea(AREA, lotes, REGRA_UA_PESO)).toBe("Médio");
  });

  it("TELA-3 — Insights: Capacidade Total e Lotação pela calculada", () => {
    render(<MapaInsights lotes={lotes} areas={[AREA]} eventosSupl={[]} pontosSuplementacao={[]} regraUa={REGRA_UA_PESO} capacidades={{ aX: CAP }} />);
    expect(screen.getByText("10,0 UA")).toBeTruthy();
    expect(screen.queryByText("100,0 UA")).toBeNull();
    expect(screen.getAllByText("200%").length).toBeGreaterThan(0);
  });
});
