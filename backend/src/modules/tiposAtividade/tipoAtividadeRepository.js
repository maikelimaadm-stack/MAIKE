/**
 * Repositório de TipoAtividade (ATIVIDADES-A). Espelho do de TipoTarefa.
 */

import { getPrismaClient } from '../../database/prismaClient.js';

const SELECAO = Object.freeze({
  id: true,
  cliente_id: true,
  nome: true,
  grupo_atividade_id: true,
  grupo_atividade_nome: true,
  vale_para: true,
  medido_em: true,
  pede_produto: true,
  pede_maquina: true,
  pede_mao_de_obra: true,
  tem_carencia: true,
  dias_carencia: true,
  descricao: true,
  ativo: true,
  createdAt: true,
  updatedAt: true,
});

/** @param {string} clienteId */
export const listarTiposAtividade = async (clienteId) => {
  const prisma = getPrismaClient();
  return prisma.tipoAtividade.findMany({
    where: { cliente_id: clienteId },
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    select: SELECAO,
  });
};

/**
 * @param {string} clienteId
 * @param {string} id
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const buscarTipoAtividade = async (clienteId, id, tx) => {
  const cliente = tx || getPrismaClient();
  return cliente.tipoAtividade.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    select: SELECAO,
  });
};

/**
 * @param {string} clienteId
 * @param {string} grupoId
 * @param {string} nomeNormalizado
 * @param {string} [ignorarId]
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const existeTipoAtividadeComNomeNoGrupo = async (clienteId, grupoId, nomeNormalizado, ignorarId, tx) => {
  const cliente = tx || getPrismaClient();
  const existente = await cliente.tipoAtividade.findFirst({
    where: {
      cliente_id: clienteId,
      grupo_atividade_id: grupoId,
      nome: nomeNormalizado,
      ...(ignorarId ? { NOT: { id: ignorarId } } : {}),
    },
    select: { id: true },
  });
  return Boolean(existente);
};

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} dados */
export const inserirTipoAtividade = async (tx, dados) => tx.tipoAtividade.create({ data: dados, select: SELECAO });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {any} dados */
export const atualizarTipoAtividadePorId = async (tx, clienteId, id, dados) =>
  tx.tipoAtividade.update({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    data: dados,
    select: SELECAO,
  });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id */
export const excluirTipoAtividadePorId = async (tx, clienteId, id) =>
  tx.tipoAtividade.delete({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    select: SELECAO,
  });

/** Quantos tipos de tarefa "geram" este tipo de atividade. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id */
export const contarTiposTarefaLigados = async (tx, clienteId, id) =>
  tx.tipoTarefa.count({ where: { cliente_id: clienteId, tipo_atividade_id: id } });

/** O nome novo vai para o cache dos tipos de tarefa ligados. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {string} nome */
export const propagarNomeTipoAtividade = async (tx, clienteId, id, nome) =>
  tx.tipoTarefa.updateMany({
    where: { cliente_id: clienteId, tipo_atividade_id: id },
    data: { tipo_atividade_nome: nome },
  });

/** O nome novo do grupo vai para o cache dos tipos de atividade dele. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} grupoId @param {string} nomeGrupo */
export const propagarNomeGrupoNosTiposAtividade = async (tx, clienteId, grupoId, nomeGrupo) =>
  tx.tipoAtividade.updateMany({
    where: { cliente_id: clienteId, grupo_atividade_id: grupoId },
    data: { grupo_atividade_nome: nomeGrupo },
  });

/** Quantos tipos de atividade moram no grupo. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} grupoId */
export const contarTiposAtividadeDoGrupo = async (tx, clienteId, grupoId) =>
  tx.tipoAtividade.count({ where: { cliente_id: clienteId, grupo_atividade_id: grupoId } });
