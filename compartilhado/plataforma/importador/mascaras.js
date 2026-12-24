/**
 * Importador — o que o formato da célula diz: é data, tem zeros à esquerda ou outra moeda. O número guardado na planilha é só
 * o valor; "01310-100" e "US$ 10,00" estão no formato.
 */
import { MOEDAS_CONHECIDAS } from './valores.js';

/** O que a planilha aceita num formato; o que passa disto não foi ela que escreveu. */
const FORMATO_MAXIMO = 255;
/** `duracao`: horas corridas ("[h]:mm"), que podem passar de 24. @typedef {{ data: boolean, zeros: number, simbolo: string|null, porcento?: boolean, duracao?: boolean }} Mascara */
/** Os formatos de fábrica da planilha que não trazem o código: 9 é "0%", 10 é "0.00%" e 46 é "[h]:mm:ss". */
const PORCENTO_DE_FABRICA = [9, 10];
const DURACAO_DE_FABRICA = 46;

/** O formato é de data ou hora? Texto entre aspas, cor e moeda entre colchetes não contam. @param {number} id @param {string|undefined} codigo */
export const formatoEhData = (id, codigo) => {
  if (codigo === undefined) return (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58);
  const limpo = codigo.replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '').split(';')[0];
  return !/general/i.test(limpo) && /[ymdhs]/i.test(limpo) && !/[0#?]/.test(limpo.replace(/\.0+/g, ''));
};

/** Quantos algarismos o formato sempre mostra ("00000-000" → 8); 0 se não é um formato só de zeros. @param {string} codigo */
const zerosDoFormato = (codigo) => {
  const limpo = codigo.replace(/"[^"]*"|\\.|_.|\*.|\[[^\]]*\]/g, '').split(';')[0].replace(/[-/() ]/g, '');
  return /^0{2,40}$/.test(limpo) ? limpo.length : 0;
};

/** O símbolo de moeda escrito no formato: `[$US$-409]`, `"R$"`, `$`. @param {string} codigo @returns {string|null} */
const simboloDoFormato = (codigo) => {
  const [parte] = codigo.split(';');
  const local = /\[\$([^\]-]+)/.exec(parte);
  const t = (local ? local[1] : parte.replace(/\[[^\]]*\]|_.|\*./g, '').replace(/["\\]/g, '').replace(/[0#?.,()\s-]/g, '')).trim().toLowerCase();
  // Entre colchetes é sempre moeda, mesmo a que não se conhece. Solto, pode ser "kg".
  return t && (local || MOEDAS_CONHECIDAS.has(t)) ? t : null;
};

/** @param {number} id @param {string|undefined} codigo @returns {Mascara} */
export const lerMascara = (id, codigo) => {
  const c = codigo?.slice(0, FORMATO_MAXIMO);
  if (formatoEhData(id, c)) return { data: true, zeros: 0, simbolo: null, ...((c === undefined ? id === DURACAO_DE_FABRICA : /\[h+\]/i.test(c)) ? { duracao: true } : {}) };
  const porcento = c === undefined ? PORCENTO_DE_FABRICA.includes(id) : c.replace(/"[^"]*"|\\.|_.|\*./g, '').includes('%');
  return { data: false, zeros: c ? zerosDoFormato(c) : 0, simbolo: c ? simboloDoFormato(c) : null, ...(porcento ? { porcento } : {}) };
};

/** O número com o que o formato mostra. @param {string} n @param {Mascara|undefined} m @returns {import('./celulas.js').Celula} */
export const comMascara = (n, m) => ({
  n, ...(m && n.length < m.zeros && /^\d+$/.test(n) ? { t: n.padStart(m.zeros, '0') } : {}), ...(m?.simbolo ? { s: m.simbolo } : {}), ...(m?.porcento ? { p: true } : {}),
});
