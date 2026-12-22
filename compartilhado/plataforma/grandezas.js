/**
 * Base compartilhada — grandezas: que tipo de medida um número é, para nunca somar quilo com hectare.
 *
 * O valor sempre está na unidade canônica do MAIKE (kg, ha, L, km, h, dia, cabeça, moeda da empresa); converter para a
 * unidade que a pessoa escolheu é da camada de apresentação (internacionalização), nunca daqui.
 *
 * Uma grandeza é um mapa de expoentes: `{ massa: 1 }` é kg; `{ dinheiro: 1, area: -1 }` é moeda por hectare;
 * `{}` é um número puro. `null` é "livre": uma constante sem unidade, que aceita a do outro lado da conta.
 */
import { ErroPlataforma } from './erros.js';

/** Grandezas básicas e o sinal da unidade canônica. */
export const GRANDEZAS = Object.freeze({
  massa: 'kg', area: 'ha', volume: 'L', distancia: 'km', tempo: 'h', dias: 'dia', cabecas: 'cab', dinheiro: 'moeda',
});

/** @typedef {Record<string, number>} Grandeza */

/**
 * Lê a grandeza declarada: ausente = número puro; texto = uma grandeza básica; objeto = expoentes.
 * @param {unknown} g @returns {Grandeza}
 */
export const lerGrandeza = (g) => {
  if (g === undefined || g === null || g === '') return {};
  if (typeof g === 'string') {
    if (!Object.hasOwn(GRANDEZAS, g)) throw new ErroPlataforma('GRANDEZA_DESCONHECIDA', `grandeza desconhecida: ${g}`);
    return { [g]: 1 };
  }
  if (typeof g !== 'object' || Array.isArray(g)) throw new ErroPlataforma('GRANDEZA_DESCONHECIDA', 'grandeza inválida');
  /** @type {Grandeza} */
  const r = {};
  for (const [k, e] of Object.entries(g)) {
    if (!Object.hasOwn(GRANDEZAS, k) || !Number.isInteger(e) || Math.abs(/** @type {number} */ (e)) > 6) {
      throw new ErroPlataforma('GRANDEZA_DESCONHECIDA', `grandeza desconhecida: ${k}`);
    }
    if (e !== 0) r[k] = /** @type {number} */ (e);
  }
  return r;
};

/** @param {Grandeza|null} a @param {Grandeza|null} b */
export const mesmaGrandeza = (a, b) => {
  if (a === null || b === null) return true;
  const chaves = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...chaves].every((k) => (a[k] ?? 0) === (b[k] ?? 0));
};

/** Multiplica (sinal 1) ou divide (sinal −1). Livre × livre continua livre. @param {Grandeza|null} a @param {Grandeza|null} b @param {1|-1} sinal */
export const combinarGrandezas = (a, b, sinal) => {
  if (a === null && b === null) return null;
  /** @type {Grandeza} */
  const r = { ...(a ?? {}) };
  for (const [k, e] of Object.entries(b ?? {})) {
    const novo = (r[k] ?? 0) + sinal * e;
    if (novo === 0) delete r[k];
    else r[k] = novo;
  }
  return r;
};

/** Texto da unidade canônica, em ordem fixa: `moeda/ha`, `kg/cab·dia`. Número puro = ''. @param {Grandeza|null} g */
export const unidadeCanonica = (g) => {
  const parte = (positivo) => Object.keys(GRANDEZAS)
    .filter((k) => (positivo ? (g?.[k] ?? 0) > 0 : (g?.[k] ?? 0) < 0))
    .map((k) => `${GRANDEZAS[/** @type {keyof typeof GRANDEZAS} */ (k)]}${Math.abs(/** @type {Grandeza} */ (g)[k]) > 1 ? `^${Math.abs(/** @type {Grandeza} */ (g)[k])}` : ''}`)
    .join('·');
  const cima = parte(true);
  const baixo = parte(false);
  return baixo ? `${cima || '1'}/${baixo}` : cima;
};
