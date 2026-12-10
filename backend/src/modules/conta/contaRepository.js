/**
 * Repositório da exclusão de conta e de organização (D-PROD-512).
 *
 * Acesso a dado, sem regra de negócio. REGRA DE OURO: nada daqui apaga linha de
 * `Usuario`, de `Cliente` nem de registro da fazenda. O `Usuario` é ANONIMIZADO
 * (as FKs compostas de autoria dos lançamentos continuam apontando para ele) e
 * só duas famílias de linha são apagadas por serem DADO PESSOAL da própria
 * conta e não registro da fazenda: a `Permissao` individual dela. Nenhum
 * `deleteMany` toca dado da fazenda, e nenhum `onDelete: Cascade` é criado.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { revogarSessoesUsuario } from '../../shared/auth/sessaoEpoca.js';

export const NOME_ANONIMO = 'Usuário removido';
/** Hash que nenhum bcrypt confere: a conta nunca mais autentica. */
export const SENHA_HASH_INUTILIZAVEL = '!conta-excluida';
export const loginAnonimo = (usuarioId) => `removido-${usuarioId}`;

/** @param {import('@prisma/client').Prisma.TransactionClient} [tx] */
const dbDe = (tx) => tx || getPrismaClient();

/**
 * Trava as linhas dos administradores ATIVOS e não excluídos da organização
 * (`FOR UPDATE`), para dois administradores não se excluírem ao mesmo tempo e
 * a organização ficar sem nenhum. Devolve os ids.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @returns {Promise<string[]>}
 */
export const travarAdministradoresAtivos = async (tx, clienteId) => {
  const linhas = await tx.$queryRaw`SELECT "id" FROM "Usuario"
    WHERE "cliente_id" = ${clienteId} AND "papel_tenant" = 'administrador' AND "ativo" = true AND "excluido_em" IS NULL
    ORDER BY "id" FOR UPDATE`;
  return /** @type {{ id: string }[]} */ (linhas).map((l) => l.id);
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string} usuarioId
 */
export const buscarUsuarioDaConta = async (tx, clienteId, usuarioId) =>
  tx.usuario.findUnique({
    where: { cliente_id_id: { cliente_id: clienteId, id: usuarioId } },
    select: { id: true, cliente_id: true, login: true, ativo: true, papel_tenant: true, excluido_em: true },
  });

/**
 * Ids (e logins atuais) das contas da organização que ainda não foram excluídas.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 */
export const listarUsuariosNaoExcluidos = async (tx, clienteId) =>
  tx.usuario.findMany({
    where: { cliente_id: clienteId, excluido_em: null },
    select: { id: true, cliente_id: true, login: true, ativo: true, papel_tenant: true, excluido_em: true },
    orderBy: { id: 'asc' },
  });

/**
 * Cliente travado (`FOR UPDATE`) para a exclusão da organização ser serial.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 */
export const travarCliente = async (tx, clienteId) => {
  const linhas = await tx.$queryRaw`SELECT "id", "nome", "ativo", "excluido_em" FROM "Cliente" WHERE "id" = ${clienteId} FOR UPDATE`;
  return linhas[0] ?? null;
};

/**
 * Anonimiza UMA conta, dentro da transação de quem chama. Idempotente: conta já
 * excluída não é tocada.
 *
 *  - `Usuario` (a linha fica): nome, login, senha, `ativo`, troca pendente,
 *    `excluido_em` e a época das sessões;
 *  - `Permissao` individual da conta (chave `user_email = login`, com o nome de
 *    exibição): apagada — é preferência de menu da pessoa, não dado da fazenda;
 *  - `OperadorProdutoMaike`: só desativado (a auditoria do catálogo global o
 *    referencia por FK Restrict);
 *  - cópias do NOME da pessoa gravadas nos registros (apontamento, tarefa,
 *    responsável, comentário, anexo e histórico da tarefa) que têm o id do
 *    autor: o texto vira "Usuário removido"; o id, a linha e a FK ficam;
 *  - JSON da auditoria com nome/login da própria conta: as duas chaves saem.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{ id: string, cliente_id: string, login: string, excluido_em: Date|null }} usuario
 * @param {Date} agora
 * @returns {Promise<boolean>} `true` se anonimizou agora; `false` se já estava excluída
 */
export const anonimizarUsuario = async (tx, usuario, agora) => {
  if (usuario.excluido_em) return false;
  const { id, cliente_id: clienteId, login } = usuario;

  // Condicional na própria escrita: duas exclusões simultâneas não anonimizam duas vezes.
  const r = await tx.usuario.updateMany({
    where: { id, cliente_id: clienteId, excluido_em: null },
    data: {
      nome: NOME_ANONIMO,
      login: loginAnonimo(id),
      senha_hash: SENHA_HASH_INUTILIZAVEL,
      ativo: false,
      troca_senha_pendente: null,
      excluido_em: agora,
    },
  });
  if (r.count !== 1) return false;
  await revogarSessoesUsuario(tx, clienteId, id);

  const permissoes = await tx.permissao.findMany({
    where: { cliente_id: clienteId, user_email: { equals: login, mode: 'insensitive' } },
    select: { id: true },
  });
  const idsPermissao = permissoes.map((p) => p.id);
  if (idsPermissao.length > 0) {
    await tx.permissao.deleteMany({ where: { cliente_id: clienteId, id: { in: idsPermissao } } });
  }

  await tx.operadorProdutoMaike.updateMany({ where: { cliente_id: clienteId, usuario_id: id }, data: { ativo: false } });

  // Cópias do nome (só onde há o id do autor para casar com certeza).
  await tx.apontamentoAtividade.updateMany({ where: { cliente_id: clienteId, usuario_id: id }, data: { usuario_nome: NOME_ANONIMO } });
  await tx.tarefaResponsavel.updateMany({ where: { cliente_id: clienteId, usuario_id: id }, data: { usuario_nome: NOME_ANONIMO } });
  await tx.comentarioTarefa.updateMany({ where: { cliente_id: clienteId, autor_id: id }, data: { autor_nome: NOME_ANONIMO } });
  await tx.anexoTarefa.updateMany({ where: { cliente_id: clienteId, autor_id: id }, data: { autor_nome: NOME_ANONIMO } });
  await tx.historicoLancamentoTarefa.updateMany({ where: { cliente_id: clienteId, autor_id: id }, data: { autor_nome: NOME_ANONIMO } });
  await tx.lancamentoTarefa.updateMany({ where: { cliente_id: clienteId, responsavel_id: id }, data: { responsavel: NOME_ANONIMO } });

  // Auditoria: tira só as chaves pessoais do JSON; a linha, o ator e a ação ficam.
  await tx.$executeRaw`UPDATE "AuditLog" SET
      "dados_anteriores" = CASE WHEN jsonb_typeof("dados_anteriores") = 'object' THEN "dados_anteriores" - 'nome' - 'login' - 'user_email' - 'user_nome' ELSE "dados_anteriores" END,
      "dados_novos" = CASE WHEN jsonb_typeof("dados_novos") = 'object' THEN "dados_novos" - 'nome' - 'login' - 'user_email' - 'user_nome' ELSE "dados_novos" END
    WHERE "cliente_id" = ${clienteId}
      AND (("entidade" = 'Usuario' AND "entidade_id" = ${id})
        OR ("entidade" = 'Permissao' AND "entidade_id" = ANY(${idsPermissao}::text[])))`;
  return true;
};

/**
 * Marca a organização como excluída (inativa). O incremento da época das
 * sessões é feito por quem chama (`revogarSessoesCliente`).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {Date} agora
 */
export const marcarClienteExcluido = async (tx, clienteId, agora) =>
  tx.cliente.update({ where: { id: clienteId }, data: { ativo: false, excluido_em: agora }, select: { id: true } });

/** Contagem de administradores ativos (leitura simples, para testes e telas). */
export const contarAdministradoresAtivos = async (clienteId, tx) =>
  dbDe(tx).usuario.count({ where: { cliente_id: clienteId, papel_tenant: 'administrador', ativo: true, excluido_em: null } });
