/**
 * Repositório da exclusão de conta e de organização (D-PROD-512).
 *
 * Acesso a dado, sem regra de negócio. REGRA DE OURO: nada daqui apaga linha de
 * `Usuario`, de `Cliente` nem de registro da organização. O `Usuario` é ANONIMIZADO
 * (as FKs compostas de autoria dos lançamentos continuam apontando para ele) e
 * só duas famílias de linha são apagadas por serem DADO PESSOAL da própria
 * conta e não registro da organização: a `Permissao` individual dela. Nenhum
 * `deleteMany` toca dado da organização, e nenhum `onDelete: Cascade` é criado.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { revogarSessoesUsuario } from '../../shared/auth/sessaoEpoca.js';
import { igualSemCaixa } from '../../shared/prisma/textoIgual.js';
import { NOME_ANONIMO } from './copiasDoNome.js';

export { NOME_ANONIMO };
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
 *    exibição): apagada — é preferência de menu da pessoa, não dado da organização;
 *  - `OperadorProdutoMaike`: só desativado (a auditoria do catálogo global o
 *    referencia por FK Restrict);
 *  - cópias do NOME da pessoa gravadas nos registros (apontamento, tarefa,
 *    responsável, comentário, anexo e histórico da tarefa) que têm o id do
 *    autor: o texto vira "Usuário removido"; o id, a linha e a FK ficam;
 *  - JSON da auditoria com nome/login da própria conta: as duas chaves saem.
 *
 * As demais cópias (máquinas, manutenção, medições, estoque, tarefa sem id, retratos em JSON) saem depois, numa passada
 * só para todas as contas removidas: `removerCopiasDoNome` (`copiasDoNome.js`, D-PROD-700).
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
    where: { cliente_id: clienteId, user_email: igualSemCaixa(login) },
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

/** D-PROD-730 — a organização volta a abrir (as sessões de antes continuam mortas). @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId */
export const reabrirCliente = async (tx, clienteId) =>
  tx.cliente.update({ where: { id: clienteId }, data: { ativo: true, excluido_em: null }, select: { id: true } });

/** Contagem de administradores ativos (leitura simples, para testes e telas). */
export const contarAdministradoresAtivos = async (clienteId, tx) =>
  dbDe(tx).usuario.count({ where: { cliente_id: clienteId, papel_tenant: 'administrador', ativo: true, excluido_em: null } });

/**
 * Dono EFETIVO da organização, com auto-cura (MAIKE-DONO-ORGANIZACAO). Chamar DENTRO da transação.
 *
 * O dono é `Cliente.dono_usuario_id` quando esse usuário é do MESMO cliente, está ativo e não foi excluído. Senão (coluna
 * nula, usuário desativado, excluído ou de outro cliente) é o primeiro administrador ativo e não excluído, por `createdAt`
 * do usuário com desempate por id. Quando o gravado difere do efetivo, o efetivo é gravado aqui (idempotente, condicional
 * ao valor lido: duas curas simultâneas não se pisam). Sem nenhum administrador ativo devolve `null` e não grava.
 *
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @returns {Promise<{ id: string, nome: string } | null>}
 */
export const obterDonoEfetivo = async (tx, clienteId) => {
  const cliente = await tx.cliente.findUnique({ where: { id: clienteId }, select: { dono_usuario_id: true } });
  if (!cliente) return null;
  const gravado = cliente.dono_usuario_id ?? null;
  if (gravado) {
    const dono = await tx.usuario.findFirst({
      where: { id: gravado, cliente_id: clienteId, ativo: true, excluido_em: null },
      select: { id: true, nome: true },
    });
    if (dono) return dono;
  }
  const efetivo = await tx.usuario.findFirst({
    where: { cliente_id: clienteId, papel_tenant: 'administrador', ativo: true, excluido_em: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true, nome: true },
  });
  if (efetivo && efetivo.id !== gravado) {
    await tx.cliente.updateMany({ where: { id: clienteId, dono_usuario_id: gravado }, data: { dono_usuario_id: efetivo.id } });
  }
  return efetivo;
};

/**
 * Usuários que podem receber a propriedade: ativos e não excluídos da organização, menos o próprio dono.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string} donoId
 */
export const listarCandidatosAoDono = async (tx, clienteId, donoId) =>
  tx.usuario.findMany({
    where: { cliente_id: clienteId, ativo: true, excluido_em: null, id: { not: donoId } },
    select: { id: true, nome: true, papel_tenant: true },
    orderBy: [{ nome: 'asc' }, { id: 'asc' }],
  });

/**
 * Promove a conta a administrador (se ainda não for) e grava o novo dono, na transação de quem chama. Condicional na
 * própria escrita: só toca conta ainda ativa e não excluída. A promoção troca o papel, então a época das sessões da
 * conta sobe (S04-P1).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {{ id: string, papel_tenant: string }} destino
 * @returns {Promise<{ promovido: boolean } | null>} `null` se a conta deixou de ser elegível
 */
export const gravarNovoDono = async (tx, clienteId, destino) => {
  const promovido = destino.papel_tenant !== 'administrador';
  const r = await tx.usuario.updateMany({
    where: { id: destino.id, cliente_id: clienteId, ativo: true, excluido_em: null },
    data: promovido ? { papel_tenant: 'administrador' } : { ativo: true },
  });
  if (r.count !== 1) return null;
  if (promovido) await revogarSessoesUsuario(tx, clienteId, destino.id);
  await tx.cliente.update({ where: { id: clienteId }, data: { dono_usuario_id: destino.id }, select: { id: true } });
  return { promovido };
};
