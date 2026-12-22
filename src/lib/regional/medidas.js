/**
 * D-PROD-711 — unidades de medida: o catálogo e as conversões, num lugar só.
 *
 * O dado GRAVADO é sempre métrico (kg, ha, L, m, °C) e não muda aqui. Converter é para mostrar, ou para levar ao
 * métrico o que alguém digitou na unidade dele. A conta é exata: fatores por definição internacional, em inteiros, e
 * um só arredondamento no fim (meio para cima, como o resto do sistema).
 *
 * O que NÃO existe de propósito:
 *  - litro ↔ quilo: depende da densidade do produto (o fator é do cadastro do produto);
 *  - peso de saca ou saco: também é do cadastro do produto;
 *  - unidade animal: 1 UA = 450 kg, em `src/domain/pastagem/unidadeAnimal.js`, e não muda por país.
 */
import { formatoAtual, numeroNaTela } from './formato.js';
import { PAISES } from './paises.js';
import { lerPreferenciasRegionais } from './preferencias.js';

/** @typedef {'area'|'peso'|'volume'|'distancia'|'velocidade'|'produtividade'|'temperatura'} Grandeza */
/** @typedef {{ grandeza: Grandeza, simbolo: string, num: bigint, den: bigint, soma?: bigint }} Unidade `num/den` leva à base; `soma` é da temperatura */

/** @param {Grandeza} grandeza @param {string} simbolo @param {string} fator decimal exato até a unidade base @param {string} [divisor] */
const unidade = (grandeza, simbolo, fator, divisor = '1') => {
  const [n, casasN] = inteiro(fator);
  const [d, casasD] = inteiro(divisor);
  return Object.freeze(/** @type {Unidade} */ ({ grandeza, simbolo, num: n * 10n ** BigInt(casasD), den: d * 10n ** BigInt(casasN) }));
};

/** "0.45359237" → [45359237n, 8]. @param {string} decimal @returns {[bigint, number]} */
function inteiro(decimal) {
  const [i, f = ''] = decimal.split('.');
  return [BigInt(`${i}${f}`), f.length];
}

/** Base de cada grandeza: ha, kg, L, m, km/h, kg/ha, °C. */
export const UNIDADES = Object.freeze(
  /** @type {Record<string, Unidade>} */ ({
    ha: unidade('area', 'ha', '1'),
    ac: unidade('area', 'ac', '0.40468564224'),
    m2: unidade('area', 'm²', '0.0001'),
    km2: unidade('area', 'km²', '100'),
    kg: unidade('peso', 'kg', '1'),
    g: unidade('peso', 'g', '0.001'),
    t: unidade('peso', 't', '1000'),
    lb: unidade('peso', 'lb', '0.45359237'),
    L: unidade('volume', 'L', '1'),
    mL: unidade('volume', 'mL', '0.001'),
    m3: unidade('volume', 'm³', '1000'),
    gal_us: unidade('volume', 'gal', '3.785411784'),
    gal_imp: unidade('volume', 'gal (imp)', '4.54609'),
    m: unidade('distancia', 'm', '1'),
    km: unidade('distancia', 'km', '1000'),
    ft: unidade('distancia', 'ft', '0.3048'),
    mi: unidade('distancia', 'mi', '1609.344'),
    km_h: unidade('velocidade', 'km/h', '1'),
    mph: unidade('velocidade', 'mph', '1.609344'),
    kg_ha: unidade('produtividade', 'kg/ha', '1'),
    t_ha: unidade('produtividade', 't/ha', '1000'),
    lb_ac: unidade('produtividade', 'lb/ac', '0.45359237', '0.40468564224'),
    C: Object.freeze({ grandeza: /** @type {const} */ ('temperatura'), simbolo: '°C', num: 1n, den: 1n, soma: 0n }),
    // °C = (°F − 32) × 5/9: `soma` entra antes do fator.
    F: Object.freeze({ grandeza: /** @type {const} */ ('temperatura'), simbolo: '°F', num: 5n, den: 9n, soma: -32n }),
  }),
);

/**
 * A arroba não é uma medida só: muda de lugar e de base, por isso nunca é uma unidade "@" solta. No Brasil o rebanho
 * vivo usa 30 kg de peso vivo (as telas e o servidor) e o frigorífico, 15 kg de carcaça.
 */
export const ARROBAS = Object.freeze({
  BR_PESO_VIVO: Object.freeze({ pais: 'BR', base: 'peso_vivo', kg: 30 }),
  BR_CARCACA: Object.freeze({ pais: 'BR', base: 'carcaca', kg: 15 }),
});

/** Número de máquina → decimal sem expoente. @param {string|number} v */
const decimalDe = (v) => {
  const t = typeof v === 'number' && Number.isFinite(v) ? (Math.abs(v) < 1e-6 || Math.abs(v) >= 1e21 ? v.toFixed(12) : String(v)) : String(v).trim();
  if (!/^-?\d+(\.\d+)?$/.test(t)) throw new RangeError('medida_invalida');
  return t;
};

/**
 * Converte entre unidades da mesma grandeza. Devolve texto decimal, para não perder precisão no caminho.
 * @param {string|number} valor @param {string} de @param {string} para @param {number} [casas]
 */
export const converterMedida = (valor, de, para, casas = 4) => {
  const a = UNIDADES[de];
  const b = UNIDADES[para];
  if (!a || !b) throw new RangeError('unidade_desconhecida');
  if (a.grandeza !== b.grandeza) throw new RangeError('unidades_incompativeis');
  const t = decimalDe(valor);
  const negativo = t.startsWith('-');
  const [digitos, escala] = inteiro(negativo ? t.slice(1) : t);
  const umaEscala = 10n ** BigInt(escala);
  // valor em `a` → base → `b`, como fração inteira; `soma` só existe na temperatura
  let num = ((negativo ? -digitos : digitos) + (a.soma ?? 0n) * umaEscala) * a.num * b.den;
  const den = umaEscala * a.den * b.num;
  num = (num - (b.soma ?? 0n) * den) * 10n ** BigInt(casas);
  const menos = num < 0n;
  const mod = menos ? -num : num;
  const arredondado = (mod * 2n + den) / (den * 2n);
  const s = arredondado.toString().padStart(casas + 1, '0');
  const texto = casas ? `${s.slice(0, -casas)}.${s.slice(-casas)}` : s;
  return menos && arredondado > 0n ? `-${texto}` : texto;
};

/** Métrico ou imperial: a escolha da pessoa; "automático" segue o país da empresa. @returns {'metrico'|'imperial'} */
export const sistemaDeMedidas = () => {
  const { medidas } = lerPreferenciasRegionais();
  if (medidas === 'metrico' || medidas === 'imperial') return medidas;
  return PAISES[formatoAtual().pais]?.medidas ?? 'metrico';
};

const NO_IMPERIAL = Object.freeze(
  /** @type {Record<string, string>} */ ({ ha: 'ac', kg: 'lb', t: 'lb', L: 'gal_us', m: 'ft', km: 'mi', km_h: 'mph', kg_ha: 'lb_ac', t_ha: 'lb_ac', C: 'F' }),
);

/** A unidade em que se mostra um valor gravado em `unidadeGravada`. @param {string} unidadeGravada */
export const unidadeNaTela = (unidadeGravada) => (sistemaDeMedidas() === 'imperial' ? (NO_IMPERIAL[unidadeGravada] ?? unidadeGravada) : unidadeGravada);

/**
 * Valor gravado em métrico → texto na unidade e no formato de quem lê ("12,50 ha" ou "30.89 ac").
 * @param {number|string} valor @param {string} unidadeGravada @param {Intl.NumberFormatOptions} [opcoes]
 */
export const medidaNaTela = (valor, unidadeGravada, opcoes = { minimumFractionDigits: 2, maximumFractionDigits: 2 }) => {
  const para = unidadeNaTela(unidadeGravada);
  const n = para === unidadeGravada ? Number(valor) : Number(converterMedida(valor, unidadeGravada, para, opcoes.maximumFractionDigits ?? 4));
  return `${numeroNaTela(n, opcoes)} ${UNIDADES[para].simbolo}`;
};

/**
 * Distância medida no mapa: metros inteiros até 1 km e quilômetros daí em diante (pés e milhas no imperial).
 * @param {number} metros @param {{ soMenor?: boolean }} [opcoes] `soMenor`: nunca passa para km ou milha (o lado de um desenho)
 */
export const distanciaNaTela = (metros, { soMenor = false } = {}) => {
  const m = metros > 0 ? metros : 0;
  const imperial = sistemaDeMedidas() === 'imperial';
  const naMaior = imperial ? m >= 1609.344 : m >= 1000;
  return naMaior && !soMenor ? medidaNaTela(m / 1000, 'km', { maximumFractionDigits: 2 }) : medidaNaTela(imperial ? m : Math.round(m), 'm', { maximumFractionDigits: 0 });
};
