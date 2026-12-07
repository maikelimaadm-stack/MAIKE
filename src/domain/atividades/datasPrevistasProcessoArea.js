/**
 * ATIVIDADES-C — datas previstas do Processo na área (app).
 *
 * Cópia exata de `backend/src/modules/processosArea/datasPrevistas.js` (servidor); um smoke confere a paridade.
 * Data prevista = data de início + dia previsto da etapa, em dias corridos, sem fuso. Calculada, nunca gravada.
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
 * Próxima etapa = a primeira, na ordem, que não está entre as feitas. Nesta fatia nenhuma etapa é marcada feita,
 * então é sempre a etapa 1; `ordensFeitas` já fica pronto para quando houver. Null quando não sobra etapa.
 * @template {{ordem?: unknown, dias_apos_anterior?: unknown}} E
 * @param {unknown} dataInicio
 * @param {ReadonlyArray<E>} etapas na ordem
 * @param {Iterable<unknown>} [ordensFeitas]
 * @returns {(E & {data_prevista: string|null})|null}
 */
export const proximaEtapa = (dataInicio, etapas, ordensFeitas = []) => {
  const lista = Array.isArray(etapas) ? etapas : [];
  const feitas = new Set(Array.from(ordensFeitas ?? [], (o) => Number(o)));
  const datas = datasPrevistasDasEtapas(dataInicio, lista);
  for (let i = 0; i < lista.length; i += 1) {
    if (!feitas.has(Number(lista[i]?.ordem))) return { ...lista[i], data_prevista: datas[i] };
  }
  return null;
};
