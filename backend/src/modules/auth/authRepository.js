/**
 * Repositório de autenticação.
 *
 * Camada de acesso a dado, sem regra de negócio. Duas buscas, e as duas são
 * deliberadamente estreitas. Desde a simplificação do login (D-PROD-32), quem
 * entra informa só `login` e `senha`; o tenant vem do `Usuario` encontrado.
 *
 * `buscarUsuarioPorLogin` permanece para bootstrap e testes que já conhecem o
 * tenant. `buscarUsuarioAtivoPorLogin` resolve o par login+senha na entrada.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { igualSemCaixa } from '../../shared/prisma/textoIgual.js';

/**
 * @param {string} codigo identificador operacional do tenant
 */
export const buscarClientePorCodigo = async (codigo) => {
  const prisma = getPrismaClient();
  return prisma.cliente.findUnique({
    where: { codigo },
    select: { id: true, codigo: true, nome: true, ativo: true },
  });
};

/**
 * @param {string} clienteId tenant já resolvido
 * @param {string} login
 */
export const buscarUsuarioPorLogin = async (clienteId, login) => {
  const prisma = getPrismaClient();
  return prisma.usuario.findUnique({
    where: { cliente_id_login: { cliente_id: clienteId, login } },
    select: {
      id: true,
      cliente_id: true,
      nome: true,
      login: true,
      senha_hash: true,
      ativo: true,
    },
  });
};

const SELECAO_LOGIN = Object.freeze({
  id: true,
  cliente_id: true,
  nome: true,
  login: true,
  senha_hash: true,
  ativo: true,
  // S04-P1: as épocas atuais vão para o JWT (lidas do banco, nunca do cliente).
  sessao_epoca: true,
  cliente: { select: { sessao_epoca: true } },
  // S04-P2: senha temporária ainda não trocada → só a sessão restrita.
  troca_senha_pendente: true,
});

/**
 * Usuário ativo cujo login coincide, com cliente ativo.
 *
 * Devolve `null` quando não há match **ou** quando há ambiguidade (dois tenants
 * com o mesmo login). Ambos casos viram "credenciais inválidas" no service —
 * sem oráculo de enumeração.
 *
 * @param {string} login
 */
export const buscarUsuarioAtivoPorLogin = async (login) => {
  const prisma = getPrismaClient();
  const loginNormalizado = login.trim().toLowerCase();
  if (!loginNormalizado) return null;

  const candidatos = await prisma.usuario.findMany({
    where: {
      login: igualSemCaixa(loginNormalizado),
      ativo: true,
      cliente: { ativo: true },
    },
    select: SELECAO_LOGIN,
    take: 2,
  });

  if (candidatos.length !== 1) return null;
  return candidatos[0];
};

/**
 * D-PROD-730 — o DONO de organização excluída que ainda está no prazo de voltar atrás (as outras contas já saíram).
 * @param {string} login @param {Date} excluidaDepoisDe
 */
export const buscarDonoDeOrganizacaoNaLixeira = async (login, excluidaDepoisDe) => {
  const loginNormalizado = login.trim().toLowerCase();
  if (!loginNormalizado) return null;
  const candidatos = await getPrismaClient().usuario.findMany({
    where: {
      login: igualSemCaixa(loginNormalizado),
      ativo: true,
      excluido_em: null,
      cliente: { ativo: false, excluido_em: { gt: excluidaDepoisDe } },
    },
    select: { id: true, cliente_id: true, senha_hash: true, cliente: { select: { nome: true, excluido_em: true, dono_usuario_id: true } } },
    take: 2,
  });
  return candidatos.length === 1 && candidatos[0].cliente.dono_usuario_id === candidatos[0].id ? candidatos[0] : null;
};

/**
 * @param {string} clienteId
 * @param {string} usuarioId
 */
export const buscarUsuarioAtivoPorId = async (clienteId, usuarioId) => {
  const prisma = getPrismaClient();
  return prisma.usuario.findFirst({
    where: { id: usuarioId, cliente_id: clienteId, ativo: true },
    select: { id: true, cliente_id: true, nome: true, login: true, ativo: true },
  });
};

/**
 * Papel da conta NA FAZENDA, lido do registro atual (PR147, D-PROD-77).
 *
 * Só informa a interface (menu); quem autoriza continua sendo o backend, a
 * cada ação, em `exigirAdminTenant`.
 *
 * @param {string} clienteId
 * @param {string} usuarioId
 */
export const buscarPapelTenant = async (clienteId, usuarioId) => {
  const prisma = getPrismaClient();
  const usuario = await prisma.usuario.findFirst({
    where: { id: usuarioId, cliente_id: clienteId, ativo: true },
    select: { papel_tenant: true },
  });
  return usuario?.papel_tenant ?? null;
};

/**
 * Papel e nome da conta ativa, para `/auth/contexto` (a interface mostra o nome no topo e em Minha conta).
 * Mesmo filtro de `buscarPapelTenant`: tenant e usuário vêm do token.
 */
export const buscarPapelENomeTenant = async (clienteId, usuarioId) => {
  const prisma = getPrismaClient();
  return prisma.usuario.findFirst({
    where: { id: usuarioId, cliente_id: clienteId, ativo: true },
    select: { papel_tenant: true, nome: true },
  });
};
