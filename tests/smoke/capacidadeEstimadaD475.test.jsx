/**
 * D-PROD-475 — a capacidade ESTIMADA pelo capim e o aviso de medir na próxima entrada do gado.
 *  - sem par de medições e sem capacidade digitada, o pasto com capim tem a estimada: a curva do capim com rendimento 1
 *    (Marandu da lista da Embrapa: dezembro 49 kg MS/ha/dia × 50% ÷ 10 = 2,45 UA/ha);
 *  - a ordem: medida > cadastrada > estimada; sem capim (ou capim que não é de pastejo), nenhuma;
 *  - o que falta medir: a próxima entrada do gado, na janela de 14 a 60 dias depois da última medição;
 *  - a estimada vale no painel do pasto, nos Detalhes (marcada "estimada") e nas cores de ocupação do mapa.
 * D-PROD-487: a estimada só depois da 1ª medição do pasto pela régua; aqui o pasto 16 tem as de 07/12 e 08/12
 * (`MEDICOES`). O pasto nunca medido: `capacidadeSoComMedicaoD487.test.jsx`.
 * Contas conferidas à mão. Dados sintéticos (o pasto imita o caso de 07/12 e 08/12: 35 cm na entrada, 20 cm na saída).
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const {
  TEXTO_SEM_CAPACIDADE, TEXTO_SEM_CAPIM, capacidadeDoPasto, capacidadesDaFazenda, capimDePastejo, estimativaDoCapim,
  faltaParaCapacidade, textoDaEstimativa,
} = await import("@/domain/pastagem/capacidadeDoPasto");
const { planoDoPasto } = await import("@/domain/pastagem/planejamentoPastejo");
const { statusOcupacaoPorArea } = await import("@/domain/mapa/mapaGeralDerivados");
const { montarModeloDetalhes } = await import("@/components/mapa/detalhes-lote/catalogo");
const { default: PlanoPastejoLinhas } = await import("@/components/pastagem/PlanoPastejoLinhas");

afterEach(() => cleanup());

const HOJE = "2026-12-08";
const MARANDU = Object.freeze({ id: "c1", nome: "BRACHIARIA BRIZANTHA CV. MARANDU", especie: "Urochloa brizantha", cultivar: "Marandu", tipo: "PASTAGEM" });
const pasto = (o = {}) => ({ id: "p16", nome: "PASTO 16", tipo_cultura: "Pastagem", tamanho_hectares: 57.18, cultura_id: "c1", ...o });
const regua = (dia, cm) => ({ id: `m-${dia}`, area_id: "p16", cultura_id: "c1", metodo: "REGUA", data_medicao: dia, altura_media_cm: cm, created_date: `${dia}T10:00:00Z` });
const MEDICOES = [regua("2026-12-07", 35), regua("2026-12-08", 20)];
const LOTE = Object.freeze({ id: "l1", area_atual_id: "p16", quantidade_cabecas: 100, peso_medio_kg: 450, categoria: "BOI", data_entrada: "2026-12-07" });

describe("EST — a capacidade estimada pelo capim", () => {
  it("EST-1 — Marandu em 57,18 ha, dezembro: 49 × 50% ÷ 10 = 2,45 UA/ha = 140,1 UA; as 3 épocas pela curva da Embrapa", () => {
    const cap = capacidadeDoPasto({ area: pasto(), cultura: MARANDU, medidos: [], medicoes: MEDICOES, hoje: HOJE });
    expect(cap).toMatchObject({
      origem: "ESTIMADA", uaHa: 2.45, hectares: 57.18, crescimentoKgHaDia: 49, esperadoKgHaDia: 49, rendimento: null,
      medidoKgHaDia: null, pares: 0, dias: 0, ate: null, digitada: null,
      estimativa: { fonte: "EMBRAPA", rotulo: "Marandu (braquiarão)" },
    });
    expect(cap.ua).toBeCloseTo(140.091, 6);
    // A curva do Marandu (pico 54): dez 49, jan 50, fev 51, mar 54, abr 49, mai 38, jun 9, jul 5, ago 3, set 14, out 32, nov 51.
    expect(cap.meses.map((m) => [m.mes, m.kgMsHaDia])).toEqual([
      [12, 49], [1, 50], [2, 51], [3, 54], [4, 49], [5, 38], [6, 9], [7, 5], [8, 3], [9, 14], [10, 32], [11, 51],
    ]);
    const [aguas, transicao, seca] = cap.epocas;
    expect(aguas).toMatchObject({ epoca: "AGUAS", meses: [1, 2, 3, 4, 11, 12], uaHaMin: 2.45, uaHaMax: 2.7 });
    expect(aguas.uaMin).toBeCloseTo(140.091, 6);
    expect(aguas.uaMax).toBeCloseTo(154.386, 6);
    expect(transicao).toMatchObject({ epoca: "TRANSICAO", meses: [5, 10], uaHaMin: 1.6, uaHaMax: 1.9 });
    expect(transicao.uaMin).toBeCloseTo(91.488, 6);
    expect(transicao.uaMax).toBeCloseTo(108.642, 6);
    expect(seca).toMatchObject({ epoca: "SECA", meses: [6, 7, 8, 9], uaHaMin: 0.15, uaHaMax: 0.7 });
    expect(seca.uaMin).toBeCloseTo(8.577, 6);
    expect(seca.uaMax).toBeCloseTo(40.026, 6);
  });

  it("EST-2 — de onde vem a curva: a lista da Embrapa, o grupo da espécie ou o crescimento digitado no cadastro", () => {
    expect(estimativaDoCapim(MARANDU)).toEqual({ fonte: "EMBRAPA", rotulo: "Marandu (braquiarão)" });
    const generica = { nome: "BRAQUIÁRIA", especie: "Urochloa brizantha" };
    expect(estimativaDoCapim(generica)).toEqual({ fonte: "ESPECIE", rotulo: "Brachiaria (Marandu, Xaraés, Piatã…)" });
    const digitada = { ...MARANDU, crescimento_kg_ms_ha_dia: [null, null, 70] };
    expect(estimativaDoCapim(digitada)).toEqual({ fonte: "CADASTRO", rotulo: "BRACHIARIA BRIZANTHA CV. MARANDU" });
    expect(textoDaEstimativa(estimativaDoCapim(MARANDU))).toBe("estimativa da Embrapa para Marandu (braquiarão)");
    expect(textoDaEstimativa(estimativaDoCapim(generica))).toBe("estimativa pela espécie: Brachiaria (Marandu, Xaraés, Piatã…)");
    expect(textoDaEstimativa(estimativaDoCapim(digitada))).toBe("estimativa pelo crescimento do cadastro de BRACHIARIA BRIZANTHA CV. MARANDU");
    expect(textoDaEstimativa(null)).toBe("estimativa pelo capim");
    // O crescimento digitado vale na conta: março 70 × 50% ÷ 10 = 3,5 UA/ha.
    const marco = capacidadeDoPasto({ area: pasto(), cultura: digitada, medidos: [], medicoes: MEDICOES, hoje: "2027-03-10" });
    expect(marco).toMatchObject({ origem: "ESTIMADA", uaHa: 3.5, crescimentoKgHaDia: 70 });
  });

  it("EST-3 — a ordem: medida > cadastrada > estimada; sem capim, sem hectares, lavoura, silagem, capineira ou infraestrutura, nenhuma", () => {
    const par = { area_id: "p16", cultura_id: "c1", ate: "2026-12-01", dias: 20, bruto: 49 };
    expect(capacidadeDoPasto({ area: pasto(), cultura: MARANDU, medidos: [par], hoje: HOJE })).toMatchObject({ origem: "MEDIDO" });
    expect(capacidadeDoPasto({ area: pasto({ capacidade_maxima: 80 }), cultura: MARANDU, medidos: [], medicoes: MEDICOES, hoje: HOJE })).toMatchObject({ origem: "CADASTRO", ua: 80 });
    // O capim também vem da própria área.
    expect(capacidadeDoPasto({ area: pasto({ cultura: MARANDU }), medidos: [], medicoes: MEDICOES, hoje: HOJE })).toMatchObject({ origem: "ESTIMADA" });
    expect(capacidadeDoPasto({ area: pasto({ cultura_id: null }), cultura: null, medidos: [], medicoes: MEDICOES, hoje: HOJE })).toBeNull();
    expect(capacidadeDoPasto({ area: pasto({ tamanho_hectares: null }), cultura: MARANDU, medidos: [], medicoes: MEDICOES, hoje: HOJE })).toBeNull();
    expect(capacidadeDoPasto({ area: pasto({ tipo_cultura: "infraestrutura" }), cultura: MARANDU, medidos: [], medicoes: MEDICOES, hoje: HOJE })).toBeNull();
    expect(capacidadeDoPasto({ area: pasto(), cultura: MARANDU, medidos: [], medicoes: MEDICOES, hoje: "x" })).toBeNull();
    for (const tipo of ["LAVOURA", "SILAGEM", "CAPINEIRA"]) {
      expect(capacidadeDoPasto({ area: pasto(), cultura: { ...MARANDU, tipo }, medidos: [], medicoes: MEDICOES, hoje: HOJE })).toBeNull();
    }
    expect([capimDePastejo(MARANDU), capimDePastejo({ ...MARANDU, tipo: "" }), capimDePastejo({ ...MARANDU, tipo: "pastagem" }), capimDePastejo(null)]).toEqual([
      true, true, true, false,
    ]);
    // A fazenda: os pastos com capim têm a estimada; o sem capim fica de fora.
    const caps = capacidadesDaFazenda({ areas: [pasto(), pasto({ id: "p17", cultura_id: null })], culturas: [MARANDU], medidos: [], medicoes: MEDICOES, hoje: HOJE });
    expect(Object.keys(caps)).toEqual(["p16"]);
    expect(caps.p16).toMatchObject({ origem: "ESTIMADA", uaHa: 2.45 });
  });
});

describe("AVISO — o que medir para ajustar ao pasto", () => {
  it("AVISO-1 — entrada em 07/12 e saída em 08/12 (1 dia: não é par): medir na próxima entrada, de 22/12 a 06/02", () => {
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE })).toEqual({
      texto: "Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso.",
      medicoes: 2,
      ultima: "2026-12-08",
    });
    // Passou de 60 dias da última.
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: "2027-02-07" }).texto).toBe(
      "A última medição (08/12/2026) passou de 60 dias: meça na próxima saída ou entrada do gado e de novo de 14 a 60 dias depois, para o app saber quanto o capim cresce.",
    );
    // Nenhuma medição.
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: [], hoje: HOJE })).toEqual({ texto: TEXTO_SEM_CAPACIDADE, medicoes: 0, ultima: null });
    expect(TEXTO_SEM_CAPACIDADE).toBe("Sem medição: meça na saída do gado e de novo na próxima entrada (de 14 a 60 dias depois), ou digite a capacidade no cadastro do pasto.");
    // Sem capim: pede o capim.
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE, semCapim: true })).toEqual({ texto: TEXTO_SEM_CAPIM, medicoes: 2, ultima: "2026-12-08" });
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: [], hoje: HOJE, semCapim: true })).toEqual({ texto: TEXTO_SEM_CAPIM, medicoes: 0, ultima: null });
    expect(TEXTO_SEM_CAPIM).toBe("Sem capim no cadastro do pasto: escolha o capim para ver a estimativa da Embrapa, ou digite a capacidade.");
  });

  it("AVISO-2 — o plano traz o que medir com a estimada; com a medida ou a cadastrada, não", () => {
    const base = { area: pasto(), cultura: MARANDU, medicoes: MEDICOES, lotesDaArea: [LOTE], hoje: HOJE };
    const estimada = planoDoPasto(base);
    expect(estimada.capacidade).toMatchObject({ origem: "ESTIMADA" });
    expect(estimada.faltaCapacidade?.texto).toContain("Meça na próxima entrada do gado");
    // 100 cab × 450 kg = 100 UA ÷ 140,1 = 71%.
    expect(estimada.pctCapacidade).toBeCloseTo(71.38, 2);
    expect(planoDoPasto({ ...base, area: pasto({ capacidade_maxima: 80 }) }).faltaCapacidade).toBeNull();
    const par = { area_id: "p16", cultura_id: "c1", ate: "2026-12-01", dias: 20, bruto: 49 };
    expect(planoDoPasto({ ...base, medidos: [par] }).faltaCapacidade).toBeNull();
  });
});

describe("TELAS — a estimada no painel, nos Detalhes e no mapa", () => {
  it("TELA-1 — painel do pasto: Capacidade estimada, de onde vem, o que medir e as 3 épocas", () => {
    const plano = planoDoPasto({ area: pasto(), cultura: MARANDU, medicoes: MEDICOES, lotesDaArea: [LOTE], hoje: HOJE });
    render(<PlanoPastejoLinhas plano={plano} hoje={HOJE} />);
    const cap = screen.getByTestId("plano-capacidade").textContent;
    expect(cap).toContain("Capacidade estimada");
    expect(cap).toContain("2,45 UA/ha");
    expect(cap).toContain(
      "estimativa da Embrapa para Marandu (braquiarão), ainda sem medição deste pasto · neste mês: 49,0 kg MS/ha/dia × 50% de aproveitamento ÷ 10 kg por UA · 140,1 UA no pasto · 71% ocupada",
    );
    const ajustar = screen.getByTestId("plano-ajustar").textContent;
    expect(ajustar).toContain("Ajustar ao seu pasto");
    expect(ajustar).toContain("Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso.");
    expect(screen.getByTestId("plano-epoca-AGUAS").textContent).toContain("nov a abr · 2,45 a 2,70 UA/ha");
    expect(screen.getByTestId("plano-epoca-AGUAS").textContent).toContain("140,1 a 154,4 UA");
    expect(screen.getByTestId("plano-epoca-TRANSICAO").textContent).toContain("mai, out · 1,60 a 1,90 UA/ha");
    expect(screen.getByTestId("plano-epoca-SECA").textContent).toContain("jun a set · 0,15 a 0,70 UA/ha");
    expect(screen.getByTestId("plano-epoca-SECA").textContent).toContain("8,6 a 40,0 UA");
  });

  it("TELA-2 — Detalhes do pasto: célula 'estimada', dica com o que medir, a nota e o alerta da lotação acima da estimada", () => {
    const capacidade = capacidadeDoPasto({ area: pasto(), cultura: MARANDU, medidos: [], medicoes: MEDICOES, hoje: HOJE });
    const falta = faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE });
    const modelo = (lotes) => montarModeloDetalhes({ area: pasto(), lotes, hoje: new Date(2026, 11, 8), capacidade, faltaCapacidade: falta }).area;
    const area = modelo([LOTE]);
    const celula = area.lotacao.find((c) => c.chave === "capacidade");
    expect(celula).toMatchObject({ texto: "2,45", sub: "estimada" });
    expect(celula.dica).toBe(
      "estimativa da Embrapa para Marandu (braquiarão): neste mês o capim cresce 49,0 kg MS/ha/dia × 50% de aproveitamento ÷ 10 kg MS por UA · Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso.",
    );
    expect(area.avisoCapacidade).toBe(
      "Estimativa da Embrapa para Marandu (braquiarão). Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso.",
    );
    expect(area.lotacao.find((c) => c.chave === "pctCap").texto).toBe("71%");
    expect(area.alertas).toEqual([]);
    // 300 cab × 450 kg = 300 UA ÷ 57,18 ha = 5,25 UA/ha: acima da estimada.
    const cheio = modelo([{ ...LOTE, quantidade_cabecas: 300 }]);
    expect(cheio.alertas.map((a) => a.frase)).toEqual(["Lotação de 5,25 UA/ha acima da capacidade estimada do pasto (2,45 UA/ha)."]);
    // Sem capim: em branco, "sem capim" e o pedido do capim.
    const semCapim = montarModeloDetalhes({
      area: pasto({ cultura_id: null }), lotes: [LOTE], hoje: new Date(2026, 11, 8), capacidade: null,
      faltaCapacidade: faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE, semCapim: true }),
    }).area;
    expect(semCapim.lotacao.find((c) => c.chave === "capacidade")).toMatchObject({ texto: "—", sub: "sem capim", dica: TEXTO_SEM_CAPIM });
    expect(semCapim.avisoCapacidade).toBe(TEXTO_SEM_CAPIM);
  });

  it("TELA-3 — cores de ocupação do mapa: o pasto com capim usa a estimada; o sem capim fica sem capacidade", () => {
    const areas = [pasto(), pasto({ id: "p17", cultura_id: null })];
    const caps = capacidadesDaFazenda({ areas, culturas: [MARANDU], medidos: [], medicoes: MEDICOES, hoje: HOJE });
    const lotes = [LOTE, { ...LOTE, id: "l2", area_atual_id: "p17" }, { ...LOTE, id: "l3", area_atual_id: "p16", quantidade_cabecas: 60 }];
    // p16: 160 UA ÷ 140,1 = 114% → Sobrepastoreado; p17: sem capacidade → Médio.
    expect(statusOcupacaoPorArea(areas, lotes, caps)).toEqual({ p16: "Sobrepastoreado", p17: "Médio" });
    expect(statusOcupacaoPorArea(areas, [LOTE], caps)).toEqual({ p16: "Alto", p17: "Disponível" });
  });
});
