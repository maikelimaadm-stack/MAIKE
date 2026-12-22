import { hojeNoFuso } from "@/lib/diaCivil";
import { dataNaTela, dataPorExtenso, diaEMesNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/**
 * Animal-dia da linha: cabeças × dias do período; a linha de um ciclo com passagens (D-PROD-440, `passagem_chave`)
 * usa o `animal_dias_periodo` do rateio (quem saiu antes do fechamento não ficou o período todo).
 */
const RE_DIA = /^(\d{4})-(\d{2})-(\d{2})/;

export function animalDiasDaLinha(item) {
  const doRateio = Number(item?.animal_dias_periodo);
  if (item?.passagem_chave && Number.isFinite(doRateio) && doRateio > 0) return doRateio;
  return (item?.cabecas_na_area || 0) * (item?.dias_periodo || 0);
}

export function getHistoricoValido(registros = []) {
  return registros.filter((item) => (item.cabecas_na_area || 0) > 0 && (item.dias_periodo || 0) > 0);
}

export function calcularMediaPonderadaConsumo(registros = []) {
  const validos = getHistoricoValido(registros);
  const totalAnimalDias = validos.reduce((sum, item) => sum + animalDiasDaLinha(item), 0);
  const totalConsumo = validos.reduce((sum, item) => sum + (item.consumo_total_lote_periodo_kg || 0), 0);
  return totalAnimalDias > 0 ? totalConsumo / totalAnimalDias : 0;
}

export function calcularConsumoTotal(registros = []) {
  return registros.reduce((sum, item) => sum + (item.consumo_total_lote_periodo_kg || 0), 0);
}

export function calcularResumoHistorico(registros = []) {
  const ordenados = [...registros].sort((a, b) => new Date(b.data_lancamento) - new Date(a.data_lancamento));
  const validos = getHistoricoValido(ordenados);
  const consumoMedioKgCabDia = calcularMediaPonderadaConsumo(validos);
  const consumoTotalKg = calcularConsumoTotal(validos);
  const consumoMedioGramasCabDia = consumoMedioKgCabDia * 1000;
  const ultimoLancamento = ordenados[0] || null;

  const consumoPorProduto = Object.values(validos.reduce((acc, item) => {
    const produto = item.produto || t("livestock.semProduto", "Sem produto");
    if (!acc[produto]) {
      acc[produto] = {
        produto,
        totalKg: 0,
        animalDias: 0,
        mediaKgCabDia: 0,
        lancamentos: 0,
      };
    }
    acc[produto].totalKg += item.consumo_total_lote_periodo_kg || 0;
    acc[produto].animalDias += animalDiasDaLinha(item);
    acc[produto].lancamentos += 1;
    return acc;
  }, {})).map((item) => ({
    ...item,
    mediaKgCabDia: item.animalDias > 0 ? item.totalKg / item.animalDias : 0,
  })).sort((a, b) => b.totalKg - a.totalKg);

  return {
    lancamentos: ordenados.length,
    periodosValidos: validos.length,
    consumoMedioKgCabDia,
    consumoMedioGramasCabDia,
    consumoTotalKg,
    ultimoLancamento,
    consumoPorProduto,
  };
}

/**
 * D-PROD-538: o dia do lançamento lido pelos NÚMEROS do texto (AAAA-MM-DD), sem fuso. `new Date("2026-12-01")` é a
 * meia-noite em UTC: no Brasil vira 30/11 e o dia 1 caía no mês anterior. Texto sem dia → "".
 * @param {unknown} valor
 */
export function diaDoLancamento(valor) {
  const m = RE_DIA.exec(String(valor ?? ""));
  return m ? `${m[1]}-${m[2]}-${m[3]}` : "";
}

/** "dd/mm" do dia do lançamento, sem fuso. @param {unknown} valor */
export function rotuloDiaMes(valor) {
  const dia = diaDoLancamento(valor);
  if (!dia) return dataNaTela(new Date(String(valor)), { day: "2-digit", month: "2-digit" });
  const [, mes, d] = dia.split("-");
  return diaEMesNaTela(d, mes);
}

/** Mês curto do lançamento ("dez. de 26"), sem fuso. @param {unknown} valor */
export function rotuloMesAno(valor) {
  const dia = diaDoLancamento(valor);
  if (!dia) return dataPorExtenso(new Date(String(valor)), { month: "short", year: "2-digit" });
  const [ano, mes] = dia.split("-").map(Number);
  return dataPorExtenso(new Date(Date.UTC(ano, mes - 1, 1)), { month: "short", year: "2-digit", timeZone: "UTC" });
}

/**
 * D-PROD-538: o consumo esperado de cada ponto do gráfico vem do lançamento do MESMO dia (ano, mês e dia), e não do
 * primeiro que tinha o mesmo "dd/mm" (de outro ano, ou de outro dia pelo fuso).
 * @param {Array<{ dia: string }>} serie
 * @param {any[]} registros
 */
export function juntarConsumoEsperado(serie = [], registros = []) {
  return serie.map((item) => {
    const registro = registros.find((h) => item.dia && diaDoLancamento(h.data_lancamento) === item.dia);
    const esperado = registro?.consumo_esperado_pv_lote_kg && registro?.cabecas_na_area > 0
      ? registro.consumo_esperado_pv_lote_kg / registro.cabecas_na_area
      : 0;
    return { ...item, esperado: esperado > 0 ? esperado : undefined };
  });
}

export function montarSerieConsumoDiario(registros = []) {
  return [...registros]
    .filter((item) => item.data_lancamento)
    .sort((a, b) => new Date(a.data_lancamento) - new Date(b.data_lancamento))
    .map((item) => ({
      data: rotuloDiaMes(item.data_lancamento),
      dia: diaDoLancamento(item.data_lancamento),
      consumo: Number(item.consumo_por_cabeca_dia_kg || 0),
      total: Number(item.consumo_total_lote_periodo_kg || 0),
      produto: item.produto || "-",
    }));
}

export function montarSerieMensal(registros = []) {
  const agrupado = registros.reduce((acc, item) => {
    if (!item.data_lancamento) return acc;
    const mes = rotuloMesAno(item.data_lancamento);
    if (!acc[mes]) {
      acc[mes] = { mes, totalKg: 0 };
    }
    acc[mes].totalKg += item.consumo_total_lote_periodo_kg || 0;
    return acc;
  }, {});

  return Object.values(agrupado).reverse();
}

/**
 * Os lançamentos dos últimos `meses`, contados em dias civis: o dia do lançamento (pelos números do texto) contra
 * hoje no relógio do aparelho menos os meses. Antes, `new Date("AAAA-MM-DD")` (meia-noite UTC, 21h do dia anterior
 * no Brasil) era comparado com o instante de agora: o lançamento do dia da borda entrava ou saía conforme a hora.
 * @param {any[]} registros @param {number|string} [meses] @param {string} [hoje] AAAA-MM-DD
 */
export function filtrarHistoricoPorMeses(registros = [], meses = 3, hoje = hojeNoFuso(null)) {
  const [ano, mes, dia] = hoje.split("-").map(Number);
  // Date.UTC com o mês negativo ou o dia além do fim do mês faz a mesma volta que o `setMonth` de antes.
  const limite = new Date(Date.UTC(ano, mes - 1 - Number(meses || 3), dia)).toISOString().slice(0, 10);
  return registros.filter((item) => {
    const d = diaDoLancamento(item.data_lancamento);
    return Boolean(d) && d >= limite;
  });
}