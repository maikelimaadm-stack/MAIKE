/**
 * Base compartilhada — agregações exatas (as mesmas nos indicadores e nos relatórios).
 *
 * Valor vazio nunca vira zero: ele fica de fora da conta e é CONTADO em `vazios`, para quem mostra o número poder dizer
 * "3 linhas sem custo". Nenhuma linha → soma 0 e contagem 0; todas vazias → sem valor.
 */
import { ErroPlataforma } from './erros.js';
import { ZERO, arredondar, comparar, dividir, ehZero, lerDecimal, multiplicar, reduzir, somar } from './decimal.js';
import { ehNumerico } from './campos.js';

export const AGREGACOES = Object.freeze(['soma', 'media', 'media_ponderada', 'contagem', 'contagem_distinta', 'minimo', 'maximo']);
/** Agregações que só valem para número. */
export const AGREGACOES_NUMERICAS = Object.freeze(['soma', 'media', 'media_ponderada']);
/** @param {string} tipo */
export const agregacoesDoTipo = (tipo) => AGREGACOES.filter((a) => !AGREGACOES_NUMERICAS.includes(a) || ehNumerico(tipo))
  .filter((a) => !['minimo', 'maximo'].includes(a) || ehNumerico(tipo) || tipo === 'data' || tipo === 'instante');

/** Chave de igualdade de um valor já lido (1.0 e 1 são o mesmo). */
const chaveDe = (v) => {
  if (v && typeof v === 'object' && 'd' in v) {
    const { n, d } = reduzir(v);
    return `n:${n}/${d}`;
  }
  return `${typeof v}:${typeof v === 'string' ? v.toLocaleLowerCase('pt-BR') : v}`;
};

/** Somar dízimas (custo ÷ quantidade de cada linha) faz o denominador crescer sem fim: passou daqui, fica com 30 casas. */
const DENOMINADOR_LONGO = 10n ** 40n;
const enxuto = (/** @type {import('./decimal.js').Fracao} */ x) => (x.d > DENOMINADOR_LONGO ? arredondar(x, 30) : x);

/**
 * Acumulador de uma agregação. `juntar(valor, peso?)` recebe valores JÁ LIDOS (ver `lerValor`); `resultado()` devolve
 * `{ valor, motivo, linhas, vazios }`, com `valor` já lido (fração, texto de data…) ou null.
 * @param {string} tipoAgregacao @param {string} [tipoValor]
 */
export const criarAcumulador = (tipoAgregacao, tipoValor = 'decimal') => {
  if (!AGREGACOES.includes(tipoAgregacao)) throw new ErroPlataforma('AGREGACAO_DESCONHECIDA', `agregação desconhecida: ${tipoAgregacao}`);
  const numerico = ehNumerico(tipoValor);
  let linhas = 0;
  let vazios = 0;
  let total = ZERO;
  let pesos = ZERO;
  /** @type {any} */
  let extremo = null;
  const distintos = new Set();
  const menor = (a, b) => (numerico ? comparar(a, b) < 0 : a < b);
  return {
    /** @param {any} valor @param {any} [peso] */
    juntar(valor, peso) {
      linhas += 1;
      if (valor === null || valor === undefined || (tipoAgregacao === 'media_ponderada' && (peso === null || peso === undefined))) { vazios += 1; return; }
      switch (tipoAgregacao) {
        case 'soma':
        case 'media': total = enxuto(somar(total, enxuto(valor))); break;
        case 'media_ponderada': total = enxuto(somar(total, enxuto(multiplicar(valor, peso)))); pesos = enxuto(somar(pesos, enxuto(peso))); break;
        case 'contagem_distinta': distintos.add(chaveDe(valor)); break;
        case 'minimo': if (extremo === null || menor(valor, extremo)) extremo = valor; break;
        case 'maximo': if (extremo === null || menor(extremo, valor)) extremo = valor; break;
        default:
      }
    },
    resultado() {
      const usados = linhas - vazios;
      const base = { linhas, vazios };
      const vazio = (motivo) => ({ valor: null, motivo, ...base });
      switch (tipoAgregacao) {
        case 'contagem': return { valor: lerDecimal(usados), motivo: null, ...base };
        case 'contagem_distinta': return { valor: lerDecimal(distintos.size), motivo: null, ...base };
        case 'soma': return linhas && !usados ? vazio('VALOR_AUSENTE') : { valor: total, motivo: null, ...base };
        case 'media': return usados ? { valor: dividir(total, lerDecimal(usados)), motivo: null, ...base } : vazio('VALOR_AUSENTE');
        case 'media_ponderada':
          if (!usados) return vazio('VALOR_AUSENTE');
          return ehZero(pesos) ? vazio('DIVISAO_POR_ZERO') : { valor: dividir(total, pesos), motivo: null, ...base };
        default: return extremo === null ? vazio('VALOR_AUSENTE') : { valor: extremo, motivo: null, ...base };
      }
    },
  };
};
