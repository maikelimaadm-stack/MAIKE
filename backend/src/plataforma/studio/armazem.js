/**
 * MAK Studio — o armazém no banco: as mesmas operações do armazém em memória, sobre a transação que a porta abriu.
 * Sempre preso a um cliente: toda leitura e toda gravação levam o `cliente_id` da sessão.
 */
import { LIMITES, textoEstavel } from '../../../../compartilhado/makStudio/index.js';
import { criarArmazemDosComentarios } from './armazemDosComentarios.js';
import { criarArmazemDosRegistros } from './armazemDosRegistros.js';

const RESUMO = Object.freeze({ id: true, tipo: true, nome: true, situacao: true, versao: true, versao_teste: true, versao_real: true, acesso: true });
const DA_VERSAO = Object.freeze({ definicao_id: true, numero: true, criado_por: true, createdAt: true });

/** @param {any} d */
const definicao = (d) => d && ({ ...d, acesso: { empresas: d.acesso?.empresas ?? null, testadores: d.acesso?.testadores ?? [] } });
/** @param {any} v */
const versao = ({ createdAt, ...v }) => ({ ...v, criado_em: createdAt.toISOString() });

/**
 * @param {{ tx: any, acesso: { clienteId: string }, umaVezSo: any, anotar: any, proximoNumero: any, lerCadastro: any, listarCadastro: any, temTabela: any, acessosDaConta: any }} g a gravação aberta pela porta
 * @param {{ sha256: (texto: string) => string, sql: any, juntar: (partes: any[], separador?: string) => any, novoId: () => string }} o
 * @returns {import('../../../../compartilhado/makStudio/servico/porta.js').Armazem}
 */
export const criarArmazemDoBanco = (g, o) => {
  const { tx } = g;
  const cliente_id = g.acesso.clienteId;
  return {
    ...criarArmazemDosRegistros(tx, cliente_id, o),
    ...criarArmazemDosComentarios(tx, cliente_id, g.temTabela),
    acessosDaConta: g.acessosDaConta,
    lerDefinicao: async (id) => definicao(await tx.definicao.findUnique({ where: { cliente_id_id: { cliente_id, id } }, select: { ...RESUMO, rascunho: true } })),
    listarDefinicoes: async () => (await tx.definicao.findMany({ where: { cliente_id }, select: RESUMO, orderBy: [{ nome: 'asc' }, { id: 'asc' }] })).map(definicao),
    detalhesDaLista: async () => {
      const [linhas, contas] = await Promise.all([
        tx.definicao.findMany({ where: { cliente_id }, select: { id: true, rascunho: true, updatedAt: true } }),
        tx.registroStudio.groupBy({ by: ['definicao_id', 'empresa_id'], where: { cliente_id, ambiente: 'real', excluido_em: null }, _count: { _all: true } }),
      ]);
      return linhas.map((/** @type {any} */ l) => ({
        id: l.id, rascunho: l.rascunho, alterado_em: l.updatedAt.toISOString(),
        registros: contas.filter((/** @type {any} */ c) => c.definicao_id === l.id).map((/** @type {any} */ c) => ({ empresa_id: c.empresa_id, quantos: c._count._all })),
      }));
    },
    // O id é único no banco inteiro: a chave leva o cliente.
    idDaChave: (chave) => `x${o.sha256(`${cliente_id}|${chave}`).slice(0, 40)}`,
    criarDefinicao: async (d, autor) => { await tx.definicao.create({ data: { ...d, cliente_id, criado_por: autor, alterado_por: autor } }); },
    alterarDefinicao: async (id, esperada, dados, autor) => (await tx.definicao.updateMany({ where: { cliente_id, id, versao: esperada }, data: { ...dados, alterado_por: autor } })).count === 1,
    lerVersoes: async (quais) => (quais.length ? (await tx.definicaoVersao.findMany({ where: { cliente_id, OR: quais }, select: { ...DA_VERSAO, documento: true } })).map(versao) : []),
    ultimaVersao: async (id) => {
      const v = await tx.definicaoVersao.findFirst({ where: { cliente_id, definicao_id: id }, orderBy: { numero: 'desc' }, select: { ...DA_VERSAO, documento: true } });
      return v && versao(v);
    },
    listarVersoes: async (id) => (await tx.definicaoVersao.findMany({ where: { cliente_id, definicao_id: id }, orderBy: { numero: 'desc' }, take: LIMITES.versoesNaLista, select: DA_VERSAO })).map(versao),
    criarVersao: async ({ criado_em, ...v }) => { await tx.definicaoVersao.create({ data: { ...v, cliente_id, createdAt: new Date(criado_em), sha256: o.sha256(textoEstavel(v.documento)) } }); },
    pessoasQueExistem: async (ids) => (ids.length ? (await tx.usuario.findMany({ where: { cliente_id, id: { in: ids }, ativo: true }, select: { id: true } })).map((/** @type {any} */ u) => u.id) : []),
    umaVezSo: g.umaVezSo,
    anotar: g.anotar,
    proximoNumero: g.proximoNumero,
    lerCadastro: g.lerCadastro,
    listarCadastro: g.listarCadastro,
  };
};
