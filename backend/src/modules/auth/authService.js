/**
 * Regra de autenticação.
 *
 * Decisões que este arquivo materializa:
 *
 *  - o cliente HTTP envia **apenas** `login` e `senha`. O `cliente_id` é
 *    **resultado** da autenticação (via linha do `Usuario`), nunca entrada —
 *    é essa inversão que impede tenant vindo do payload (D-PROD-33);
 *  - a mensagem de falha é a mesma para usuário inexistente, login ambíguo,
 *    usuário inativo e senha errada. Distinguir os casos entrega oráculo de
 *    enumeração;
 *  - a comparação de senha roda mesmo quando o usuário não existe, contra um
 *    hash descartável. Sem isso, o tempo de resposta separa "usuário existe" de
 *    "não existe" e o oráculo volta pelo relógio.
 */

import bcrypt from 'bcryptjs';

import { env } from '../../config/env.js';
import { AppError } from '../../shared/errors/AppError.js';
import { PAPEL_ADMIN_TENANT } from '../../shared/auth/exigirAdminTenant.js';
import { buscarDonoDeOrganizacaoNaLixeira, buscarPapelENomeTenant, buscarPapelTenant, buscarUsuarioAtivoPorLogin } from './authRepository.js';
import { DIA_MS, DIAS_NA_LIXEIRA } from '../lixeira/lixeiraTipos.js';
import { epocaDe } from '../../shared/auth/sessaoEpoca.js';

/** Custo do bcrypt. 10 é o equilíbrio usual entre segurança e latência. */
const BCRYPT_ROUNDS = 10;

/**
 * Hash com o mesmo custo do real, usado quando não há usuário. Comparar contra
 * ele mantém o tempo de resposta constante.
 */
const HASH_DESCARTAVEL = bcrypt.hashSync('__sem_usuario__', BCRYPT_ROUNDS);

/** Mensagem única para toda falha de credencial. */
const FALHA_DE_CREDENCIAL = 'credenciais inválidas';

export const gerarSenhaHash = async (senha) => bcrypt.hash(senha, BCRYPT_ROUNDS);

/** Confere uma senha contra o hash gravado (troca da própria senha, PR145-R4). */
export const senhaConfereComHash = async (senha, hash) =>
  typeof senha === 'string' && typeof hash === 'string' && hash ? bcrypt.compare(senha, hash) : false;

/**
 * @param {{login?: unknown, senha?: unknown}} entrada
 */
const normalizarEntrada = (entrada) => {
  const bruto = typeof entrada?.login === 'string' ? entrada.login.trim() : '';
  return {
    login: bruto ? bruto.toLowerCase() : '',
    senha: typeof entrada?.senha === 'string' ? entrada.senha : '',
  };
};

/** @param {string} login */
const donoNaLixeira = (login) => buscarDonoDeOrganizacaoNaLixeira(login, new Date(Date.now() - DIAS_NA_LIXEIRA * DIA_MS));

/** @param {{ cliente: { nome: string, excluido_em: Date|null } }} dono */
const organizacaoNaLixeira = (dono) =>
  new AppError('ORGANIZACAO_NA_LIXEIRA', 'esta organização foi excluída e ainda pode ser restaurada', {
    details: { organizacao_nome: dono.cliente.nome, pode_voltar_ate: new Date(Number(dono.cliente.excluido_em) + DIAS_NA_LIXEIRA * DIA_MS).toISOString() },
  });

/**
 * D-PROD-730 — login e senha do dono da organização excluída, para restaurá-la. A mesma recusa do login para tudo o mais.
 * @param {{ login?: unknown, senha?: unknown }} entrada
 * @returns {Promise<{ clienteId: string, usuarioId: string }>}
 */
export const autenticarDonoNaLixeira = async (entrada) => {
  const { login, senha } = normalizarEntrada(entrada);
  const dono = login ? await donoNaLixeira(login) : null;
  const confere = await bcrypt.compare(senha || ' ', dono?.senha_hash || HASH_DESCARTAVEL);
  if (!dono || !senha || !confere) throw new AppError('AUTH_INVALID_CREDENTIALS', FALHA_DE_CREDENCIAL);
  return { clienteId: dono.cliente_id, usuarioId: dono.id };
};

/**
 * Autentica e devolve o material do `auth_context`.
 *
 * @param {{login?: unknown, senha?: unknown}} entrada
 * `trocaSenhaPendente` (S04-P2): a senha conferiu, mas é a temporária do
 * primeiro acesso. Quem chama NÃO pode emitir a sessão normal nesse caso.
 *
 * `aoRecusar` (D-PROD-703): recebe a conta quando ela existe e a senha não conferiu, para a trilha. O erro é o mesmo nos
 * dois casos e não leva a conta.
 * @param {{ aoRecusar?: (conta: { clienteId: string, usuarioId: string }) => void }} [opcoes]
 *
 * @returns {Promise<{clienteId: string, usuarioId: string, login: string, nome: string, clienteSessaoEpoca: number, usuarioSessaoEpoca: number, trocaSenhaPendente: boolean}>}
 */
export const autenticar = async (entrada, opcoes = {}) => {
  const { login, senha } = normalizarEntrada(entrada);

  if (!login || !senha) {
    throw new AppError('AUTH_INVALID_CREDENTIALS', FALHA_DE_CREDENCIAL);
  }

  const usuario = await buscarUsuarioAtivoPorLogin(login);

  // D-PROD-730: o dono da organização excluída que ainda pode voltar. Só quem acerta a senha dele fica sabendo.
  const naLixeira = usuario ? null : await donoNaLixeira(login);

  // Roda sempre — inclusive sem usuário — para não vazar existência pelo tempo.
  const hashParaComparar = usuario?.senha_hash || naLixeira?.senha_hash || HASH_DESCARTAVEL;
  const senhaConfere = await bcrypt.compare(senha, hashParaComparar);

  if (naLixeira && senhaConfere) throw organizacaoNaLixeira(naLixeira);
  if (!usuario || !senhaConfere) {
    if (usuario) opcoes.aoRecusar?.({ clienteId: usuario.cliente_id, usuarioId: usuario.id });
    throw new AppError('AUTH_INVALID_CREDENTIALS', FALHA_DE_CREDENCIAL);
  }

  return {
    clienteId: usuario.cliente_id,
    usuarioId: usuario.id,
    login: usuario.login,
    nome: usuario.nome,
    clienteSessaoEpoca: epocaDe(usuario.cliente.sessao_epoca),
    usuarioSessaoEpoca: epocaDe(usuario.sessao_epoca),
    trocaSenhaPendente: usuario.troca_senha_pendente === true,
  };
};

/**
 * Payload do token. Carrega identidade, nunca senha nem hash.
 *
 * S04-P1: também as épocas de sessão do cliente e da conta lidas no login.
 * `app.autenticar` compara com o banco a cada requisição; qualquer diferença
 * (suspensão, desativação, troca de senha ou de papel depois do login) recusa
 * o token para sempre.
 *
 * @param {{clienteId: string, usuarioId: string, login: string, clienteSessaoEpoca: number, usuarioSessaoEpoca: number}} identidade
 */
export const montarPayloadDeSessao = ({ clienteId, usuarioId, login, clienteSessaoEpoca, usuarioSessaoEpoca }) => ({
  cliente_id: clienteId,
  usuario_id: usuarioId,
  login,
  cliente_sessao_epoca: clienteSessaoEpoca,
  usuario_sessao_epoca: usuarioSessaoEpoca,
});

/**
 * Validade do token. Com "Manter conectado" (D-PROD-136) usa
 * `AUTH_TOKEN_TTL_LEMBRAR` (padrão 30 dias); sem, `AUTH_TOKEN_TTL` (8 h).
 *
 * @param {{ lembrar?: boolean }} [opcoes]
 */
export const ttlDaSessao = (opcoes = {}) => (opcoes?.lembrar === true ? env.authTokenTtlLembrar : env.authTokenTtl);

/**
 * A conta é administradora da fazenda? Só para a interface decidir o menu;
 * a autorização real continua em cada rota (`exigirAdminTenant`).
 *
 * @param {{clienteId: string, usuarioId: string}} auth
 */
export const ehAdministradorDaFazenda = async ({ clienteId, usuarioId }) =>
  (await buscarPapelTenant(clienteId, usuarioId)) === PAPEL_ADMIN_TENANT;

/**
 * O que `/auth/contexto` diz da conta além do token: o papel (só para o menu) e o nome de exibição.
 * Relido do banco a cada chamada; conta inativa ou inexistente não tem papel nem nome.
 *
 * @param {{clienteId: string, usuarioId: string}} auth
 * @returns {Promise<{administrador_fazenda: boolean, nome: string}>}
 */
export const dadosDaContaNoContexto = async ({ clienteId, usuarioId }) => {
  const usuario = await buscarPapelENomeTenant(clienteId, usuarioId);
  return {
    administrador_fazenda: usuario?.papel_tenant === PAPEL_ADMIN_TENANT,
    nome: typeof usuario?.nome === 'string' ? usuario.nome : '',
  };
};
