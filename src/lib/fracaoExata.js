/**
 * D-PROD-679 — conta EXATA em frações de inteiros grandes (`BigInt`), sem ponto flutuante, para as contas de custo que
 * ainda corriam em `Number` (compra de gado, custo do cocho, custo dos processos). Arredonda uma vez, no fim, meio longe
 * do zero (o ROUND_HALF_UP do motor financeiro). O mesmo arquivo existe no app (`src/lib/fracaoExata.js`) e no
 * servidor (`backend/src/shared/fracaoExata.js`); o teste de paridade confere os dois.
 *
 * O número de entrada vale como foi escrito: `0.1` é 1/10, e `"310.00"` é 310.
 */

/** @typedef {{ n: bigint, d: bigint }} Fracao */

/** @param {bigint} n @param {bigint} [d] @returns {Fracao} */
export const fr = (n, d = 1n) => (d < 0n ? { n: -n, d: -d } : { n, d });

export const ZERO_F = fr(0n);

/** Texto ou número → fração exata; vazio, nulo ou inválido → null. @param {unknown} v @returns {Fracao|null} */
export const fracaoDe = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'object' && typeof (/** @type {any} */ (v)).n === 'bigint') return /** @type {Fracao} */ (v);
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  let s = typeof v === 'string' ? v.trim() : String(n);
  if (/e/i.test(s) || !/^[-+]?\d*\.?\d*$/.test(s)) s = n.toFixed(20);
  const m = /^([-+]?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[2] === '' && !m[3])) return null;
  const casas = m[3] ?? '';
  const inteiro = BigInt(`${m[2] || '0'}${casas}`);
  return fr(m[1] === '-' ? -inteiro : inteiro, 10n ** BigInt(casas.length));
};

/** @param {Fracao} a @param {Fracao} b */
export const somaF = (a, b) => fr(a.n * b.d + b.n * a.d, a.d * b.d);
/** @param {Fracao} a @param {Fracao} b */
export const menosF = (a, b) => fr(a.n * b.d - b.n * a.d, a.d * b.d);
/** @param {Fracao} a @param {Fracao} b */
export const vezesF = (a, b) => fr(a.n * b.n, a.d * b.d);
/** @param {Fracao} a @param {Fracao} b @returns {Fracao|null} */
export const divF = (a, b) => (b.n === 0n ? null : fr(a.n * b.d, a.d * b.n));
/** @param {Fracao} a @param {Fracao} b -1, 0 ou 1 */
export const compararF = (a, b) => {
  const x = a.n * b.d - b.n * a.d;
  return x < 0n ? -1 : x > 0n ? 1 : 0;
};
/** @param {Fracao} a @param {Fracao} b */
export const minF = (a, b) => (compararF(a, b) <= 0 ? a : b);
/** @param {Fracao} a @param {Fracao} b */
export const maxF = (a, b) => (compararF(a, b) >= 0 ? a : b);
/** @param {Fracao|null} a */
export const positivoF = (a) => a !== null && a.n > 0n;
/** @param {Fracao[]} lista */
export const somarF = (lista) => lista.reduce((s, x) => somaF(s, x), ZERO_F);

/**
 * Arredonda para `casas`, meio longe do zero, e devolve o texto decimal (`"1.03"`).
 * @param {Fracao} v @param {number} casas
 */
export const textoF = (v, casas) => {
  const escala = 10n ** BigInt(casas);
  const x = v.n * escala;
  let q = x / v.d;
  const resto = x % v.d;
  const absResto = resto < 0n ? -resto : resto;
  if (2n * absResto >= v.d) q += x < 0n ? -1n : 1n;
  const neg = q < 0n;
  const abs = (neg ? -q : q).toString().padStart(casas + 1, '0');
  const corpo = casas ? `${abs.slice(0, -casas)}.${abs.slice(-casas)}` : abs;
  return `${neg && q !== 0n ? '-' : ''}${corpo}`;
};
/** O mesmo, como número (o número que o texto decimal escreve). @param {Fracao|null} v @param {number} casas */
export const arredF = (v, casas) => (v === null ? null : Number(textoF(v, casas)));
/** Fração → número sem arredondar a casas (para o que é exibido como veio). @param {Fracao} v */
export const comoNumeroF = (v) => Number(v.n) / Number(v.d);
