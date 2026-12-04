/**
 * D-PROD-440 (fatia 4 do cocho) — os LEITORES das linhas de `SuplementacaoLote` depois das passagens.
 *
 * O servidor grava linhas novas para cada passagem do grupo pelo cocho no ciclo. A linha do lançamento guarda as
 * cabeças lançadas (120) mesmo depois da saída parcial; a parte que saiu (50) é outra linha. Quem soma ou lista as
 * linhas lê por `linhasParaContar` (passagensDoCocho.js): o ciclo com passagens conta 70 + 50 = 120 numa linha só por
 * grupo e sem as canceladas; o ciclo antigo (sem `passagem_chave`) fica exatamente como antes.
 *
 *  LP-1. `linhasParaContar`: 120 → 70 + 50 não soma 170 nem 240; a cancelada não aparece; ciclo antigo inalterado.
 *  LP-2. Histórico de suplementação do lote: um lançamento, animal-dia pelo rateio das passagens.
 *  LP-3. Fechamento no app: o peso médio do período não vira "aproximado" por causa da linha do servidor.
 */
import { describe, it, expect } from "vitest";
import { linhasParaContar, linhaDoServidor } from "@/domain/suplementacao/passagensDoCocho";
import { calcularResumoHistorico } from "@/components/suplementacao/suplementacaoResumoUtils";
import { calcularFechamentoDePeriodo } from "@/components/utils/consumoUtils";
import { MESES_CURVA } from "@/domain/rebanho/ganhoPelaCurva";

const EV = "ev-1";
/** A linha do lançamento: 120 lançadas, 70 ficaram na passagem dela (fechada pelo ciclo de 12 dias). */
const lancamento = (extra = {}) => ({
  id: "l1", suplementacao_evento_id: EV, posicao_id: "pos-a", lote_id: "ent-a", lote_nome: "BOIS", produto: "Proteinado",
  data_lancamento: "2027-06-01", cabecas_na_area: 120, peso_consumo_lote: 120, consumo_esperado_pv_lote_kg: 39.6, fator_consumo: 1,
  passagem_chave: "l:l1", passagem_de: "2027-06-01", passagem_ate: "2027-06-13", passagem_cabecas: 70, passagem_esperado_cab_dia_kg: 0.33,
  dias_periodo: 12, consumo_total_lote_periodo_kg: 231, animal_dias_periodo: 840, consumo_por_cabeca_dia_kg: 0.275, ...extra,
});
/** A parte que saiu (50 no dia 3), linha do servidor. */
const saiu = (extra = {}) => ({
  id: "s1", suplementacao_evento_id: EV, posicao_id: "pos-a", lote_id: "pos-a", lote_nome: "BOIS", produto: "Proteinado",
  data_lancamento: "2027-06-01", cabecas_na_area: 50, peso_consumo_lote: 50, consumo_esperado_pv_lote_kg: 16.5, fator_consumo: 1,
  passagem_chave: "l:l1|s:2027-06-04", passagem_de: "2027-06-01", passagem_ate: "2027-06-04", passagem_cabecas: 50, passagem_esperado_cab_dia_kg: 0.33,
  passagem_estimada: true, dias_periodo: 12, consumo_total_lote_periodo_kg: 49.5, animal_dias_periodo: 150, consumo_por_cabeca_dia_kg: 0.33, ...extra,
});
const somaCabecas = (linhas) => linhas.reduce((t, l) => t + Number(l.cabecas_na_area || 0), 0);

describe("LP-1 — linhasParaContar", () => {
  it("saída parcial 120 → 70 + 50: uma linha do grupo com 120 cabeças (não 170 nem 240), o esperado e o consumo somados", () => {
    // A listagem vem do mais novo para o mais antigo: a linha do servidor chega primeiro.
    const contadas = linhasParaContar([saiu(), lancamento()]);
    expect(contadas).toHaveLength(1);
    expect(somaCabecas(contadas)).toBe(120);
    const [g] = contadas;
    // A identidade é a da linha do lançamento.
    expect([g.id, g.lote_id, g.passagem_chave]).toEqual(["l1", "ent-a", "l:l1"]);
    expect(g.consumo_esperado_pv_lote_kg).toBeCloseTo(39.6, 9);
    expect(g.consumo_total_lote_periodo_kg).toBeCloseTo(280.5, 9);
    expect(g.animal_dias_periodo).toBe(990);
    expect(g.consumo_por_cabeca_dia_kg).toBeCloseTo((0.275 * 840 + 0.33 * 150) / 990, 6);
    expect([linhaDoServidor(lancamento()), linhaDoServidor(saiu())]).toEqual([false, true]);
  });

  it("ciclo ainda aberto (sem consumo): a linha do lançamento conta pelas cabeças da passagem; grupos diferentes não se juntam", () => {
    const aberta = lancamento({ passagem_ate: null, dias_periodo: null, consumo_total_lote_periodo_kg: null, animal_dias_periodo: null, consumo_por_cabeca_dia_kg: null });
    const entrou = { id: "e1", suplementacao_evento_id: EV, posicao_id: "pos-c", lote_id: "pos-c", cabecas_na_area: 100, passagem_chave: "e:pos-c:2027-06-07:f1", passagem_de: "2027-06-07", passagem_cabecas: 100 };
    const contadas = linhasParaContar([aberta, saiu({ dias_periodo: null, consumo_total_lote_periodo_kg: null, animal_dias_periodo: null }), entrou]);
    expect(contadas.map((l) => [l.posicao_id, l.cabecas_na_area])).toEqual([["pos-a", 120], ["pos-c", 100]]);
    expect(contadas[0].consumo_total_lote_periodo_kg).toBeNull();
    // Só a linha do lançamento (sem a do servidor): as 70 da passagem, não as 120 lançadas.
    const [so] = linhasParaContar([aberta]);
    expect([so.cabecas_na_area, so.peso_consumo_lote, so.consumo_esperado_pv_lote_kg]).toEqual([70, 70, 23.1]);
  });

  it("a linha cancelada (passagem refeita) não aparece nem soma", () => {
    const cancelada = { ...saiu({ id: "s0", passagem_chave: "l:l1|s:2027-06-03" }), situacao: "cancelado" };
    const contadas = linhasParaContar([cancelada, saiu(), lancamento()]);
    expect(contadas).toHaveLength(1);
    expect(somaCabecas(contadas)).toBe(120);
    expect(contadas.some((l) => l.id === "s0")).toBe(false);
  });

  it("ciclo antigo (sem nenhuma passagem_chave): as linhas exatamente como vieram, ao lado de um ciclo novo", () => {
    const antigas = [
      { id: "a1", suplementacao_evento_id: "ev-velho", lote_id: "x", cabecas_na_area: 120, dias_periodo: 10, consumo_total_lote_periodo_kg: 300 },
      { id: "a2", suplementacao_evento_id: "ev-velho", lote_id: "x", cabecas_na_area: 50, dias_periodo: 10, consumo_total_lote_periodo_kg: 100 },
    ];
    expect(linhasParaContar(antigas)).toBe(antigas);
    const misturadas = linhasParaContar([...antigas, saiu(), lancamento()]);
    expect(misturadas[0]).toBe(antigas[0]);
    expect(misturadas[1]).toBe(antigas[1]);
    expect(misturadas).toHaveLength(3);
    expect(linhasParaContar(null)).toEqual([]);
  });
});

describe("LP-2 — histórico de suplementação do lote", () => {
  it("ciclo com saída parcial: 1 lançamento, 120 cabeças, média pelos animal-dia das passagens", () => {
    const resumo = calcularResumoHistorico(linhasParaContar([saiu(), lancamento()]));
    expect([resumo.lancamentos, resumo.periodosValidos]).toEqual([1, 1]);
    expect(resumo.consumoTotalKg).toBeCloseTo(280.5, 9);
    // 280,5 kg ÷ (70 × 12 + 50 × 3) animal-dia — não ÷ (120 × 12 + 50 × 12).
    expect(resumo.consumoMedioKgCabDia).toBeCloseTo(280.5 / 990, 9);
    expect(resumo.consumoPorProduto[0]).toMatchObject({ produto: "Proteinado", lancamentos: 1, animalDias: 990 });
  });

  it("ciclo antigo: igual a antes (cabeças × dias)", () => {
    const antigas = [{ id: "a1", suplementacao_evento_id: "ev-velho", data_lancamento: "2027-05-01", produto: "Sal", cabecas_na_area: 100, dias_periodo: 10, consumo_total_lote_periodo_kg: 300, animal_dias_periodo: 700 }];
    const resumo = calcularResumoHistorico(linhasParaContar(antigas));
    expect(resumo.consumoMedioKgCabDia).toBeCloseTo(0.3, 9);
    expect(resumo.lancamentos).toBe(1);
  });
});

describe("LP-3 — fechamento no app: peso médio do período", () => {
  it("a linha do servidor (sem peso nem curva) não deixa o peso médio aproximado; ciclo antigo igual", () => {
    const curva = Object.fromEntries(MESES_CURVA.map((m) => [`gmd_${m}`, 0.5]));
    const evento = { id: EV, data_lancamento: "2027-06-01", quantidade_total_kg: 420, sobra_kg: 0, total_cabecas_afetadas: 120, peso_vivo_consumo_kg: 39600, consumo_esperado_pv_kg: 39.6 };
    const comPeso = { peso_medio_lote_kg: 330, gmd_mensal_kg: curva };
    const base = { evento, diasPeriodo: 12, sobraFinal: 90, sobraInicial: 0, alocacoes: [], sobraInformada: true };
    const soLancamento = calcularFechamentoDePeriodo({ ...base, lotesDoEvento: [lancamento(comPeso)] });
    const comServidor = calcularFechamentoDePeriodo({ ...base, lotesDoEvento: [lancamento(comPeso), saiu()] });
    expect(soLancamento.patchEvento.peso_medio_periodo_aproximado).toBe(false);
    expect(comServidor.patchEvento.peso_medio_periodo_aproximado).toBe(false);
    expect(comServidor.patchEvento.peso_medio_periodo_kg).toBe(soLancamento.patchEvento.peso_medio_periodo_kg);
    // Ciclo antigo (as duas linhas sem passagem): as duas contam, como antes.
    const semChave = (l) => Object.fromEntries(Object.entries(l).filter(([k]) => !k.startsWith("passagem_")));
    const antigo = calcularFechamentoDePeriodo({ ...base, lotesDoEvento: [semChave(lancamento(comPeso)), semChave(saiu())] });
    expect(antigo.patchEvento.peso_medio_periodo_aproximado).toBe(true);
  });
});
