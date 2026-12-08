/**
 * MAIKE-UA-FORRAGEM — UA (D-PROD-465: só 1 UA = 450 kg de peso vivo), densidade da régua calibrada, crescimento por
 * mês, sobra alvo, dias de pastejo e saída prevista.
 *  - domínio puro: unidadeAnimal, massaDeForragem e planejamentoPastejo (contas conferidas à mão);
 *  - telas: campos novos da cultura, linhas do plano de pastejo e a régua com kg MS/ha; a tela de categorias não tem
 *    mais "UA por cabeça" nem a escolha da regra de UA.
 * Dados sintéticos.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

const notify = vi.hoisted(() => ({ notifyWarning: vi.fn(), notifySuccess: vi.fn(), notifyInfo: vi.fn(), notifyError: vi.fn() }));
vi.mock("@/lib/maikeNotify", async (importOriginal) => ({ ...(await importOriginal()), ...notify }));

const unidadeAnimal = await import("@/domain/pastagem/unidadeAnimal");
const { KG_MS_POR_UA_DIA, KG_POR_UA, TEXTO_UA, somarUa, uaDoGrupo, uaPorCabeca } = unidadeAnimal;
const {
  crescimentoDoMes, crescimentoSugerido, densidadeDaCultura, densidadeDePartida, grupoDaCultura, massaDaAltura, massaDaMedicao,
} = await import("@/domain/pastagem/massaDeForragem");
const { DIAS_PASTEJO_MAXIMO, diasDePastejo, planoDoPasto, projetarMassa } = await import("@/domain/pastagem/planejamentoPastejo");
const { statusOcupacaoDaArea } = await import("@/domain/mapa/mapaGeralDerivados");
const { default: FormularioCultura, FORMULARIO_CULTURA_ID } = await import("@/components/culturas/FormularioCultura");
const { getCulturaFieldValue } = await import("@/components/culturas/TabelaCulturas");
const { CATEGORIAS_MANEJO_COLUNAS } = await import("@/components/categorias-manejo/TabelaCategoriasManejo");
const { default: PlanoPastejoLinhas } = await import("@/components/pastagem/PlanoPastejoLinhas");
const { resumoDaMedicao } = await import("@/components/pastagem/PainelForragemArea");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const HOJE = "2027-01-11";
const MARANDU = Object.freeze({
  id: "cu1",
  nome: "MARANDU",
  especie: "Urochloa brizantha",
  kg_ms_por_cm: 100,
  altura_entrada_cm: 30,
  altura_saida_cm: 15,
  crescimento_kg_ms_ha_dia: Array(12).fill(20),
});
const AREA = Object.freeze({ id: "a1", empresa_id: "emp-1", nome: "PIQUETE 1", tamanho_hectares: 5, area_pastejada: 4, cultura_id: "cu1" });
const regua = (o) => ({ id: "m", area_id: "a1", cultura_id: "cu1", metodo: "REGUA", data_medicao: HOJE, created_date: `${HOJE}T10:00:00Z`, ...o });
const lote = (o) => ({ id: "l", area_atual_id: "a1", quantidade_cabecas: 20, peso_medio_kg: 450, data_entrada: "2027-01-01", ...o });

describe("UA — uma regra só: 1 UA = 450 kg de peso vivo (unidadeAnimal, D-PROD-465)", () => {
  it("UA-1 — 450 kg = 1 UA; 225 kg = 0,5; sem peso, sem UA; 1 UA come 10 kg MS por dia", () => {
    expect([KG_POR_UA, KG_MS_POR_UA_DIA, TEXTO_UA]).toEqual([450, 10, "1 UA = 450 kg"]);
    expect(uaPorCabeca({ peso_kg: 450 })).toBe(1);
    expect(uaPorCabeca({ peso_kg: 225 })).toBe(0.5);
    expect(uaPorCabeca({ peso_kg: "300" })).toBeCloseTo(300 / 450, 10);
    expect(uaPorCabeca({ peso_kg: null })).toBeNull();
    expect(uaPorCabeca({ peso_kg: 0 })).toBeNull();
    expect(uaPorCabeca()).toBeNull();
  });

  it("UA-2 — as 3 regras saíram: a categoria e a fazenda não mudam a UA", () => {
    for (const nome of ["REGRA_UA_PESO", "regraDeUa", "descreverRegraUa", "uaDaCategoria", "sugestaoUaDaCategoria", "classeUaDaCategoria", "CLASSES_UA", "ROTULO_MODELO_UA"]) {
      expect(unidadeAnimal[nome]).toBeUndefined();
    }
    expect(uaDoGrupo({ quantidade_cabecas: 10, peso_medio_kg: 500, categoria_manejo_id: "c1" })).toBeCloseTo(5000 / 450, 10);
    expect(uaDoGrupo({ quantidade_cabecas: 0, peso_medio_kg: 500 })).toBe(0);
    expect(uaDoGrupo({ quantidade_cabecas: 3, peso_medio_kg: null })).toBeNull();
    expect(CATEGORIAS_MANEJO_COLUNAS.map((c) => c.id)).not.toContain("ua_cabeca");
  });

  it("UA-3 — soma: só conta UA de quem tem peso; a ocupação pelo peso", () => {
    const grupos = [{ quantidade_cabecas: 10, peso_medio_kg: 450 }, { quantidade_cabecas: 5, peso_medio_kg: null }, { quantidade_cabecas: 0 }];
    expect(somarUa(grupos)).toEqual({ ua: 10, cabecas: 15, medidos: 10 });
    // Capacidade 10 UA: 10 × 300 kg = 6,67 UA → 67%, "Médio"; 10 × 500 kg = 11,1 UA → 111%, "Sobrepastoreado".
    expect(statusOcupacaoDaArea({ capacidade_maxima: 10 }, [{ quantidade_cabecas: 10, peso_medio_kg: 300, categoria_manejo_id: "c1" }])).toBe("Médio");
    expect(statusOcupacaoDaArea({ capacidade_maxima: 10 }, [{ quantidade_cabecas: 10, peso_medio_kg: 500 }])).toBe("Sobrepastoreado");
  });
});

describe("Forragem — densidade da régua, calibração e crescimento (massaDeForragem)", () => {
  it("FOR-1 — grupo e densidade de partida pela espécie; a da cultura vale quando digitada", () => {
    expect(grupoDaCultura({ especie: "Urochloa brizantha" }).grupo).toBe("BRACHIARIA");
    expect(grupoDaCultura({ nome: "MOMBAÇA" }).grupo).toBe("PANICUM");
    expect(grupoDaCultura({ nome: "TIFTON 85" }).grupo).toBe("CYNODON");
    expect(grupoDaCultura({}).grupo).toBe("GENERICO");
    expect(densidadeDePartida({ kg_ms_por_cm: 95 })).toEqual({ kg_ms_por_cm: 95, origem: "CULTURA" });
    expect(densidadeDePartida({ especie: "Urochloa brizantha" })).toEqual({ kg_ms_por_cm: 120, origem: "SUGESTAO" });
  });

  it("FOR-2 — calibração: (n × fazenda + 2 × partida) ÷ (n + 2), só amostras da cultura pela régua em 365 dias", () => {
    const cultura = { id: "cu9", especie: "Urochloa brizantha" }; // partida 120
    const medicoes = [
      regua({ id: "1", cultura_id: "cu9", altura_media_cm: 20, massa_seca_kg_ha: 3000, data_medicao: "2027-01-01" }),
      regua({ id: "2", cultura_id: "cu9", altura_media_cm: 20, massa_seca_kg_ha: 3000, data_medicao: "2026-12-20" }),
      regua({ id: "3", cultura_id: "outra", altura_media_cm: 10, massa_seca_kg_ha: 9000 }),
      regua({ id: "4", cultura_id: "cu9", metodo: "OLHO", altura_media_cm: 10, massa_seca_kg_ha: 9000 }),
      regua({ id: "5", cultura_id: "cu9", altura_media_cm: 10 }),
      regua({ id: "6", cultura_id: "cu9", altura_media_cm: 10, massa_seca_kg_ha: 9000, data_medicao: "2025-11-01" }),
      regua({ id: "7", cultura_id: "cu9", altura_media_cm: 10, massa_seca_kg_ha: 9000, data_medicao: "2027-02-01" }),
    ];
    expect(densidadeDaCultura(cultura, medicoes, HOJE)).toEqual({
      kg_ms_por_cm: 135,
      origem: "CALIBRADA",
      amostras: 2,
      partida: 120,
      origem_partida: "SUGESTAO",
      da_fazenda: 150,
      // D-PROD-470: janeiro e dezembro são águas; as duas amostras são das águas.
      epoca: "AGUAS",
      fora_da_epoca: false,
    });
    expect(densidadeDaCultura(cultura, [], HOJE)).toMatchObject({ kg_ms_por_cm: 120, origem: "SUGESTAO", amostras: 0 });
  });

  it("FOR-3 — massa da medição: amostra de corte vale; régua × densidade; no olho, nada", () => {
    expect(massaDaMedicao(regua({ altura_media_cm: 25, massa_seca_kg_ha: 2500 }), 120)).toEqual({ kg_ms_ha: 2500, origem: "AMOSTRA" });
    expect(massaDaMedicao(regua({ altura_media_cm: 25 }), 120)).toEqual({ kg_ms_ha: 3000, origem: "REGUA" });
    expect(massaDaMedicao(regua({ metodo: "OLHO" }), 120)).toBeNull();
    expect(massaDaAltura(10, null)).toBeNull();
  });

  it("FOR-4 — crescimento do mês: o da cultura; vazio, pico da espécie × fator do mês", () => {
    const cultura = { especie: "Urochloa brizantha", crescimento_kg_ms_ha_dia: [30, null, null, null, null, null, null, null, null, null, null, null] };
    expect(crescimentoDoMes(cultura, 1)).toEqual({ kg_ms_ha_dia: 30, origem: "CULTURA" });
    // D-PROD-470: curva da Embrapa Cerrados (fev 0,95; jun 0,17) × pico 80 do grupo Brachiaria.
    expect(crescimentoDoMes(cultura, 2)).toEqual({ kg_ms_ha_dia: 76, origem: "SUGESTAO" });
    expect(crescimentoDoMes(cultura, 6)).toEqual({ kg_ms_ha_dia: 14, origem: "SUGESTAO" });
    expect(crescimentoDoMes(cultura, 13)).toBeNull();
    expect(crescimentoSugerido({ especie: "Urochloa brizantha" })).toHaveLength(12);
  });
});

describe("Plano de pastejo — dias e saída prevista (planejamentoPastejo)", () => {
  it("PLAN-1 — dias = (massa − sobra) ÷ (consumo − crescimento); cresce mais que come = 300+", () => {
    // 20 UA em 4 ha comem 50 kg MS/ha/dia; crescendo 20, o pasto perde 30 por dia: 1.500 ÷ 30 = 50 dias.
    expect(diasDePastejo({ massaKgHa: 3000, sobraKgHa: 1500, crescimentoKgHaDia: 20, ua: 20, hectares: 4 })).toEqual({
      dias: 50,
      limitado: false,
      consumoKgHaDia: 50,
    });
    expect(diasDePastejo({ massaKgHa: 3000, sobraKgHa: 1500, crescimentoKgHaDia: 20, ua: 4, hectares: 4 })).toEqual({
      dias: DIAS_PASTEJO_MAXIMO,
      limitado: true,
      consumoKgHaDia: 10,
    });
    expect(diasDePastejo({ massaKgHa: 100000, sobraKgHa: 0, crescimentoKgHaDia: 0, ua: 4, hectares: 40 })).toMatchObject({ dias: 300, limitado: true });
    expect(diasDePastejo({ massaKgHa: 1000, sobraKgHa: 1500, crescimentoKgHaDia: 0, ua: 20, hectares: 4 })).toMatchObject({ dias: 0 });
    expect(diasDePastejo({ massaKgHa: 3000, sobraKgHa: 1500, ua: null, hectares: 4 })).toBeNull();
  });

  it("PLAN-2 — massa projetada: cresce todo dia; com gado, tira o consumo; nunca acima do teto", () => {
    const base = { massa: 3000, desde: "2027-01-01", ate: "2027-01-11", cultura: MARANDU, consumoKgHaDia: 50 };
    expect(projetarMassa({ ...base, gadoDesde: "2026-12-01" })).toBe(2700);
    // Gado desde 06/01: 10 dias crescendo 20 e 6 dias comendo 50.
    expect(projetarMassa({ ...base, gadoDesde: "2027-01-06" })).toBe(2900);
    expect(projetarMassa({ ...base, consumoKgHaDia: 0, teto: 3100 })).toBe(3100);
    expect(projetarMassa({ ...base, desde: "2027-01-12" })).toBeNull();
  });

  it("PLAN-3 — pasto completo: massa de hoje, sobra pela altura de saída, UA/ha, 50 dias e saída em 02/03/2027", () => {
    const plano = planoDoPasto({
      area: AREA,
      cultura: MARANDU,
      medicoes: [regua({ id: "m1", altura_media_cm: 30 })],
      lotesDaArea: [lote({})],
      hoje: HOJE,
    });
    expect(plano).toMatchObject({
      hectares: 4,
      massaMedida: { kg_ms_ha: 3000, origem: "REGUA" },
      massaHoje: 3000,
      teto: 4500,
      sobra: { kg_ms_ha: 1500, altura_cm: 15, origem: "CULTURA" },
      crescimento: { kg_ms_ha_dia: 20, origem: "CULTURA" },
      cabecas: 20,
      ua: 20,
      uaHa: 5,
      consumoKgHaDia: 50,
      gadoDesde: "2027-01-01",
      dias: { dias: 50, limitado: false },
      saidaPrevista: "2027-03-02",
      pendencia: null,
    });
    expect(plano.densidade).toMatchObject({ kg_ms_por_cm: 100, origem: "CULTURA" });
  });

  it("PLAN-4 — o que falta: área, medição recente (60 dias), altura de saída, gado, UA", () => {
    const base = { area: AREA, cultura: MARANDU, medicoes: [regua({ altura_media_cm: 30 })], lotesDaArea: [lote({})], hoje: HOJE };
    expect(planoDoPasto({ ...base, area: { id: "a1" } }).pendencia).toBe("SEM_AREA");
    const velha = planoDoPasto({ ...base, medicoes: [regua({ altura_media_cm: 30, data_medicao: "2026-11-01" })] });
    expect(velha).toMatchObject({ pendencia: "SEM_MEDICAO", massaHoje: null, dias: null, saidaPrevista: null });
    expect(planoDoPasto({ ...base, cultura: { ...MARANDU, altura_saida_cm: null } }).pendencia).toBe("SEM_SAIDA");
    expect(planoDoPasto({ ...base, lotesDaArea: [lote({ peso_medio_kg: null })] }).pendencia).toBe("SEM_UA");
    // Pasto vazio: (3.000 − 1.500) × 4 ha = 6.000 kg MS = 600 diárias de UA.
    expect(planoDoPasto({ ...base, lotesDaArea: [] })).toMatchObject({
      pendencia: "SEM_GADO",
      dias: null,
      disponivelKgHa: 1500,
      disponivelKg: 6000,
      diariasUa: 600,
    });
  });

  it("PLAN-5 — a categoria não muda os dias: a UA é sempre o peso ÷ 450", () => {
    const plano = planoDoPasto({ area: AREA, cultura: MARANDU, medicoes: [regua({ altura_media_cm: 30 })], lotesDaArea: [lote({ categoria_manejo_id: "c1" })], hoje: HOJE });
    expect(plano).toMatchObject({ ua: 20, consumoKgHaDia: 50, dias: { dias: 50 }, saidaPrevista: "2027-03-02" });
  });
});

describe("telas — cultura e plano", () => {
  const enviarCultura = () => fireEvent.submit(document.getElementById(FORMULARIO_CULTURA_ID));

  it("TELA-1 — cultura: densidade e crescimento por mês vão como número; vazio = null; sugestão no placeholder", () => {
    const onSubmit = vi.fn();
    render(<FormularioCultura onSubmit={onSubmit} toolbarActions initialData={{ nome: "X", tipo: "PASTAGEM", especie: "Urochloa brizantha" }} />);
    // D-PROD-470: os números ficam fechados em "Ajustar números (opcional)".
    expect(screen.queryByTestId("cultura-kg-ms-por-cm")).toBeNull();
    fireEvent.click(screen.getByTestId("cultura-ajustar-botao"));
    const densidade = screen.getByTestId("cultura-kg-ms-por-cm");
    expect(densidade.getAttribute("placeholder")).toBe("SUGESTÃO: 120");
    expect(screen.getByTestId("cultura-crescimento-jan").getAttribute("placeholder")).toBe("74");
    expect(screen.getByTestId("cultura-crescimento-jun").getAttribute("placeholder")).toBe("14");
    fireEvent.change(densidade, { target: { value: "95,5" } });
    fireEvent.change(screen.getByTestId("cultura-crescimento-jan"), { target: { value: "30" } });
    fireEvent.change(screen.getByTestId("cultura-crescimento-dez"), { target: { value: "0" } });
    enviarCultura();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const corpo = onSubmit.mock.calls[0][0];
    expect(corpo.kg_ms_por_cm).toBe(95.5);
    expect(corpo.crescimento_kg_ms_ha_dia).toEqual([30, null, null, null, null, null, null, null, null, null, null, 0]);
  });

  it("TELA-2 — cultura: densidade 0 ou acima de 1.000 e crescimento inválido não enviam", () => {
    const onSubmit = vi.fn();
    render(<FormularioCultura onSubmit={onSubmit} toolbarActions initialData={{ nome: "X", tipo: "PASTAGEM" }} />);
    fireEvent.click(screen.getByTestId("cultura-ajustar-botao"));
    const densidade = screen.getByTestId("cultura-kg-ms-por-cm");
    for (const ruim of ["0", "1001", "12,34", "abc"]) {
      fireEvent.change(densidade, { target: { value: ruim } });
      enviarCultura();
    }
    fireEvent.change(densidade, { target: { value: "" } });
    for (const ruim of ["501", "-1", "x"]) {
      fireEvent.change(screen.getByTestId("cultura-crescimento-mar"), { target: { value: ruim } });
      enviarCultura();
    }
    expect(onSubmit).not.toHaveBeenCalled();
    expect(notify.notifyWarning).toHaveBeenCalledTimes(7);
  });

  it("TELA-3 — cultura gravada abre com os valores; a grade mostra a densidade", () => {
    const cultura = { ...MARANDU, tipo: "PASTAGEM", kg_ms_por_cm: 120.5, crescimento_kg_ms_ha_dia: [40.5, ...Array(11).fill(null)] };
    render(<FormularioCultura onSubmit={vi.fn()} readOnly initialData={cultura} />);
    expect(screen.getByTestId("cultura-kg-ms-por-cm").value).toBe("120,5");
    expect(screen.getByTestId("cultura-crescimento-jan").value).toBe("40,5");
    expect(screen.getByTestId("cultura-crescimento-fev").value).toBe("");
    expect(getCulturaFieldValue(cultura, "kg_ms_por_cm")).toBe("120,5");
    expect(getCulturaFieldValue({ kg_ms_por_cm: null }, "kg_ms_por_cm")).toBe("");
  });

  it("TELA-6 — linhas do plano: massa, sobra, lotação, dias e saída prevista; pasto vazio mostra o disponível", () => {
    const base = { area: AREA, cultura: MARANDU, medicoes: [regua({ altura_media_cm: 30 })], hoje: HOJE };
    const { unmount } = render(<PlanoPastejoLinhas plano={planoDoPasto({ ...base, lotesDaArea: [lote({})] })} hoje={HOJE} />);
    expect(screen.getByTestId("plano-massa-hoje").textContent).toContain("3.000 kg MS/ha");
    expect(screen.getByTestId("plano-sobra").textContent).toContain("1.500 kg MS/ha");
    expect(screen.getByTestId("plano-crescimento").textContent).toContain("Crescimento esperado em Jan");
    expect(screen.getByTestId("plano-lotacao").textContent).toContain("5,00 UA/ha");
    const dias = screen.getByTestId("plano-dias");
    expect(dias.textContent).toContain("50 dias");
    expect(dias.textContent).toContain("saída prevista 02/03/2027");
    expect(screen.queryByTestId("plano-pendencia")).toBeNull();
    unmount();
    render(<PlanoPastejoLinhas plano={planoDoPasto({ ...base, lotesDaArea: [] })} hoje={HOJE} />);
    const disponivel = screen.getByTestId("plano-disponivel");
    expect(disponivel.textContent).toContain("6.000 kg MS");
    expect(disponivel.textContent).toContain("600 diárias de UA");
    expect(screen.queryByTestId("plano-dias")).toBeNull();
  });

  it("TELA-7 — sem medição recente o plano diz o que falta; a régua sem amostra mostra a massa estimada", () => {
    const plano = planoDoPasto({ area: AREA, cultura: MARANDU, medicoes: [], lotesDaArea: [lote({})], hoje: HOJE });
    render(<PlanoPastejoLinhas plano={plano} hoje={HOJE} />);
    expect(within(screen.getByTestId("plano-pendencia")).getByText(/Meça o pasto pela régua/)).toBeTruthy();
    expect(screen.queryByTestId("plano-massa-hoje")).toBeNull();
    expect(resumoDaMedicao(regua({ altura_media_cm: 25 }), 120)).toBe("Régua 25,0 cm · ≈ 3.000 kg MS/ha");
    expect(resumoDaMedicao(regua({ altura_media_cm: 25, massa_seca_kg_ha: 2800 }), 120)).toBe("Régua 25,0 cm · 2.800 kg MS/ha");
    expect(resumoDaMedicao(regua({ altura_media_cm: 25 }))).toBe("Régua 25,0 cm");
  });
});
