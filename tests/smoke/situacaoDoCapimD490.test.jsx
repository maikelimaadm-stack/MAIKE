/**
 * D-PROD-490 — a SITUAÇÃO DO CAPIM marcada pela fazenda (verde, mais ou menos, seco), no lugar do calendário do ano:
 *  - cada marcação é uma estação do cadastro de Estações (tipo AGUAS / TRANSICAO / SECA) e vale do dia em que começa
 *    até a próxima; antes da primeira e no futuro, a de hoje; sem marcação, nenhuma situação;
 *  - o crescimento de cada situação é o número do cadastro da cultura (o pré-cadastro da lista de referência, que a
 *    fazenda edita para calibrar);
 *  - calibração da régua: capim seco usa as amostras de corte do capim seco; verde e mais ou menos, as do verde;
 *  - capacidade = número da situação de hoje × rendimento do pasto × 50% ÷ 10 kg MS por UA × ha;
 *  - dias de pastejo dia a dia com o crescimento da situação de cada dia (daqui para a frente, a de hoje);
 *  - o botão do mapa marca e confirma a situação; passou de 30 dias sem mudar nem confirmar, pede confirmação.
 * Contas conferidas à mão. Dados sintéticos.
 */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

// A gravação das estações (o servidor) e a leitura da cópia do mapa ficam de mentira.
const api = vi.hoisted(() => ({ createEstacao: vi.fn(), updateEstacao: vi.fn() }));
vi.mock("@/apis/estacoes", async (importOriginal) => ({ ...(await importOriginal()), ...api }));
const cacheDoMapa = vi.hoisted(() => ({ estacoes: /** @type {any[]} */ ([]) }));
vi.mock("@/hooks/useForragemDaFazenda", async (importOriginal) => ({
  ...(await importOriginal()),
  useCacheDoMapa: (/** @type {string} */ chave) => ({ data: chave === "estacoes" ? cacheDoMapa.estacoes : [] }),
}));

const {
  crescimentoDaSituacao, crescimentoNoDia, epocaDaCalibracao, marcacaoAtual, marcacoesDasEstacoes, nomeDaMarcacao,
  passosParaConfirmar, passosParaMarcar, picoDaCultura, resumoDaSituacao, situacaoNoDia, temNumerosDoCapim,
} = await import("@/domain/pastagem/situacaoDoCapim");
const { densidadeDaCultura, densidadeDePartida } = await import("@/domain/pastagem/massaDeForragem");
const { CAPINS, capimDaCultura, capimPorId, preencherComCapim } = await import("@/domain/pastagem/catalogoCapins");
const { crescimentosMedidos } = await import("@/domain/pastagem/crescimentoDaFazenda");
const {
  TEXTO_SEM_NUMERO, TEXTO_SEM_SITUACAO, capacidadeDoPasto, capacidadePorSituacao, capacidadesDaFazenda, faltaParaCapacidade,
  rendimentoDoPasto, textoDaEstimativa,
} = await import("@/domain/pastagem/capacidadeDoPasto");
const { diasDePastejoNoAno, planoDoPasto } = await import("@/domain/pastagem/planejamentoPastejo");
const { default: PlanoPastejoLinhas, textoOrigemDensidade } = await import("@/components/pastagem/PlanoPastejoLinhas");
const { default: FormularioCultura, FORMULARIO_CULTURA_ID } = await import("@/components/culturas/FormularioCultura");
const { confirmarSituacaoDoCapim, marcarSituacaoDoCapim } = await import("@/services/situacaoCapimService");
const { default: SituacaoDoCapim, faltaPermissaoNosPassos } = await import("@/components/mapa/SituacaoDoCapim");

afterEach(() => cleanup());
beforeEach(() => {
  api.createEstacao.mockReset().mockResolvedValue({});
  api.updateEstacao.mockReset().mockResolvedValue({});
});

// Braquiária fora da lista de capins (densidade de partida do grupo: 120 kg MS/ha por cm), com os 3 números no
// cadastro: 60 com o capim verde, 40 mais ou menos e 10 seco.
const CAPIM = Object.freeze({ id: "cm", nome: "BRAQUIÁRIA", especie: "Urochloa brizantha", crescimento_aguas: 60, crescimento_transicao: 40, crescimento_seca: 10 });
const SEM_NUMEROS = Object.freeze({ id: "cm", nome: "BRAQUIÁRIA", especie: "Urochloa brizantha" });
const estacao = (/** @type {any} */ o) => ({ ativo: true, ...o });
// A fazenda marcou verde em 01/11/2026 (confirmado até 31/05/2027) e seco em 01/06/2027 (confirmado até 20/06/2027).
const VERDE = estacao({ id: "e1", nome: "VERDE 01/11/2026", tipo: "AGUAS", data_inicio: "2026-11-01", data_fim: "2027-05-31" });
const SECO = estacao({ id: "e2", nome: "SECO 01/06/2027", tipo: "SECA", data_inicio: "2027-06-01", data_fim: "2027-06-20" });
const MARCACOES = marcacoesDasEstacoes([SECO, VERDE]);
const SO_VERDE = marcacoesDasEstacoes([VERDE]);
// No lugar do seco, "mais ou menos" desde 01/06/2027.
const MEIO = marcacoesDasEstacoes([VERDE, estacao({ id: "e3", nome: "MAIS OU MENOS 01/06/2027", tipo: "TRANSICAO", data_inicio: "2027-06-01", data_fim: "2027-06-01" })]);
const regua = (/** @type {any} */ o) => ({ id: "m", area_id: "p3", cultura_id: "cm", metodo: "REGUA", created_date: "2027-01-01T10:00:00Z", ...o });

describe("SIT — as marcações e a situação de cada dia", () => {
  it("SIT-1 — as estações viram marcações: só as ativas com situação e início válidos, da mais antiga à mais nova", () => {
    const lista = marcacoesDasEstacoes([
      SECO,
      VERDE,
      { id: "x", nome: "CHUVA", tipo: "OUTRO", data_inicio: "2027-02-01" },
      estacao({ id: "y", nome: "DESLIGADA", tipo: "AGUAS", data_inicio: "2027-03-01", ativo: false }),
      estacao({ id: "z", nome: "SEM DATA", tipo: "SECA", data_inicio: "" }),
      // Fim antes do início: confirmada só no dia em que começou.
      estacao({ id: "t", nome: "TESTE", tipo: "TRANSICAO", data_inicio: "2027-07-01T00:00:00Z", data_fim: "2027-06-01" }),
    ]);
    expect(lista).toEqual([
      { id: "e1", nome: "VERDE 01/11/2026", situacao: "AGUAS", inicio: "2026-11-01", confirmadaAte: "2027-05-31" },
      { id: "e2", nome: "SECO 01/06/2027", situacao: "SECA", inicio: "2027-06-01", confirmadaAte: "2027-06-20" },
      { id: "t", nome: "TESTE", situacao: "TRANSICAO", inicio: "2027-07-01", confirmadaAte: "2027-07-01" },
    ]);
    expect(marcacoesDasEstacoes(null)).toEqual([]);
  });

  it("SIT-2 — cada marcação vale até a próxima; antes da primeira e no futuro, a de hoje; sem marcação, nenhuma", () => {
    const hoje = "2027-07-10";
    expect(marcacaoAtual(MARCACOES, hoje)?.id).toBe("e2");
    expect(situacaoNoDia(MARCACOES, "2026-10-01", hoje)).toBe("SECA");
    expect(situacaoNoDia(MARCACOES, "2027-01-15", hoje)).toBe("AGUAS");
    expect(situacaoNoDia(MARCACOES, "2027-05-31", hoje)).toBe("AGUAS");
    expect(situacaoNoDia(MARCACOES, "2027-06-01", hoje)).toBe("SECA");
    expect(situacaoNoDia(MARCACOES, "2027-09-01", hoje)).toBe("SECA");
    // Em 20/05/2027 o seco ainda não tinha sido marcado: o futuro segue verde.
    expect(marcacaoAtual(MARCACOES, "2027-05-20")?.id).toBe("e1");
    expect(situacaoNoDia(MARCACOES, "2027-06-15", "2027-05-20")).toBe("AGUAS");
    // Antes de qualquer marcação, ou sem nenhuma: sem situação.
    expect(marcacaoAtual(MARCACOES, "2026-10-01")).toBeNull();
    expect(marcacaoAtual([], hoje)).toBeNull();
    expect(situacaoNoDia([], "2027-01-15", hoje)).toBeNull();
  });

  it("SIT-3 — o crescimento do dia é o número do cadastro para a situação; a calibração: seco usa a seca, o resto as águas", () => {
    const hoje = "2027-07-10";
    expect(crescimentoNoDia(CAPIM, MARCACOES, "2027-01-15", hoje)).toBe(60);
    expect(crescimentoNoDia(CAPIM, MARCACOES, "2027-06-15", hoje)).toBe(10);
    expect(crescimentoNoDia(CAPIM, [], "2027-06-15", hoje)).toBeNull();
    expect(crescimentoNoDia(SEM_NUMEROS, MARCACOES, "2027-06-15", hoje)).toBeNull();
    expect(crescimentoDaSituacao(CAPIM, "TRANSICAO")).toBe(40);
    expect(crescimentoDaSituacao(CAPIM, "VERDE")).toBeNull();
    expect(crescimentoDaSituacao({ crescimento_seca: "" }, "SECA")).toBeNull();
    expect(crescimentoDaSituacao({ crescimento_seca: "0" }, "SECA")).toBe(0);
    expect(crescimentoDaSituacao({ crescimento_seca: -3 }, "SECA")).toBeNull();
    expect(picoDaCultura(CAPIM)).toBe(60);
    expect(picoDaCultura(SEM_NUMEROS)).toBe(0);
    expect(temNumerosDoCapim(CAPIM)).toBe(true);
    expect(temNumerosDoCapim(SEM_NUMEROS)).toBe(false);
    expect(epocaDaCalibracao(MARCACOES, "2027-01-15", hoje)).toBe("AGUAS");
    expect(epocaDaCalibracao(MARCACOES, "2027-06-15", hoje)).toBe("SECA");
    expect(epocaDaCalibracao(MEIO, "2027-06-15", hoje)).toBe("AGUAS");
    expect(epocaDaCalibracao([], "2027-06-15", hoje)).toBeNull();
  });

  it("SIT-4 — o resumo de hoje e o lembrete: passou de 30 dias sem mudar nem confirmar, o app pergunta", () => {
    expect(resumoDaSituacao(MARCACOES, "2027-07-10")).toMatchObject({
      situacao: "SECA", rotulo: "Seco", desde: "2027-06-01", confirmadaAte: "2027-06-20", lembrar: false, dias: 20,
    });
    expect(resumoDaSituacao(MARCACOES, "2027-07-20")).toMatchObject({ dias: 30, lembrar: false });
    expect(resumoDaSituacao(MARCACOES, "2027-07-21")).toMatchObject({ dias: 31, lembrar: true });
    // Confirmada até um dia adiante: conta de hoje.
    const adiante = marcacoesDasEstacoes([estacao({ id: "f", tipo: "AGUAS", data_inicio: "2027-07-01", data_fim: "2027-12-31" })]);
    expect(resumoDaSituacao(adiante, "2027-07-10")).toMatchObject({ situacao: "AGUAS", rotulo: "Verde", dias: 0, lembrar: false });
    // Sem marcação: pede para marcar.
    expect(resumoDaSituacao([], "2027-07-10")).toEqual({
      situacao: null, rotulo: null, desde: null, confirmadaAte: null, marcacao: null, lembrar: true, dias: null,
    });
  });
});

describe("PASSO — marcar e confirmar sobre as estações (uma ativa por dia)", () => {
  const HOJE = "2026-12-08";
  // A estação de teste da fazenda: verde desde 04/11.
  const verde = (/** @type {string} */ fim) => estacao({ id: "v", nome: "TESTE", tipo: "AGUAS", data_inicio: "2026-11-04", data_fim: fim });
  const nova = (/** @type {string} */ nome, /** @type {string} */ tipo) => ({
    acao: "CRIAR", dados: { nome, tipo, data_inicio: HOJE, data_fim: HOJE, ativo: true },
  });

  it("PASSO-1 — o nome da marcação: situação e dia; com outro igual na fazenda, (2), (3)…", () => {
    expect(nomeDaMarcacao("AGUAS", HOJE, [])).toBe("VERDE 08/12/2026");
    expect(nomeDaMarcacao("TRANSICAO", HOJE, [])).toBe("MAIS OU MENOS 08/12/2026");
    expect(nomeDaMarcacao("SECA", HOJE, [])).toBe("SECO 08/12/2026");
    const usados = [{ id: "a", nome: "verde 08/12/2026" }, { id: "b", nome: "VERDE 08/12/2026 (2)" }];
    expect(nomeDaMarcacao("AGUAS", HOJE, usados)).toBe("VERDE 08/12/2026 (3)");
    // O nome da própria estação não conta.
    expect(nomeDaMarcacao("AGUAS", HOJE, usados, "a")).toBe("VERDE 08/12/2026");
  });

  it("PASSO-2 — marcar outra situação: a de antes termina ontem (se ia até hoje) e a nova começa hoje", () => {
    expect(passosParaMarcar({ estacoes: [], situacao: "SECA", hoje: HOJE })).toEqual([nova("SECO 08/12/2026", "SECA")]);
    // Confirmada até 30/11: já terminou, só a nova.
    expect(passosParaMarcar({ estacoes: [verde("2026-11-30")], situacao: "SECA", hoje: HOJE })).toEqual([nova("SECO 08/12/2026", "SECA")]);
    // Ia até 31/12: termina em 07/12.
    expect(passosParaMarcar({ estacoes: [verde("2026-12-31")], situacao: "TRANSICAO", hoje: HOJE })).toEqual([
      { acao: "ATUALIZAR", id: "v", dados: { data_fim: "2026-12-07" } },
      nova("MAIS OU MENOS 08/12/2026", "TRANSICAO"),
    ]);
  });

  it("PASSO-3 — a mesma situação só confirma; a marcação de hoje troca de situação; dado ruim, nada", () => {
    expect(passosParaMarcar({ estacoes: [verde("2026-11-30")], situacao: "AGUAS", hoje: HOJE })).toEqual([
      { acao: "ATUALIZAR", id: "v", dados: { data_fim: HOJE } },
    ]);
    expect(passosParaConfirmar({ estacoes: [verde("2026-11-30")], hoje: HOJE })).toEqual([
      { acao: "ATUALIZAR", id: "v", dados: { data_fim: HOJE } },
    ]);
    // Já confirmada hoje: nada a gravar.
    expect(passosParaMarcar({ estacoes: [verde(HOJE)], situacao: "AGUAS", hoje: HOJE })).toEqual([]);
    expect(passosParaConfirmar({ estacoes: [], hoje: HOJE })).toEqual([]);
    // Marcou verde hoje e mudou de ideia: a de hoje vira seco (sem criar outra no mesmo dia).
    const deHoje = estacao({ id: "h", nome: "VERDE 08/12/2026", tipo: "AGUAS", data_inicio: HOJE, data_fim: HOJE });
    expect(passosParaMarcar({ estacoes: [verde("2026-12-07"), deHoje], situacao: "SECA", hoje: HOJE })).toEqual([
      { acao: "ATUALIZAR", id: "h", dados: { tipo: "SECA", nome: "SECO 08/12/2026" } },
    ]);
    expect(passosParaMarcar({ estacoes: [], situacao: "VERDE", hoje: HOJE })).toEqual([]);
    expect(passosParaMarcar({ estacoes: [], situacao: "SECA", hoje: "ontem" })).toEqual([]);
  });

  it("PASSO-4 — o serviço grava um passo de cada vez: termina a de antes, depois cria a nova", async () => {
    await expect(marcarSituacaoDoCapim({ empresaId: "emp-1", estacoes: [verde("2026-12-31")], situacao: "SECA", hoje: HOJE })).resolves.toBe(2);
    expect(api.updateEstacao.mock.calls).toEqual([["v", { data_fim: "2026-12-07", empresa_id: "emp-1" }]]);
    expect(api.createEstacao.mock.calls).toEqual([
      [{ nome: "SECO 08/12/2026", tipo: "SECA", data_inicio: HOJE, data_fim: HOJE, ativo: true, empresa_id: "emp-1" }],
    ]);
    expect(api.updateEstacao.mock.invocationCallOrder[0]).toBeLessThan(api.createEstacao.mock.invocationCallOrder[0]);
    api.updateEstacao.mockClear();
    await expect(confirmarSituacaoDoCapim({ empresaId: "emp-1", estacoes: [verde("2026-11-30")], hoje: HOJE })).resolves.toBe(1);
    expect(api.updateEstacao.mock.calls).toEqual([["v", { data_fim: HOJE, empresa_id: "emp-1" }]]);
  });

  it("PASSO-5 (D-PROD-558) — se a nova não grava, a de antes volta ao fim que tinha (a fazenda não fica sem situação)", async () => {
    api.updateEstacao.mockReset();
    api.createEstacao.mockReset();
    api.updateEstacao.mockResolvedValue({});
    api.createEstacao.mockRejectedValueOnce(new Error("sem rede"));
    await expect(
      marcarSituacaoDoCapim({ empresaId: "emp-1", estacoes: [verde("2026-12-31")], situacao: "SECA", hoje: HOJE })
    ).rejects.toThrow("sem rede");
    expect(api.updateEstacao.mock.calls).toEqual([
      ["v", { data_fim: "2026-12-07", empresa_id: "emp-1" }],
      ["v", { data_fim: "2026-12-31", empresa_id: "emp-1" }],
    ]);
    // Se a primeira gravação já falha, não há nada para desfazer.
    api.updateEstacao.mockReset();
    api.createEstacao.mockReset();
    api.updateEstacao.mockRejectedValueOnce(new Error("recusado"));
    await expect(
      marcarSituacaoDoCapim({ empresaId: "emp-1", estacoes: [verde("2026-12-31")], situacao: "SECA", hoje: HOJE })
    ).rejects.toThrow("recusado");
    expect(api.updateEstacao).toHaveBeenCalledTimes(1);
    expect(api.createEstacao).not.toHaveBeenCalled();
  });
});

describe("CALIB — a calibração da régua pela situação marcada", () => {
  // Partida da braquiária: 120 kg MS/ha por cm. Amostras com o capim verde: 3.000 kg a 20 cm (150/cm). Com o capim
  // seco: 3.600 a 20 cm (180/cm).
  const verdes = [
    regua({ id: "a1", altura_media_cm: 20, massa_seca_kg_ha: 3000, data_medicao: "2027-01-10" }),
    regua({ id: "a2", altura_media_cm: 20, massa_seca_kg_ha: 3000, data_medicao: "2027-02-10" }),
  ];
  const secas = [
    regua({ id: "s1", altura_media_cm: 20, massa_seca_kg_ha: 3600, data_medicao: "2027-06-10" }),
    regua({ id: "s2", altura_media_cm: 20, massa_seca_kg_ha: 3600, data_medicao: "2027-07-10" }),
  ];
  const todas = [...verdes, ...secas];
  const HOJE = "2027-07-20";

  it("CALIB-1 — capim seco usa as amostras do seco; verde e mais ou menos, as do verde; sem marcação, todas", () => {
    // Seco: (2 × 180 + 2 × 120) ÷ 4 = 150. Verde: (2 × 150 + 2 × 120) ÷ 4 = 135.
    expect(densidadeDaCultura(SEM_NUMEROS, todas, HOJE, HOJE, MARCACOES)).toMatchObject({ kg_ms_por_cm: 150, amostras: 2, da_fazenda: 180, epoca: "SECA", fora_da_epoca: false });
    expect(densidadeDaCultura(SEM_NUMEROS, todas, HOJE, "2027-02-01", MARCACOES)).toMatchObject({ kg_ms_por_cm: 135, amostras: 2, da_fazenda: 150, epoca: "AGUAS", fora_da_epoca: false });
    // Mais ou menos desde 01/06: as 4 amostras são "do verde": 13.200 ÷ 80 = 165; (4 × 165 + 2 × 120) ÷ 6 = 150.
    expect(densidadeDaCultura(SEM_NUMEROS, todas, HOJE, HOJE, MEIO)).toMatchObject({ kg_ms_por_cm: 150, amostras: 4, da_fazenda: 165, epoca: "AGUAS" });
    // Sem marcação: todas as amostras, sem época.
    const semMarcacao = densidadeDaCultura(SEM_NUMEROS, todas, HOJE, HOJE, []);
    expect(semMarcacao).toMatchObject({ kg_ms_por_cm: 150, amostras: 4, da_fazenda: 165, epoca: null, fora_da_epoca: false });
    expect(textoOrigemDensidade(semMarcacao)).toBe("ajustada com 4 amostras de corte da fazenda");
  });

  it("CALIB-2 — sem amostra da situação, usa as da outra, com o aviso para cortar uma; sem nenhuma, a partida", () => {
    const d = densidadeDaCultura(SEM_NUMEROS, verdes, HOJE, HOJE, MARCACOES);
    expect(d).toMatchObject({ kg_ms_por_cm: 135, origem: "CALIBRADA", amostras: 2, epoca: "SECA", fora_da_epoca: true });
    expect(textoOrigemDensidade(d)).toBe("ajustada com 2 amostras de corte da fazenda com o capim verde: corte 1 amostra com o capim seco");
    expect(textoOrigemDensidade(densidadeDaCultura(SEM_NUMEROS, todas, HOJE, HOJE, MARCACOES))).toBe("ajustada com 2 amostras de corte da fazenda com o capim seco");
    expect(textoOrigemDensidade(densidadeDaCultura(SEM_NUMEROS, secas, HOJE, "2027-02-01", MARCACOES))).toBe(
      "ajustada com 2 amostras de corte da fazenda com o capim seco: corte 1 amostra com o capim verde",
    );
    expect(densidadeDaCultura(SEM_NUMEROS, [], HOJE, HOJE, MARCACOES)).toMatchObject({ kg_ms_por_cm: 120, origem: "SUGESTAO", amostras: 0, epoca: "SECA", fora_da_epoca: false });
  });

  it("CALIB-3 — o crescimento entre duas medições usa a calibração da situação de cada dia", () => {
    // 10/05 (verde, 135/cm) a 09/06 (seco, 150/cm), 20 cm nas duas, pasto vazio: (3.000 − 2.700) ÷ 30 = 10 kg/ha/dia.
    const medicoes = [
      ...todas,
      regua({ id: "r1", area_id: "p9", altura_media_cm: 20, data_medicao: "2027-05-10" }),
      regua({ id: "r2", area_id: "p9", altura_media_cm: 20, data_medicao: "2027-06-09", created_date: "2027-06-09T10:00:00Z" }),
    ];
    const conta = (/** @type {any[]} */ marcacoes) => crescimentosMedidos({
      medicoes, areas: [{ id: "p9", tipo_cultura: "Pastagem", tamanho_hectares: 10 }], culturas: [SEM_NUMEROS], ocupacao: [], marcacoes, hoje: HOJE,
    });
    expect(conta(MARCACOES)).toMatchObject([{ area_id: "p9", de: "2027-05-10", ate: "2027-06-09", dias: 30, massa_de: 2700, massa_ate: 3000, kg_ms_ha_dia: 10 }]);
    // Sem marcação, a mesma densidade nas duas (150/cm): não cresceu.
    expect(conta([])).toMatchObject([{ massa_de: 3000, massa_ate: 3000, kg_ms_ha_dia: 0 }]);
  });
});

describe("CAPSIT — a capacidade do pasto pela situação do capim", () => {
  // Pasto 3: 10 ha. Em janeiro (30 dias com o capim verde, pasto vazio) cresceu 51 kg/ha/dia; o cadastro esperava 60.
  // Rendimento: (30 × 51 + 15 × 60) ÷ (30 × 60 + 15 × 60) = 2.430 ÷ 2.700 = 0,9.
  const AREA = { id: "p3", nome: "PASTO 3", tipo_cultura: "Pastagem", tamanho_hectares: 10, cultura_id: "cm" };
  const PAR = { area_id: "p3", cultura_id: "cm", de: "2027-01-01", ate: "2027-01-31", dias: 30, bruto: 51, kg_ms_ha_dia: 51 };
  const linhas = (/** @type {any[]} */ s) => s.map((e) => [e.situacao, e.kgMsHaDia, Math.round(e.ua * 100) / 100]);

  it("CAPSIT-1 — a de hoje é o número da situação × o rendimento × 50% ÷ 10 × 10 ha; as 3 situações ao lado", () => {
    const verde = capacidadeDoPasto({ area: AREA, cultura: CAPIM, medidos: [PAR], marcacoes: MARCACOES, hoje: "2027-02-10" });
    expect(verde).toMatchObject({
      origem: "MEDIDO", situacao: "AGUAS", rendimento: 0.9, medidoKgHaDia: 51, esperadoKgHaDia: 60, crescimentoKgHaDia: 54, pares: 1, dias: 30,
    });
    expect(verde.ua).toBeCloseTo(27, 6);
    // 60 × 0,9 = 54 → 27 UA; 40 × 0,9 = 36 → 18 UA; 10 × 0,9 = 9 → 4,5 UA.
    expect(linhas(verde.situacoes)).toEqual([["AGUAS", 54, 27], ["TRANSICAO", 36, 18], ["SECA", 9, 4.5]]);
    // Marcado seco: o mesmo rendimento (o par foi no verde), com o número do seco.
    const seco = capacidadeDoPasto({ area: AREA, cultura: CAPIM, medidos: [PAR], marcacoes: MARCACOES, hoje: "2027-07-10" });
    expect(seco).toMatchObject({ origem: "MEDIDO", situacao: "SECA", rendimento: 0.9, crescimentoKgHaDia: 9 });
    expect(seco.ua).toBeCloseTo(4.5, 6);
  });

  it("CAPSIT-2 — o esperado do par é dia a dia pela situação marcada: o capim seco quase não mexe no rendimento", () => {
    // 17/05 a 15/06: 15 dias verde (60) e 15 dias seco (10): esperado 1.050 (35/dia); cresceu 20/dia = 600.
    // (600 + 900) ÷ (1.050 + 900) = 0,77. Se todo o período fosse verde: 1.500 ÷ 2.700 = 0,56.
    const par = { area_id: "p3", cultura_id: "cm", de: "2027-05-16", ate: "2027-06-15", dias: 30, bruto: 20, kg_ms_ha_dia: 20 };
    expect(rendimentoDoPasto({ areaId: "p3", cultura: CAPIM, medidos: [par], marcacoes: MARCACOES, hoje: "2027-07-10" })).toEqual({
      fator: 0.77, medidoKgHaDia: 20, esperadoKgHaDia: 35, pares: 1, dias: 30, ate: "2027-06-15",
    });
    expect(rendimentoDoPasto({ areaId: "p3", cultura: CAPIM, medidos: [par], marcacoes: SO_VERDE, hoje: "2027-07-10" })?.fator).toBe(0.56);
    // Hoje seco: 10 × 0,77 = 7,7 kg → 3,85 UA.
    const cap = capacidadeDoPasto({ area: AREA, cultura: CAPIM, medidos: [par], marcacoes: MARCACOES, hoje: "2027-07-10" });
    expect(cap).toMatchObject({ crescimentoKgHaDia: 7.7, rendimento: 0.77 });
    expect(cap.ua).toBeCloseTo(3.85, 6);
  });

  it("CAPSIT-3 — sem marcação ou sem os números no cadastro, vale o que o pasto cresceu (sem rendimento)", () => {
    const semMarcacao = capacidadeDoPasto({ area: AREA, cultura: CAPIM, medidos: [PAR], marcacoes: [], hoje: "2027-02-10" });
    expect(semMarcacao).toMatchObject({ origem: "MEDIDO", situacao: null, rendimento: null, esperadoKgHaDia: null, crescimentoKgHaDia: 51, situacoes: null });
    expect(semMarcacao.ua).toBeCloseTo(25.5, 6);
    const semNumeros = capacidadeDoPasto({ area: AREA, cultura: SEM_NUMEROS, medidos: [PAR], marcacoes: MARCACOES, hoje: "2027-02-10" });
    expect(semNumeros).toMatchObject({ origem: "MEDIDO", situacao: "AGUAS", rendimento: null, crescimentoKgHaDia: 51, situacoes: null });
    // Situação sem número no cadastro fica de fora da lista.
    expect(capacidadePorSituacao({ cultura: { crescimento_aguas: 50, crescimento_seca: null }, fator: 1, hectares: 2 })).toEqual([
      { situacao: "AGUAS", kgMsHaDia: 50, uaHa: 2.5, ua: 5 },
    ]);
  });

  it("CAPSIT-4 — a estimada (pasto medido, sem par): o número da situação de hoje; sem situação ou sem número, o que falta", () => {
    const area = { id: "p4", nome: "PASTO 4", tipo_cultura: "Pastagem", tamanho_hectares: 10, cultura_id: "cm" };
    const medicoes = [regua({ id: "u", area_id: "p4", data_medicao: "2027-07-01", altura_media_cm: 25 })];
    const hoje = "2027-07-10";
    const cap = capacidadeDoPasto({ area, cultura: CAPIM, medicoes, marcacoes: MEIO, hoje });
    expect(cap).toMatchObject({ origem: "ESTIMADA", situacao: "TRANSICAO", crescimentoKgHaDia: 40, rendimento: null, estimativa: { rotulo: "BRAQUIÁRIA", situacao: "TRANSICAO" } });
    expect(cap.ua).toBeCloseTo(20, 6);
    expect(linhas(cap.situacoes)).toEqual([["AGUAS", 60, 30], ["TRANSICAO", 40, 20], ["SECA", 10, 5]]);
    expect(textoDaEstimativa(cap.estimativa)).toBe("estimativa pelo cadastro de BRAQUIÁRIA, capim mais ou menos");
    expect(capacidadesDaFazenda({ areas: [area], culturas: [CAPIM], medicoes, marcacoes: MEIO, hoje }).p4).toMatchObject({ origem: "ESTIMADA", situacao: "TRANSICAO" });

    // Sem a situação marcada: nada, e o aviso para marcar antes do que medir.
    expect(capacidadeDoPasto({ area, cultura: CAPIM, medicoes, marcacoes: [], hoje })).toBeNull();
    const semSituacao = faltaParaCapacidade({ areaId: "p4", medicoes, hoje, semSituacao: true });
    expect(semSituacao).toMatchObject({ motivo: "SEM_SITUACAO", medicoes: 1, ultima: "2027-07-01" });
    expect(semSituacao.texto).toBe(`${TEXTO_SEM_SITUACAO} Meça na próxima entrada do gado (de 15/07/2027 a 30/08/2027): aí o app sabe quanto o capim cresceu no descanso.`);
    // Marcado seco, mas a cultura não tem o número do seco.
    expect(capacidadeDoPasto({ area, cultura: { ...CAPIM, crescimento_seca: null }, medicoes, marcacoes: MARCACOES, hoje })).toBeNull();
    const semNumero = faltaParaCapacidade({ areaId: "p4", medicoes, hoje, semNumero: true });
    expect(semNumero.motivo).toBe("SEM_NUMERO");
    expect(semNumero.texto.startsWith(TEXTO_SEM_NUMERO)).toBe(true);
  });
});

describe("DIAS — os dias de pastejo dia a dia, com o crescimento da situação de cada dia", () => {
  it("DIAS-1 — 3.000 kg, sobra 1.500, gado come 40/dia: 10 dias verde (+20) e depois seco (−30): 66 dias", () => {
    // Dias 1 a 10: 3.000 + 10 × 20 = 3.200; depois −30/dia: dia 66 = 3.200 − 30 × 56 = 1.520; no dia 67 fica abaixo.
    const cresce = (/** @type {string} */ dia) => (dia <= "2027-05-10" ? 60 : 10);
    const r = diasDePastejoNoAno({ massaKgHa: 3000, sobraKgHa: 1500, desde: "2027-04-30", consumoKgHaDia: 40, crescimentoNoDia: cresce });
    expect(r).toEqual({ dias: 66, limitado: false, consumoKgHaDia: 40 });
    // Cresce mais do que come: limitado; sem gado ou sem massa, nada.
    expect(diasDePastejoNoAno({ massaKgHa: 3000, sobraKgHa: 1500, desde: "2027-04-30", consumoKgHaDia: 40, crescimentoNoDia: () => 60 })).toMatchObject({ dias: 300, limitado: true });
    expect(diasDePastejoNoAno({ massaKgHa: 1400, sobraKgHa: 1500, desde: "2027-04-30", consumoKgHaDia: 40, crescimentoNoDia: cresce })).toMatchObject({ dias: 0 });
    expect(diasDePastejoNoAno({ massaKgHa: 3000, sobraKgHa: 1500, desde: "2027-04-30", consumoKgHaDia: 0, crescimentoNoDia: cresce })).toBeNull();
  });

  it("DIAS-2 — no plano, a massa de hoje passa pelo verde e pelo seco; daqui para a frente, o crescimento do seco", () => {
    // Pasto 3 em 10 ha. Medido em 20/05 a 25 cm × 120 = 3.000; sobra 15 cm = 1.800. Rendimento 0,9 (como no CAPSIT).
    // 40 UA (450 kg) desde 20/05 comem 40 kg/ha/dia.
    const cultura = { ...CAPIM, altura_entrada_cm: 35, altura_saida_cm: 15 };
    const plano = (/** @type {any[]} */ marcacoes) =>
      planoDoPasto({
        area: { id: "p3", nome: "PASTO 3", tipo_cultura: "Pastagem", tamanho_hectares: 10, cultura_id: "cm" },
        cultura,
        medicoes: [regua({ id: "x", data_medicao: "2027-05-20", altura_media_cm: 25 })],
        lotesDaArea: [{ id: "l", area_atual_id: "p3", quantidade_cabecas: 40, peso_medio_kg: 450, data_entrada: "2027-05-20" }],
        hoje: "2027-06-10",
        ocupacao: null,
        medidos: [{ area_id: "p3", cultura_id: "cm", de: "2027-01-01", ate: "2027-01-31", dias: 30, bruto: 51, kg_ms_ha_dia: 51 }],
        marcacoes,
      });
    const p = plano(MARCACOES);
    expect(p.situacao).toBe("SECA");
    expect(p.crescimento).toEqual({ kg_ms_ha_dia: 9, origem: "PASTO", partida: 10, origem_partida: "CULTURA", rendimento: 0.9, situacao: "SECA" });
    // 21/05 a 31/05 (11 dias verde): 54 − 40 = +14 → 3.154; 01/06 a 10/06 (10 dias seco): 9 − 40 = −31 → 2.844.
    expect(p.massaHoje).toBe(2844);
    expect(p.sobra).toMatchObject({ kg_ms_ha: 1800 });
    // Daqui para a frente −31/dia: 2.844 − 31 × 33 = 1.821; no dia 34 fica abaixo de 1.800 → 33 dias, saída 13/07.
    expect(p.dias).toEqual({ dias: 33, limitado: false, consumoKgHaDia: 40 });
    expect(p.saidaPrevista).toBe("2027-07-13");
    expect(p.capacidade).toMatchObject({ origem: "MEDIDO", situacao: "SECA", crescimentoKgHaDia: 9 });
    expect(p.pctCapacidade).toBeCloseTo((40 / 4.5) * 100, 6);

    render(<PlanoPastejoLinhas plano={p} hoje="2027-06-10" />);
    const crescimento = screen.getByTestId("plano-crescimento").textContent;
    expect(crescimento).toContain("Crescimento esperado (capim seco)");
    expect(crescimento).toContain("deste pasto: rende 90% dos 10 do cadastro da cultura");
    expect(crescimento).toContain("9 kg MS/ha/dia");
    const capacidade = screen.getByTestId("plano-capacidade").textContent;
    expect(capacidade).toContain("medida: rende 90% do esperado para o capim (cresceu 51,0 kg/dia onde o esperado era 60,0, 1 par de medições em 30 dias)");
    expect(capacidade).toContain("com o capim seco: 9,0 kg MS/ha/dia × 50% de aproveitamento ÷ 10 kg por UA");
    expect(capacidade).toContain("4,5 UA no pasto");
    expect(capacidade).toContain("889% ocupada");
    expect(capacidade).toContain("0,45 UA/ha");
    const verde = screen.getByTestId("plano-situacao-AGUAS").textContent;
    expect(verde).toContain("Com o capim verde");
    expect(verde).toContain("2,70 UA/ha");
    expect(verde).toContain("27,0 UA");
    expect(verde).not.toContain("a de hoje");
    expect(screen.getByTestId("plano-situacao-TRANSICAO").textContent).toContain("Com o capim mais ou menos1,80 UA/ha18,0 UA");
    expect(screen.getByTestId("plano-situacao-SECA").textContent).toContain("Com o capim seco0,45 UA/ha · a de hoje4,5 UA");
    expect(screen.getByTestId("plano-dias").textContent).toContain("33 dias");
    expect(screen.getByTestId("plano-dias").textContent).toContain("saída prevista 13/07/2027 · conta o crescimento do capim seco");
    cleanup();

    // Ainda verde: 3.000 + 21 × 14 = 3.294 e o pasto cresce mais do que o gado come (54 > 40).
    const aindaVerde = plano(SO_VERDE);
    expect(aindaVerde.massaHoje).toBe(3294);
    expect(aindaVerde.dias).toMatchObject({ dias: 300, limitado: true });
    expect(aindaVerde.capacidade.ua).toBeCloseTo(27, 6);
    render(<PlanoPastejoLinhas plano={aindaVerde} hoje="2027-06-10" />);
    expect(screen.getByTestId("plano-dias").textContent).toContain("o pasto cresce mais do que o gado come");
    expect(screen.getByTestId("plano-situacao-AGUAS").textContent).toContain("a de hoje");
  });

  it("DIAS-3 — pasto medido sem situação marcada: sem capacidade, e a tela pede para marcar", () => {
    const p = planoDoPasto({
      area: { id: "p4", nome: "PASTO 4", tipo_cultura: "Pastagem", tamanho_hectares: 10, cultura_id: "cm" },
      cultura: CAPIM,
      medicoes: [regua({ id: "u", area_id: "p4", data_medicao: "2027-07-01", altura_media_cm: 25 })],
      lotesDaArea: [],
      hoje: "2027-07-10",
      ocupacao: null,
      medidos: [],
      marcacoes: [],
    });
    expect(p.situacao).toBeNull();
    expect(p.capacidade).toBeNull();
    expect(p.crescimento).toBeNull();
    expect(p.faltaCapacidade).toMatchObject({ motivo: "SEM_SITUACAO" });
    render(<PlanoPastejoLinhas plano={p} hoje="2027-07-10" />);
    expect(screen.getByTestId("plano-capacidade").textContent).toContain(TEXTO_SEM_SITUACAO);
    // Com a situação marcada mas sem o número dela no cadastro: o aviso do número.
    const semNumero = planoDoPasto({
      area: { id: "p4", tipo_cultura: "Pastagem", tamanho_hectares: 10, cultura_id: "cm" },
      cultura: SEM_NUMEROS,
      medicoes: [regua({ id: "u", area_id: "p4", data_medicao: "2027-07-01", altura_media_cm: 25 })],
      lotesDaArea: [],
      hoje: "2027-07-10",
      marcacoes: MARCACOES,
    });
    expect(semNumero.faltaCapacidade).toMatchObject({ motivo: "SEM_NUMERO" });
  });
});

describe("CAPIM — a lista de referência é o pré-cadastro da cultura (a fazenda edita)", () => {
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
    for (const c of CAPINS) expect(capimDaCultura({ nome: c.nome, especie: c.especie, cultivar: c.cultivar })?.id).toBe(c.id);
  });

  it("CAPIM-2 — cada capim tem os 3 números (verde ≥ mais ou menos ≥ seco > 0) e a densidade", () => {
    expect(capimPorId("marandu")).toMatchObject({ densidade: 145, verde: 51, medio: 35, seco: 8 });
    expect(capimPorId("humidicola")).toMatchObject({ densidade: 150, verde: 38, medio: 26, seco: 22 });
    for (const c of CAPINS) {
      expect(c.verde).toBeGreaterThanOrEqual(c.medio);
      expect(c.medio).toBeGreaterThanOrEqual(c.seco);
      expect(c.seco).toBeGreaterThan(0);
      expect(c.densidade).toBeGreaterThan(0);
    }
    expect(densidadeDePartida({ cultivar: "Marandu" })).toEqual({ kg_ms_por_cm: 145, origem: "SUGESTAO" });
    expect(densidadeDePartida({ cultivar: "Marandu", kg_ms_por_cm: 130 })).toEqual({ kg_ms_por_cm: 130, origem: "CULTURA" });
  });

  it("CAPIM-3 — escolher o capim preenche o vazio e o que ainda é do capim anterior, números inclusive; o digitado fica", () => {
    const vazio = {
      nome: "", tipo: "", especie: "", cultivar: "", altura_entrada_cm: "", altura_saida_cm: "", dias_descanso: "",
      kg_ms_por_cm: "", crescimento_aguas: "", crescimento_transicao: "", crescimento_seca: "",
    };
    const marandu = preencherComCapim(vazio, capimPorId("marandu"));
    expect(marandu).toEqual({
      nome: "BRAQUIÁRIA MARANDU", tipo: "PASTAGEM", especie: "Urochloa brizantha", cultivar: "Marandu",
      altura_entrada_cm: "35", altura_saida_cm: "20", dias_descanso: "28",
      kg_ms_por_cm: "145", crescimento_aguas: "51", crescimento_transicao: "35", crescimento_seca: "8",
    });
    expect(preencherComCapim(marandu, capimPorId("xaraes"), capimPorId("marandu"))).toMatchObject({
      nome: "BRAQUIÁRIA XARAÉS", cultivar: "Xaraés", altura_entrada_cm: "40", altura_saida_cm: "20",
      kg_ms_por_cm: "150", crescimento_aguas: "72", crescimento_transicao: "50", crescimento_seca: "11",
    });
    // Calibrou o seco (12) e digitou nome e entrada: ficam.
    const digitado = { ...marandu, nome: "PASTO DO RIO", altura_entrada_cm: "30", crescimento_seca: "12" };
    expect(preencherComCapim(digitado, capimPorId("piata"), capimPorId("marandu"))).toMatchObject({
      nome: "PASTO DO RIO", cultivar: "BRS Piatã", altura_entrada_cm: "30", altura_saida_cm: "20",
      kg_ms_por_cm: "120", crescimento_aguas: "55", crescimento_transicao: "38", crescimento_seca: "12",
    });
    expect(preencherComCapim({ ...vazio, tipo: "CAPINEIRA" }, capimPorId("coastcross"))).toMatchObject({
      tipo: "CAPINEIRA", altura_entrada_cm: "", altura_saida_cm: "", dias_descanso: "24", kg_ms_por_cm: "150", crescimento_aguas: "66",
    });
    expect(preencherComCapim(vazio, null)).toBe(vazio);
  });

  it("CAPIM-4 — no cadastro: escolhe Mombaça, os números aparecem preenchidos e editáveis, e vão no envio", async () => {
    const onSubmit = vi.fn();
    render(<FormularioCultura onSubmit={onSubmit} toolbarActions />);
    fireEvent.click(screen.getByTestId("cultura-capim"));
    fireEvent.click(await screen.findByRole("option", { name: "Mombaça — Panicum (colonião)" }));
    expect(screen.getByLabelText("Nome da cultura").value).toBe("MOMBAÇA");
    expect(screen.getByLabelText("Capim verde (kg MS/ha por dia)").value).toBe("57");
    expect(screen.getByLabelText("Capim mais ou menos (kg MS/ha por dia)").value).toBe("39");
    expect(screen.getByLabelText("Capim seco (kg MS/ha por dia)").value).toBe("9");
    expect(screen.getByTestId("cultura-kg-ms-por-cm").value).toBe("60");
    expect(screen.getByTestId("cultura-numeros-texto").textContent).toBe(
      "Pré-cadastro de Mombaça: 57 com o capim verde, 39 mais ou menos e 9 seco. Edite para calibrar com a sua fazenda; as medições do pasto também ajustam.",
    );
    // Calibra o seco com o número da fazenda.
    fireEvent.change(screen.getByTestId("cultura-crescimento-SECA"), { target: { value: "12" } });
    fireEvent.submit(document.getElementById(FORMULARIO_CULTURA_ID));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const enviado = onSubmit.mock.calls[0][0];
    expect(enviado).toMatchObject({
      nome: "MOMBAÇA", tipo: "PASTAGEM", especie: "Megathyrsus maximus", cultivar: "Mombaça", altura_entrada_cm: "85", altura_saida_cm: "45",
      dias_descanso: 25, kg_ms_por_cm: 60, crescimento_aguas: 57, crescimento_transicao: 39, crescimento_seca: 12,
    });
    expect(enviado).not.toHaveProperty("crescimento_kg_ms_ha_dia");
  });

  it("CAPIM-5 — número fora da faixa não envia; vazio vai nulo; cultura gravada abre com os números; lavoura não pede capim", () => {
    const onSubmit = vi.fn();
    render(<FormularioCultura onSubmit={onSubmit} initialData={{ nome: "PASTO VELHO", tipo: "PASTAGEM" }} />);
    // Fora da lista de capins: sem exemplo nos campos, e o texto explica para que servem.
    expect(screen.getByTestId("cultura-crescimento-AGUAS").getAttribute("placeholder")).toBe("");
    expect(screen.getByTestId("cultura-numeros-texto").textContent).toContain("Sem o número, a capacidade estimada não sai nessa situação.");
    fireEvent.change(screen.getByTestId("cultura-crescimento-AGUAS"), { target: { value: "600" } });
    fireEvent.submit(document.getElementById(FORMULARIO_CULTURA_ID));
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("cultura-crescimento-AGUAS"), { target: { value: "45,5" } });
    fireEvent.submit(document.getElementById(FORMULARIO_CULTURA_ID));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ crescimento_aguas: 45.5, crescimento_transicao: null, crescimento_seca: null, kg_ms_por_cm: null });
    cleanup();
    render(
      <FormularioCultura
        onSubmit={vi.fn()}
        readOnly
        initialData={{ id: "c1", nome: "MARANDU", tipo: "PASTAGEM", cultivar: "Marandu", kg_ms_por_cm: 130, crescimento_aguas: 45, crescimento_transicao: 30, crescimento_seca: 7 }}
      />,
    );
    expect(screen.getByLabelText("Capim").value).toBe("Marandu (braquiarão)");
    expect(screen.getByTestId("cultura-kg-ms-por-cm").value).toBe("130");
    expect(screen.getByTestId("cultura-crescimento-AGUAS").value).toBe("45");
    expect(screen.getByTestId("cultura-crescimento-SECA").value).toBe("7");
    cleanup();
    render(<FormularioCultura onSubmit={vi.fn()} initialData={{ nome: "MILHO", tipo: "LAVOURA" }} />);
    expect(screen.queryByTestId("cultura-capim")).toBeNull();
  });
});

describe("MAPA — o botão da situação do capim no mapa", () => {
  const HOJE = "2026-12-08";
  const TUDO = Object.freeze({ criar: true, editar: true });
  const montar = (/** @type {any[]} */ estacoes, /** @type {any} */ pode = TUDO) => {
    cacheDoMapa.estacoes = estacoes;
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidar = vi.spyOn(queryClient, "invalidateQueries");
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SituacaoDoCapim empresaId="emp-1" hoje={HOJE} {...(pode ? { pode } : {})} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return { invalidar };
  };
  const teste = (/** @type {string} */ fim) => estacao({ id: "v", nome: "TESTE", tipo: "AGUAS", data_inicio: "2026-11-04", data_fim: fim });

  it("MAPA-1 — sem marcação: pede para marcar; marcar verde cria a estação de hoje e relê a lista do mapa", async () => {
    const { invalidar } = montar([]);
    const botao = screen.getByTestId("situacao-capim");
    expect(botao.textContent).toBe("Marcar situação do capim");
    expect(botao.getAttribute("data-situacao")).toBe("");
    expect(botao.getAttribute("data-lembrar")).toBe("sim");
    fireEvent.click(botao);
    expect(screen.getByTestId("situacao-capim-atual").textContent).toBe("Nenhuma situação marcada ainda: sem ela, a capacidade estimada não aparece.");
    expect(screen.queryByTestId("situacao-capim-continua")).toBeNull();
    expect(screen.queryByTestId("situacao-capim-lembrete")).toBeNull();
    expect(screen.getByTestId("situacao-capim-historico").getAttribute("href")).toMatch(/estacoes/i);
    fireEvent.click(screen.getByTestId("situacao-capim-AGUAS"));
    await waitFor(() => expect(screen.queryByTestId("situacao-capim-janela")).toBeNull());
    expect(api.createEstacao.mock.calls).toEqual([
      [{ nome: "VERDE 08/12/2026", tipo: "AGUAS", data_inicio: HOJE, data_fim: HOJE, ativo: true, empresa_id: "emp-1" }],
    ]);
    expect(invalidar).toHaveBeenCalled();
  });

  it("MAPA-2 — verde há 34 dias sem confirmar: o botão pede para confirmar e \"Continua verde\" grava a confirmação", async () => {
    montar([teste("2026-11-04")]);
    const botao = screen.getByTestId("situacao-capim");
    expect(botao.textContent).toBe("Capim verde · confirme");
    expect(botao.getAttribute("data-situacao")).toBe("AGUAS");
    expect(botao.getAttribute("data-lembrar")).toBe("sim");
    fireEvent.click(botao);
    expect(screen.getByTestId("situacao-capim-atual").textContent).toBe("Marcado: verde desde 04/11/2026.");
    expect(screen.getByTestId("situacao-capim-lembrete").textContent).toBe("Faz 34 dias sem confirmar (o app pergunta a cada 30). O capim continua verde?");
    expect(screen.getByTestId("situacao-capim-AGUAS").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("situacao-capim-SECA").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByTestId("situacao-capim-continua"));
    await waitFor(() => expect(screen.queryByTestId("situacao-capim-janela")).toBeNull());
    expect(api.updateEstacao.mock.calls).toEqual([["v", { data_fim: HOJE, empresa_id: "emp-1" }]]);
    expect(api.createEstacao).not.toHaveBeenCalled();
  });

  it("MAPA-3 — confirmado hoje: sem lembrete; marcar seco termina o verde ontem e cria o seco de hoje", async () => {
    montar([teste(HOJE)]);
    const botao = screen.getByTestId("situacao-capim");
    expect(botao.textContent).toBe("Capim verde");
    expect(botao.getAttribute("data-lembrar")).toBe("nao");
    fireEvent.click(botao);
    expect(screen.getByTestId("situacao-capim-atual").textContent).toBe("Marcado: verde desde 04/11/2026, confirmado em 08/12/2026.");
    expect(screen.queryByTestId("situacao-capim-lembrete")).toBeNull();
    fireEvent.click(screen.getByTestId("situacao-capim-SECA"));
    await waitFor(() => expect(screen.queryByTestId("situacao-capim-janela")).toBeNull());
    expect(api.updateEstacao.mock.calls).toEqual([["v", { data_fim: "2026-12-07", empresa_id: "emp-1" }]]);
    expect(api.createEstacao.mock.calls).toEqual([
      [{ nome: "SECO 08/12/2026", tipo: "SECA", data_inicio: HOJE, data_fim: HOJE, ativo: true, empresa_id: "emp-1" }],
    ]);
  });

  it("MAPA-4 — sem internet não grava (a janela fica aberta); erro do servidor também deixa a janela e relê a lista", async () => {
    const original = Object.getOwnPropertyDescriptor(window.navigator, "onLine");
    Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => false });
    try {
      montar([teste(HOJE)]);
      fireEvent.click(screen.getByTestId("situacao-capim"));
      fireEvent.click(screen.getByTestId("situacao-capim-SECA"));
      expect(api.createEstacao).not.toHaveBeenCalled();
      expect(api.updateEstacao).not.toHaveBeenCalled();
      expect(screen.getByTestId("situacao-capim-janela")).toBeTruthy();
    } finally {
      if (original) Object.defineProperty(window.navigator, "onLine", original);
      else delete (/** @type {any} */ (window.navigator)).onLine;
    }
    cleanup();
    api.createEstacao.mockRejectedValueOnce(new Error("falhou"));
    const { invalidar } = montar([]);
    fireEvent.click(screen.getByTestId("situacao-capim"));
    fireEvent.click(screen.getByTestId("situacao-capim-TRANSICAO"));
    await waitFor(() => expect(invalidar).toHaveBeenCalled());
    expect(screen.getByTestId("situacao-capim-janela")).toBeTruthy();
    expect(api.createEstacao.mock.calls[0][0]).toMatchObject({ nome: "MAIS OU MENOS 08/12/2026", tipo: "TRANSICAO" });
  });

  it("MAPA-5 — sem permissão de gravar em Estações: vê a situação, mas marcar e confirmar ficam desligados e nada grava", async () => {
    montar([teste("2026-11-04")], null); // sem `pode`: o padrão do componente é não gravar
    fireEvent.click(screen.getByTestId("situacao-capim"));
    expect(screen.getByTestId("situacao-capim-atual").textContent).toBe("Marcado: verde desde 04/11/2026.");
    expect(screen.getByTestId("situacao-capim-sem-permissao").textContent).toContain("Estações");
    for (const s of ["AGUAS", "TRANSICAO", "SECA"]) expect(screen.getByTestId(`situacao-capim-${s}`).hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("situacao-capim-continua").hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByTestId("situacao-capim-SECA"));
    fireEvent.click(screen.getByTestId("situacao-capim-continua"));
    expect(api.createEstacao).not.toHaveBeenCalled();
    expect(api.updateEstacao).not.toHaveBeenCalled();
  });

  it("MAPA-6 — só criar (sem editar): marca a primeira situação, mas não termina nem confirma a de antes", async () => {
    montar([], { criar: true, editar: false });
    fireEvent.click(screen.getByTestId("situacao-capim"));
    expect(screen.queryByTestId("situacao-capim-sem-permissao")).toBeNull();
    expect(screen.getByTestId("situacao-capim-AGUAS").hasAttribute("disabled")).toBe(false);
    cleanup();
    montar([teste(HOJE)], { criar: true, editar: false });
    fireEvent.click(screen.getByTestId("situacao-capim"));
    expect(screen.getByTestId("situacao-capim-sem-permissao")).toBeTruthy();
    expect(screen.getByTestId("situacao-capim-SECA").hasAttribute("disabled")).toBe(true);
    // Já confirmado hoje: "Continua" não grava nada, então fica ligado.
    expect(screen.getByTestId("situacao-capim-continua").hasAttribute("disabled")).toBe(false);
    cleanup();
    montar([teste("2026-11-04")], { criar: true, editar: false });
    fireEvent.click(screen.getByTestId("situacao-capim"));
    expect(screen.getByTestId("situacao-capim-continua").hasAttribute("disabled")).toBe(true);
    // Regra pura: cada passo pede a sua ação (CRIAR = criar; ATUALIZAR = editar); sem `pode`, nada.
    expect(faltaPermissaoNosPassos([{ acao: "CRIAR", dados: {} }], { criar: true })).toBe(false);
    expect(faltaPermissaoNosPassos([{ acao: "ATUALIZAR", id: "v", dados: {} }], { criar: true })).toBe(true);
    expect(faltaPermissaoNosPassos([{ acao: "CRIAR", dados: {} }], null)).toBe(true);
    expect(faltaPermissaoNosPassos([], null)).toBe(false);
  });
});
