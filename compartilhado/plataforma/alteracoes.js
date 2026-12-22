/** O que as listas fechadas de alterações (automação, relatório) têm em comum: copiar, recusar e aplicar tudo ou nada. */
import { ErroPlataforma } from './erros.js';

export const ehObjeto = (/** @type {any} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
export const copia = (/** @type {any} */ v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
/** @param {string} mensagem @returns {never} */
export const recusar = (mensagem) => { throw new ErroPlataforma('ALTERACAO_INVALIDA', mensagem); };
/** Opcionais: só entram quando vieram. @param {any} a @param {string[]} chaves */
export const queVieram = (a, chaves) => Object.fromEntries(chaves.filter((k) => a[k] !== undefined && a[k] !== null).map((k) => [k, copia(a[k])]));
const LIMITE = 200;

/** O que toda definição aceita (o ciclo das definições tem a dele; esta é para quem usa a definição sozinha). @param {any} d @param {any} a */
const definirDados = (d, a) => {
  if (!ehObjeto(a.dados)) recusar('faltam os dados');
  for (const [k, v] of Object.entries(a.dados)) {
    if (!['nome', 'descricao', 'icone', 'categoria'].includes(k)) recusar(`"${k}" não muda por aqui`);
    if (v === null && k !== 'nome') delete d[k]; else d[k] = copia(v);
  }
};

/**
 * Aplica uma lista de alterações: tudo ou nada, numa cópia.
 * @param {Readonly<Record<string, (d: any, a: any) => void>>} proprias  as operações do tipo
 * @returns {(definicao: any, alteracoes: any[]) => { ok: true, definicao: any } | { ok: false, problemas: Array<{ indice: number, codigo: string, caminho: string, mensagem: string }> }}
 */
export const criarAplicar = (proprias) => (definicao, alteracoes) => {
  const nao = (/** @type {number} */ indice, /** @type {string} */ codigo, /** @type {string} */ mensagem) => ({ ok: /** @type {const} */ (false), problemas: [{ indice, codigo, caminho: `alteracoes[${indice}]`, mensagem }] });
  if (!Array.isArray(alteracoes) || !alteracoes.length || alteracoes.length > LIMITE) return nao(0, 'formato', `envie de 1 a ${LIMITE} alterações`);
  const nova = copia(definicao);
  /** @type {Record<string, (d: any, a: any) => void>} */
  const operacoes = { definir_dados: definirDados, ...proprias };
  for (const [i, original] of alteracoes.entries()) {
    if (!ehObjeto(original) || !Object.hasOwn(operacoes, String(original.op))) return nao(i, 'operacao_desconhecida', `use uma de: ${Object.keys(operacoes).join(', ')}`);
    try { operacoes[original.op](nova, copia(original)); } catch (e) {
      if (!(e instanceof ErroPlataforma)) throw e;
      return nao(i, e.codigo.toLowerCase(), e.message);
    }
  }
  return { ok: true, definicao: nova };
};
