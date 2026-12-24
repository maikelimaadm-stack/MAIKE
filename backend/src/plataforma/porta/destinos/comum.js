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

/** O cadastro mudou depois da conferência que a pessoa aprovou. */
export const MUDOU_DEPOIS = Symbol('mudou depois');
/**
 * Alguém mexeu num destes campos depois da conferência? Pela trilha, e não pela data do registro: um abastecimento ou uma entrada
 * de estoque também mudam a data do produto, e não são correção de ninguém.
 * @param {any} db @param {string} clienteId @param {string} tabela @param {string} id @param {string[]} campos @param {Date} desde
 */
const corrigido = async (db, clienteId, tabela, id, campos, desde) => {
  const edicoes = await db.auditLog.findMany({ where: { cliente_id: clienteId, entidade: `${tabela[0].toUpperCase()}${tabela.slice(1)}`, entidade_id: id, acao: 'update', createdAt: { gt: desde } }, select: { dados_anteriores: true, dados_novos: true } });
  return edicoes.some((/** @type {any} */ { dados_anteriores: antes, dados_novos: depois }) => {
    const mudou = Array.isArray(depois?.campos_alterados) ? depois.campos_alterados : null;
    // Dos campos criados a trilha guarda o nome escrito, e em alguns cadastros só ele: se algum mudou, a pessoa confere de novo.
    if (campos.includes('extras') && depois?.campos_extras !== undefined) return true;
    return campos.some((c) => mudou?.includes(c) || (Object.hasOwn(depois ?? {}, c) && JSON.stringify(antes?.[c] ?? null) !== JSON.stringify(depois[c] ?? null)));
  });
};
/** Os estados do Brasil por extenso: o cadastro guarda a sigla. */
export const ESTADOS = Object.freeze(Object.fromEntries(Object.entries({
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo', GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul',
  MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba', PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul', RO: 'Rondônia', RR: 'Roraima',
  SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
}).map(([sigla, nome]) => [chaveDoTexto(nome), sigla])));

/**
 * Como a planilha muda um cadastro que já existe (D-PROD-806): só com o que ela traz, pela rota de editar da tela, com a sessão de
 * quem confirmou. `identifica`: as colunas que dizem qual é; o nome igual a menos da grafia não troca o que está no cadastro.
 * @param {{ url: string, telas: string[], tabela: string, nome: string, identifica: string[], montar: (v: Record<string, any>, contexto: any) => any, junta?: { le: string, com: (corpo: Record<string, any>, agora: any) => Record<string, any> }, comEmpresa?: boolean, empresaNoPedido?: boolean, comVersao?: boolean }} o `junta`: o que se soma ao que já está, em vez de trocar
 */
export const mudarPelaTela = ({ url, telas, tabela, nome, identifica, montar, junta = undefined, comEmpresa = true, empresaNoPedido = comEmpresa, comVersao = false }) => Object.freeze({
  identifica, montar,
  op: Object.freeze({ id: `${tabela}.mudar`, rota: { metodo: 'PATCH', url: `${url}/:id` }, permissao: { exige: telas.flatMap((t) => [[t, 'editar'], [t, 'salvar']]) } }),
  /** @param {any} db @param {Onde} onde @param {{ alvo: string, corpo: Record<string, any>, desde?: Date|null }} linha @returns {Promise<Record<string, any>|symbol|null>} `null`: não existe mais; sem nada a mudar, vazio */
  pedido: async (db, { clienteId, empresaId }, { alvo, corpo, desde = null }) => {
    const onde = { cliente_id: clienteId, id: alvo, ...(comEmpresa ? { empresa_id: empresaId } : {}) };
    const agora = await db[tabela].findFirst({ where: onde, select: { [nome]: true, updatedAt: true, ...(comVersao ? { versao: true } : {}), ...(junta ? { [junta.le]: true } : {}) } });
    if (!agora) return null;
    // O servidor pode ter caído depois de gravar esta linha: se o cadastro já tem tudo o que ela traz, quem mudou foi ela.
    if (desde && agora.updatedAt > desde && await corrigido(db, clienteId, tabela, alvo, Object.keys(corpo), desde)) { const inteiro = await db[tabela].findFirst({ where: onde }); if (!Object.entries(corpo).every(([k, v]) => k in inteiro && String(inteiro[k]) === String(v))) return MUDOU_DEPOIS; }
    const { [nome]: dito, ...resto } = junta ? junta.com(corpo, agora) : corpo;
    const muda = { ...resto, ...(dito === undefined || chaveDoTexto(dito) === chaveDoTexto(agora[nome]) ? {} : { [nome]: dito }) };
    return Object.keys(muda).length ? { ...muda, ...(empresaNoPedido ? { empresa_id: empresaId } : {}), ...(comVersao ? { versao: agora.versao } : {}) } : {};
  },
});
