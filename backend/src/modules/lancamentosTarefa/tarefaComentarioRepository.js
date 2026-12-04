/**
 * D-PROD-392 — repositório dos responsáveis, comentários e anexos da tarefa.
 * Tenant sempre do auth_context (quem chama passa o `clienteId` da autenticação).
 */

import { getPrismaClient } from '../../database/prismaClient.js';

/** Ordem crescente (literal, para o tipo do Prisma). */
const ASC = /** @type {const} */ ('asc');

/** @typedef {import('@prisma/client').Prisma.TransactionClient} Tx */

export const SELECAO_ANEXO = Object.freeze({
  id: true,
  cliente_id: true,
  empresa_id: true,
  tarefa_id: true,
  comentario_id: true,
  tipo: true,
  url: true,
  nome: true,
  duracao_segundos: true,
  tamanho_bytes: true,
  mime: true,
  autor_id: true,
  autor_nome: true,
  createdAt: true,
  updatedAt: true,
});

export const SELECAO_COMENTARIO = Object.freeze({
  id: true,
  cliente_id: true,
  empresa_id: true,
  tarefa_id: true,
  autor_id: true,
  autor_nome: true,
  texto: true,
  createdAt: true,
  updatedAt: true,
  anexos: { select: SELECAO_ANEXO, orderBy: [{ createdAt: ASC }, { id: ASC }] },
});

// ── Responsáveis ──

/** @param {Tx} tx @param {string} clienteId @param {string} tarefaId */
export const listarResponsaveisDaTarefa = (tx, clienteId, tarefaId) =>
  tx.tarefaResponsavel.findMany({
    where: { cliente_id: clienteId, tarefa_id: tarefaId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, usuario_id: true, usuario_nome: true },
  });

/** @param {Tx} tx @param {string} clienteId @param {string} tarefaId @param {string} usuarioId */
export const ehResponsavelDaTarefa = async (tx, clienteId, tarefaId, usuarioId) =>
  (await tx.tarefaResponsavel.count({ where: { cliente_id: clienteId, tarefa_id: tarefaId, usuario_id: usuarioId } })) > 0;

/** @param {Tx} tx @param {Array<Record<string, unknown>>} linhas */
export const inserirResponsaveis = (tx, linhas) => tx.tarefaResponsavel.createMany({ data: /** @type {any} */ (linhas) });

/** @param {Tx} tx @param {string} clienteId @param {string} tarefaId @param {string[]} usuarioIds */
export const removerResponsaveis = (tx, clienteId, tarefaId, usuarioIds) =>
  tx.tarefaResponsavel.deleteMany({ where: { cliente_id: clienteId, tarefa_id: tarefaId, usuario_id: { in: usuarioIds } } });

/**
 * Usuários do tenant com estes ids (nome do cadastro).
 * @param {Tx} tx @param {string} clienteId @param {string[]} ids
 */
export const buscarUsuariosDoTenant = (tx, clienteId, ids) =>
  tx.usuario.findMany({ where: { cliente_id: clienteId, id: { in: ids } }, select: { id: true, nome: true, login: true } });

/**
 * Nome de quem está fazendo (a conta do auth_context, no mesmo tenant).
 * @param {Tx} tx @param {string} clienteId @param {string} usuarioId
 */
export const buscarNomeDoAutor = (tx, clienteId, usuarioId) =>
  tx.usuario.findFirst({ where: { cliente_id: clienteId, id: usuarioId }, select: { nome: true, login: true } });

// ── Comentários ──

/** @param {string} clienteId @param {string} tarefaId */
export const listarComentariosDaTarefa = (clienteId, tarefaId) =>
  getPrismaClient().comentarioTarefa.findMany({
    where: { cliente_id: clienteId, tarefa_id: tarefaId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: SELECAO_COMENTARIO,
  });

/** O comentário pelo id em QUALQUER tenant (só para decidir o id do aparelho). @param {Tx} tx @param {string} id */
export const buscarComentarioPorIdEmQualquerTenant = (tx, id) =>
  tx.comentarioTarefa.findUnique({ where: { id }, select: SELECAO_COMENTARIO });

/** @param {Tx} tx @param {Record<string, unknown>} dados */
export const inserirComentario = (tx, dados) => tx.comentarioTarefa.create({ data: /** @type {any} */ (dados), select: { id: true } });

/** @param {Tx} tx @param {string} clienteId @param {string} id */
export const buscarComentario = (tx, clienteId, id) =>
  tx.comentarioTarefa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: SELECAO_COMENTARIO });

// ── Anexos ──

/** @param {Tx} tx @param {string} clienteId @param {string} tarefaId */
export const contarAnexosDaTarefa = (tx, clienteId, tarefaId) =>
  tx.anexoTarefa.count({ where: { cliente_id: clienteId, tarefa_id: tarefaId } });

/** @param {Tx} tx @param {Record<string, unknown>} dados */
export const inserirAnexo = (tx, dados) => tx.anexoTarefa.create({ data: /** @type {any} */ (dados), select: SELECAO_ANEXO });

/** @param {Tx} tx @param {string} clienteId @param {string} tarefaId @param {string} id */
export const buscarAnexoDaTarefa = (tx, clienteId, tarefaId, id) =>
  tx.anexoTarefa.findFirst({ where: { cliente_id: clienteId, tarefa_id: tarefaId, id }, select: SELECAO_ANEXO });

/** @param {Tx} tx @param {string} clienteId @param {string} id */
export const excluirAnexoPorId = (tx, clienteId, id) =>
  tx.anexoTarefa.delete({ where: { cliente_id_id: { cliente_id: clienteId, id } }, select: { id: true } });

/**
 * D-PROD-436 — as inclusões desta pessoa como responsável na janela (desde, ate], com o resumo da tarefa.
 * @param {string} clienteId @param {string} usuarioId @param {Date} desde @param {Date} ate @param {number} limite
 */
export const listarInclusoesComoResponsavel = (clienteId, usuarioId, desde, ate, limite) =>
  getPrismaClient().tarefaResponsavel.findMany({
    where: { cliente_id: clienteId, usuario_id: usuarioId, createdAt: { gt: desde, lte: ate } },
    orderBy: [{ createdAt: ASC }, { id: ASC }],
    take: limite,
    select: {
      createdAt: true,
      tarefa: { select: { id: true, titulo: true, area_nome: true, data_prevista: true, hora_prevista: true, status: true } },
    },
  });

