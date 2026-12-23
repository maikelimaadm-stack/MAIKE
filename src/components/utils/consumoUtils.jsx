/**
 * CÁLCULO DE CONSUMO DE SUPLEMENTAÇÃO — PURO
 *
 * Centraliza a aritmética de fechamento de período e garante consistência entre
 * os pontos que calculam consumo: novo lançamento, fechamento antes de mover o
 * lote e reversão de exclusão.
 *
 * Desde a P1.4 este arquivo **não faz I/O**. Ele importava `base44` e escrevia
 * em `SuplementacaoEvento` e `SuplementacaoLote` — persistência dentro de um
 * módulo de utilitários de cálculo. O que persiste agora é
 * `src/services/suplementacaoService.js`; o que decide continua aqui.
 *
 * Sem React, sem provider, sem `window`.
 */

import { diasDeRelogio } from "@/lib/diaCivil";
import { safeDivide } from "./pecuariaUtils";
import { buildTimeWeightedLoteAllocations } from "../suplementacao/timeWeightedAllocation";
import { calcularFechamentoConsumo, pesoMedioDoPeriodo, PATCH_REABERTURA_CONSUMO } from "@/domain/suplementacao/fechamentoConsumo";
import { diasDeConsumo } from "@/domain/suplementacao/contasDoCocho";
import { animalDiasDeConsumo, ratearCicloPelasPassagens, linhaTemPassagem } from "@/domain/suplementacao/saldoDoCocho";
import { linhaDoServidor } from "@/domain/suplementacao/passagensDoCocho";
import { somarDias } from "@/lib/diaCivil";

export const parseDateLocal = (value) => {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [ano, mes, dia] = value.split("-").map(Number);
    return new Date(ano, mes - 1, dia);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Calcula os dias entre duas datas (mínimo 1 dia).
 */
export function calcularDiasPeriodo(dataInicio, dataFim) {
  if (!dataInicio || !dataFim) return 0;
  const parseDateLocal = (value) => {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [ano, mes, dia] = value.split("-").map(Number);
      return new Date(ano, mes - 1, dia);
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };
  const inicio = parseDateLocal(dataInicio);
  const fim = parseDateLocal(dataFim);
  if (!inicio || !fim) return 0;
  return Math.max(1, Math.ceil(diasDeRelogio(inicio, fim)));
}

/**
 * Calcula o consumo de um período de suplementação.
 * 
 * Fórmula: consumo_total = fornecido - sobra_final + sobra_inicial
 * 
 * @param {object} p
 * @param {number} p.fornecido quantidade total fornecida no período (kg)
 * @param {number} p.sobraFinal sobra encontrada ao final do período (kg)
 * @param {number} [p.sobraInicial] sobra existente no início do período (kg)
 * @param {number} p.diasPeriodo número de dias do período
 * @param {number} [p.totalCabecas] soma das cabeças afetadas
 * @returns {{consumoTotal: number, consumoDiarioGrupo: number, consumoPorCabecaDia: number}}
 */
export function calcularConsumo({ fornecido, sobraFinal, sobraInicial, diasPeriodo, totalCabecas }) {
  const fornecidoNum = Number(fornecido || 0);
  const sobraFinalNum = Number(sobraFinal || 0);
  const sobraInicialNum = Number(sobraInicial || 0);
  const dias = Math.max(1, Number(diasPeriodo || 1));
  const cabecas = Number(totalCabecas || 0);

  const consumoTotal = Math.max(0, fornecidoNum - sobraFinalNum + sobraInicialNum);
  const consumoDiarioGrupo = safeDivide(consumoTotal, dias);
  const consumoPorCabecaDia = safeDivide(consumoDiarioGrupo, cabecas);

  return { consumoTotal, consumoDiarioGrupo, consumoPorCabecaDia };
}

/**
 * Calcula o consumo de um lote específico dentro de um período.
 * 
 * @param {number} consumoUnitarioDia - Consumo unitário por dia (do cálculo geral)
 * @param {number} fatorConsumo - Fator de consumo da categoria do lote
 * @param {number} cabecas - Número de cabeças do lote
 * @param {number} diasPeriodo - Número de dias do período
 * @returns {{ consumoPorCabecaDia, consumoTotalLotePeriodo }}
 */
export function calcularConsumoLote({ consumoDiarioGrupo, totalCabecas, cabecas, diasPeriodo }) {
  const consumoDiaGrupo = Number(consumoDiarioGrupo || 0);
  const totalCab = Number(totalCabecas || 0);
  const cab = Number(cabecas || 0);
  const dias = Math.max(1, Number(diasPeriodo || 1));

  const percentualLote = safeDivide(cab, totalCab);
  const consumoDiarioLote = consumoDiaGrupo * percentualLote;
  const consumoPorCabecaDia = safeDivide(consumoDiarioLote, cab);
  const consumoTotalLotePeriodo = consumoDiarioLote * dias;

  return { percentualLote, consumoDiarioLote, consumoPorCabecaDia, consumoTotalLotePeriodo };
}

/**
 * Alocação ponderada por tempo a partir de dados **já carregados**.
 *
 * A versão anterior fazia três `list()` aqui dentro. O service passou a carregar
 * e a chamar esta função; a ponderação em si não mudou.
 *
 * @param {object} p
 * @param {object} p.evento
 * @param {number} p.diasPeriodo
 * @param {number} p.consumoTotal
 * @param {Array<object>} p.todosLotesSupl
 * @param {Array<object>} p.lotesAtivos
 * @param {Array<object>} p.movimentacoes
 */
export function calcularConsumoLotesPonderadoPorTempo({
  evento,
  diasPeriodo,
  consumoTotal,
  todosLotesSupl,
  lotesAtivos,
  movimentacoes,
}) {
  const lotesDoEvento = todosLotesSupl.filter((l) => l.suplementacao_evento_id === evento.id);
  const lotesRelacionados = lotesAtivos.filter((lote) => lotesDoEvento.some((item) => item.lote_id === lote.id));
  const movimentosRelacionados = movimentacoes.filter((mov) => mov.empresa_id === evento.empresa_id && lotesDoEvento.some((item) => item.lote_id === mov.lote_id));

  const dataInicio = evento.data_lancamento;
  const inicio = parseDateLocal(evento.data_lancamento);
  // Sem data de início não há como ponderar por tempo. O legado estourava
  // `null.getTime()` no meio do fechamento; devolver lista vazia faz o
  // chamador cair no rateio simples por cabeças, que é o fallback já previsto.
  if (!inicio) return [];
  // Etapa 3C (D-PROD-413): a entrada de animais (`/lotes`) não traz mais as cabeças (o saldo é dos grupos). Sem as
  // cabeças de TODOS os lotes citados, a ponderação começaria o rebanho em zero e gravaria consumo zero; devolver lista
  // vazia faz o fechamento cair no rateio pelas cabeças gravadas na linha (`cabecas_na_area`).
  const temCabecas = (lote) => lote?.quantidade_cabecas !== undefined && lote?.quantidade_cabecas !== null && Number.isFinite(Number(lote.quantidade_cabecas));
  if (!lotesRelacionados.length || !lotesRelacionados.every(temCabecas)) return [];
  const dataFim = new Date(inicio.getTime() + Math.max(1, Number(diasPeriodo || 1)) * 86400000);

  return buildTimeWeightedLoteAllocations({
    lotes: lotesRelacionados,
    movimentacoes: movimentosRelacionados,
    areaIds: Array.isArray(evento.area_ids) ? evento.area_ids : (evento.area_id ? [evento.area_id] : []),
    dataInicio,
    dataFim,
    consumoTotalPeriodo: consumoTotal,
  });
}

/**
 * Métricas de fechamento de um período — puro.
 *
 * Recebe o evento, os lotes de suplementação do período e as alocações já
 * calculadas, e devolve **o que gravar**: o patch do evento e um patch por
 * lote. Quem grava é o service.
 *
 * O `??` de cada campo preserva o fallback do legado: quando não há alocação
 * ponderada para o lote, vale o rateio simples por cabeças.
 *
 * D-PROD-438 (fatia 2): as contas por dia usam os DIAS DE CONSUMO — os dias do
 * calendário menos os dias em que o cocho ficou vazio (`vazioDias`, do
 * lançamento novo) e os dias sem grupo no pasto (`diasSemGrupo`; 0 por ora).
 * Consumo/dia, g/cab/dia, %PV, custo/cab/dia, farol e o total de cada linha
 * saem sobre eles; o total do período não muda (Σ das linhas = consumo).
 * `dias_periodo` continua o calendário (o nível do cocho e o histórico leem) e
 * o patch do evento grava `dias_consumo`. Sem vazio, tudo igual a antes.
 *
 * D-PROD-440 (fatia 4): as linhas do evento que são PASSAGENS (`passagem_de`,
 * gravadas pelo servidor na movimentação do gado) são rateadas por
 * `ratearCicloPelasPassagens`: quem saiu fica com o consumo estimado dele e as
 * demais dividem o resto pelo esperado/dia × dias; os dias sem nenhum grupo no
 * pasto saem dos dias de consumo e a relação usa o esperado de todas as
 * passagens (`esperadoPeriodoPorPassagensKg`, a mesma conta do farol). O
 * servidor refaz este rateio no fechamento e sobrescreve o que foi mandado.
 * Linhas sem passagem (ciclo antigo) seguem o rateio de antes.
 *
 * @returns {{consumoTotal: number, consumoDiarioGrupo: number, consumoPorCabecaDia: number, diasConsumo: number,
 *            fechamentoConsumo: ReturnType<typeof calcularFechamentoConsumo>,
 *            patchEvento: object, patchesDeLote: Array<{id: string, patch: object}>}}
 */
export function calcularFechamentoDePeriodo({
  evento,
  diasPeriodo,
  sobraFinal,
  sobraInicial,
  lotesDoEvento,
  alocacoes,
  // D-PROD-206: o fechamento do consumo (farol, %PV, custo). Sem eles, o resultado sai sem custo, com a faixa
  // padrão e sem saber se a sobra foi medida.
  sobraInformada = null,
  faixaPercentual = null,
  custoUnitarioKg = null,
  compartilhado = false,
  // D-PROD-212: custo da sobra herdada ({ camadas, custoAnteriorKg }); null = tudo ao custo do lançamento.
  sobraHerdada = null,
  // D-PROD-438: dias que o cocho ficou vazio (`vazio_dias` do lançamento novo) e dias sem grupo no pasto.
  vazioDias = 0,
  diasSemGrupo = 0,
}) {
  const sobraInicialKg = Number(sobraInicial ?? evento.sobra_kg ?? 0) || 0;
  // D-PROD-440: o rateio pelas passagens (as linhas com `passagem_de`); sem elas, null (o rateio de antes).
  const passagens = (lotesDoEvento || []).filter(linhaTemPassagem);
  const inicioCiclo = String(evento?.data_lancamento ?? "").slice(0, 10);
  const fimCiclo = inicioCiclo ? somarDias(inicioCiclo, Math.max(1, Math.round(Number(diasPeriodo) || 1))) : "";
  const rateio = passagens.length && fimCiclo
    ? ratearCicloPelasPassagens({
      baseKg: (Number(evento.quantidade_total_kg) || 0) + sobraInicialKg,
      sobraMedidaKg: Number(sobraFinal || 0),
      passagens,
      inicio: inicioCiclo,
      fim: fimCiclo,
      vazioDias,
    })
    : null;
  const diasConsumo = rateio ? rateio.diasConsumo : diasDeConsumo({ diasPeriodo, vazioDias, diasSemGrupo });
  // O gado que entrou ou saiu no meio conta só os dias em que esteve no pasto (g/cab/dia, %PV e custo por cabeça/dia).
  const animalDias = rateio ? animalDiasDeConsumo({ rateio, evento }) : null;
  const rateioDaLinha = new Map((rateio?.linhas || []).map((l) => [l.passagemId, l]));
  const { consumoTotal, consumoDiarioGrupo, consumoPorCabecaDia } = calcularConsumo({
    fornecido: evento.quantidade_total_kg,
    sobraFinal,
    sobraInicial: sobraInicial ?? evento.sobra_kg,
    diasPeriodo: diasConsumo,
    totalCabecas: evento.total_cabecas_afetadas,
  });
  // A alocação ponderada conta cabeças × dias do CALENDÁRIO (o rebanho no pasto); o total dela já soma o consumo do
  // período. Só o por cabeça por dia passa para os dias de consumo (sem vazio, a razão é 1 e nada muda).
  const razaoDosDias = Number(diasPeriodo) > 0 ? Number(diasPeriodo) / diasConsumo : 1;

  const alocacaoMap = new Map((alocacoes || []).map((item) => [item.loteId, item]));

  // Etapa 5 (D-PROD-412): a linha cita o grupo do pasto (`posicao_id`); a linha antiga, o lote (`lote_id`).
  const chaveDaLinha = (loteSupl) => loteSupl?.posicao_id || loteSupl?.lote_id;
  const patchesDeLote = (lotesDoEvento || []).map((loteSupl) => {
    const daPassagem = rateioDaLinha.get(String(loteSupl.id));
    if (daPassagem) {
      return { id: loteSupl.id, patch: patchDoRateioDaLinha(daPassagem, { diasPeriodo, consumoUnitarioDia: animalDias ? consumoTotal / animalDias : consumoPorCabecaDia }) };
    }
    const alocacao = alocacaoMap.get(String(loteSupl.id)) ?? alocacaoMap.get(chaveDaLinha(loteSupl));
    const percentualLote = alocacao?.percentualParticipacao ?? safeDivide(loteSupl.cabecas_na_area, evento.total_cabecas_afetadas);
    const consumoDiarioLote = consumoDiarioGrupo * percentualLote;
    const consumoCabecaLote = alocacao?.consumoPorCabecaDiaKg != null
      ? alocacao.consumoPorCabecaDiaKg * razaoDosDias
      : safeDivide(consumoDiarioLote, loteSupl.cabecas_na_area);
    const consumoTotalLotePeriodo = alocacao?.consumoTotalLotePeriodoKg ?? consumoDiarioLote * diasConsumo;

    return {
      id: loteSupl.id,
      patch: {
        dias_periodo: diasPeriodo,
        consumo_unitario_dia: consumoPorCabecaDia,
        consumo_por_cabeca_dia_kg: consumoCabecaLote,
        consumo_total_lote_periodo_kg: consumoTotalLotePeriodo,
        percentual_consumo_lote: percentualLote,
        animal_dias_periodo: alocacao?.animalDias ?? null,
        dias_ativos_periodo: alocacao?.diasAtivos ?? null,
      },
    };
  });

  // D-PROD-206: consumo real × esperado (farol pela faixa da formulação), %PV e custo do período.
  // D-PROD-212: o esperado usa o peso médio do período (base PV) e a sobra antiga sai primeiro no custo.
  const fechamentoConsumo = calcularFechamentoConsumo({
    evento,
    consumoTotalKg: consumoTotal,
    diasPeriodo: diasConsumo,
    sobraInformada,
    faixaPercentual,
    custoUnitarioKg,
    compartilhado,
    // Etapa 5 (D-PROD-412): a linha lançada sem peso usa o peso do grupo no rebanho no início do período.
    // D-PROD-440: o peso do período corrige o peso vivo do LANÇAMENTO; as passagens que o servidor criou (sem peso
    // nem curva) ficam fora, como antes delas.
    pesoMedio: pesoMedioDoPeriodo({
      evento,
      lotesDoEvento: (lotesDoEvento || []).filter((l) => !linhaDoServidor(l)).map((l) => {
        const pesoDoRebanho = Number(alocacaoMap.get(chaveDaLinha(l))?.pesoMedioKg || 0);
        return !(Number(l?.peso_medio_lote_kg) > 0) && pesoDoRebanho > 0 ? { ...l, peso_medio_lote_kg: pesoDoRebanho } : l;
      }),
      diasPeriodo,
    }),
    sobraInicialKg,
    sobraHerdada,
    esperadoPeriodoPorPassagensKg: rateio?.esperadoPeriodoKg ?? null,
    animalDias,
  });

  return {
    consumoTotal,
    consumoDiarioGrupo,
    consumoPorCabecaDia,
    diasConsumo,
    fechamentoConsumo,
    patchEvento: {
      sobra_kg: Number(sobraFinal || 0),
      dias_periodo: diasPeriodo,
      dias_consumo: diasConsumo,
      consumo_diario_grupo_kg: consumoDiarioGrupo,
      ...fechamentoConsumo,
    },
    patchesDeLote,
  };
}

/**
 * D-PROD-440 — o patch do fechamento de uma linha que é PASSAGEM, a partir da linha do rateio
 * (`ratearCicloPelasPassagens`). O servidor grava o mesmo no fechamento.
 * @param {{ consumoKg: number, percentual: number, porCabecaDiaKg: number|null, dias: number, cabecas: number }} linha
 * @param {{ diasPeriodo: number, consumoUnitarioDia: number }} p
 */
export function patchDoRateioDaLinha(linha, { diasPeriodo, consumoUnitarioDia }) {
  return {
    dias_periodo: diasPeriodo,
    consumo_unitario_dia: consumoUnitarioDia,
    consumo_por_cabeca_dia_kg: linha.porCabecaDiaKg ?? 0,
    consumo_total_lote_periodo_kg: linha.consumoKg,
    percentual_consumo_lote: linha.percentual,
    animal_dias_periodo: linha.cabecas * linha.dias,
    dias_ativos_periodo: linha.dias,
  };
}

/** Patch que reabre um período: métricas de consumo zeradas no evento (D-PROD-206: e o fechamento do consumo). */
export const PATCH_REABERTURA_EVENTO = Object.freeze({
  dias_periodo: null,
  // D-PROD-438
  dias_consumo: null,
  consumo_diario_grupo_kg: null,
  ...PATCH_REABERTURA_CONSUMO,
});

/** Patch que reabre um período em cada lote do evento. */
export const PATCH_REABERTURA_LOTE = Object.freeze({
  dias_periodo: null,
  consumo_unitario_dia: null,
  consumo_por_cabeca_dia_kg: null,
  consumo_total_lote_periodo_kg: null,
});