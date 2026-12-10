/**
 * ATIVIDADES-B — dia previsto de cada etapa do Modelo de processo.
 *
 * Cópia exata de `backend/src/modules/modelosProcesso/diasPrevistos.js` (servidor); um smoke confere a paridade.
 * O dia previsto é a soma dos `dias_apos_anterior` até a etapa; a etapa 1 é sempre o dia 0.
 * É calculado, nunca gravado.
 */

/** @param {unknown} valor */
const diasValidos = (valor) => {
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

/**
 * @param {ReadonlyArray<{dias_apos_anterior?: unknown}>} etapas na ordem
 * @returns {number[]}
 */
export const diasPrevistosDasEtapas = (etapas) => {
  /** @type {number[]} */
  const dias = [];
  let acumulado = 0;
  (Array.isArray(etapas) ? etapas : []).forEach((etapa, indice) => {
    if (indice > 0) acumulado += diasValidos(etapa?.dias_apos_anterior);
    dias.push(acumulado);
  });
  return dias;
};

/**
 * Dia previsto da última etapa (0 sem etapa).
 * @param {ReadonlyArray<{dias_apos_anterior?: unknown}>} etapas
 */
export const duracaoPrevista = (etapas) => {
  const dias = diasPrevistosDasEtapas(etapas);
  return dias.length ? dias[dias.length - 1] : 0;
};
