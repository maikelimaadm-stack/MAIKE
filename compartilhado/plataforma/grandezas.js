/**
 * Base compartilhada — grandezas: que tipo de medida um número é, para nunca somar quilo com hectare.
 *
 * Uma grandeza é um mapa de expoentes: `{ massa: 1 }` é kg; `{ dinheiro: 1, area: -1 }` é moeda por hectare;
 * `{}` é um número puro. `null` é "livre": uma constante sem unidade, que aceita a do outro lado da conta.
 *
 * Sem dizer a unidade, o valor está na canônica (kg, ha, L, km, h, dia, cabeça, moeda da empresa). Um campo guardado em
 * outra unidade diz qual é (`{ grandeza: 'tempo', unidade: 'min' }`, ou `{ 'tempo:min': 1 }` num mapa): para o motor,
 * hora e minuto são medidas diferentes, que só se somam ou se comparam depois de uma conversão ESCRITA na fórmula
 * (`{ op: 'converter', args: [x], para: 'h' }`). Mostrar na unidade que a pessoa escolheu é da camada de apresentação.
 */
import { ErroPlataforma } from './erros.js';

/** Grandezas básicas e o sinal da unidade canônica. */
export const GRANDEZAS = Object.freeze({
  massa: 'kg', area: 'ha', volume: 'L', distancia: 'km', tempo: 'h', dias: 'dia', cabecas: 'cab', dinheiro: 'moeda',
});

/**
 * Unidades aceitas além da canônica → quanto vale uma delas na canônica, em fração exata [numerador, denominador].
 * @type {Readonly<Record<string, Record<string, [bigint, bigint]>>>}
 */
export const UNIDADES = Object.freeze({
  massa: { g: [1n, 1000n], t: [1000n, 1n] },
  area: { m2: [1n, 10_000n] },
  volume: { mL: [1n, 1000n], m3: [1000n, 1n] },
  distancia: { m: [1n, 1000n], cm: [1n, 100_000n] },
  tempo: { min: [1n, 60n], s: [1n, 3600n] },
});

/** Como as pessoas escrevem → como o motor guarda. */
const SINONIMOS = Object.freeze({ 'm²': 'm2', 'm³': 'm3', 'min.': 'min', l: 'L', ml: 'mL' });
/** Unidade fora da tabela (barril, saca, alqueire) é aceita com o próprio nome: não soma com nenhuma outra e não converte. */
const NOME_DE_UNIDADE = /^[\p{L}][\p{L}\p{N} ]{0,15}$/u;

/** @typedef {Record<string, number>} Grandeza */

const base = (chave) => chave.split(':')[0];
/** Chave de uma grandeza numa unidade: a canônica não leva sufixo. */
const chaveDe = (grandeza, pedida) => {
  const unidade = Object.hasOwn(SINONIMOS, String(pedida)) ? SINONIMOS[/** @type {keyof typeof SINONIMOS} */ (String(pedida))] : pedida;
  if (!Object.hasOwn(GRANDEZAS, grandeza)) throw new ErroPlataforma('GRANDEZA_DESCONHECIDA', `grandeza desconhecida: ${grandeza}`);
  if (unidade === undefined || unidade === null || unidade === GRANDEZAS[/** @type {keyof typeof GRANDEZAS} */ (grandeza)]) return grandeza;
  if (typeof unidade !== 'string' || (!Object.hasOwn(UNIDADES[grandeza] ?? {}, unidade) && !NOME_DE_UNIDADE.test(unidade))) {
    throw new ErroPlataforma('UNIDADE_DESCONHECIDA', `unidade inválida para ${grandeza}: ${unidade}`);
  }
  return `${grandeza}:${unidade}`;
};

/**
 * Lê a grandeza declarada: ausente = número puro; texto = uma grandeza básica (na `unidade` dada); objeto = expoentes.
 * @param {unknown} g @param {string} [unidade] @returns {Grandeza}
 */
export const lerGrandeza = (g, unidade) => {
  if (g === undefined || g === null || g === '') {
    if (unidade) throw new ErroPlataforma('UNIDADE_DESCONHECIDA', 'unidade sem grandeza');
    return {};
  }
  if (typeof g === 'string') return { [chaveDe(g, unidade)]: 1 };
  if (unidade) throw new ErroPlataforma('UNIDADE_DESCONHECIDA', 'num mapa de grandezas, a unidade vai na chave ("tempo:min")');
  if (typeof g !== 'object' || Array.isArray(g)) throw new ErroPlataforma('GRANDEZA_DESCONHECIDA', 'grandeza inválida');
  /** @type {Grandeza} */
  const r = {};
  for (const [k, e] of Object.entries(g)) {
    const [nome, u, ...resto] = k.split(':');
    const chave = resto.length ? '' : Object.hasOwn(GRANDEZAS, nome) && chaveDe(nome, u);
    if (!chave || Object.hasOwn(r, chave) || !Number.isInteger(e) || Math.abs(/** @type {number} */ (e)) > 6) {
      throw new ErroPlataforma('GRANDEZA_DESCONHECIDA', `grandeza desconhecida: ${k}`);
    }
    if (e !== 0) r[chave] = /** @type {number} */ (e);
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

/**
 * Converte uma medida para outra unidade da mesma grandeza: a grandeza nova e o fator exato. Só medida simples (hora,
 * quilo…), não composta (real por hora). `null` = não dá.
 * @param {Grandeza|null} g @param {unknown} para
 * @returns {{ grandeza: Grandeza, fator: { n: bigint, d: bigint } }|null}
 */
export const converterGrandeza = (g, para) => {
  const chaves = Object.keys(g ?? {});
  if (chaves.length !== 1 || /** @type {Grandeza} */ (g)[chaves[0]] !== 1 || typeof para !== 'string') return null;
  const [nome, de] = chaves[0].split(':');
  if (!Object.hasOwn(GRANDEZAS, nome)) return null;
  /** @returns {[bigint, bigint]|undefined} */
  const valor = (/** @type {string|undefined} */ u) => (u === undefined || u === GRANDEZAS[/** @type {keyof typeof GRANDEZAS} */ (nome)] ? [1n, 1n] : Object.hasOwn(UNIDADES[nome] ?? {}, u) ? UNIDADES[nome][u] : undefined);
  const alvo = Object.hasOwn(SINONIMOS, para) ? SINONIMOS[/** @type {keyof typeof SINONIMOS} */ (para)] : para;
  const [a, b] = [valor(de), valor(alvo)];
  if (!a || !b) return null;
  return { grandeza: { [chaveDe(nome, alvo)]: 1 }, fator: { n: a[0] * b[1], d: a[1] * b[0] } };
};

/** Texto da unidade, em ordem fixa: `moeda/ha`, `kg/cab·dia`, `min`. Número puro = ''. @param {Grandeza|null} g */
export const unidadeCanonica = (g) => {
  const ordem = Object.keys(GRANDEZAS);
  const parte = (positivo) => Object.keys(g ?? {}).sort((a, b) => ordem.indexOf(base(a)) - ordem.indexOf(base(b)))
    .filter((k) => (positivo ? (g?.[k] ?? 0) > 0 : (g?.[k] ?? 0) < 0))
    .map((k) => `${k.split(':')[1] ?? GRANDEZAS[/** @type {keyof typeof GRANDEZAS} */ (k)]}${Math.abs(/** @type {Grandeza} */ (g)[k]) > 1 ? `^${Math.abs(/** @type {Grandeza} */ (g)[k])}` : ''}`)
    .join('·');
  const cima = parte(true);
  const baixo = parte(false);
  return baixo ? `${cima || '1'}/${baixo}` : cima;
};

/** Unidades gravadas em código, como a da mão de obra. A tela traduz a diária. */
const POR_EXTENSO = Object.freeze(/** @type {Record<string, string>} */ ({ HORA: 'h', DIARIA: 'diária(s)' }));
/** A unidade como se escreve para ler: `m3` → `m³`. Só para mostrar; a conta usa a outra. @param {string} u */
export const unidadeEscrita = (u) => (Object.hasOwn(POR_EXTENSO, u) ? POR_EXTENSO[u] : u).replace(/\bm([23])\b/g, (_, n) => (n === '2' ? 'm²' : 'm³'));
