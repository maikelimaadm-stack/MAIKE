/**
 * D-PROD-475 — a capacidade ESTIMADA pelo capim e o aviso de medir na próxima entrada do gado.
 *  - sem par de medições e sem capacidade digitada, o pasto com capim tem a estimada: o número do cadastro da cultura
 *    para a situação do capim marcada, com rendimento 1 (D-PROD-490; Marandu do pré-cadastro, capim verde:
 *    51 kg MS/ha/dia × 50% ÷ 10 = 2,55 UA/ha);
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
  TEXTO_SEM_CAPACIDADE, TEXTO_SEM_CAPIM, TEXTO_SEM_NUMERO, TEXTO_SEM_SITUACAO, capacidadeDoPasto, capacidadesDaFazenda,
  capimDePastejo, estimativaDoCapim, faltaParaCapacidade, textoDaEstimativa,
} = await import("@/domain/pastagem/capacidadeDoPasto");
const { marcacoesDasEstacoes } = await import("@/domain/pastagem/situacaoDoCapim");
const { planoDoPasto } = await import("@/domain/pastagem/planejamentoPastejo");
const { statusOcupacaoPorArea } = await import("@/domain/mapa/mapaGeralDerivados");
const { montarModeloDetalhes } = await import("@/components/mapa/detalhes-lote/catalogo");
const { default: PlanoPastejoLinhas } = await import("@/components/pastagem/PlanoPastejoLinhas");

afterEach(() => cleanup());

const HOJE = "2026-12-08";
// O pré-cadastro do Marandu (lista de referência): 51 com o capim verde, 35 mais ou menos e 8 seco.
const MARANDU = Object.freeze({
  id: "c1", nome: "BRACHIARIA BRIZANTHA CV. MARANDU", especie: "Urochloa brizantha", cultivar: "Marandu", tipo: "PASTAGEM",
  crescimento_aguas: 51, crescimento_transicao: 35, crescimento_seca: 8,
});
const estacao = (id, tipo, inicio) => ({ id, nome: `${tipo} ${inicio}`, tipo, data_inicio: inicio, data_fim: inicio, ativo: true });
// A fazenda marcou o capim verde em 04/11/2026; em SECO, o capim seco desde 01/12/2026.
const VERDE = marcacoesDasEstacoes([estacao("e1", "AGUAS", "2026-11-04")]);
const SECO = marcacoesDasEstacoes([estacao("e1", "AGUAS", "2026-11-04"), estacao("e2", "SECA", "2026-12-01")]);
const pasto = (o = {}) => ({ id: "p16", nome: "PASTO 16", tipo_cultura: "Pastagem", tamanho_hectares: 57.18, cultura_id: "c1", ...o });
const regua = (dia, cm) => ({ id: `m-${dia}`, area_id: "p16", cultura_id: "c1", metodo: "REGUA", data_medicao: dia, altura_media_cm: cm, created_date: `${dia}T10:00:00Z` });
const MEDICOES = [regua("2026-12-07", 35), regua("2026-12-08", 20)];
const LOTE = Object.freeze({ id: "l1", area_atual_id: "p16", quantidade_cabecas: 100, peso_medio_kg: 450, categoria: "BOI", data_entrada: "2026-12-07" });

describe("EST — a capacidade estimada pelo capim", () => {
  const est = (o = {}) => capacidadeDoPasto({ area: pasto(), cultura: MARANDU, medidos: [], medicoes: MEDICOES, marcacoes: VERDE, hoje: HOJE, ...o });

  it("EST-1 — Marandu em 57,18 ha, capim verde: 51 × 50% ÷ 10 = 2,55 UA/ha = 145,8 UA; as 3 situações pelo cadastro", () => {
    const cap = est();
    expect(cap).toMatchObject({
      origem: "ESTIMADA", uaHa: 2.55, hectares: 57.18, crescimentoKgHaDia: 51, esperadoKgHaDia: 51, rendimento: null,
      medidoKgHaDia: null, pares: 0, dias: 0, ate: null, digitada: null, situacao: "AGUAS",
      estimativa: { rotulo: "BRACHIARIA BRIZANTHA CV. MARANDU", situacao: "AGUAS" },
    });
    expect(cap.ua).toBeCloseTo(145.809, 6);
    // Verde 51 → 2,55 UA/ha; mais ou menos 35 → 1,75; seco 8 → 0,40.
    expect(cap.situacoes.map((e) => [e.situacao, e.kgMsHaDia, e.uaHa])).toEqual([["AGUAS", 51, 2.55], ["TRANSICAO", 35, 1.75], ["SECA", 8, 0.4]]);
    expect(cap.situacoes.map((e) => e.ua)).toEqual([expect.closeTo(145.809, 6), expect.closeTo(100.065, 6), expect.closeTo(22.872, 6)]);
    // Marcado seco: 8 × 50% ÷ 10 = 0,40 UA/ha = 22,9 UA.
    const seco = est({ marcacoes: SECO });
    expect(seco).toMatchObject({ origem: "ESTIMADA", situacao: "SECA", uaHa: 0.4, crescimentoKgHaDia: 8 });
    expect(seco.ua).toBeCloseTo(22.872, 6);
  });

  it("EST-2 — o número vem do cadastro da cultura (pré-cadastro editável); sem o número ou sem situação, nenhuma", () => {
    expect(estimativaDoCapim(MARANDU, "AGUAS")).toEqual({ rotulo: "BRACHIARIA BRIZANTHA CV. MARANDU", situacao: "AGUAS" });
    expect(estimativaDoCapim({ nome: " " }, "SECA")).toEqual({ rotulo: "o capim", situacao: "SECA" });
    expect(textoDaEstimativa(estimativaDoCapim(MARANDU, "AGUAS"))).toBe("estimativa pelo cadastro de BRACHIARIA BRIZANTHA CV. MARANDU, capim verde");
    expect(textoDaEstimativa(estimativaDoCapim(MARANDU, "TRANSICAO"))).toBe("estimativa pelo cadastro de BRACHIARIA BRIZANTHA CV. MARANDU, capim mais ou menos");
    expect(textoDaEstimativa(null)).toBe("estimativa pelo capim");
    // A fazenda calibrou o verde para 70: 70 × 50% ÷ 10 = 3,5 UA/ha.
    expect(est({ cultura: { ...MARANDU, crescimento_aguas: 70 } })).toMatchObject({ origem: "ESTIMADA", uaHa: 3.5, crescimentoKgHaDia: 70 });
    // Cultura sem os números (antes de "Incluir lista de referência"): o capim da lista não entra sozinho na conta.
    const semNumeros = { id: "c1", nome: "BRACHIARIA BRIZANTHA CV. MARANDU", cultivar: "Marandu", tipo: "PASTAGEM" };
    expect(est({ cultura: semNumeros })).toBeNull();
    // Sem a situação marcada: nenhuma.
    expect(est({ marcacoes: [] })).toBeNull();
  });

  it("EST-3 — a ordem: medida > cadastrada > estimada; sem capim, sem hectares, lavoura, silagem, capineira ou infraestrutura, nenhuma", () => {
    const par = { area_id: "p16", cultura_id: "c1", ate: "2026-12-01", dias: 20, bruto: 49 };
    expect(est({ medidos: [par] })).toMatchObject({ origem: "MEDIDO" });
    expect(est({ area: pasto({ capacidade_maxima: 80 }) })).toMatchObject({ origem: "CADASTRO", ua: 80 });
    // O capim também vem da própria área.
    expect(est({ area: pasto({ cultura: MARANDU }), cultura: undefined })).toMatchObject({ origem: "ESTIMADA" });
    expect(est({ area: pasto({ cultura_id: null }), cultura: null })).toBeNull();
    expect(est({ area: pasto({ tamanho_hectares: null }) })).toBeNull();
    expect(est({ area: pasto({ tipo_cultura: "infraestrutura" }) })).toBeNull();
    expect(est({ hoje: "x" })).toBeNull();
    for (const tipo of ["LAVOURA", "SILAGEM", "CAPINEIRA"]) {
      expect(est({ cultura: { ...MARANDU, tipo } })).toBeNull();
    }
    expect([capimDePastejo(MARANDU), capimDePastejo({ ...MARANDU, tipo: "" }), capimDePastejo({ ...MARANDU, tipo: "pastagem" }), capimDePastejo(null)]).toEqual([
      true, true, true, false,
    ]);
    // A fazenda: os pastos com capim têm a estimada; o sem capim fica de fora.
    const caps = capacidadesDaFazenda({
      areas: [pasto(), pasto({ id: "p17", cultura_id: null })], culturas: [MARANDU], medidos: [], medicoes: MEDICOES, marcacoes: VERDE, hoje: HOJE,
    });
    expect(Object.keys(caps)).toEqual(["p16"]);
    expect(caps.p16).toMatchObject({ origem: "ESTIMADA", uaHa: 2.55 });
  });
});

describe("AVISO — o que medir para ajustar ao pasto", () => {
  it("AVISO-1 — entrada em 07/12 e saída em 08/12 (1 dia: não é par): medir na próxima entrada, de 22/12 a 06/02", () => {
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE })).toEqual({
      texto: "Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso.",
      medicoes: 2,
      ultima: "2026-12-08",
      motivo: "PROXIMA_ENTRADA",
    });
    // Passou de 60 dias da última.
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: "2027-02-07" })).toMatchObject({
      texto: "A última medição (08/12/2026) passou de 60 dias: meça na próxima saída ou entrada do gado e de novo de 14 a 60 dias depois, para o app saber quanto o capim cresce.",
      motivo: "MEDIR_DE_NOVO",
    });
    // Nenhuma medição.
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: [], hoje: HOJE })).toEqual({ texto: TEXTO_SEM_CAPACIDADE, medicoes: 0, ultima: null, motivo: "SEM_MEDICAO" });
    expect(TEXTO_SEM_CAPACIDADE).toBe("Sem medição: meça na saída do gado e de novo na próxima entrada (de 14 a 60 dias depois), ou digite a capacidade no cadastro do pasto.");
    // Sem capim: pede o capim.
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE, semCapim: true })).toEqual({ texto: TEXTO_SEM_CAPIM, medicoes: 2, ultima: "2026-12-08", motivo: "SEM_CAPIM" });
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: [], hoje: HOJE, semCapim: true })).toEqual({ texto: TEXTO_SEM_CAPIM, medicoes: 0, ultima: null, motivo: "SEM_CAPIM" });
    expect(TEXTO_SEM_CAPIM).toBe("Sem capim no cadastro do pasto: escolha o capim para ver a estimativa, ou digite a capacidade.");
    // D-PROD-490: medido, mas sem a situação marcada ou sem o número dela: o que falta, antes do que medir.
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE, semSituacao: true })).toMatchObject({
      texto: `${TEXTO_SEM_SITUACAO} Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso.`,
      motivo: "SEM_SITUACAO",
    });
    expect(faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: "2027-02-07", semNumero: true })).toMatchObject({
      texto: `${TEXTO_SEM_NUMERO} A última medição (08/12/2026) passou de 60 dias: meça na próxima saída ou entrada do gado e de novo de 14 a 60 dias depois, para o app saber quanto o capim cresce.`,
      motivo: "SEM_NUMERO",
    });
  });

  it("AVISO-2 — o plano traz o que medir com a estimada; com a medida ou a cadastrada, não", () => {
    const base = { area: pasto(), cultura: MARANDU, medicoes: MEDICOES, lotesDaArea: [LOTE], hoje: HOJE, marcacoes: VERDE };
    const estimada = planoDoPasto(base);
    expect(estimada.capacidade).toMatchObject({ origem: "ESTIMADA" });
    expect(estimada.faltaCapacidade?.texto).toContain("Meça na próxima entrada do gado");
    // 100 cab × 450 kg = 100 UA ÷ 145,8 = 69%.
    expect(estimada.pctCapacidade).toBeCloseTo(68.58, 2);
    expect(planoDoPasto({ ...base, area: pasto({ capacidade_maxima: 80 }) }).faltaCapacidade).toBeNull();
    const par = { area_id: "p16", cultura_id: "c1", ate: "2026-12-01", dias: 20, bruto: 49 };
    expect(planoDoPasto({ ...base, medidos: [par] }).faltaCapacidade).toBeNull();
    // Sem situação marcada: sem capacidade, e o aviso para marcar.
    expect(planoDoPasto({ ...base, marcacoes: [] })).toMatchObject({ capacidade: null, faltaCapacidade: { motivo: "SEM_SITUACAO" } });
  });
});

describe("TELAS — a estimada no painel, nos Detalhes e no mapa", () => {
  it("TELA-1 — painel do pasto: Capacidade estimada, de onde vem, o que medir e as 3 situações", () => {
    const plano = planoDoPasto({ area: pasto(), cultura: MARANDU, medicoes: MEDICOES, lotesDaArea: [LOTE], hoje: HOJE, marcacoes: VERDE });
    render(<PlanoPastejoLinhas plano={plano} hoje={HOJE} />);
    const cap = screen.getByTestId("plano-capacidade").textContent;
    expect(cap).toContain("Capacidade estimada");
    expect(cap).toContain("2,55 UA/ha");
    expect(cap).toContain(
      "estimativa pelo cadastro de BRACHIARIA BRIZANTHA CV. MARANDU, capim verde, ainda sem o crescimento medido neste pasto · 51,0 kg MS/ha/dia × 50% de aproveitamento ÷ 10 kg por UA · 145,8 UA no pasto · 69% ocupada",
    );
    const ajustar = screen.getByTestId("plano-ajustar").textContent;
    expect(ajustar).toContain("Ajustar ao seu pasto");
    expect(ajustar).toContain("Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso.");
    expect(screen.getByTestId("plano-situacao-AGUAS").textContent).toBe("Com o capim verde2,55 UA/ha · a de hoje145,8 UA");
    expect(screen.getByTestId("plano-situacao-TRANSICAO").textContent).toBe("Com o capim mais ou menos1,75 UA/ha100,1 UA");
    expect(screen.getByTestId("plano-situacao-SECA").textContent).toBe("Com o capim seco0,40 UA/ha22,9 UA");
  });

  it("TELA-2 — Detalhes do pasto: célula 'estimada', dica com o que medir, a nota e o alerta da lotação acima da estimada", () => {
    const capacidade = capacidadeDoPasto({ area: pasto(), cultura: MARANDU, medidos: [], medicoes: MEDICOES, marcacoes: VERDE, hoje: HOJE });
    const falta = faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE });
    const modelo = (lotes) => montarModeloDetalhes({ area: pasto(), lotes, hoje: new Date(2026, 11, 8), capacidade, faltaCapacidade: falta }).area;
    const area = modelo([LOTE]);
    const celula = area.lotacao.find((c) => c.chave === "capacidade");
    expect(celula).toMatchObject({ texto: "2,55", sub: "estimada" });
    expect(celula.dica).toBe(
      "estimativa pelo cadastro de BRACHIARIA BRIZANTHA CV. MARANDU, capim verde: o capim cresce 51,0 kg MS/ha/dia × 50% de aproveitamento ÷ 10 kg MS por UA · Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso.",
    );
    expect(area.avisoCapacidade).toBe(
      "Estimativa pelo cadastro de BRACHIARIA BRIZANTHA CV. MARANDU, capim verde. Meça na próxima entrada do gado (de 22/12/2026 a 06/02/2027): aí o app sabe quanto o capim cresceu no descanso.",
    );
    expect(area.lotacao.find((c) => c.chave === "pctCap").texto).toBe("69%");
    expect(area.alertas).toEqual([]);
    // 300 cab × 450 kg = 300 UA ÷ 57,18 ha = 5,25 UA/ha: acima da estimada.
    const cheio = modelo([{ ...LOTE, quantidade_cabecas: 300 }]);
    expect(cheio.alertas.map((a) => a.frase)).toEqual(["Lotação de 5,25 UA/ha acima da capacidade estimada do pasto (2,55 UA/ha)."]);
    // Sem capim: em branco, "sem capim" e o pedido do capim.
    const semCapim = montarModeloDetalhes({
      area: pasto({ cultura_id: null }), lotes: [LOTE], hoje: new Date(2026, 11, 8), capacidade: null,
      faltaCapacidade: faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE, semCapim: true }),
    }).area;
    expect(semCapim.lotacao.find((c) => c.chave === "capacidade")).toMatchObject({ texto: "—", sub: "sem capim", dica: TEXTO_SEM_CAPIM });
    expect(semCapim.avisoCapacidade).toBe(TEXTO_SEM_CAPIM);
    // D-PROD-490: sem a situação marcada: em branco, "sem situação do capim" e o pedido para marcar.
    const faltaSituacao = faltaParaCapacidade({ areaId: "p16", medicoes: MEDICOES, hoje: HOJE, semSituacao: true });
    const semSituacao = montarModeloDetalhes({ area: pasto(), lotes: [LOTE], hoje: new Date(2026, 11, 8), capacidade: null, faltaCapacidade: faltaSituacao }).area;
    expect(semSituacao.lotacao.find((c) => c.chave === "capacidade")).toMatchObject({ texto: "—", sub: "sem situação do capim", dica: faltaSituacao.texto });
    expect(semSituacao.avisoCapacidade).toBe(faltaSituacao.texto);
  });

  it("TELA-3 — cores de ocupação do mapa: o pasto com capim usa a estimada; o sem capim fica sem capacidade", () => {
    const areas = [pasto(), pasto({ id: "p17", cultura_id: null })];
    const caps = capacidadesDaFazenda({ areas, culturas: [MARANDU], medidos: [], medicoes: MEDICOES, marcacoes: VERDE, hoje: HOJE });
    const lotes = [LOTE, { ...LOTE, id: "l2", area_atual_id: "p17" }, { ...LOTE, id: "l3", area_atual_id: "p16", quantidade_cabecas: 70 }];
    // p16: 170 UA ÷ 145,8 = 117% → Sobrepastoreado; p17: sem capacidade → Médio.
    expect(statusOcupacaoPorArea(areas, lotes, caps)).toEqual({ p16: "Sobrepastoreado", p17: "Médio" });
    // 100 UA ÷ 145,8 = 69% → Médio.
    expect(statusOcupacaoPorArea(areas, [LOTE], caps)).toEqual({ p16: "Médio", p17: "Disponível" });
    // Marcado seco (22,9 UA): os mesmos 100 UA passam muito da capacidade.
    const secos = capacidadesDaFazenda({ areas, culturas: [MARANDU], medidos: [], medicoes: MEDICOES, marcacoes: SECO, hoje: HOJE });
    expect(statusOcupacaoPorArea(areas, [LOTE], secos)).toEqual({ p16: "Sobrepastoreado", p17: "Disponível" });
  });
});
