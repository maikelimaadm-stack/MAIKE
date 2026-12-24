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

/**
 * Sem os que uma planilha criou e o desfazer deixou inativos, porque a tela deles não exclui: a planilha certa entra de novo, como se a
 * errada não tivesse existido. @param {any} db @param {string} clienteId @param {readonly any[]} linhas @returns {Promise<any[]>}
 */
export const semOsDesfeitos = async (db, clienteId, linhas) => {
  const inativos = linhas.filter((l) => l.ativo === false).map((l) => l.id);
  const sairam = inativos.length ? await db.importacaoLinha.findMany({ where: { cliente_id: clienteId, registro_id: { in: inativos }, avisos: { array_contains: [{ codigo: 'DESFEITA' }] } }, select: { registro_id: true } }) : [];
  const fora = new Set(sairam.map((/** @type {any} */ x) => x.registro_id));
  return linhas.filter((l) => !fora.has(l.id));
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
/** Os textos que a tela do cadastro escreve em maiúsculas. O servidor guarda como vem, então a planilha faz o mesmo que ela. @template {Record<string, any>} T @param {T} corpo @param {readonly string[]} campos @returns {T} */
export const comoNaTela = (corpo, campos) => ({ ...corpo, ...Object.fromEntries(campos.filter((c) => typeof corpo[c] === 'string').map((c) => [c, corpo[c].trim().toUpperCase()])) });
/** O valor que iria no pedido é o que o cadastro já guarda? O dia vai como texto, e o número, como número ou texto. @param {any} novo @param {any} guardado */
const jaGuarda = (novo, guardado) => {
  if (guardado instanceof Date) return guardado.toISOString().slice(0, 10) === novo;
  if (typeof guardado?.toFixed === 'function' && novo !== null) return Number(guardado) === Number(novo);
  return JSON.stringify(novo ?? null) === JSON.stringify(guardado ?? null);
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
 * @param {{ url: string, telas: string[], tabela: string, nome: string, identifica: string[], montar: (v: Record<string, any>, contexto: any) => any, junta?: (corpo: Record<string, any>, agora: any) => Record<string, any>, comEmpresa?: boolean, empresaNoPedido?: boolean, comVersao?: boolean }} o `junta`: o que se soma ao que já está, em vez de trocar
 */
export const mudarPelaTela = ({ url, telas, tabela, nome, identifica, montar, junta = undefined, comEmpresa = true, empresaNoPedido = comEmpresa, comVersao = false }) => Object.freeze({
  identifica, montar,
  op: Object.freeze({ id: `${tabela}.mudar`, rota: { metodo: 'PATCH', url: `${url}/:id` }, permissao: { exige: telas.flatMap((t) => [[t, 'editar'], [t, 'salvar']]) } }),
  /** @param {any} db @param {Onde} onde @param {{ alvo: string, corpo: Record<string, any>, desde?: Date|null, temExtras?: (guardados: Record<string, any>) => boolean }} linha `temExtras`: os campos criados já são estes? @returns {Promise<Record<string, any>|symbol|null>} `null`: não existe mais; sem nada a mudar, vazio */
  pedido: async (db, { clienteId, empresaId }, { alvo, corpo, desde = null, temExtras = () => false }) => {
    const onde = { cliente_id: clienteId, id: alvo, ...(comEmpresa ? { empresa_id: empresaId } : {}) };
    const agora = await db[tabela].findFirst({ where: onde, ...(corpo.extras ? { omit: { extras: false } } : {}) });
    if (!agora) return null;
    const { [nome]: dito, extras, extras_versao: versaoDosExtras, ...resto } = junta ? junta(corpo, agora) : corpo;
    const nomeNovo = dito === undefined || chaveDoTexto(dito) === chaveDoTexto(agora[nome]) ? {} : { [nome]: dito };
    // O que já está igual não vai: gravar de novo mudaria a data, e a trilha diria que alguém mexeu no cadastro.
    const muda = { ...Object.fromEntries(Object.entries(resto).filter(([k, v]) => !(k in agora && jaGuarda(v, agora[k])))), ...nomeNovo, ...(extras && !temExtras(agora.extras ?? {}) ? { extras, extras_versao: versaoDosExtras } : {}) };
    if (!Object.keys(muda).length) return {};
    // Se quem mexeu depois da conferência foi esta mesma linha (o servidor caiu antes de marcar), o cadastro já tem tudo e parou acima.
    if (desde && agora.updatedAt > desde && await corrigido(db, clienteId, tabela, alvo, Object.keys(muda), desde)) return MUDOU_DEPOIS;
    return { ...muda, ...(empresaNoPedido ? { empresa_id: empresaId } : {}), ...(comVersao ? { versao: agora.versao } : {}) };
  },
});
