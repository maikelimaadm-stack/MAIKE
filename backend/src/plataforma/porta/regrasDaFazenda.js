/** As automações por regra de uma fazenda: o que foi montado, o andamento, ligar, desligar e o histórico das rodadas. */
import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { TIPO_AUTOMACAO } from '../../../../compartilhado/plataforma/automacoes/index.js';
import { agendador, recomeco } from './agendador.js';
import { emGravacao } from './gravacao.js';
import { resolverSituacoes } from './propostas.js';
import { REGRAS } from './regrasPublicadas.js';

const naoAchei = () => new AppError('PLATAFORMA_NAO_ENCONTRADO', 'automação não encontrada', { details: { motivo: 'automacao_nao_encontrada' } });
const naoPublicada = () => new AppError('PLATAFORMA_CONFLITO', 'publique a automação para todos antes de ligar', { details: { motivo: 'automacao_nao_publicada' } });
const iso = (/** @type {Date|null} */ d) => d?.toISOString() ?? null;
const publica = (/** @type {any} */ a) => ({ id: a.id, definicao_id: a.definicao_id, versao: a.definicao_versao, nome: a.nome, ativo: a.ativo, publicada_por: a.criado_por, ultima_em: iso(a.ultima_em), proxima_em: a.ativo ? iso(a.proxima_em) : null, falhas: a.falhas, ultimo_erro: a.ultimo_erro, valendo_agora: Object.keys(a.situacoes).length });

/** @param {any} contexto @param {{ id: string, empresaId: string, ativo: boolean, operationId: string }} p */
const ligar = async (contexto, { id, empresaId, ativo, operationId }) => (await emGravacao(contexto, ({ tx, acesso, umaVezSo, anotar }) => umaVezSo('automacao.regra.ligar', operationId, { id, empresaId, ativo }, async () => {
  const onde = { cliente_id_id: { cliente_id: acesso.clienteId, id } };
  const atual = await tx.automacao.findUnique({ where: onde });
  if (!atual || atual.empresa_id !== empresaId || atual.acao !== 'regra') throw naoAchei();
  // Religar a que alguém desligou recomeça do agora: o que aconteceu com ela desligada não dispara de uma vez.
  const doc = ativo && !atual.ativo ? await REGRAS.documento(tx, atual.cliente_id, atual.definicao_id, atual.definicao_versao) : null;
  if (ativo && !atual.ativo && !doc?.quando) throw naoAchei();
  const nova = await tx.automacao.update({ where: onde, data: { ativo, ...(ativo ? {} : { falhas: 0, ultimo_erro: null }), ...(doc ? await recomeco(tx, atual, doc.quando, new Date()) : {}) } });
  if (!ativo && atual.ativo) await resolverSituacoes(tx, [id]);
  await anotar({ acao: ativo ? 'automacao.ligar' : 'automacao.desligar', entidade: 'Automacao', id, antes: { ativo: atual.ativo }, depois: { ativo } });
  return publica(nova);
}))).resposta;

export const regrasDaFazenda = Object.freeze({
  /** @param {any} pessoa @param {string} empresaId @returns {Promise<Array<ReturnType<typeof publica> & { documento: any }>>} */
  listar: async (pessoa, empresaId) => {
    const prisma = getPrismaClient();
    const linhas = await prisma.automacao.findMany({ where: { cliente_id: pessoa.clienteId, empresa_id: empresaId, acao: 'regra' }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] });
    return Promise.all(linhas.map(async (a) => ({ ...publica(a), documento: await REGRAS.documento(prisma, a.cliente_id, /** @type {string} */ (a.definicao_id), /** @type {number} */ (a.definicao_versao)) })));
  },
  /**
   * Tudo o que foi montado e vale nesta fazenda, do rascunho ao que está fora do ar; arquivada, só quando se pede por elas.
   * @param {any} pessoa @param {string} empresaId @param {{ arquivadas?: boolean }} [o] @returns {Promise<any[]>}
   */
  definicoes: async (pessoa, empresaId, { arquivadas = false } = {}) => (await getPrismaClient().definicao.findMany({
    where: { cliente_id: pessoa.clienteId, tipo: TIPO_AUTOMACAO, situacao: arquivadas ? 'arquivado' : { not: 'arquivado' } }, orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    select: { id: true, nome: true, situacao: true, versao: true, versao_teste: true, versao_real: true, acesso: true, rascunho: true, updatedAt: true },
  })).filter((d) => { const { empresas } = /** @type {any} */ (d.acesso ?? {}); return !Array.isArray(empresas) || empresas.includes(empresaId); })
    .map((d) => ({
      id: d.id, nome: d.nome, situacao: d.situacao, versao: d.versao, versao_teste: d.versao_teste, versao_real: d.versao_real, rascunho: d.rascunho, alterado_em: d.updatedAt.toISOString(),
    })),
  ligar,
  /**
   * Liga ou desliga pela definição: a que acabou de ser publicada ganha a linha desta fazenda na hora.
   * @param {any} contexto @param {{ clienteId: string, definicaoId: string, empresaId: string, ativo: boolean, operationId: string }} p
   */
  ligarPelaDefinicao: async (contexto, { clienteId, definicaoId, ...p }) => {
    await agendador.sincronizar({ cliente_id: clienteId, definicao_id: definicaoId });
    const linha = await getPrismaClient().automacao.findUnique({ where: { cliente_id_definicao_id_empresa_id: { cliente_id: clienteId, definicao_id: definicaoId, empresa_id: p.empresaId } }, select: { id: true, acao: true } });
    // Só em teste, fora do ar ou de outra fazenda: não há o que ligar.
    if (!linha || linha.acao !== 'regra' || (p.ativo && !(await REGRAS.publicadas(getPrismaClient())).some((r) => r.cliente_id === clienteId && r.id === definicaoId && (!r.empresas || r.empresas.includes(p.empresaId))))) throw naoPublicada();
    return ligar(contexto, { ...p, id: linha.id });
  },
  /** @param {any} pessoa @param {string} empresaId @param {string} id */
  historico: async (pessoa, empresaId, id) => {
    const prisma = getPrismaClient();
    const a = await prisma.automacao.findUnique({ where: { cliente_id_id: { cliente_id: pessoa.clienteId, id } }, select: { empresa_id: true, acao: true } });
    if (!a || a.empresa_id !== empresaId || a.acao !== 'regra') throw naoAchei();
    const linhas = await prisma.automacaoExecucao.findMany({ where: { cliente_id: pessoa.clienteId, automacao_id: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 });
    return linhas.map((e) => ({ id: e.id, versao: e.versao, resultado: e.resultado, fatos: e.fatos, encontradas: e.encontradas, avisos: e.avisos, propostas: e.propostas, duracao_ms: e.duracao_ms, erro: e.erro, em: e.createdAt.toISOString() }));
  },
});
