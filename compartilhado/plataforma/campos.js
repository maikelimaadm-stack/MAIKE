/**
 * Base compartilhada — os campos que uma definição (condição, fórmula, relatório) pode citar.
 *
 * Quem usa o motor entrega o mapa de campos: `{ [id]: { tipo, casas?, grandeza?, unidade?, opcoes?, unidade_de? } }`. O id é estável (é ele que
 * fica gravado na definição); rótulo e tradução são de fora. Campo que não está no mapa não existe para a definição.
 */
import { ErroPlataforma } from './erros.js';
import { lerDecimal } from './decimal.js';
import { lerGrandeza } from './grandezas.js';
import { ehDia } from './periodos.js';

/** Tipos de valor. `tabela` é uma lista de linhas (subtabela), com os próprios campos em `campos`. */
export const TIPOS = Object.freeze(['texto', 'opcao', 'inteiro', 'decimal', 'booleano', 'data', 'instante', 'tabela']);
const NUMERICOS = new Set(['inteiro', 'decimal']);
/** @param {string} tipo */
export const ehNumerico = (tipo) => NUMERICOS.has(tipo);

/**
 * @typedef {{ tipo: string, casas?: number, grandeza?: string|Record<string, number>, unidade?: string, opcoes?: readonly string[], unidade_de?: string, campos?: Record<string, Campo> }} Campo
 * @typedef {Record<string, Campo>} Campos
 */

/** Campo declarado, sem herdar nada do protótipo. @param {Campos|undefined} campos @param {unknown} id @returns {Campo|null} */
export const acharCampo = (campos, id) => (typeof id === 'string' && campos && Object.hasOwn(campos, id) ? campos[id] : null);

/** @param {Campo} campo */
export const grandezaDoCampo = (campo) => lerGrandeza(campo.grandeza, campo.unidade);
/**
 * A grandeza de um campo dentro de uma conta. Quem mede cada linha numa unidade própria (`unidade_de`) leva junto uma
 * marca dela ("?unidade"): só se junta ou se compara com quem usa a MESMA coluna de unidade. Dinheiro não leva a marca:
 * a moeda de cada valor é conferida na hora da conta.
 * @param {Campo} campo @returns {import('./grandezas.js').Grandeza}
 */
export const grandezaNaConta = (campo) => {
  const g = grandezaDoCampo(campo);
  return campo.unidade_de && !g.dinheiro ? { ...g, [`?${campo.unidade_de}`]: 1 } : g;
};

/** Vazio: sem valor ou só espaços. @param {unknown} v */
export const ehVazio = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

const RE_INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Lê um valor conforme o tipo, na forma que o motor compara: decimal vira fração, instante vira milissegundos, o resto
 * fica como é. Vazio → null. Valor fora do tipo lança `VALOR_INVALIDO` (nunca vira zero nem texto).
 * @param {string} tipo @param {unknown} v
 */
export const lerValor = (tipo, v) => {
  if (ehVazio(v)) return null;
  const recusar = () => { throw new ErroPlataforma('VALOR_INVALIDO', `valor fora do tipo ${tipo}`); };
  switch (tipo) {
    case 'decimal': return lerDecimal(v);
    case 'inteiro': {
      const f = lerDecimal(v);
      return f.n % f.d === 0n ? { n: f.n / f.d, d: 1n } : recusar();
    }
    case 'texto':
    case 'opcao': return typeof v === 'string' ? v : recusar();
    case 'booleano': return typeof v === 'boolean' ? v : recusar();
    case 'data': return ehDia(v) ? v : recusar();
    case 'instante': {
      const t = v instanceof Date ? v.getTime() : typeof v === 'string' && RE_INSTANTE.test(v) ? Date.parse(v) : NaN;
      return Number.isNaN(t) ? recusar() : t;
    }
    default: return recusar();
  }
};

/** O nome é uma chave própria e segura de um objeto de valores. @param {any} valores @param {string} id */
export const lerDe = (valores, id) => (valores && typeof valores === 'object' && Object.hasOwn(valores, id) ? valores[id] : undefined);
