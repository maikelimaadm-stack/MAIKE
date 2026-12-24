/**
 * Como se desfaz o que uma planilha criou (D-PROD-859): pela rota de excluir da própria tela, com a sessão de quem pediu. A regra
 * de quem pode ser excluído, a Lixeira e o histórico são os de lá. O cadastro que a tela não exclui fica inativo.
 *
 * `pedido` devolve o que mandar; nulo, quando o registro já não está lá; ou `{ fica }`, com o motivo de não mexer nele.
 */
import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../../database/prismaClient.js';
import { STATUS_CONFIRMADA } from '../../../modules/estoqueEntradas/entradaEstoqueRegras.js';
import { contarFontes } from '../../../modules/vinculos/vinculosRegra.js';

/** @typedef {import('./comum.js').Onde} Onde @typedef {{ url: string, corpo?: Record<string, any> }|{ fica: string }|null} Pedido */
/** @typedef {{ jeito: 'exclui'|'inativa', op: any, pedido: (onde: Onde, linha: { id: string, recibo: string }) => Promise<Pedido> }} Desfazer */

const MEXIDO = Object.freeze({ fica: 'alguém mudou depois que entrou; confira e exclua na tela dele' });
const USADO = Object.freeze({ fica: 'já foi usado em outro lugar' });
/**
 * Alguém editou este cadastro? Pela trilha: uma entrada de estoque também muda a data do produto, e não é correção de ninguém.
 * Sem olhar a hora: criar não deixa "update", e a linha pode ter sido marcada bem depois de o cadastro nascer.
 * @param {string} clienteId @param {string} entidade @param {string} id
 */
const editado = async (clienteId, entidade, id) => (await getPrismaClient().auditLog.count({ where: { cliente_id: clienteId, entidade, entidade_id: id, acao: 'update' } })) > 0;
/** As tabelas que guardam campos criados no MAK Studio, onde um cadastro pode estar citado. */
const COM_CAMPOS_CRIADOS = Object.freeze(['Setor', 'LocalEstoque', 'Produto', 'Fornecedor', 'BemPatrimonial']);
/** O código aparece num registro de módulo criado, ou num campo criado de outro cadastro? As telas de excluir não olham isso. @param {string} clienteId @param {string} id @returns {Promise<boolean>} */
const citadoNoStudio = async (clienteId, id) => {
  const nosCadastros = COM_CAMPOS_CRIADOS.map((tabela) => Prisma.sql`EXISTS (SELECT 1 FROM ${Prisma.raw(`"${tabela}"`)} WHERE cliente_id = ${clienteId} AND extras IS NOT NULL AND position(${id} in extras::text) > 0)`);
  const [r] = /** @type {any[]} */ (await getPrismaClient().$queryRaw(Prisma.sql`
    SELECT EXISTS (SELECT 1 FROM "RegistroStudio" WHERE cliente_id = ${clienteId} AND excluido_em IS NULL AND position(${id} in valores::text) > 0) OR ${Prisma.join(nosCadastros, ' OR ')} AS citado`));
  return r.citado;
};

/**
 * Pela tela do cadastro. @param {{ tabela: string, url: string, tela: string, jeito?: 'exclui'|'inativa', comEmpresa?: boolean, versaoNoEndereco?: boolean, empresaNoCorpo?: boolean }} o
 * @returns {Desfazer}
 */
export const desfazerPelaTela = ({ tabela, url, tela, jeito = 'exclui', comEmpresa = true, versaoNoEndereco = false, empresaNoCorpo = false }) => {
  const entidade = `${tabela[0].toUpperCase()}${tabela.slice(1)}`;
  const inativa = jeito === 'inativa';
  return Object.freeze({
    jeito,
    op: Object.freeze({ id: `${tabela}.desfazer`, rota: { metodo: inativa ? 'PATCH' : 'DELETE', url: `${url}/:id` }, permissao: { exige: inativa ? [[tela, 'editar'], [tela, 'salvar']] : [[tela, 'excluir']] } }),
    pedido: async ({ clienteId, empresaId }, { id }) => {
      const db = /** @type {any} */ (getPrismaClient());
      const r = await db[tabela].findFirst({ where: { cliente_id: clienteId, id, ...(comEmpresa ? { empresa_id: empresaId } : {}) } });
      if (!r) return null;
      if (inativa && r.ativo === false) return null;
      if (await editado(clienteId, entidade, id)) return MEXIDO;
      if (await citadoNoStudio(clienteId, id)) return USADO;
      if (inativa) {
        // A tela deixa inativar quem está em uso; desfazer uma planilha, não: ele já faz parte de outro lançamento.
        if ((await contarFontes(db, clienteId, entidade, r)).length) return USADO;
        return { url: `${url}/${id}`, corpo: { ativo: false, ...(empresaNoCorpo ? { empresa_id: empresaId } : {}) } };
      }
      return { url: `${url}/${id}${versaoNoEndereco ? `?${new URLSearchParams({ empresa_id: empresaId, versao: String(r.versao) })}` : ''}` };
    },
  });
};

/** A entrada de estoque: a exclusão dela devolve o saldo, e o servidor recusa se o produto já saiu. @param {string} motivo @param {any} permissao @returns {Desfazer} */
export const desfazerEntrada = (motivo, permissao) => Object.freeze({
  jeito: 'exclui', op: Object.freeze({ id: 'estoque.entrada.desfazer', rota: { metodo: 'POST', url: '/estoque/entradas/:id/excluir' }, permissao }),
  pedido: async (/** @type {Onde} */ { clienteId, empresaId }, /** @type {any} */ { id, recibo }) => {
    const e = await getPrismaClient().entradaEstoque.findFirst({ where: { cliente_id: clienteId, empresa_id: empresaId, id }, select: { versao: true, status: true } });
    if (!e || e.status !== STATUS_CONFIRMADA) return null;
    if (e.versao > 1) return MEXIDO;
    return { url: `/estoque/entradas/${id}/excluir`, corpo: { empresa_id: empresaId, versao: e.versao, motivo, operation_id: `desfazer-${recibo}` } };
  },
});

/** O registro de um módulo criado. @param {{ id: string, versao: number }} m @param {any} rota @returns {Desfazer} */
export const desfazerRegistro = (m, rota) => Object.freeze({
  jeito: 'exclui', op: Object.freeze({ id: 'studio.registro.desfazer', rota }),
  pedido: async (/** @type {Onde} */ { clienteId, empresaId }, /** @type {any} */ { id, recibo }) => {
    const r = await getPrismaClient().registroStudio.findFirst({ where: { cliente_id: clienteId, empresa_id: empresaId, id, definicao_id: m.id, excluido_em: null }, select: { versao: true } });
    if (!r) return null;
    if (r.versao > 1) return MEXIDO;
    if (await citadoNoStudio(clienteId, id)) return USADO;
    return { url: rota.url, corpo: { operation_id: `desfazer-${recibo}`, acao: 'excluir', ambiente: 'real', empresa_id: empresaId, modulo_id: m.id, versao_definicao: m.versao, registro_id: id, versao_registro: r.versao } };
  },
});
