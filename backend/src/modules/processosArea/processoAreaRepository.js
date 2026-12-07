/**
 * Repositório do Processo na área e das etapas dele (ATIVIDADES-C). Espelho do de ModeloProcesso.
 */

import { getPrismaClient } from '../../database/prismaClient.js';

const SELECAO_ETAPA = Object.freeze({
  id: true,
  ordem: true,
  tipo_atividade_id: true,
  tipo_atividade_nome: true,
  dias_apos_anterior: true,
  observacao: true,
});

const SELECAO = Object.freeze({
  id: true,
  cliente_id: true,
  empresa_id: true,
  area_id: true,
  area_nome: true,
  modelo_processo_id: true,
  modelo_processo_nome: true,
  data_inicio: true,
  area_trabalhada_ha: true,
  situacao: true,
  motivo_cancelamento: true,
  observacao: true,
  createdAt: true,
  updatedAt: true,
  // O setor e o tamanho são lidos da área agora (o setor da lista e o teto da área trabalhada).
  area: { select: { setor_id: true, setor_nome: true, tamanho_hectares: true } },
  etapas: { select: SELECAO_ETAPA, orderBy: { ordem: /** @type {const} */ ('asc') } },
});

/** @param {string} clienteId @param {{empresa_id?: string}} [filtros] */
export const listarProcessosArea = async (clienteId, filtros = {}) => {
  const prisma = getPrismaClient();
  return prisma.processoArea.findMany({
    where: { cliente_id: clienteId, ...(filtros.empresa_id ? { empresa_id: filtros.empresa_id } : {}) },
    orderBy: [{ data_inicio: 'desc' }, { area_nome: 'asc' }, { id: 'asc' }],
    select: SELECAO,
  });
};

/**
 * @param {string} clienteId @param {string} id @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const buscarProcessoArea = async (clienteId, id, tx) => {
  const cliente = tx || getPrismaClient();
  return cliente.processoArea.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: SELECAO });
};

/**
 * O modelo com as etapas e o estado do tipo de atividade de cada uma.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id
 */
export const buscarModeloParaAplicar = async (tx, clienteId, id) =>
  tx.modeloProcesso.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id } },
    select: {
      id: true,
      nome: true,
      vale_para: true,
      ativo: true,
      etapas: {
        select: { ...SELECAO_ETAPA, tipoAtividade: { select: { ativo: true, nome: true } } },
        orderBy: { ordem: 'asc' },
      },
    },
  });

/** As áreas pedidas, deste cliente. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string[]} ids */
export const buscarAreasParaAplicar = async (tx, clienteId, ids) =>
  tx.areaPastagem.findMany({
    where: { cliente_id: clienteId, id: { in: ids } },
    select: { id: true, nome: true, empresa_id: true, ativo: true, tipo_cultura: true, tamanho_hectares: true },
  });

/** O tamanho atual do pasto. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} areaId */
export const buscarTamanhoDaArea = async (tx, clienteId, areaId) =>
  tx.areaPastagem.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id: areaId } },
    select: { tamanho_hectares: true },
  });

/**
 * Os processos ABERTOS destas áreas (no máximo 1 por área).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string[]} areaIds
 */
export const buscarAbertosDasAreas = async (tx, clienteId, areaIds) =>
  tx.processoArea.findMany({
    where: { cliente_id: clienteId, area_id: { in: areaIds }, situacao: 'ABERTO' },
    select: { id: true, area_id: true, area_nome: true, modelo_processo_nome: true, data_inicio: true },
  });

/**
 * Cria o processo com as etapas (dentro da transação de quem chama).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} dados
 * @param {Array<{ordem: number, tipo_atividade_id: string, tipo_atividade_nome: string, dias_apos_anterior: number, observacao: string|null}>} etapas
 */
export const inserirProcessoArea = async (tx, dados, etapas) => {
  const { id } = await tx.processoArea.create({ data: dados, select: { id: true } });
  await tx.processoAreaEtapa.createMany({
    data: etapas.map((etapa) => ({ ...etapa, cliente_id: dados.cliente_id, processo_area_id: id })),
  });
  return id;
};

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {any} dados */
export const atualizarProcessoAreaPorId = async (tx, clienteId, id, dados) =>
  tx.processoArea.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: dados, select: { id: true } });

/** As etapas saem junto (FK ON DELETE CASCADE). @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id */
export const excluirProcessoAreaPorId = async (tx, clienteId, id) =>
  tx.processoArea.delete({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: { id: true } });

/** Quantos processos usam este modelo. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} modeloId */
export const contarProcessosDoModelo = async (tx, clienteId, modeloId) =>
  tx.processoArea.count({ where: { cliente_id: clienteId, modelo_processo_id: modeloId } });

/** Quantos processos estão nesta área. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} areaId */
export const contarProcessosDaArea = async (tx, clienteId, areaId) =>
  tx.processoArea.count({ where: { cliente_id: clienteId, area_id: areaId } });
