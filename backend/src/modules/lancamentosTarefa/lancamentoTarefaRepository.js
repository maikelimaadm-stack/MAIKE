/**
 * Repositório de LancamentoTarefa (P5.3, D-PROD-49).
 */

import { getPrismaClient } from '../../database/prismaClient.js';

/** Ordem crescente (literal, para o tipo do Prisma). */
const ASC = /** @type {const} */ ('asc');

const SELECAO = Object.freeze({
  id: true,
  cliente_id: true,
  empresa_id: true,
  titulo: true,
  descricao: true,
  tipo: true,
  tipo_tarefa_id: true,
  tipo_tarefa_nome: true,
  grupo_atividade_id: true,
  grupo_atividade_nome: true,
  solicitante: true,
  data_pedido: true,
  setor_nome: true,
  prioridade: true,
  status: true,
  data_prevista: true,
  data_inicio: true,
  data_conclusao: true,
  area_id: true,
  area_nome: true,
  posicao_id: true,
  // Etapa 5 (D-PROD-412): o nome do grupo vem do próprio grupo (as colunas lote_id/lote_nome não são mais lidas).
  posicao: { select: { nome: true } },
  ponto_suplementacao_id: true,
  coordenadas: true,
  responsavel_id: true,
  responsavel: true,
  responsavel_geral: true,
  observacoes: true,
  observacoes_conclusao: true,
  fotos: true,
  anexos_urls: true,
  // D-PROD-392 — prazo com hora, tempo trabalhado, responsáveis (ordem de inclusão) e as contagens.
  hora_prevista: true,
  trabalhado_segundos: true,
  em_andamento_desde: true,
  responsaveis: {
    select: { usuario_id: true, usuario_nome: true },
    orderBy: [{ createdAt: ASC }, { id: ASC }],
  },
  _count: { select: { comentarios: true, anexos: true } },
  createdAt: true,
  updatedAt: true,
});

/** D-PROD-392 — a seleção pública da tarefa (a sincronização incremental usa a mesma). */
export const SELECAO_LANCAMENTO_TAREFA = SELECAO;

/**
 * D-PROD-392 — o fuso de cada fazenda do tenant (para "atrasada"), numa leitura só.
 * @param {string} clienteId @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 * @returns {Promise<Map<string, string|null>>}
 */
export const fusosDasEmpresas = async (clienteId, tx) => {
  const cliente = tx || getPrismaClient();
  const empresas = await cliente.empresa.findMany({ where: { cliente_id: clienteId }, select: { id: true, fuso_horario: true } });
  return new Map(empresas.map((e) => [e.id, e.fuso_horario ?? null]));
};

/**
 * D-PROD-392 — o fuso de uma fazenda (null quando não há fuso ou a empresa não existe).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} empresaId
 */
export const fusoDaEmpresaDaTarefa = async (tx, clienteId, empresaId) => {
  const empresa = await tx.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } }, select: { fuso_horario: true } });
  return empresa?.fuso_horario ?? null;
};

/**
 * D-PROD-392 — trava a tarefa até o fim da transação (ações, responsáveis, fotos somadas).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id
 */
export const travarLancamento = (tx, clienteId, id) =>
  tx.$queryRaw`SELECT id FROM "LancamentoTarefa" WHERE cliente_id = ${clienteId} AND id = ${id} FOR UPDATE`;

/** @param {string} clienteId */
export const listarLancamentos = async (clienteId) => {
  const prisma = getPrismaClient();
  return prisma.lancamentoTarefa.findMany({
    where: { cliente_id: clienteId },
    orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    select: SELECAO,
  });
};

/**
 * @param {string} clienteId
 * @param {string} id
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const buscarLancamento = async (clienteId, id, tx) => {
  const cliente = tx || getPrismaClient();
  return cliente.lancamentoTarefa.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    select: SELECAO,
  });
};

/**
 * D-PROD-319: lê pelo id em QUALQUER tenant, só para decidir a criação com o id do aparelho
 * (`criarComIdDoAparelho`); nada daqui vai para a resposta de outro tenant.
 * @param {string} id
 */
export const buscarLancamentoPorIdEmQualquerTenant = async (id) =>
  getPrismaClient().lancamentoTarefa.findUnique({ where: { id }, select: { ...SELECAO, cliente_id: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {object} dados */
export const inserirLancamento = async (tx, dados) =>
  tx.lancamentoTarefa.create({ data: dados, select: SELECAO });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
export const atualizarLancamentoPorId = async (tx, clienteId, id, dados) =>
  tx.lancamentoTarefa.update({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    data: dados,
    select: SELECAO,
  });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
export const excluirLancamentoPorId = async (tx, clienteId, id) =>
  tx.lancamentoTarefa.delete({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    select: { id: true },
  });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
export const propagarNomeTipoTarefa = async (tx, clienteId, tipoId, nomeTipo) =>
  tx.lancamentoTarefa.updateMany({
    where: { cliente_id: clienteId, tipo_tarefa_id: tipoId },
    data: { tipo_tarefa_nome: nomeTipo },
  });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
export const propagarNomeGrupoAtividade = async (tx, clienteId, grupoId, nomeGrupo) =>
  tx.lancamentoTarefa.updateMany({
    where: { cliente_id: clienteId, grupo_atividade_id: grupoId },
    data: { grupo_atividade_nome: nomeGrupo },
  });

/**
 * Renomeação de setor nas tarefas (REF-03, D-PROD-137). A tarefa não tem
 * `setor_id`: o `setor_nome` dela é o da ÁREA no momento em que a área foi
 * atribuída (lancamentoTarefaService `aplicarCachesDeFk`). O vínculo verificável
 * é, portanto, a área: só tarefa cuja área é DESTE setor e que ainda carrega o
 * nome antigo acompanha. Casar só pelo nome reescrevia o setor homônimo de
 * outra empresa (o tenant inteiro) e o da mesma empresa — `Setor.nome` não é
 * único. Tarefa sem área não tem vínculo e fica como está.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {{setorId: string, nomeAntigo: string, nomeNovo: string}} renomeacao
 */
export const propagarSetorNome = async (tx, clienteId, { setorId, nomeAntigo, nomeNovo }) =>
  tx.lancamentoTarefa.updateMany({
    where: { cliente_id: clienteId, setor_nome: nomeAntigo, area: { is: { cliente_id: clienteId, setor_id: setorId } } },
    data: { setor_nome: nomeNovo },
  });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
export const contarPorTipoTarefa = async (tx, clienteId, tipoId) =>
  tx.lancamentoTarefa.count({ where: { cliente_id: clienteId, tipo_tarefa_id: tipoId } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx */
export const contarPorGrupoAtividade = async (tx, clienteId, grupoId) =>
  tx.lancamentoTarefa.count({ where: { cliente_id: clienteId, grupo_atividade_id: grupoId } });
