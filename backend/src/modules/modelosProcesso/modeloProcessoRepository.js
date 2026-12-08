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
  // ATIVIDADES-E1: os produtos previstos da etapa, com a dose por ha.
  produtos: {
    select: { id: true, ordem: true, produto_id: true, dose_por_ha: true, produto: { select: { nome_produto: true, unidade_principal_estoque: true, ativo: true, empresa_id: true } } },
    orderBy: { ordem: /** @type {const} */ ('asc') },
  },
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

/** ATIVIDADES-E1: os produtos pedidos nas etapas, deste cliente. @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string[]} ids */
export const buscarProdutosDasEtapas = async (tx, clienteId, ids) =>
  ids.length ? tx.produto.findMany({ where: { cliente_id: clienteId, id: { in: ids } }, select: { id: true, ativo: true } }) : [];

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {any} dados */
export const inserirModeloProcesso = async (tx, dados) => tx.modeloProcesso.create({ data: dados, select: { id: true } });

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} id @param {any} dados */
export const atualizarModeloProcessoPorId = async (tx, clienteId, id, dados) =>
  tx.modeloProcesso.update({ where: { cliente_id_id: { cliente_id: clienteId, id } }, data: dados, select: { id: true } });

/**
 * Troca a lista INTEIRA de etapas do modelo (dentro da transação de quem chama). Os produtos previstos saem junto
 * (CASCADE) e voltam com as etapas novas (ATIVIDADES-E1).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} modeloId
 * @param {Array<{ordem: number, tipo_atividade_id: string, tipo_atividade_nome: string, dias_apos_anterior: number, observacao: string|null, produtos?: Array<{ordem: number, produto_id: string, dose_por_ha: string}>}>} etapas
 */
/** A etapa sem a lista de produtos (que vai para a tabela própria). @param {Record<string, any>} etapa */
const semProdutos = (etapa) => {
  const copia = { ...etapa };
  delete copia.produtos;
  return copia;
};

export const substituirEtapas = async (tx, clienteId, modeloId, etapas) => {
  await tx.modeloProcessoEtapa.deleteMany({ where: { cliente_id: clienteId, modelo_processo_id: modeloId } });
  const comProdutos = etapas.some((etapa) => etapa.produtos?.length);
  if (!comProdutos) {
    await tx.modeloProcessoEtapa.createMany({
      data: etapas.map((etapa) => ({ ...semProdutos(etapa), cliente_id: clienteId, modelo_processo_id: modeloId })),
    });
    return;
  }
  const linhas = [];
  for (const { produtos = [], ...etapa } of etapas) {
    const { id } = await tx.modeloProcessoEtapa.create({ data: { ...etapa, cliente_id: clienteId, modelo_processo_id: modeloId }, select: { id: true } });
    for (const produto of produtos) linhas.push({ ...produto, cliente_id: clienteId, modelo_processo_etapa_id: id });
  }
  if (linhas.length) await tx.modeloProcessoEtapaProduto.createMany({ data: linhas });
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
