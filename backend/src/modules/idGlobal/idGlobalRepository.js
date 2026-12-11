/**
 * Repositório do ID Global (MAIKE-ID-GLOBAL).
 *
 * Toda escrita recebe o `tx` de quem chama: o número e o registro numerado
 * entram (ou voltam) juntos com o lançamento.
 *
 * A gravação é `INSERT … ON CONFLICT DO NOTHING` (`createMany` com
 * `skipDuplicates`), e quem decide se gravou é a CONTAGEM devolvida, nunca o
 * alvo de um P2002 (D-PROD-253: sob o papel de produção o alvo não chega). Uma
 * corrida pelo mesmo lançamento espera o desfecho da outra no índice único e
 * não grava nada; a releitura devolve a linha de quem ganhou.
 */

import { getPrismaClient } from '../../database/prismaClient.js';

/** Colunas públicas do registro (a resposta das rotas de leitura). */
export const SELECAO_PUBLICA = Object.freeze({
  id_global: true,
  entidade: true,
  registro_id: true,
  usuario_id: true,
  aparelho_id: true,
  createdAt: true,
});

/**
 * @typedef {{ cliente_id: string, id_global: number, entidade: string, registro_id: string,
 *   usuario_id: string|null, aparelho_id: string|null, request_id: string }} LinhaRegistroGlobal
 */

/**
 * Os registros já numerados de uma entidade, entre os ids dados.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string} entidade
 * @param {string[]} registroIds
 */
export const buscarNumeradosDaEntidade = async (tx, clienteId, entidade, registroIds) =>
  tx.registroGlobal.findMany({
    where: { cliente_id: clienteId, entidade, registro_id: { in: registroIds } },
    select: { entidade: true, registro_id: true, id_global: true },
  });

/**
 * Grava as linhas; as que já existem (mesmo lançamento) ficam como estão.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {LinhaRegistroGlobal[]} linhas
 * @returns {Promise<number>} quantas linhas foram gravadas de fato
 */
export const inserirSeAusentes = async (tx, linhas) => {
  // `id` é deliberadamente omitido: quem o produz é o @default(cuid()).
  const { count } = await tx.registroGlobal.createMany({ data: linhas, skipDuplicates: true });
  return count;
};

/**
 * Leitura pelo número, sempre dentro do tenant.
 * @param {string} clienteId
 * @param {number} idGlobal
 */
export const buscarPorNumero = async (clienteId, idGlobal) =>
  getPrismaClient().registroGlobal.findUnique({
    where: { cliente_id_id_global: { cliente_id: clienteId, id_global: idGlobal } },
    select: SELECAO_PUBLICA,
  });

/**
 * Leitura pelo lançamento (entidade + id), sempre dentro do tenant.
 * @param {string} clienteId
 * @param {string} entidade
 * @param {string} registroId
 */
export const buscarPorRegistro = async (clienteId, entidade, registroId) =>
  getPrismaClient().registroGlobal.findUnique({
    where: { cliente_id_entidade_registro_id: { cliente_id: clienteId, entidade, registro_id: registroId } },
    select: SELECAO_PUBLICA,
  });
