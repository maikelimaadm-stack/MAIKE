/**
 * D-PROD-470 — o pasto por ÉPOCA (águas, transição, seca), com o lançamento igual e as contas por trás:
 *  - a época do mês sai da curva do ano da Embrapa Cerrados (Brasil Central): águas nov a abr, transição mai e out,
 *    seca jun a set — igual para todo capim;
 *  - calibração em duas épocas: medição da seca usa as amostras de corte da seca; sem nenhuma, as das águas, com o aviso;
 *  - capacidade do mês = esperado do capim no mês × rendimento do pasto × 50% ÷ 10 kg MS por UA × ha, nos 12 meses;
 *  - dias de pastejo dia a dia, com o crescimento de cada mês (a seca entra na conta);
 *  - cadastro simples: escolhe o capim da lista da Embrapa e o resto se preenche; os números ficam fechados.
 * Contas conferidas à mão. Dados sintéticos.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

const { curvaDaCultura, crescimentoSugerido, densidadeDaCultura, densidadeDePartida, epocaDaCalibracao, epocaDoMes, picoDaCultura } =
  await import("@/domain/pastagem/massaDeForragem");
const { CAPINS, capimDaCultura, capimPorId, preencherComCapim } = await import("@/domain/pastagem/catalogoCapins");
const { crescimentosMedidos } = await import("@/domain/pastagem/crescimentoDaFazenda");
const { capacidadeDoPasto, capacidadePorEpoca } = await import("@/domain/pastagem/capacidadeDoPasto");
const { diasDePastejoNoAno, planoDoPasto } = await import("@/domain/pastagem/planejamentoPastejo");
const { default: PlanoPastejoLinhas, textoMeses, textoOrigemDensidade } = await import("@/components/pastagem/PlanoPastejoLinhas");
const { default: FormularioCultura, FORMULARIO_CULTURA_ID } = await import("@/components/culturas/FormularioCultura");

afterEach(() => cleanup());

// Braquiária sem cultivar e sem números no cadastro: a sugestão do grupo das braquiárias (pico 80 × fator do mês,
// Brasil Central; densidade 120). Fora da lista de capins de propósito: estas contas não dependem dela.
const BRAQUIARIA = Object.freeze({ id: "cm", nome: "BRAQUIÁRIA", especie: "Urochloa brizantha" });
const regua = (o) => ({ id: "m", area_id: "p3", cultura_id: "cm", metodo: "REGUA", created_date: "2027-01-01T10:00:00Z", ...o });

describe("EPOCA — as épocas do ano pela curva da Embrapa Cerrados", () => {
  it("EPOCA-1 — águas nov a abr, transição mai e out, seca jun a set; calibração: águas out a mai, seca jun a set", () => {
    // 80 × [0,93 0,95 1 0,91 0,70 0,17 0,09 0,06 0,26 0,60 0,95 0,91], arredondado.
    expect(curvaDaCultura(BRAQUIARIA)).toEqual([74, 76, 80, 73, 56, 14, 7, 5, 21, 48, 76, 73]);
    expect(picoDaCultura(BRAQUIARIA)).toBe(80);
    const meses = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    expect(meses.map((m) => epocaDoMes(m))).toEqual([
      "AGUAS", "AGUAS", "AGUAS", "AGUAS", "TRANSICAO", "SECA", "SECA", "SECA", "SECA", "TRANSICAO", "AGUAS", "AGUAS",
    ]);
    expect(meses.map((m) => epocaDaCalibracao(m))).toEqual([
      "AGUAS", "AGUAS", "AGUAS", "AGUAS", "AGUAS", "SECA", "SECA", "SECA", "SECA", "AGUAS", "AGUAS", "AGUAS",
    ]);
    // Mês inválido: águas (não tira nada da conta).
    expect(epocaDoMes(13)).toBe("AGUAS");
    expect(epocaDaCalibracao(0)).toBe("AGUAS");
  });

  it("EPOCA-2 — os meses de cada época em texto curto", () => {
    expect(textoMeses([1, 2, 3, 4, 11, 12])).toBe("nov a abr");
    expect(textoMeses([5, 10])).toBe("mai, out");
    expect(textoMeses([4, 5, 10])).toBe("abr a mai, out");
    expect(textoMeses([6, 7, 8, 9])).toBe("jun a set");
    expect(textoMeses([7])).toBe("jul");
    expect(textoMeses([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toBe("o ano todo");
    expect(textoMeses([])).toBe("");
  });
});

describe("CALIB — a calibração da régua por época (águas e seca)", () => {
  // Partida da braquiária: 120 kg MS/ha por cm. Amostras das águas: 3.000 kg a 20 cm (150/cm). Da seca: 3.600 a 20 cm (180/cm).
  const aguas = [
    regua({ id: "a1", altura_media_cm: 20, massa_seca_kg_ha: 3000, data_medicao: "2027-01-10" }),
    regua({ id: "a2", altura_media_cm: 20, massa_seca_kg_ha: 3000, data_medicao: "2027-02-10" }),
  ];
  const seca = [
    regua({ id: "s1", altura_media_cm: 20, massa_seca_kg_ha: 3600, data_medicao: "2027-06-10" }),
    regua({ id: "s2", altura_media_cm: 20, massa_seca_kg_ha: 3600, data_medicao: "2027-07-10" }),
  ];

  it("CALIB-1 — medição da seca usa as amostras da seca; das águas, as das águas: (2 × fazenda + 2 × 120) ÷ 4", () => {
    const todas = [...aguas, ...seca];
    // Águas: (2 × 150 + 2 × 120) ÷ 4 = 135. Seca: (2 × 180 + 2 × 120) ÷ 4 = 150.
    expect(densidadeDaCultura(BRAQUIARIA, todas, "2027-07-20", "2027-07-20")).toMatchObject({ kg_ms_por_cm: 150, amostras: 2, da_fazenda: 180, epoca: "SECA", fora_da_epoca: false });
    expect(densidadeDaCultura(BRAQUIARIA, todas, "2027-07-20", "2027-02-01")).toMatchObject({ kg_ms_por_cm: 135, amostras: 2, da_fazenda: 150, epoca: "AGUAS", fora_da_epoca: false });
  });

  it("CALIB-2 — sem amostra da seca, a seca usa as das águas, com o aviso para cortar uma na seca", () => {
    const d = densidadeDaCultura(BRAQUIARIA, aguas, "2027-07-20");
    expect(d).toMatchObject({ kg_ms_por_cm: 135, origem: "CALIBRADA", amostras: 2, epoca: "SECA", fora_da_epoca: true });
    expect(textoOrigemDensidade(d)).toBe("ajustada com 2 amostras de corte da fazenda das águas: corte 1 amostra na seca");
    expect(textoOrigemDensidade(densidadeDaCultura(BRAQUIARIA, [...aguas, ...seca], "2027-07-20"))).toBe("ajustada com 2 amostras de corte da fazenda da seca");
    // Sem nenhuma amostra: a partida, sem aviso.
    expect(densidadeDaCultura(BRAQUIARIA, [], "2027-07-20")).toMatchObject({ kg_ms_por_cm: 120, origem: "SUGESTAO", amostras: 0, epoca: "SECA", fora_da_epoca: false });
  });

  it("CALIB-3 — o crescimento entre duas medições pela régua usa a calibração da época de cada uma", () => {
    // Maio (águas, 135/cm) a junho (seca, 150/cm), 20 cm nas duas, pasto vazio: (3.000 − 2.700) ÷ 30 = 10 kg/ha/dia.
    const medicoes = [
      ...aguas,
      ...seca,
      regua({ id: "r1", area_id: "p9", altura_media_cm: 20, data_medicao: "2027-05-10" }),
      regua({ id: "r2", area_id: "p9", altura_media_cm: 20, data_medicao: "2027-06-09", created_date: "2027-06-09T10:00:00Z" }),
    ];
    const medidos = crescimentosMedidos({
      medicoes, areas: [{ id: "p9", tipo_cultura: "Pastagem", tamanho_hectares: 10 }], culturas: [BRAQUIARIA], ocupacao: [], hoje: "2027-07-20",
    });
    expect(medidos).toMatchObject([{ area_id: "p9", de: "2027-05-10", ate: "2027-06-09", dias: 30, massa_de: 2700, massa_ate: 3000, kg_ms_ha_dia: 10 }]);
  });
});

describe("CAPEP — a capacidade do pasto em cada época", () => {
  // Pasto 3: 10 ha de braquiária. Em janeiro (30 dias, pasto vazio) cresceu 60 kg/ha/dia; a curva esperava 74.
  // Rendimento: (30 × 60 + 15 × 80) ÷ (30 × 74 + 15 × 80) = 3.000 ÷ 3.420 = 0,88.
  const AREA = { id: "p3", nome: "PASTO 3", tipo_cultura: "Pastagem", tamanho_hectares: 10, cultura_id: "cm" };
  const medidos = [{ area_id: "p3", cultura_id: "cm", ate: "2027-01-31", dias: 30, bruto: 60 }];

  it("CAPEP-1 — os 12 meses a partir de fevereiro: curva × 0,88 × 50% ÷ 10 × 10 ha", () => {
    const cap = capacidadeDoPasto({ area: AREA, cultura: BRAQUIARIA, medidos, hoje: "2027-02-10" });
    expect(cap).toMatchObject({ origem: "MEDIDO", rendimento: 0.88, medidoKgHaDia: 60, esperadoKgHaDia: 74, crescimentoKgHaDia: 66.9 });
    expect(cap.ua).toBeCloseTo(33.45, 6);
    expect(cap.meses.map((m) => m.mes)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1]);
    // 76 × 0,88 = 66,9; 80 → 70,4; 73 → 64,2; 56 → 49,3; 14 → 12,3; 7 → 6,2; 5 → 4,4; 21 → 18,5; 48 → 42,2; 74 → 65,1.
    expect(cap.meses.map((m) => m.kgMsHaDia)).toEqual([66.9, 70.4, 64.2, 49.3, 12.3, 6.2, 4.4, 18.5, 42.2, 66.9, 64.2, 65.1]);
    const [aguas, transicao, seca] = cap.epocas;
    expect(aguas).toMatchObject({ epoca: "AGUAS", meses: [1, 2, 3, 4, 11, 12] });
    expect([aguas.uaMin, aguas.uaMax]).toEqual([expect.closeTo(32.1, 6), expect.closeTo(35.2, 6)]);
    expect(transicao).toMatchObject({ epoca: "TRANSICAO", meses: [5, 10] });
    expect([transicao.uaMin, transicao.uaMax]).toEqual([expect.closeTo(21.1, 6), expect.closeTo(24.65, 6)]);
    expect(seca).toMatchObject({ epoca: "SECA", meses: [6, 7, 8, 9] });
    expect([seca.uaMin, seca.uaMax]).toEqual([expect.closeTo(2.2, 6), expect.closeTo(9.25, 6)]);
    // Em julho, o "agora" é o da seca: 6,2 × 50% ÷ 10 × 10 ha = 3,1 UA.
    expect(capacidadeDoPasto({ area: AREA, cultura: BRAQUIARIA, medidos, hoje: "2027-07-10" }).ua).toBeCloseTo(3.1, 6);
    expect(capacidadePorEpoca([])).toEqual([]);
  });

  it("CAPEP-2 — o painel mostra a capacidade de cada época com os meses e o UA/ha", () => {
    const plano = planoDoPasto({ area: AREA, cultura: BRAQUIARIA, medicoes: [], lotesDaArea: [], hoje: "2027-02-10", ocupacao: [], medidos });
    render(<PlanoPastejoLinhas plano={plano} hoje="2027-02-10" />);
    const aguas = screen.getByTestId("plano-epoca-AGUAS").textContent;
    expect(aguas).toContain("Capacidade nas águas");
    expect(aguas).toContain("nov a abr · 3,21 a 3,52 UA/ha");
    expect(aguas).toContain("32,1 a 35,2 UA");
    expect(screen.getByTestId("plano-epoca-TRANSICAO").textContent).toContain("mai, out · 2,11 a 2,47 UA/ha");
    expect(screen.getByTestId("plano-epoca-TRANSICAO").textContent).toContain("21,1 a 24,7 UA");
    expect(screen.getByTestId("plano-epoca-SECA").textContent).toContain("jun a set · 0,22 a 0,93 UA/ha");
    expect(screen.getByTestId("plano-epoca-SECA").textContent).toContain("2,2 a 9,3 UA");
  });
});

describe("DIAS — os dias de pastejo dia a dia, com o crescimento de cada mês", () => {
  const cresce = (/** @type {number} */ mes) => ({ 4: 30, 5: 20, 6: 10 })[mes] ?? 0;

  it("DIAS-1 — 3.000 kg, sobra 1.500, gado come 40/dia de 20/04: abril −10/dia, maio −20, junho −30: sai em 26/06 (67 dias, seca)", () => {
    // 21–30/04: 3.000 − 100 = 2.900; maio: 2.900 − 620 = 2.280; junho: 2.280 − 30 × 26 = 1.500 (27/06 já fica abaixo).
    const r = diasDePastejoNoAno({ massaKgHa: 3000, sobraKgHa: 1500, desde: "2027-04-20", consumoKgHaDia: 40, crescimentoNoMes: cresce });
    expect(r).toEqual({ dias: 67, limitado: false, consumoKgHaDia: 40, epocaDaSaida: "SECA" });
    // Com o crescimento de abril o tempo todo, a conta antiga daria 1.500 ÷ 10 = 150 dias.
  });

  it("DIAS-2 — cresce mais do que come o ano todo: limitado; teto segura a massa; abaixo da sobra: 0; sem gado: nada", () => {
    expect(diasDePastejoNoAno({ massaKgHa: 3000, sobraKgHa: 1500, desde: "2027-01-01", consumoKgHaDia: 5, crescimentoNoMes: () => 10 })).toMatchObject({ dias: 300, limitado: true });
    // Teto 3.100: nas águas a massa sobe até o teto; na seca (0/dia) cai 40/dia: 1.600 ÷ 40 = 40 dias depois de 31/05.
    const comTeto = diasDePastejoNoAno({
      massaKgHa: 3000, sobraKgHa: 1500, desde: "2027-04-30", consumoKgHaDia: 40, teto: 3100, crescimentoNoMes: (m) => (m === 5 ? 100 : 0),
    });
    expect(comTeto).toMatchObject({ dias: 31 + 40, limitado: false });
    expect(diasDePastejoNoAno({ massaKgHa: 1400, sobraKgHa: 1500, desde: "2027-04-30", consumoKgHaDia: 40, crescimentoNoMes: cresce })).toMatchObject({ dias: 0 });
    expect(diasDePastejoNoAno({ massaKgHa: 3000, sobraKgHa: 1500, desde: "2027-04-30", consumoKgHaDia: 0, crescimentoNoMes: cresce })).toBeNull();
    expect(diasDePastejoNoAno({ massaKgHa: null, sobraKgHa: 1500, desde: "2027-04-30", consumoKgHaDia: 40, crescimentoNoMes: cresce })).toBeNull();
  });

  it("DIAS-3 — no plano, o pasto com rendimento usa o crescimento DELE em cada mês, e a linha diz a época da saída", () => {
    // Pasto 3 em 10 ha. Medido em 01/04 a 25 cm × 120 = 3.000; sobra 15 cm = 1.800. Rendimento 0,88 (como no CAPEP).
    const cultura = { ...BRAQUIARIA, altura_entrada_cm: 35, altura_saida_cm: 15 };
    const comGado = (/** @type {number} */ cabecas) =>
      planoDoPasto({
        area: { id: "p3", tipo_cultura: "Pastagem", tamanho_hectares: 10, cultura_id: "cm" },
        cultura,
        medicoes: [regua({ id: "x", data_medicao: "2027-04-01", altura_media_cm: 25 })],
        lotesDaArea: [{ id: "l", area_atual_id: "p3", quantidade_cabecas: cabecas, peso_medio_kg: 450, data_entrada: "2027-04-01" }],
        hoje: "2027-04-01",
        ocupacao: null,
        medidos: [{ area_id: "p3", cultura_id: "cm", ate: "2027-01-31", dias: 30, bruto: 60 }],
      });
    // 40 UA (450 kg) em 10 ha comem 40 kg/ha/dia.
    const plano = comGado(40);
    expect(plano.crescimento).toMatchObject({ kg_ms_ha_dia: 64, origem: "PASTO", partida: 73, rendimento: 0.88, epoca: "AGUAS" });
    expect(plano.massaHoje).toBe(3000);
    expect(plano.sobra).toMatchObject({ kg_ms_ha: 1800 });
    // Abril (02 a 30, 29 dias): 64,2 − 40 = +24,2 → 3.701,8; maio: 49,3 − 40 = +9,3 × 31 → 3.990,1;
    // junho: 12,3 − 40 = −27,7 × 30 → 3.159,1; julho: 6,2 − 40 = −33,8 × 31 → 2.111,3;
    // agosto: 4,4 − 40 = −35,6: no dia 9 fica abaixo de 1.800 → 29 + 31 + 30 + 31 + 8 = 129 dias, saída 08/08 (seca).
    // Com o crescimento de abril o ano todo, a conta antiga dava "300+ dias" (cresce mais do que come).
    expect(plano.dias).toEqual({ dias: 129, limitado: false, consumoKgHaDia: 40, epocaDaSaida: "SECA" });
    expect(plano.saidaPrevista).toBe("2027-08-08");
    render(<PlanoPastejoLinhas plano={plano} hoje="2027-04-01" />);
    expect(screen.getByTestId("plano-dias").textContent).toContain("129 dias");
    expect(screen.getByTestId("plano-dias").textContent).toContain("saída prevista 08/08/2027 (seca) · conta o crescimento de cada mês");

    // 60 UA (60 kg/ha/dia): abril +4,2 × 29 → 3.121,8; maio −10,7 × 31 → 2.790,1; junho −47,7: no dia 21 fica abaixo
    // → 29 + 31 + 20 = 80 dias, saída 20/06 (seca).
    expect(comGado(60).dias).toEqual({ dias: 80, limitado: false, consumoKgHaDia: 60, epocaDaSaida: "SECA" });
    // 20 UA (20 kg/ha/dia): o estoque das águas segura a seca; não chega na sobra em 300 dias.
    expect(comGado(20).dias).toMatchObject({ limitado: true });
  });
});

describe("CAPIM — a lista de capins da Embrapa (cadastro simples)", () => {
  it("CAPIM-1 — o capim sai do nome, da espécie ou da cultivar, sem acento; fora da lista, nenhum", () => {
    expect(capimDaCultura({ nome: "BRACHIARIA BRIZANTHA CV. MARANDU" })?.id).toBe("marandu");
    expect(capimDaCultura({ nome: "PANICUM CV. MOMBAÇA" })?.id).toBe("mombaca");
    expect(capimDaCultura({ nome: "XARAÉS" })?.id).toBe("xaraes");
    expect(capimDaCultura({ nome: "DECUMBENS BASILISK" })?.id).toBe("basilisk");
    expect(capimDaCultura({ nome: "BRS CARINÁS", especie: "Urochloa decumbens" })?.id).toBe("carinas");
    expect(capimDaCultura({ nome: "HUMIDICOLA" })?.id).toBe("humidicola");
    expect(capimDaCultura({ especie: "Urochloa humidicola", cultivar: "BRS Tupi" })?.id).toBe("tupi");
    expect(capimDaCultura({ nome: "TIFTON 85" })?.id).toBe("tifton85");
    expect(capimDaCultura({ nome: "BRAQUIÁRIA", especie: "Urochloa brizantha" })).toBeNull();
    expect(capimDaCultura({})).toBeNull();
    expect(capimDaCultura(null)).toBeNull();
    // Cada capim da lista se acha pelo próprio nome (nenhum fica escondido por outro).
    for (const c of CAPINS) expect(capimDaCultura({ nome: c.nome, especie: c.especie, cultivar: c.cultivar })?.id).toBe(c.id);
  });

  it("CAPIM-2 — sem números no cadastro, valem os da Embrapa: densidade do capim e pico × curva do ano (com o piso na seca)", () => {
    const marandu = { cultivar: "Marandu" };
    expect(densidadeDePartida(marandu)).toEqual({ kg_ms_por_cm: 145, origem: "SUGESTAO" });
    // 54 × [0,93 0,95 1 0,91 0,70 0,17 0,09 0,06 0,26 0,60 0,95 0,91].
    expect(crescimentoSugerido(marandu)).toEqual([50, 51, 54, 49, 38, 9, 5, 3, 14, 32, 51, 49]);
    // Humidícola aguenta a seca: nunca abaixo de 55% do pico (40 × 0,55 = 22).
    expect(crescimentoSugerido({ nome: "HUMIDÍCOLA" })).toEqual([37, 38, 40, 36, 28, 22, 22, 22, 22, 24, 38, 36]);
    // Paiaguás: piso de 28% (60 × 0,28 = 16,8 → 17).
    expect(crescimentoSugerido({ nome: "PAIAGUÁS" }).slice(5, 9)).toEqual([17, 17, 17, 17]);
    expect(densidadeDePartida({ nome: "MOMBAÇA" })).toEqual({ kg_ms_por_cm: 60, origem: "SUGESTAO" });
    // O que foi digitado vale mais que a lista.
    expect(densidadeDePartida({ cultivar: "Marandu", kg_ms_por_cm: 130 })).toEqual({ kg_ms_por_cm: 130, origem: "CULTURA" });
  });

  it("CAPIM-3 — escolher o capim preenche o vazio e o que ainda é do capim anterior; o digitado fica", () => {
    const vazio = { nome: "", tipo: "", especie: "", cultivar: "", altura_entrada_cm: "", altura_saida_cm: "", dias_descanso: "" };
    const marandu = preencherComCapim(vazio, capimPorId("marandu"));
    expect(marandu).toEqual({
      nome: "BRAQUIÁRIA MARANDU", tipo: "PASTAGEM", especie: "Urochloa brizantha", cultivar: "Marandu",
      altura_entrada_cm: "35", altura_saida_cm: "20", dias_descanso: "28",
    });
    // Trocou para Xaraés: tudo era do Marandu, tudo muda.
    expect(preencherComCapim(marandu, capimPorId("xaraes"), capimPorId("marandu"))).toMatchObject({
      nome: "BRAQUIÁRIA XARAÉS", cultivar: "Xaraés", altura_entrada_cm: "40", altura_saida_cm: "20",
    });
    // Digitou a entrada (30) e o nome: ficam.
    const digitado = { ...marandu, nome: "PASTO DO RIO", altura_entrada_cm: "30" };
    expect(preencherComCapim(digitado, capimPorId("piata"), capimPorId("marandu"))).toMatchObject({
      nome: "PASTO DO RIO", cultivar: "BRS Piatã", altura_entrada_cm: "30", altura_saida_cm: "20",
    });
    // Coastcross sem alturas na Embrapa: o campo fica vazio; o tipo digitado fica.
    expect(preencherComCapim({ ...vazio, tipo: "CAPINEIRA" }, capimPorId("coastcross"))).toMatchObject({
      tipo: "CAPINEIRA", altura_entrada_cm: "", altura_saida_cm: "", dias_descanso: "24",
    });
    expect(preencherComCapim(vazio, null)).toBe(vazio);
  });

  it("CAPIM-4 — no cadastro: escolhe Mombaça, o resto se preenche e os números ficam fechados (vão vazios)", async () => {
    const onSubmit = vi.fn();
    render(<FormularioCultura onSubmit={onSubmit} toolbarActions />);
    expect(screen.queryByTestId("cultura-kg-ms-por-cm")).toBeNull();
    fireEvent.click(screen.getByTestId("cultura-capim"));
    fireEvent.click(await screen.findByRole("option", { name: "Mombaça — Panicum (colonião)" }));
    expect(screen.getByLabelText("Nome da cultura").value).toBe("MOMBAÇA");
    expect(screen.getByLabelText("Altura de entrada (cm)").value).toBe("85");
    expect(screen.getByLabelText("Altura de saída (cm)").value).toBe("45");
    expect(screen.getByLabelText("Dias de descanso").value).toBe("25");
    expect(screen.getByTestId("cultura-ajustar-texto").textContent).toBe(
      "Números da Embrapa para Mombaça: 60 kg MS/ha por cm de régua e até 60 kg MS/ha por dia nas águas. As medições do pasto ajustam sozinhas.",
    );
    fireEvent.submit(document.getElementById(FORMULARIO_CULTURA_ID));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      nome: "MOMBAÇA", tipo: "PASTAGEM", especie: "Megathyrsus maximus", cultivar: "Mombaça",
      altura_entrada_cm: "85", altura_saida_cm: "45", dias_descanso: 25, kg_ms_por_cm: null, crescimento_kg_ms_ha_dia: null,
    });
    // Abrir "Ajustar números" mostra a sugestão da Embrapa nos campos vazios.
    fireEvent.click(screen.getByTestId("cultura-ajustar-botao"));
    expect(screen.getByTestId("cultura-kg-ms-por-cm").getAttribute("placeholder")).toBe("SUGESTÃO: 60");
    expect(screen.getByTestId("cultura-crescimento-mar").getAttribute("placeholder")).toBe("60");
  });

  it("CAPIM-5 — cultura gravada com número digitado abre com os números à mostra; lavoura não pede capim", () => {
    render(<FormularioCultura onSubmit={vi.fn()} readOnly initialData={{ id: "c1", nome: "MARANDU", tipo: "PASTAGEM", cultivar: "Marandu", kg_ms_por_cm: 130 }} />);
    expect(screen.getByLabelText("Capim").value).toBe("Marandu (braquiarão)");
    expect(screen.getByTestId("cultura-kg-ms-por-cm").value).toBe("130");
    cleanup();
    render(<FormularioCultura onSubmit={vi.fn()} initialData={{ nome: "MILHO", tipo: "LAVOURA" }} />);
    expect(screen.queryByTestId("cultura-capim")).toBeNull();
  });
});
