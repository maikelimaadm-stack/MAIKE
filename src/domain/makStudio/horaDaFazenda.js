/**
 * MAK Studio (D-PROD-817) — dia e hora no relógio da FAZENDA aberta, o mesmo do calendário, do filtro e do relatório: quem lança
 * de outro estado lê e escreve a hora de lá. Quem abre um módulo põe o fuso; sem ele, ou se o aparelho não o conhece, vale o do
 * aparelho.
 */
import { dataHoraNaTela, minutosDoUtc } from '@/lib/regional/formato';

/** @type {string|undefined} */
let atual;
/** @param {string|null|undefined} fuso */
export const usarFusoDoStudio = (fuso) => {
  try { atual = fuso ? new Intl.DateTimeFormat(undefined, { timeZone: fuso }).resolvedOptions().timeZone : undefined; } catch { atual = undefined; }
};
/** Dia e hora curtos. @param {Date} d */
export const horaDaFazenda = (d) => dataHoraNaTela(d, { dateStyle: 'short', timeStyle: 'short', timeZone: atual });

/** Quanto o relógio da fazenda anda à frente do UTC num instante, em milissegundos. @param {number} ms */
const adiante = (ms) => minutosDoUtc(atual, new Date(ms)) * 60000;
/** O instante gravado, como o campo do navegador espera. @param {any} iso */
export const paraOCampoDeInstante = (iso) => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? '' : new Date(ms + adiante(ms)).toISOString().slice(0, 16);
};
/** O que a pessoa pôs no campo, como instante. @param {string} texto @returns {string|null} */
export const doCampoDeInstante = (texto) => {
  const ms = Date.parse(`${texto}Z`);
  if (Number.isNaN(ms)) return null;
  return new Date(ms - adiante(ms - adiante(ms))).toISOString();
};
