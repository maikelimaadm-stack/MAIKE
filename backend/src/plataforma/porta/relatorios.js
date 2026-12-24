/**
 * Os relatórios no banco: os publicados, que são definições como as outras, e os que a pessoa guardou só para ela. O cliente
 * e a pessoa vêm sempre da sessão; de outra pessoa, nem o nome aparece.
 */
import { recebe } from '../../../../compartilhado/makStudio/servico/definicoes.js';
import { ACOES_DO_CONSTRUTOR } from '../../../../compartilhado/makStudio/index.js';
import { TIPO_PAINEL } from '../../../../compartilhado/plataforma/paineis/index.js';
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
/** @param {string} tipo @returns {(pessoa: any, empresaId: string, ambiente: 'teste'|'real', id?: string) => Promise<Array<{ id: string, versao: number, documento: any }>>} */
const publicadosDe = (tipo) => async (pessoa, empresaId, ambiente, id) => {
  const db = getPrismaClient();
  const vivas = await db.definicao.findMany({
    where: { cliente_id: pessoa.clienteId, tipo, situacao: 'publicado', ...(id ? { id } : {}) }, select: { id: true, situacao: true, versao_teste: true, versao_real: true, acesso: true }, orderBy: [{ nome: 'asc' }, { id: 'asc' }],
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
 * @param {string} tipo @returns {(pessoa: any, empresaId: string, o?: { arquivados?: boolean }) => Promise<any[]>}
 */
const montadosDe = (tipo) => async (pessoa, empresaId, { arquivados = false } = {}) => (!poderes(pessoa).ver ? [] : (await getPrismaClient().definicao.findMany({
  where: { cliente_id: pessoa.clienteId, tipo, situacao: arquivados ? 'arquivado' : { not: 'arquivado' } }, orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  select: { id: true, situacao: true, versao: true, versao_teste: true, versao_real: true, acesso: true, rascunho: true, updatedAt: true },
})).filter((d) => { const { empresas } = /** @type {any} */ (d.acesso ?? {}); return !Array.isArray(empresas) || empresas.includes(empresaId); }));

/** Os nomes dos relatórios de todos, em uso: o que um painel pode citar. @param {any} db @param {string} clienteId @returns {Promise<Record<string, { nome: string }>>} */
export const relatoriosEmUso = async (db, clienteId) => Object.fromEntries((await db.definicao.findMany({ where: { cliente_id: clienteId, tipo: TIPO_RELATORIO, situacao: 'publicado', versao_real: { not: null } }, select: { id: true, nome: true } })).map((/** @type {any} */ d) => [d.id, { nome: d.nome }]));

/** Relatórios e painéis guardados moram na mesma tabela: o que não diz que é painel é relatório. */
const DO_TIPO = Object.freeze(/** @type {Record<string, any>} */ ({
  [TIPO_RELATORIO]: { OR: [{ documento: { path: ['tipo'], equals: Prisma.AnyNull } }, { documento: { path: ['tipo'], not: TIPO_PAINEL } }] }, [TIPO_PAINEL]: { documento: { path: ['tipo'], equals: TIPO_PAINEL } },
}));
/** Os que a pessoa guardou só para ela. @param {string} tipo @param {{ acao: string, entidade: string, um: string }} nomes */
const guardadosDe = (tipo, { acao, entidade, um }) => Object.freeze({
  /** @param {any} pessoa @returns {Promise<any[]>} */
  listar: (pessoa) => getPrismaClient().relatorioSalvo.findMany({ where: { cliente_id: pessoa.clienteId, usuario_id: pessoa.usuarioId, ...DO_TIPO[tipo] }, select: RESUMO, orderBy: [{ nome: 'asc' }, { id: 'asc' }], take: SALVOS_POR_PESSOA }),
  /** @param {any} pessoa @param {string} id @returns {Promise<any>} */
  abrir: (pessoa, id) => getPrismaClient().relatorioSalvo.findFirst({ where: { cliente_id: pessoa.clienteId, usuario_id: pessoa.usuarioId, id, ...DO_TIPO[tipo] }, select: RESUMO }),
  /**
   * Cria (sem `id`) ou troca um dos próprios. `null`: não existe.
   * @param {any} contexto @param {{ id?: string, nome: string, documento: any }} p @returns {Promise<any>}
   */
  guardar: (contexto, { id, nome, documento }) => emGravacao(contexto, async ({ tx, acesso, anotar }) => {
    const meus = { cliente_id: acesso.clienteId, usuario_id: acesso.usuarioId };
    await travarEscopo(tx, `relatorio-salvo:${acesso.clienteId}:${acesso.usuarioId}`);
    const antes = id ? await tx.relatorioSalvo.findFirst({ where: { ...meus, id, ...DO_TIPO[tipo] }, select: RESUMO }) : null;
    if (id && !antes) return null;
    const igual = await tx.relatorioSalvo.findFirst({ where: { ...meus, nome, ...(id ? { id: { not: id } } : {}) }, select: { documento: true } });
    if (igual) throw conflito('nome_repetido', `você já tem um ${/** @type {any} */ (igual.documento)?.tipo === TIPO_PAINEL ? 'painel' : 'relatório'} chamado "${nome}"`);
    if (!antes) {
      if (await tx.relatorioSalvo.count({ where: { ...meus, ...DO_TIPO[tipo] } }) >= SALVOS_POR_PESSOA) throw conflito('muitos_relatorios', `cada pessoa guarda até ${SALVOS_POR_PESSOA} ${um}; exclua um que não usa`);
      const r = await tx.relatorioSalvo.create({ data: { ...meus, nome, documento }, select: RESUMO });
      await anotar({ acao: `${acao}.guardar`, entidade, id: r.id, depois: { nome } });
      return r;
    }
    const r = await tx.relatorioSalvo.update({ where: { cliente_id_id: { cliente_id: acesso.clienteId, id: antes.id } }, data: { nome, documento }, select: RESUMO });
    await anotar({ acao: `${acao}.alterar`, entidade, id: antes.id, antes: { nome: antes.nome, documento: antes.documento }, depois: { nome } });
    return r;
  }),
  /** Exclui um dos próprios. O documento fica no histórico. @param {any} contexto @param {string} id @returns {Promise<boolean>} */
  excluir: (contexto, id) => emGravacao(contexto, async ({ tx, acesso, anotar }) => {
    const antes = await tx.relatorioSalvo.findFirst({ where: { cliente_id: acesso.clienteId, usuario_id: acesso.usuarioId, id, ...DO_TIPO[tipo] }, select: RESUMO });
    if (!antes) return false;
    await anotar({ acao: `${acao}.excluir`, entidade, id, antes: { nome: antes.nome, documento: antes.documento } });
    await tx.relatorioSalvo.delete({ where: { cliente_id_id: { cliente_id: acesso.clienteId, id } } });
    return true;
  }),
});

/** Os painéis montados pela pessoa (D-PROD-857). */
export const paineisNoBanco = Object.freeze({
  publicados: publicadosDe(TIPO_PAINEL), montados: montadosDe(TIPO_PAINEL), poderes,
  salvos: guardadosDe(TIPO_PAINEL, { acao: 'painel', entidade: 'PainelSalvo', um: 'painéis' }),
});
export const relatoriosNoBanco = Object.freeze({
  publicados: publicadosDe(TIPO_RELATORIO),
  poderes,
  montados: montadosDe(TIPO_RELATORIO),
  salvos: guardadosDe(TIPO_RELATORIO, { acao: 'relatorio', entidade: 'RelatorioSalvo', um: 'relatórios' }),
  /** Levar dados para fora fica no histórico: quem, qual, quanto. @param {any} contexto @param {{ id: string|null, nome: string, formato: string, fonte: string, linhas: number }} p */
  anotarExportacao: (contexto, { id, ...depois }) => emGravacao(contexto, ({ anotar }) => anotar({ acao: 'relatorio.exportar', entidade: 'Relatorio', id, depois })),
});
