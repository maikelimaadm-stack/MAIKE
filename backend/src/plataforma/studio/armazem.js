/**
 * MAK Studio — o armazém no banco: as mesmas operações do armazém em memória, sobre a transação que a porta abriu.
 * Sempre preso a um cliente: toda leitura e toda gravação levam o `cliente_id` da sessão.
 */
import { LIMITES, textoEstavel } from '../../../../compartilhado/makStudio/index.js';

const RESUMO = Object.freeze({ id: true, tipo: true, nome: true, situacao: true, versao: true, versao_teste: true, versao_real: true, acesso: true });
const DA_VERSAO = Object.freeze({ definicao_id: true, numero: true, criado_por: true, createdAt: true });

/** @param {any} d */
const definicao = (d) => d && ({ ...d, acesso: { empresas: d.acesso?.empresas ?? null, testadores: d.acesso?.testadores ?? [] } });
/** @param {any} v */
const versao = ({ createdAt, ...v }) => ({ ...v, criado_em: createdAt.toISOString() });

/** O que só chega com as tabelas de registro. @returns {never} */
const aindaNao = () => { throw new Error('MAK Studio: os registros ainda não têm tabela'); };
const DOS_REGISTROS = Object.freeze({
  lerRegistro: aindaNao, criarRegistro: aindaNao, alterarRegistro: aindaNao, listarRegistros: aindaNao,
  efeitosDoRegistro: aindaNao, criarEfeito: aindaNao, desfazerEfeito: aindaNao, lerArquivo: aindaNao, criarArquivo: aindaNao,
});

/**
 * @param {{ tx: any, acesso: { clienteId: string }, umaVezSo: any, anotar: any, proximoNumero: any, lerCadastro: any }} g a gravação aberta pela porta
 * @param {{ sha256: (texto: string) => string }} o
 * @returns {import('../../../../compartilhado/makStudio/servico/porta.js').Armazem}
 */
export const criarArmazemDoBanco = (g, { sha256 }) => {
  const { tx } = g;
  const cliente_id = g.acesso.clienteId;
  return {
    ...DOS_REGISTROS,
    lerDefinicao: async (id) => definicao(await tx.definicao.findUnique({ where: { cliente_id_id: { cliente_id, id } }, select: { ...RESUMO, rascunho: true } })),
    listarDefinicoes: async () => (await tx.definicao.findMany({ where: { cliente_id }, select: RESUMO, orderBy: [{ nome: 'asc' }, { id: 'asc' }] })).map(definicao),
    criarDefinicao: async (d, autor) => { await tx.definicao.create({ data: { ...d, cliente_id, criado_por: autor, alterado_por: autor } }); },
    alterarDefinicao: async (id, esperada, dados, autor) => (await tx.definicao.updateMany({ where: { cliente_id, id, versao: esperada }, data: { ...dados, alterado_por: autor } })).count === 1,
    lerVersoes: async (quais) => (quais.length ? (await tx.definicaoVersao.findMany({ where: { cliente_id, OR: quais }, select: { ...DA_VERSAO, documento: true } })).map(versao) : []),
    ultimaVersao: async (id) => {
      const v = await tx.definicaoVersao.findFirst({ where: { cliente_id, definicao_id: id }, orderBy: { numero: 'desc' }, select: { ...DA_VERSAO, documento: true } });
      return v && versao(v);
    },
    listarVersoes: async (id) => (await tx.definicaoVersao.findMany({ where: { cliente_id, definicao_id: id }, orderBy: { numero: 'desc' }, take: LIMITES.versoesNaLista, select: DA_VERSAO })).map(versao),
    criarVersao: async ({ criado_em, ...v }) => { await tx.definicaoVersao.create({ data: { ...v, cliente_id, createdAt: new Date(criado_em), sha256: sha256(textoEstavel(v.documento)) } }); },
    pessoasQueExistem: async (ids) => (ids.length ? (await tx.usuario.findMany({ where: { cliente_id, id: { in: ids }, ativo: true }, select: { id: true } })).map((/** @type {any} */ u) => u.id) : []),
    umaVezSo: g.umaVezSo,
    anotar: g.anotar,
    proximoNumero: g.proximoNumero,
    lerCadastro: g.lerCadastro,
  };
};
