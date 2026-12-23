/**
 * O produto guarda a categoria, a marca e a unidade por TEXTO. Renomear o cadastro leva o nome novo aos produtos que usam
 * o antigo, na mesma transação (a mesma comparação que recusa a exclusão, D-PROD-770). O movimento do estoque já gravado
 * fica como foi escrito; o documento, o rascunho, o planejamento e as peças e insumos já lançados acompanham, porque a
 * sigla deles é conferida de novo com o cadastro do produto quando alguém os confirma ou corrige. Cada produto que muda
 * ganha a linha da trilha: quem estava com a ficha aberta é avisado (409) em vez de devolver o nome antigo.
 */

import { AppError } from '../../shared/errors/AppError.js';
import { registrarEventosEmLote } from '../auditoria/auditService.js';
import { igual } from '../vinculos/vinculosTipos.js';
import { SIGLA_MAX } from './produtoUnidadesConversao.js';

/** As linhas ligadas ao produto que voltam a ser conferidas pela sigla. */
const LINHAS_COM_UNIDADE = Object.freeze(['processoAreaEtapaProduto', 'operacaoFinanceiraItem', 'entradaEstoqueItem', 'saidaEstoqueItem', 'ajusteEstoqueItem',
  'apontamentoAtividadeProduto', 'diarioMaquinaProduto', 'manutencaoBemItem']);
/** As unidades que as contas do sistema conhecem pelo nome (peso, litro e o saco antigo). */
const UNIDADES_DO_SISTEMA = Object.freeze(['KG', 'L', 'SACO']);

const mesmoTexto = (/** @type {unknown} */ a, /** @type {unknown} */ b) => String(a ?? '').trim().toUpperCase() === String(b ?? '').trim().toUpperCase();

/**
 * A trilha dos produtos que ganharam o nome novo, com a versão que ficou gravada (é ela que a edição do produto confere).
 * @param {any} tx @param {any} contexto @param {{ id: string }[]} antes os produtos como eram, com os campos que mudam
 * @param {(produto: any) => Record<string, unknown>} depoisDe os mesmos campos com o nome novo
 */
const registrarNosProdutos = async (tx, contexto, antes, depoisDe) => {
  const versoes = await tx.produto.findMany({ where: { cliente_id: contexto.auth.clienteId, id: { in: antes.map((p) => p.id) } }, select: { id: true, empresa_id: true, updatedAt: true } });
  const porId = new Map(versoes.map((/** @type {any} */ v) => [v.id, v]));
  await registrarEventosEmLote(contexto, antes.map((p) => {
    const { empresa_id, updatedAt } = porId.get(p.id);
    const depois = depoisDe(p);
    return {
      acao: 'update', entidade: 'Produto', entidadeId: p.id,
      dadosAnteriores: { empresa_id, ...Object.fromEntries(Object.keys(depois).map((c) => [c, /** @type {any} */ (p)[c]])) },
      dadosNovos: { empresa_id, ...depois, updated_date: updatedAt.toISOString() },
    };
  }), tx);
};

/** @param {any} tx @param {any} contexto @param {Record<string, unknown>} onde @param {'categoria'|'marca'} campo @param {string} para */
const renomearCampo = async (tx, contexto, onde, campo, para) => {
  const antes = await tx.produto.findMany({ where: onde, orderBy: { id: 'asc' }, select: { id: true, [campo]: true } });
  if (!antes.length) return;
  await tx.produto.updateMany({ where: onde, data: { [campo]: para } });
  await registrarNosProdutos(tx, contexto, antes, () => ({ [campo]: para }));
};

/**
 * Duas categorias podem ter o mesmo nome (em pais diferentes): enquanto outra ainda se chamar assim, não dá para saber de
 * qual delas é o produto, e o nome dele continua válido.
 * @param {any} tx @param {any} contexto @param {{ de: string, para: string }} nomes
 */
export const renomearCategoriaNosProdutos = async (tx, contexto, { de, para }) => {
  const clienteId = contexto.auth.clienteId;
  if ((await tx.categoria.count({ where: { cliente_id: clienteId, nome: igual(de) } })) > 0) return;
  await renomearCampo(tx, contexto, { cliente_id: clienteId, categoria: igual(de) }, 'categoria', para);
};

/** @param {any} tx @param {any} contexto @param {{ empresaId: string, de: string, para: string }} nomes */
export const renomearMarcaNosProdutos = async (tx, contexto, { empresaId, de, para }) =>
  renomearCampo(tx, contexto, { cliente_id: contexto.auth.clienteId, empresa_id: empresaId, marca: igual(de) }, 'marca', para);

const siglaEmUso = (de, para, reason, mensagem) =>
  new AppError('UNIDADE_MEDIDA_RENAME_BLOCKED', `${mensagem}; nada foi gravado`, { details: { field: 'sigla', reason, de, para } });

/**
 * A sigla é só um nome: quantidade, saldo e custo não mudam. Por isso a troca é recusada, com produto usando a unidade,
 * quando a sigla nova ou a antiga é uma das que o sistema usa nas contas (KG viraria outra coisa), quando a nova não cabe
 * no produto e quando ela já é outra unidade do mesmo produto.
 * @param {any} tx @param {any} contexto @param {{ de: string, para: string }} siglas
 */
export const renomearUnidadeNosProdutos = async (tx, contexto, { de, para }) => {
  const clienteId = contexto.auth.clienteId;
  const usaNoProduto = { OR: [{ unidade_medida: igual(de) }, { unidade_principal_estoque: igual(de) }] };
  const usaNaConversao = { excluido_em: null, sigla: igual(de) };
  const produtos = await tx.produto.findMany({
    where: { cliente_id: clienteId, OR: [...usaNoProduto.OR, { unidadesConversao: { some: usaNaConversao } }] },
    orderBy: { id: 'asc' },
    select: { id: true, unidade_medida: true, unidade_principal_estoque: true, unidadesConversao: { where: { excluido_em: null }, select: { sigla: true } } },
  });
  if (!produtos.length) return;

  if ([de, para].some((s) => UNIDADES_DO_SISTEMA.includes(String(s).trim().toUpperCase()))) {
    throw siglaEmUso(de, para, 'unidade_do_sistema', `a sigla não muda de ${de} para ${para} com produtos usando a unidade: KG, L e SACO são usadas nas contas do estoque; cadastre outra unidade`);
  }
  if (para.length > SIGLA_MAX) {
    throw siglaEmUso(de, para, 'sigla_longa', `a sigla de unidade usada em produtos tem no máximo ${SIGLA_MAX} caracteres`);
  }
  const jaTem = (p) => [p.unidade_medida, p.unidade_principal_estoque, ...p.unidadesConversao.map((c) => c.sigla)].some((s) => mesmoTexto(s, para));
  if (!mesmoTexto(de, para) && produtos.some(jaTem)) {
    throw siglaEmUso(de, para, 'sigla_ja_no_produto', `um produto que usa ${de} já tem outra unidade chamada ${para}`);
  }

  const onde = { cliente_id: clienteId, id: { in: produtos.map((p) => p.id) } };
  // Também o produto que só tem a unidade na conversão: a versão dele muda junto.
  await tx.produto.updateMany({ where: onde, data: { updatedAt: new Date() } });
  await tx.produto.updateMany({ where: { ...onde, unidade_medida: igual(de) }, data: { unidade_medida: para } });
  await tx.produto.updateMany({ where: { ...onde, unidade_principal_estoque: igual(de) }, data: { unidade_principal_estoque: para } });
  const doProduto = { cliente_id: clienteId, produto_id: onde.id };
  await tx.produtoUnidadeConversao.updateMany({ where: { ...doProduto, ...usaNaConversao }, data: { sigla: para } });
  for (const linha of LINHAS_COM_UNIDADE) await tx[linha].updateMany({ where: { ...doProduto, unidade: igual(de) }, data: { unidade: para } });
  const troca = (/** @type {any} */ v) => (mesmoTexto(v, de) ? para : v);
  const comSiglas = produtos.map((/** @type {any} */ p) => ({ ...p, unidades_conversao: p.unidadesConversao.map((/** @type {any} */ c) => c.sigla) }));
  await registrarNosProdutos(tx, contexto, comSiglas, (p) => ({
    unidade_medida: troca(p.unidade_medida),
    unidade_principal_estoque: troca(p.unidade_principal_estoque),
    ...(p.unidades_conversao.length ? { unidades_conversao: p.unidades_conversao.map(troca) } : {}),
  }));
};
