/**
 * Repositório de ModeloProcesso e das etapas dele (ATIVIDADES-B). Espelho do de TipoAtividade.
 */

import { getPrismaClient } from '../../database/prismaClient.js';

const SELECAO_ETAPA = Object.freeze({
  id: true,
  ordem: true,
  tipo_atividade_id: true,
  tipo_atividade_nome: true,
  dias_apos_anterior: true,
  observacao: true,
  tipoAtividade: { select: { ativo: true, vale_para: true, pede_produto: true } },
  // O modelo é só a atividade: não lê produto previsto (a tabela antiga dos produtos do modelo fica parada).
});

const SELECAO = Object.freeze({
  id: true,
  cliente_id: true,
  nome: true,
  vale_para: true,
  descricao: true,
  ativo: true,
  createdAt: true,
  updatedAt: true,
  etapas: { select: SELECAO_ETAPA, orderBy: { ordem: /** @type {const} */ ('asc') } },
});

/** @param {string} clienteId */
export const listarModelosProcesso = async (clienteId) => {
  const prisma = getPrismaClient();
  return prisma.modeloProcesso.findMany({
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
export const buscarModeloProcesso = async (clienteId, id, tx) => {
  const cliente = tx || getPrismaClient();
  return cliente.modeloProcesso.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    select: SELECAO,
  });
};

/**
 * @param {string} clienteId
 * @param {string} nomeNormalizado
 * @param {string} [ignorarId]
 * @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const existeModeloProcessoComNome = async (clienteId, nomeNormalizado, ignorarId, tx) => {
  const cliente = tx || getPrismaClient();
  const existente = await cliente.modeloProcesso.findFirst({
    where: { cliente_id: clienteId, nome: nomeNormalizado, ...(ignorarId ? { NOT: { id: ignorarId } } : {}) },
    select: { id: true },
  });
  return Boolean(existente);
};

/** Os tipos de atividade pedidos nas etapas, deste cliente. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string[]} ids */
export const buscarTiposAtividadeDasEtapas = async (tx, clienteId, ids) =>
  tx.tipoAtividade.findMany({
    where: { cliente_id: clienteId, id: { in: ids } },
    select: { id: true, nome: true, ativo: true, vale_para: true, pede_produto: true },
  });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} dados */
export const inserirModeloProcesso = async (tx, dados) => tx.modeloProcesso.create({ data: dados, select: { id: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {any} dados */
export const atualizarModeloProcessoPorId = async (tx, clienteId, id, dados) =>
  tx.modeloProcesso.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: dados, select: { id: true } });

/**
 * Troca a lista INTEIRA de etapas do modelo (dentro da transação de quem chama). O modelo é só a atividade: nada
 * de produto é gravado. Linhas antigas de produto previsto (de antes) saem junto com as etapas velhas (CASCADE).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} modeloId
 * @param {Array<{ordem: number, tipo_atividade_id: string, tipo_atividade_nome: string, dias_apos_anterior: number, observacao: string|null}>} etapas
 */
export const substituirEtapas = async (tx, clienteId, modeloId, etapas) => {
  await tx.modeloProcessoEtapa.deleteMany({ where: { cliente_id: clienteId, modelo_processo_id: modeloId } });
  await tx.modeloProcessoEtapa.createMany({
    data: etapas.map((etapa) => ({
      ordem: etapa.ordem,
      tipo_atividade_id: etapa.tipo_atividade_id,
      tipo_atividade_nome: etapa.tipo_atividade_nome,
      dias_apos_anterior: etapa.dias_apos_anterior,
      observacao: etapa.observacao,
      cliente_id: clienteId,
      modelo_processo_id: modeloId,
    })),
  });
};

/** As etapas saem junto (FK ON DELETE CASCADE). @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id */
export const excluirModeloProcessoPorId = async (tx, clienteId, id) =>
  tx.modeloProcesso.delete({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: { id: true } });

/** Quantas etapas de modelo usam este tipo de atividade. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} tipoAtividadeId */
export const contarEtapasComTipoAtividade = async (tx, clienteId, tipoAtividadeId) =>
  tx.modeloProcessoEtapa.count({ where: { cliente_id: clienteId, tipo_atividade_id: tipoAtividadeId } });

/** O nome novo do tipo de atividade vai para o cache das etapas. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} tipoAtividadeId @param {string} nome */
export const propagarNomeTipoAtividadeNasEtapas = async (tx, clienteId, tipoAtividadeId, nome) =>
  tx.modeloProcessoEtapa.updateMany({
    where: { cliente_id: clienteId, tipo_atividade_id: tipoAtividadeId },
    data: { tipo_atividade_nome: nome },
  });
