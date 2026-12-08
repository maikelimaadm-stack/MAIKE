/**
 * Repositório do Processo na área e das etapas dele (ATIVIDADES-C). Espelho do de ModeloProcesso.
 * ATIVIDADES-D: a situação da etapa e os apontamentos dela (o que foi feito em cada dia).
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

const SELECAO_APONTAMENTO = Object.freeze({
  id: true,
  processo_area_etapa_id: true,
  data: true,
  quantidade: true,
  medido_em: true,
  concluiu_etapa: true,
  observacao: true,
  usuario_id: true,
  usuario_nome: true,
  createdAt: true,
});

/** A etapa do processo com a situação, a unidade do tipo de atividade e os apontamentos (ATIVIDADES-D). */
const SELECAO_ETAPA_DO_PROCESSO = Object.freeze({
  ...SELECAO_ETAPA,
  situacao: true,
  data_conclusao: true,
  motivo_pulo: true,
  tipoAtividade: { select: { medido_em: true } },
  apontamentos: {
    select: SELECAO_APONTAMENTO,
    orderBy: [{ data: /** @type {const} */ ('asc') }, { createdAt: /** @type {const} */ ('asc') }, { id: /** @type {const} */ ('asc') }],
  },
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
  etapas: { select: SELECAO_ETAPA_DO_PROCESSO, orderBy: { ordem: /** @type {const} */ ('asc') } },
});

/**
 * ATIVIDADES-D: situação vazia (etapa criada antes da coluna existir) é PENDENTE.
 * @template {Record<string, any>|null} P @param {P} processo @returns {P}
 */
const comSituacaoDaEtapa = (processo) =>
  processo && Array.isArray(processo.etapas)
    ? { ...processo, etapas: processo.etapas.map((etapa) => ({ ...etapa, situacao: etapa.situacao ?? 'PENDENTE' })) }
    : processo;

/** @param {string} clienteId @param {{empresa_id?: string}} [filtros] */
export const listarProcessosArea = async (clienteId, filtros = {}) => {
  const prisma = getPrismaClient();
  const registros = await prisma.processoArea.findMany({
    where: { cliente_id: clienteId, ...(filtros.empresa_id ? { empresa_id: filtros.empresa_id } : {}) },
    orderBy: [{ data_inicio: 'desc' }, { area_nome: 'asc' }, { id: 'asc' }],
    select: SELECAO,
  });
  return registros.map(comSituacaoDaEtapa);
};

/**
 * @param {string} clienteId @param {string} id @param {import('@prisma/client').Prisma.TransactionClient} [tx]
 */
export const buscarProcessoArea = async (clienteId, id, tx) => {
  const cliente = tx || getPrismaClient();
  return comSituacaoDaEtapa(await cliente.processoArea.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: SELECAO }));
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
    data: etapas.map((etapa) => ({ ...etapa, situacao: 'PENDENTE', cliente_id: dados.cliente_id, processo_area_id: id })),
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

// ---------------------------------------------------------------------------
// ATIVIDADES-D — apontamentos e situação da etapa.
// ---------------------------------------------------------------------------

/**
 * Trava o processo (FOR UPDATE) para os comandos de um mesmo processo serem um de cada vez: a situação das etapas e a
 * do processo são recalculadas a partir do que está gravado, sem corrida.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id
 */
export const travarProcessoArea = async (tx, clienteId, id) => {
  await tx.$queryRaw`SELECT id FROM "ProcessoArea" WHERE cliente_id = ${clienteId} AND id = ${id} FOR UPDATE`;
};

/** O fuso das fazendas, para o "hoje" da lista. @param {string} clienteId @param {string[]} empresaIds */
export const buscarFusosDasEmpresas = async (clienteId, empresaIds) =>
  getPrismaClient().empresa.findMany({ where: { cliente_id: clienteId, id: { in: empresaIds } }, select: { id: true, fuso_horario: true } });

/** O nome de quem lança. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} usuarioId */
export const buscarNomeDoUsuario = async (tx, clienteId, usuarioId) =>
  tx.usuario.findFirst({ where: { cliente_id: clienteId, id: usuarioId }, select: { nome: true, login: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} dados */
export const inserirApontamento = async (tx, dados) => tx.apontamentoAtividade.create({ data: dados, select: { id: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {any} dados */
export const atualizarApontamentoPorId = async (tx, clienteId, id, dados) =>
  tx.apontamentoAtividade.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: dados, select: { id: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id */
export const excluirApontamentoPorId = async (tx, clienteId, id) =>
  tx.apontamentoAtividade.delete({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: { id: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {any} dados */
export const atualizarEtapaPorId = async (tx, clienteId, id, dados) =>
  tx.processoAreaEtapa.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: dados, select: { id: true } });

/** Quantos apontamentos o processo tem. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} processoId */
export const contarApontamentosDoProcesso = async (tx, clienteId, processoId) =>
  tx.apontamentoAtividade.count({ where: { cliente_id: clienteId, etapa: { processo_area_id: processoId } } });
