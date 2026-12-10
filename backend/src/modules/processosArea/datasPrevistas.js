/**
 * ATIVIDADES-C/D — datas previstas e andamento do Processo na área (servidor).
 *
 * Cópia exata de `src/domain/atividades/datasPrevistasProcessoArea.js` (app); um smoke confere a paridade.
 * Planejamento (fatia C): data de início + dia previsto da etapa, em dias corridos, sem fuso.
 * Andamento (fatia D): o que foi feito e o hoje da fazenda reprogramam as etapas seguintes. Calculado, nunca gravado.
 */

const DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** @param {unknown} valor */
const diasValidos = (valor) => {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

/**
 * Data pura `AAAA-MM-DD` (só o dia, sem hora nem fuso) → dia contado em UTC, ou null se não for uma data de verdade.
 * @param {unknown} data
 */
const diaUtc = (data) => {
  const m = typeof data === "string" ? DATA_ISO.exec(data.slice(0, 10)) : null;
  if (!m) return null;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(ano, mes - 1, dia);
  const volta = new Date(ms);
  if (volta.getUTCFullYear() !== ano || volta.getUTCMonth() !== mes - 1 || volta.getUTCDate() !== dia) return null;
  return ms;
};

/** @param {number} ms */
const comoDataIso = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * Soma dias corridos a uma data pura. 2027-01-31 + 15 = 2027-02-15. Sem fuso: a conta é feita no dia, não na hora.
 * @param {unknown} data `AAAA-MM-DD`
 * @param {unknown} dias
 * @returns {string|null}
 */
export const somarDiasCorridos = (data, dias) => {
  const ms = diaUtc(data);
  const n = Number(dias);
  if (ms === null || !Number.isInteger(n)) return null;
  return comoDataIso(ms + n * 86400000);
};

/**
 * Data prevista de cada etapa = data de início + dia previsto (soma dos `dias_apos_anterior`; a etapa 1 é o dia 0).
 * @param {unknown} dataInicio `AAAA-MM-DD`
 * @param {ReadonlyArray<{dias_apos_anterior?: unknown}>} etapas na ordem
 * @returns {Array<string|null>}
 */
export const datasPrevistasDasEtapas = (dataInicio, etapas) => {
  /** @type {Array<string|null>} */
  const datas = [];
  let acumulado = 0;
  (Array.isArray(etapas) ? etapas : []).forEach((etapa, indice) => {
    if (indice > 0) acumulado += diasValidos(etapa?.dias_apos_anterior);
    datas.push(somarDiasCorridos(dataInicio, acumulado));
  });
  return datas;
};

/**
 * Fim previsto = data prevista da última etapa (null sem etapa ou sem data válida).
 * @param {unknown} dataInicio
 * @param {ReadonlyArray<{dias_apos_anterior?: unknown}>} etapas
 */
export const fimPrevisto = (dataInicio, etapas) => {
  const datas = datasPrevistasDasEtapas(dataInicio, etapas);
  return datas.length ? datas[datas.length - 1] : null;
};

/**
 * Dias corridos de `de` até `ate` (positivo quando `ate` vem depois). Null se alguma data não for válida.
 * @param {unknown} de @param {unknown} ate
 * @returns {number|null}
 */
export const diasEntre = (de, ate) => {
  const a = diaUtc(de);
  const b = diaUtc(ate);
  if (a === null || b === null) return null;
  return Math.round((b - a) / 86400000);
};

/** @param {string|null} a @param {string|null} b */
const maiorData = (a, b) => (a === null ? b : b === null ? a : a > b ? a : b);

const ETAPA_EM_ABERTO = Object.freeze(["PENDENTE", "EM_ANDAMENTO"]);

/**
 * ATIVIDADES-D — o andamento do processo: data prevista e atraso de cada etapa, a próxima etapa e o fim previsto.
 * Calculado, nunca gravado.
 *
 * Percorre as etapas na ordem com uma data de referência que começa na data de início:
 * - prevista = referência + dias_apos_anterior (a etapa 1 é sempre a data de início);
 * - FEITA → a referência passa a ser a data de conclusão dela;
 * - PULADA → a referência não muda (os dias dela não contam);
 * - PENDENTE ou EM_ANDAMENTO → a referência passa a ser a maior entre a prevista e hoje (a atrasada empurra as seguintes);
 * - atraso = hoje − prevista, só para a etapa não feita nem pulada cuja prevista já passou.
 * Próxima etapa = a primeira PENDENTE ou EM_ANDAMENTO. Fim previsto = a prevista da última etapa não pulada;
 * processo CONCLUIDO mostra a data real (a maior data de conclusão). Sem `hoje` (fazenda sem fuso), não empurra
 * nem marca atraso.
 *
 * @template {{ordem?: unknown, dias_apos_anterior?: unknown, situacao?: unknown, data_conclusao?: unknown}} E
 * @param {unknown} dataInicio `AAAA-MM-DD`
 * @param {ReadonlyArray<E>} etapas na ordem
 * @param {unknown} hoje `AAAA-MM-DD` no fuso da fazenda (ou null)
 * @param {unknown} [situacaoProcesso] ABERTO | CONCLUIDO | CANCELADO
 */
export const andamentoDoProcesso = (dataInicio, etapas, hoje, situacaoProcesso = "ABERTO") => {
  const lista = Array.isArray(etapas) ? etapas : [];
  const hojeValido = diaUtc(hoje) === null ? null : String(hoje).slice(0, 10);
  const inicio = diaUtc(dataInicio) === null ? null : String(dataInicio).slice(0, 10);
  /** @type {Array<{data_prevista: string|null, atraso_dias: number|null}>} */
  const porEtapa = [];
  let referencia = inicio;
  let proxima = -1;
  let fim = null;
  let fimReal = null;
  lista.forEach((etapa, indice) => {
    const situacao = String(etapa?.situacao ?? "PENDENTE");
    const prevista = indice === 0 ? inicio : referencia === null ? null : somarDiasCorridos(referencia, diasValidos(etapa?.dias_apos_anterior));
    const emAberto = ETAPA_EM_ABERTO.includes(situacao);
    let atraso = null;
    if (emAberto && hojeValido && prevista && prevista < hojeValido) atraso = diasEntre(prevista, hojeValido);
    porEtapa.push({ data_prevista: prevista, atraso_dias: atraso });
    if (situacao === "PULADA") return;
    fim = prevista;
    if (situacao === "FEITA") {
      const conclusao = diaUtc(etapa?.data_conclusao) === null ? null : String(etapa?.data_conclusao).slice(0, 10);
      referencia = conclusao ?? prevista;
      fimReal = maiorData(fimReal, conclusao);
    } else {
      if (proxima < 0) proxima = indice;
      referencia = hojeValido ? maiorData(prevista, hojeValido) : prevista;
    }
  });
  const atrasos = porEtapa.map((e) => e.atraso_dias ?? 0);
  const atrasoMaior = atrasos.length ? Math.max(...atrasos) : 0;
  return {
    etapas: porEtapa,
    proxima_indice: proxima < 0 ? null : proxima,
    fim_previsto: situacaoProcesso === "CONCLUIDO" ? fimReal : fim,
    atraso_dias: atrasoMaior > 0 ? atrasoMaior : 0,
  };
};
