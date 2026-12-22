/** Peças que os destinos do importador dividem. */
import { AppError } from '../../../shared/errors/AppError.js';
import { chaveDoTexto } from '../../../../../compartilhado/plataforma/importador/index.js';

/** @typedef {{ clienteId: string, empresaId: string }} Onde */
/** Quantos cadastros da fazenda se leem para achar repetição; acima disto a rota ainda recusa o que é igual. */
export const TETO_DE_CADASTROS = 50_000;

/**
 * Roda a conferência do próprio cadastro e troca a recusa por motivo da linha. O que a pessoa lê é a regra de lá.
 * @template T @param {() => T} fn @returns {{ valor: T|null, erros: Array<{ campo: string|null, mensagem: string }> }}
 */
export const comARegraDoCadastro = (fn) => {
  try {
    return { valor: fn(), erros: [] };
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
    return { valor: null, erros: [{ campo: /** @type {any} */ (e.details)?.field ?? null, mensagem: e.message.replace(/; nada foi gravado$/, '') }] };
  }
};

/**
 * Junta os cadastros que já existem pela chave. @param {readonly any[]} linhas @param {(l: any) => import('../../../../../compartilhado/plataforma/importador/conferir.js').ChaveDaLinha[]} chaves @param {(l: any) => string} rotulo
 * @returns {Map<string, Array<{ id: string, rotulo: string, distingue?: import('../../../../../compartilhado/plataforma/importador/conferir.js').Sinais }>>}
 */
export const porChave = (linhas, chaves, rotulo) => {
  const m = new Map();
  for (const l of linhas) for (const k of chaves(l)) { const g = m.get(k.chave); const x = { id: l.id, rotulo: rotulo(l), distingue: k.distingue }; if (g) g.push(x); else m.set(k.chave, [x]); }
  return m;
};

/** O nome para achar parecidos. @param {unknown} nome @param {import('../../../../../compartilhado/plataforma/importador/conferir.js').Sinais} [distingue] @returns {import('../../../../../compartilhado/plataforma/importador/conferir.js').ChaveDaLinha[]} */
export const nomeParecido = (nome, distingue = null) => (chaveDoTexto(nome) ? [{ chave: `nome~${chaveDoTexto(nome)}`, nome: 'nome parecido com o', forca: 'parecida', distingue }] : []);
/** @param {string} o_que @param {string} nome @param {unknown} valor @returns {import('../../../../../compartilhado/plataforma/importador/conferir.js').ChaveDaLinha[]} */
export const mesmo = (o_que, nome, valor) => (valor ? [{ chave: `${o_que}=${valor}`, nome, forca: 'igual' }] : []);
/**
 * Dos ids pedidos, os que já são registro nesta fazenda: o recibo da linha é o id do registro que ela cria.
 * @param {any} tabela @param {Onde} onde @param {string[]} ids @returns {Promise<string[]>}
 */
export const osQueExistem = async (tabela, { clienteId, empresaId }, ids) => (await tabela.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: ids } }, select: { id: true } })).map((/** @type {any} */ x) => x.id);
