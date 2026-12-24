/**
 * Os relatórios no banco: os publicados, que são definições como as outras, e os que a pessoa guardou só para ela. O cliente
 * e a pessoa vêm sempre da sessão; de outra pessoa, nem o nome aparece.
 */
import { recebe } from '../../../../compartilhado/makStudio/servico/definicoes.js';
import { ACOES_DO_CONSTRUTOR } from '../../../../compartilhado/makStudio/index.js';
import { TIPO_RELATORIO } from '../../../../compartilhado/plataforma/relatorios/index.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { travarEscopo } from '../../modules/gestao/gestaoComum.js';
import { Prisma } from '@prisma/client';
import { TELAS } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { temTabelasDoStudio } from './acessoStudio.js';
import { emGravacao } from './gravacao.js';

/** Quantos uma pessoa guarda. */
export const SALVOS_POR_PESSOA = 100;
const RESUMO = Object.freeze({ id: true, nome: true, documento: true, updatedAt: true });
const conflito = (/** @type {string} */ motivo, /** @type {string} */ mensagem) => new AppError('PLATAFORMA_CONFLITO', mensagem, { details: { motivo } });

/** @param {any} pessoa @param {string} empresaId a empresa já conferida */
const quemRecebe = (pessoa, empresaId) => /** @type {any} */ ({ usuario: { id: pessoa.usuarioId }, construtor: pessoa.acoesDe(TELAS.MAK_STUDIO, ACOES_DO_CONSTRUTOR), podeNaEmpresa: (/** @type {string} */ id) => id === empresaId });
/** @param {any} pessoa @param {string} empresaId @param {'teste'|'real'} ambiente @param {string} [id] */
const publicados = async (pessoa, empresaId, ambiente, id) => {
  const db = getPrismaClient();
  const vivas = await db.definicao.findMany({
    where: { cliente_id: pessoa.clienteId, tipo: TIPO_RELATORIO, situacao: 'publicado', ...(id ? { id } : {}) }, select: { id: true, situacao: true, versao_teste: true, versao_real: true, acesso: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  });
  const quem = quemRecebe(pessoa, empresaId);
  const minhas = vivas.filter((d) => recebe(/** @type {any} */ (d), quem, empresaId, ambiente)).map((d) => ({ definicao_id: d.id, numero: /** @type {number} */ (ambiente === 'teste' ? d.versao_teste : d.versao_real) }));
  if (!minhas.length) return [];
  const versoes = new Map((await db.definicaoVersao.findMany({ where: { cliente_id: pessoa.clienteId, OR: minhas }, select: { definicao_id: true, numero: true, documento: true } })).map((v) => [v.definicao_id, v]));
  return minhas.flatMap((m) => { const v = versoes.get(m.definicao_id); return v ? [{ id: m.definicao_id, versao: v.numero, documento: /** @type {any} */ (v.documento) }] : []; });
};

/**
 * Os publicados que viraram indicador e chegam nesta fazenda; sem fazenda (montar ou publicar), os de qualquer uma do cliente.
 * @param {any} db @param {any} pessoa @param {string|null} empresaId @returns {Promise<Array<{ id: string, documento: any }>>}
 */
export const relatoriosComIndicador = async (db, pessoa, empresaId) => {
  if (!(await temTabelasDoStudio(db))) return [];
  const vivas = await db.definicao.findMany({ where: { cliente_id: pessoa.clienteId, tipo: TIPO_RELATORIO, situacao: 'publicado', versao_real: { not: null } }, select: { id: true, situacao: true, versao_teste: true, versao_real: true, acesso: true }, orderBy: { id: 'asc' } });
  if (!vivas.length) return [];
  const onde = empresaId ? [empresaId] : (await db.empresa.findMany({ where: { cliente_id: pessoa.clienteId }, select: { id: true } })).map((/** @type {any} */ e) => e.id);
  const minhas = vivas.filter((/** @type {any} */ d) => onde.some((/** @type {string} */ e) => recebe(d, quemRecebe(pessoa, e), e, 'real')));
  if (!minhas.length) return [];
  const versoes = await db.definicaoVersao.findMany({
    where: { cliente_id: pessoa.clienteId, OR: minhas.map((/** @type {any} */ d) => ({ definicao_id: d.id, numero: d.versao_real })), documento: { path: ['indicador', 'coluna'], not: Prisma.AnyNull } },
    select: { definicao_id: true, documento: true }, orderBy: { definicao_id: 'asc' },
  });
  return versoes.map((/** @type {any} */ v) => ({ id: v.definicao_id, documento: v.documento }));
};

/** O que a pessoa pode com o que é de todos: ver o que está em rascunho, montar e publicar. @param {any} pessoa */
const poderes = (pessoa) => { const tem = pessoa.acoesDe(TELAS.MAK_STUDIO, ACOES_DO_CONSTRUTOR); return { ver: tem.includes('visualizar'), montar: tem.includes('configurar'), publicar: tem.includes('publicar') }; };
/**
 * Tudo o que foi montado para dividir e vale nesta fazenda, do rascunho ao que está fora do ar; arquivado, só quando se pede por eles. Só para quem monta.
 * @param {any} pessoa @param {string} empresaId @param {{ arquivados?: boolean }} [o] @returns {Promise<any[]>}
 */
const montados = async (pessoa, empresaId, { arquivados = false } = {}) => (!poderes(pessoa).ver ? [] : (await getPrismaClient().definicao.findMany({
  where: { cliente_id: pessoa.clienteId, tipo: TIPO_RELATORIO, situacao: arquivados ? 'arquivado' : { not: 'arquivado' } }, orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  select: { id: true, situacao: true, versao: true, versao_teste: true, versao_real: true, acesso: true, rascunho: true, updatedAt: true },
})).filter((d) => { const { empresas } = /** @type {any} */ (d.acesso ?? {}); return !Array.isArray(empresas) || empresas.includes(empresaId); }));

export const relatoriosNoBanco = Object.freeze({
  publicados,
  poderes,
  montados,
  salvos: Object.freeze({
    /** @param {any} pessoa @returns {Promise<any[]>} */
    listar: (pessoa) => getPrismaClient().relatorioSalvo.findMany({ where: { cliente_id: pessoa.clienteId, usuario_id: pessoa.usuarioId }, select: RESUMO, orderBy: [{ nome: 'asc' }, { id: 'asc' }], take: SALVOS_POR_PESSOA }),
    /** @param {any} pessoa @param {string} id @returns {Promise<any>} */
    abrir: (pessoa, id) => getPrismaClient().relatorioSalvo.findFirst({ where: { cliente_id: pessoa.clienteId, usuario_id: pessoa.usuarioId, id }, select: RESUMO }),
    /**
     * Cria (sem `id`) ou troca um dos próprios. `null`: não existe.
     * @param {any} contexto @param {{ id?: string, nome: string, documento: any }} p @returns {Promise<any>}
     */
    guardar: (contexto, { id, nome, documento }) => emGravacao(contexto, async ({ tx, acesso, anotar }) => {
      const meus = { cliente_id: acesso.clienteId, usuario_id: acesso.usuarioId };
      await travarEscopo(tx, `relatorio-salvo:${acesso.clienteId}:${acesso.usuarioId}`);
      if (await tx.relatorioSalvo.findFirst({ where: { ...meus, nome, ...(id ? { id: { not: id } } : {}) }, select: { id: true } })) throw conflito('nome_repetido', `você já tem um relatório chamado "${nome}"`);
      if (!id) {
        if (await tx.relatorioSalvo.count({ where: meus }) >= SALVOS_POR_PESSOA) throw conflito('muitos_relatorios', `cada pessoa guarda até ${SALVOS_POR_PESSOA} relatórios; exclua um que não usa`);
        const r = await tx.relatorioSalvo.create({ data: { ...meus, nome, documento }, select: RESUMO });
        await anotar({ acao: 'relatorio.guardar', entidade: 'RelatorioSalvo', id: r.id, depois: { nome } });
        return r;
      }
      const antes = await tx.relatorioSalvo.findFirst({ where: { ...meus, id }, select: RESUMO });
      if (!antes) return null;
      const r = await tx.relatorioSalvo.update({ where: { cliente_id_id: { cliente_id: acesso.clienteId, id } }, data: { nome, documento }, select: RESUMO });
      await anotar({ acao: 'relatorio.alterar', entidade: 'RelatorioSalvo', id, antes: { nome: antes.nome, documento: antes.documento }, depois: { nome } });
      return r;
    }),
    /** Exclui um dos próprios. O documento fica no histórico. @param {any} contexto @param {string} id @returns {Promise<boolean>} */
    excluir: (contexto, id) => emGravacao(contexto, async ({ tx, acesso, anotar }) => {
      const antes = await tx.relatorioSalvo.findFirst({ where: { cliente_id: acesso.clienteId, usuario_id: acesso.usuarioId, id }, select: RESUMO });
      if (!antes) return false;
      await anotar({ acao: 'relatorio.excluir', entidade: 'RelatorioSalvo', id, antes: { nome: antes.nome, documento: antes.documento } });
      await tx.relatorioSalvo.delete({ where: { cliente_id_id: { cliente_id: acesso.clienteId, id } } });
      return true;
    }),
  }),
  /** Levar dados para fora fica no histórico: quem, qual, quanto. @param {any} contexto @param {{ id: string|null, nome: string, formato: string, fonte: string, linhas: number }} p */
  anotarExportacao: (contexto, { id, ...depois }) => emGravacao(contexto, ({ anotar }) => anotar({ acao: 'relatorio.exportar', entidade: 'Relatorio', id, depois })),
});
