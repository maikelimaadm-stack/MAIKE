/**
 * Senha e segurança da conta (D-PROD-534).
 *
 * Três ações, todas com o tenant e o ator vindos do `auth_context` (nunca do
 * corpo), todas numa transação com a auditoria, e nenhuma devolve senha ou hash:
 *
 *  - `redefinirSenhaDeUsuario`: o ADMINISTRADOR ATIVO da organização (relido do
 *    banco, `exigirAdminTenant`) define a senha nova de OUTRA conta da mesma
 *    organização. A senha nova vem duas vezes e segue a regra do cadastro
 *    (8 a 512 caracteres). Todas as sessões daquela conta caem (época +1).
 *    A própria senha não é redefinida por aqui: ela se troca em Minha conta,
 *    com a senha atual;
 *  - `alterarPropriaSenha`: qualquer conta logada troca a PRÓPRIA senha com a
 *    senha atual conferida no servidor. As outras sessões caem; a deste
 *    aparelho continua, com um token novo que a rota assina com a época nova;
 *  - `sairDosOutrosAparelhos`: encerra as outras sessões da própria conta
 *    (época +1) e devolve a época nova para a rota assinar o token deste
 *    aparelho.
 *
 * Época com CAS: as duas ações da própria conta só avançam a época se ela ainda
 * é a do token que fez o pedido. Uma revogação concorrente (o administrador
 * desativou a conta, trocou a senha) vence: o pedido recebe 401 e nenhum token
 * novo nasce de uma sessão que já tinha morrido.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError, tenantContextRequired, usuarioNotFound } from '../../shared/errors/AppError.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { atorDoTenant, exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { avancarEpocaDaSessaoAtual, revogarSessoesUsuario } from '../../shared/auth/sessaoEpoca.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { buscarUsuario } from '../usuarios/usuarioRepository.js';
import { obterDonoEfetivo } from '../conta/contaRepository.js';
import { gerarSenhaHash, senhaConfereComHash } from './authService.js';

/** Mesma regra do cadastro de conta (`usuarioRoutes`, `senha`/`nova_senha`). */
export const SENHA_MINIMA = 8;
export const SENHA_MAXIMA = 512;

const invalida = (field, message, reason) =>
  new AppError('REQUEST_VALIDATION_FAILED', message, { details: { field, ...(reason ? { reason } : {}) } });

const sessaoEncerrada = () => tenantContextRequired('sessão encerrada; entre novamente');

/**
 * Senha nova + confirmação. Devolve a senha nova validada.
 * @param {{nova_senha?: unknown, confirmacao_senha?: unknown}} entrada
 */
const exigirSenhaNovaConfirmada = (entrada) => {
  const nova = typeof entrada?.nova_senha === 'string' ? entrada.nova_senha : '';
  const confirmacao = typeof entrada?.confirmacao_senha === 'string' ? entrada.confirmacao_senha : '';
  if (nova.length < SENHA_MINIMA || nova.length > SENHA_MAXIMA) {
    throw invalida('nova_senha', `a nova senha precisa ter de ${SENHA_MINIMA} a ${SENHA_MAXIMA} caracteres`);
  }
  if (nova !== confirmacao) throw invalida('confirmacao_senha', 'a confirmação não é igual à nova senha', 'confirmacao_diferente');
  return nova;
};

export const MENSAGEM_SO_DONO_SENHA_DO_DONO = 'Só o dono da organização muda a senha do dono.';
export const MENSAGEM_DONO_NAO_DESATIVADO =
  'O dono da organização não pode ser desativado por outra conta. Para sair, ele transfere a propriedade antes.';

/**
 * D-PROD-647 — outro administrador não desativa o dono. Sem esta barreira, com o dono inativo
 * `obterDonoEfetivo` passava a propriedade sozinha ao próximo administrador ativo. 403 `CONTA_APENAS_DONO`.
 * Chamar DENTRO da transação da mudança.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{clienteId: string, usuarioId: string}} auth
 * @param {string} alvoId
 */
export const exigirQueNaoDesativeODono = async (tx, auth, alvoId) => {
  if (alvoId === auth.usuarioId) return;
  const dono = await obterDonoEfetivo(tx, auth.clienteId);
  if (dono?.id === alvoId) throw new AppError('CONTA_APENAS_DONO', MENSAGEM_DONO_NAO_DESATIVADO);
};

/**
 * A conta alvo é o dono da organização e quem pede não é ele? Então 403
 * `CONTA_APENAS_DONO`. Vale para a redefinição e para o PATCH antigo de senha.
 * Chamar DENTRO da transação da mudança.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {{clienteId: string, usuarioId: string}} auth
 * @param {string} alvoId
 */
export const exigirQueNaoSejaODonoDeOutro = async (tx, auth, alvoId) => {
  if (alvoId === auth.usuarioId) return;
  const dono = await obterDonoEfetivo(tx, auth.clienteId);
  if (dono?.id === alvoId) throw new AppError('CONTA_APENAS_DONO', MENSAGEM_SO_DONO_SENHA_DO_DONO);
};

/**
 * O administrador redefine a senha de outra conta da organização.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id conta alvo
 * @param {{nova_senha?: unknown, confirmacao_senha?: unknown}} entrada
 */
export const redefinirSenhaDeUsuario = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  // 403 antes de qualquer consulta ao id: quem não administra não descobre nada.
  await exigirAdminTenant(contexto);
  if (id === auth.usuarioId) {
    throw invalida('id', 'para trocar a sua própria senha, use Minha conta, com a senha atual', 'propria_conta');
  }
  const nova = exigirSenhaNovaConfirmada(entrada);
  const senha_hash = await gerarSenhaHash(nova);

  await getPrismaClient().$transaction(async (tx) => {
    // Relido na transação: uma revogação do papel concorrente vale.
    await exigirAdminTenant(contexto, tx);
    // Só a própria organização: outra organização ou id inexistente = 404.
    const alvo = await buscarUsuario(auth.clienteId, id, tx);
    if (!alvo || alvo.excluido_em) throw usuarioNotFound();
    // D-PROD-534: a senha do dono só o próprio dono muda (em Minha conta).
    await exigirQueNaoSejaODonoDeOutro(tx, auth, id);
    // D-PROD-534: a senha que o administrador definiu é provisória: no próximo
    // acesso a pessoa escolhe a dela (o fluxo do primeiro acesso, S04-P2).
    await tx.usuario.update({
      where: { cliente_id_id: { cliente_id: auth.clienteId, id } },
      data: { senha_hash, troca_senha_pendente: true },
      select: { id: true },
    });
    await revogarSessoesUsuario(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'Usuario',
        entidadeId: id,
        dadosNovos: { senha_redefinida: true, troca_senha_pendente: true, sessoes_revogadas: true, origem: 'redefinicao_pelo_administrador' },
      },
      tx
    );
  });

  return { senha_redefinida: true, sessoes_encerradas: true, troca_senha_no_proximo_acesso: true };
};

/**
 * A conta troca a própria senha (Minha conta). Devolve a época nova da conta,
 * para a rota assinar o token deste aparelho.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{cliente: number, usuario: number}} epocas as do token que pediu
 * @param {{senha_atual?: unknown, nova_senha?: unknown, confirmacao_senha?: unknown}} entrada
 * @returns {Promise<{usuarioSessaoEpoca: number}>}
 */
export const alterarPropriaSenha = async (contexto, epocas, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const conta = await atorDoTenant(contexto);
  if (!conta?.ativo) throw sessaoEncerrada();

  const atual = typeof entrada?.senha_atual === 'string' ? entrada.senha_atual : '';
  if (!(await senhaConfereComHash(atual, conta.senha_hash))) {
    throw new AppError('USUARIO_SENHA_ATUAL_INVALIDA', 'senha atual incorreta');
  }
  const nova = exigirSenhaNovaConfirmada(entrada);
  if (nova === atual) throw invalida('nova_senha', 'a nova senha precisa ser diferente da senha atual', 'igual_a_atual');
  const senha_hash = await gerarSenhaHash(nova);

  return getPrismaClient().$transaction(async (tx) => {
    // CAS no hash lido: duas trocas ao mesmo tempo não se sobrescrevem.
    const r = await tx.usuario.updateMany({
      where: { id: auth.usuarioId, cliente_id: auth.clienteId, ativo: true, senha_hash: conta.senha_hash },
      data: { senha_hash },
    });
    if (r.count !== 1) {
      throw new AppError('CONCURRENCY_CONFLICT', 'a senha mudou enquanto o pedido era feito; entre novamente');
    }
    const usuarioSessaoEpoca = await avancarEpocaDaSessaoAtual(tx, auth.clienteId, auth.usuarioId, epocas.usuario);
    if (usuarioSessaoEpoca === null) throw sessaoEncerrada();
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'Usuario',
        entidadeId: auth.usuarioId,
        dadosNovos: { senha_alterada: true, outras_sessoes_revogadas: true, origem: 'minha_conta_alterar_senha' },
      },
      tx
    );
    return { usuarioSessaoEpoca };
  });
};

/**
 * Encerra as sessões dos outros aparelhos da própria conta.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{cliente: number, usuario: number}} epocas as do token que pediu
 * @returns {Promise<{usuarioSessaoEpoca: number}>}
 */
export const sairDosOutrosAparelhos = async (contexto, epocas) => {
  const auth = exigirAuthContext(contexto?.auth);
  return getPrismaClient().$transaction(async (tx) => {
    const usuarioSessaoEpoca = await avancarEpocaDaSessaoAtual(tx, auth.clienteId, auth.usuarioId, epocas.usuario);
    if (usuarioSessaoEpoca === null) throw sessaoEncerrada();
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'Usuario',
        entidadeId: auth.usuarioId,
        dadosNovos: { outras_sessoes_revogadas: true, origem: 'minha_conta_sair_outros_aparelhos' },
      },
      tx
    );
    return { usuarioSessaoEpoca };
  });
};
