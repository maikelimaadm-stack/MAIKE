/** As automações por regra de uma fazenda: ver o andamento, ligar, desligar e ver o histórico das rodadas. */
import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { recomeco } from './agendador.js';
import { emGravacao } from './gravacao.js';
import { REGRAS } from './regrasPublicadas.js';

const naoAchei = () => new AppError('PLATAFORMA_NAO_ENCONTRADO', 'automação não encontrada', { details: { motivo: 'automacao_nao_encontrada' } });
const iso = (/** @type {Date|null} */ d) => d?.toISOString() ?? null;
const publica = (/** @type {any} */ a) => ({ id: a.id, definicao_id: a.definicao_id, versao: a.definicao_versao, nome: a.nome, ativo: a.ativo, publicada_por: a.criado_por, ultima_em: iso(a.ultima_em), proxima_em: a.ativo ? iso(a.proxima_em) : null, falhas: a.falhas, ultimo_erro: a.ultimo_erro, valendo_agora: Object.keys(a.situacoes).length });

export const regrasDaFazenda = Object.freeze({
  /** @param {any} pessoa @param {string} empresaId @returns {Promise<Array<ReturnType<typeof publica> & { documento: any }>>} */
  listar: async (pessoa, empresaId) => {
    const prisma = getPrismaClient();
    const linhas = await prisma.automacao.findMany({ where: { cliente_id: pessoa.clienteId, empresa_id: empresaId, acao: 'regra' }, orderBy: [{ nome: 'asc' }, { id: 'asc' }] });
    return Promise.all(linhas.map(async (a) => ({ ...publica(a), documento: await REGRAS.documento(prisma, a.cliente_id, /** @type {string} */ (a.definicao_id), /** @type {number} */ (a.definicao_versao)) })));
  },
  /** @param {any} contexto @param {{ id: string, empresaId: string, ativo: boolean, operationId: string }} p */
  ligar: async (contexto, { id, empresaId, ativo, operationId }) => (await emGravacao(contexto, ({ tx, acesso, umaVezSo, anotar }) => umaVezSo('automacao.regra.ligar', operationId, { id, empresaId, ativo }, async () => {
    const onde = { cliente_id_id: { cliente_id: acesso.clienteId, id } };
    const atual = await tx.automacao.findUnique({ where: onde });
    if (!atual || atual.empresa_id !== empresaId || atual.acao !== 'regra') throw naoAchei();
    // Religar a que alguém desligou recomeça do agora: o que aconteceu com ela desligada não dispara de uma vez.
    const doc = ativo && !atual.ativo ? await REGRAS.documento(tx, atual.cliente_id, atual.definicao_id, atual.definicao_versao) : null;
    if (ativo && !atual.ativo && !doc?.quando) throw naoAchei();
    const nova = await tx.automacao.update({ where: onde, data: { ativo, ...(doc ? await recomeco(tx, atual, doc.quando, new Date()) : {}) } });
    await anotar({ acao: ativo ? 'automacao.ligar' : 'automacao.desligar', entidade: 'Automacao', id, antes: { ativo: atual.ativo }, depois: { ativo } });
    return publica(nova);
  }))).resposta,
  /** @param {any} pessoa @param {string} empresaId @param {string} id */
  historico: async (pessoa, empresaId, id) => {
    const prisma = getPrismaClient();
    const a = await prisma.automacao.findUnique({ where: { cliente_id_id: { cliente_id: pessoa.clienteId, id } }, select: { empresa_id: true, acao: true } });
    if (!a || a.empresa_id !== empresaId || a.acao !== 'regra') throw naoAchei();
    const linhas = await prisma.automacaoExecucao.findMany({ where: { cliente_id: pessoa.clienteId, automacao_id: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 });
    return linhas.map((e) => ({ id: e.id, versao: e.versao, resultado: e.resultado, fatos: e.fatos, encontradas: e.encontradas, avisos: e.avisos, propostas: e.propostas, duracao_ms: e.duracao_ms, erro: e.erro, em: e.createdAt.toISOString() }));
  },
});
