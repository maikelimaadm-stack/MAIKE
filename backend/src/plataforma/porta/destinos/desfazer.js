/**
 * Como se desfaz o que uma planilha criou (D-PROD-859): pela rota de excluir da própria tela, com a sessão de quem pediu. A regra
 * de quem pode ser excluído, a Lixeira e o histórico são os de lá. O cadastro que a tela não exclui fica inativo.
 *
 * `pedido` devolve o que mandar; nulo, quando o registro já não está lá; ou `{ fica }`, com o motivo de não mexer nele.
 */
import { getPrismaClient } from '../../../database/prismaClient.js';
import { STATUS_CONFIRMADA } from '../../../modules/estoqueEntradas/entradaEstoqueRegras.js';
import { vinculosQuePrendem } from '../../../modules/vinculos/vinculosRegra.js';

/** @typedef {import('./comum.js').Onde} Onde @typedef {{ url: string, corpo?: Record<string, any> }|{ fica: string }|null} Pedido */
/** @typedef {{ jeito: 'exclui'|'inativa', op: any, pedido: (onde: Onde, linha: { id: string, recibo: string, desde: Date }) => Promise<Pedido> }} Desfazer */

const MEXIDO = Object.freeze({ fica: 'alguém mudou depois que entrou; confira e exclua na tela dele' });
/** Alguém editou este cadastro depois que a planilha o criou? Pela trilha: uma entrada de estoque também muda a data do produto, e não é correção de ninguém. @param {string} clienteId @param {string} entidade @param {string} id @param {Date} desde */
const editado = async (clienteId, entidade, id, desde) => (await getPrismaClient().auditLog.count({ where: { cliente_id: clienteId, entidade, entidade_id: id, acao: 'update', createdAt: { gt: desde } } })) > 0;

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
    pedido: async ({ clienteId, empresaId }, { id, desde }) => {
      const db = /** @type {any} */ (getPrismaClient());
      const r = await db[tabela].findFirst({ where: { cliente_id: clienteId, id, ...(comEmpresa ? { empresa_id: empresaId } : {}) } });
      if (!r) return null;
      if (inativa && r.ativo === false) return null;
      if (await editado(clienteId, entidade, id, desde)) return MEXIDO;
      if (inativa) {
        // A tela deixa inativar quem está em uso; desfazer uma planilha, não: ele já faz parte de outro lançamento.
        if ((await vinculosQuePrendem(db, clienteId, entidade, r)).length) return { fica: 'já foi usado em outro lugar' };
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
    return { url: rota.url, corpo: { operation_id: `desfazer-${recibo}`, acao: 'excluir', ambiente: 'real', empresa_id: empresaId, modulo_id: m.id, versao_definicao: m.versao, registro_id: id, versao_registro: r.versao } };
  },
});
