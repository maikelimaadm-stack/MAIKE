/**
 * Base compartilhada — conta decimal EXATA, sem ponto flutuante e sem dependência (servidor, navegador e aparelho sem
 * internet dão o mesmo resultado, dígito a dígito).
 *
 * Cada número é uma fração de inteiros (`BigInt`): soma, multiplicação e divisão não perdem nada, e o arredondamento só
 * acontece ao escrever o resultado (meio para cima, afastando do zero, como `decimalFinanceiro.js` no servidor e
 * `dinheiroDecimal.js` no navegador). Entrada e saída são TEXTO canônico: ponto decimal, sem milhar ("1234.56").
 * Número com casas (float) não entra: ele já chega com erro.
 */
import { ErroPlataforma } from './erros.js';

/** @typedef {{ n: bigint, d: bigint }} Fracao  `d` é sempre positivo. */

const CANONICO = /^-?\d{1,40}(\.\d{1,20})?$/;
/** Casas de um resultado sem escala definida (dízima arredonda aqui). */
export const CASAS_LIVRES = 12;
/** Teto de tamanho dos inteiros internos: definição maliciosa não vira conta sem fim. */
const LIMITE_BITS = 4096n;
const TETO = 1n << LIMITE_BITS;
/** A partir daqui a fração é reduzida (reduzir sempre custaria caro em somas longas). */
const REDUZIR_DESDE = 1n << 256n;

const POTENCIAS = [1n];
/** @param {number} casas */
const dez = (casas) => {
  while (POTENCIAS.length <= casas) POTENCIAS.push(POTENCIAS[POTENCIAS.length - 1] * 10n);
  return POTENCIAS[casas];
};
const abs = (x) => (x < 0n ? -x : x);
const mdc = (a, b) => {
  let x = abs(a);
  let y = abs(b);
  while (y) [x, y] = [y, x % y];
  return x;
};

/** @param {bigint} n @param {bigint} d @returns {Fracao} */
const montar = (n, d) => {
  let a = d < 0n ? -n : n;
  let b = abs(d);
  if (b > REDUZIR_DESDE || abs(a) > REDUZIR_DESDE) {
    const g = mdc(a, b);
    if (g > 1n) { a /= g; b /= g; }
    if (abs(a) > TETO || b > TETO) throw new ErroPlataforma('NUMERO_GRANDE_DEMAIS', 'a conta passou do tamanho permitido');
  }
  return { n: a, d: b };
};

/** @type {Fracao} */
export const ZERO = Object.freeze({ n: 0n, d: 1n });
/** @type {Fracao} */
export const UM = Object.freeze({ n: 1n, d: 1n });
/** @type {Fracao} */
export const CEM = Object.freeze({ n: 100n, d: 1n });

/** O texto é um decimal canônico? @param {unknown} v */
export const ehDecimalCanonico = (v) => typeof v === 'string' && CANONICO.test(v);

/**
 * Lê um decimal: texto canônico, inteiro seguro ou o Decimal do servidor (qualquer objeto com `toFixed()`).
 * @param {unknown} v @returns {Fracao}
 */
export const lerDecimal = (v) => {
  let t = v;
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new ErroPlataforma('NUMERO_INVALIDO', 'número com casas precisa vir como texto');
    return { n: BigInt(v), d: 1n };
  }
  if (typeof v === 'bigint') return { n: v, d: 1n };
  if (v && typeof v === 'object' && typeof /** @type {any} */ (v).toFixed === 'function') t = /** @type {any} */ (v).toFixed();
  if (!ehDecimalCanonico(t)) throw new ErroPlataforma('NUMERO_INVALIDO', 'número fora do formato (use ponto decimal, sem milhar)');
  const texto = /** @type {string} */ (t);
  const i = texto.indexOf('.');
  if (i < 0) return { n: BigInt(texto), d: 1n };
  return { n: BigInt(texto.slice(0, i) + texto.slice(i + 1)), d: dez(texto.length - i - 1) };
};

/** @param {Fracao} a @param {Fracao} b */
export const somar = (a, b) => {
  if (a.d === b.d) return montar(a.n + b.n, a.d);
  if (a.d % b.d === 0n) return montar(a.n + b.n * (a.d / b.d), a.d);
  if (b.d % a.d === 0n) return montar(a.n * (b.d / a.d) + b.n, b.d);
  return montar(a.n * b.d + b.n * a.d, a.d * b.d);
};
/** @param {Fracao} a @returns {Fracao} */
export const negar = (a) => ({ n: -a.n, d: a.d });
/** @param {Fracao} a @returns {Fracao} */
export const absoluto = (a) => ({ n: abs(a.n), d: a.d });
/** @param {Fracao} a @param {Fracao} b */
export const subtrair = (a, b) => somar(a, negar(b));
/** @param {Fracao} a @param {Fracao} b */
export const multiplicar = (a, b) => montar(a.n * b.n, a.d * b.d);
/** Quem chama confere o divisor antes (`ehZero`). @param {Fracao} a @param {Fracao} b */
export const dividir = (a, b) => {
  if (b.n === 0n) throw new ErroPlataforma('DIVISAO_POR_ZERO', 'divisão por zero');
  return montar(a.n * b.d, a.d * b.n);
};
/** Forma única da fração (para igualdade e chave). @param {Fracao} a @returns {Fracao} */
export const reduzir = (a) => {
  const g = mdc(a.n, a.d);
  return g > 1n ? { n: a.n / g, d: a.d / g } : a;
};
/** @param {Fracao} a */
export const ehZero = (a) => a.n === 0n;
/** −1, 0 ou 1. @param {Fracao} a @param {Fracao} b */
export const comparar = (a, b) => {
  const x = a.n * b.d;
  const y = b.n * a.d;
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Inteiro mais próximo de n/d, meio para longe do zero. */
const inteiroMaisProximo = (n, d) => {
  const q = (abs(n) * 2n + d) / (d * 2n);
  return n < 0n ? -q : q;
};

/** Arredonda para `casas` (meio para cima, afastando do zero). @param {Fracao} a @param {number} casas @returns {Fracao} */
export const arredondar = (a, casas) => ({ n: inteiroMaisProximo(a.n * dez(casas), a.d), d: dez(casas) });

/**
 * Escreve o resultado. Com `casas`, escala fixa ("1.50"); sem, o valor exato sem zeros à direita, e dízima arredonda em
 * `CASAS_LIVRES`. Nunca escreve "-0".
 * @param {Fracao} a @param {number|null} [casas]
 */
export const escreverDecimal = (a, casas = null) => {
  const escala = casas ?? CASAS_LIVRES;
  const n = inteiroMaisProximo(a.n * dez(escala), a.d);
  const digitos = abs(n).toString().padStart(escala + 1, '0');
  const inteira = digitos.slice(0, digitos.length - escala);
  let fracao = escala ? digitos.slice(-escala) : '';
  if (casas === null) fracao = fracao.replace(/0+$/, '');
  return `${n < 0n ? '-' : ''}${inteira}${fracao ? `.${fracao}` : ''}`;
};
