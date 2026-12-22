/** API de exclusão de conta e de organização (D-PROD-512). Sempre autenticada; o tenant vem da sessão. */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { runProviderCall, assertArgument } from '../_core/normalizeApiError.js';

const RESOURCE = 'Conta';
const ctx = (operation) => ({ operation, resource: RESOURCE });

/** O que a tela precisa saber antes de pedir a exclusão (papel, último administrador, nome a digitar). */
export const getSituacaoDaExclusao = () =>
  runProviderCall(
    () => nativeRequest('/conta/exclusao', { method: 'GET', autenticado: true }, ctx('getSituacaoDaExclusao')),
    ctx('getSituacaoDaExclusao')
  );

/** Exclui a PRÓPRIA conta (o servidor confere a palavra EXCLUIR). */
export const excluirMinhaConta = (confirmar) => {
  const contexto = ctx('excluirMinhaConta');
  assertArgument(typeof confirmar === 'string' && confirmar.trim().length > 0, 'confirmar', contexto);
  return runProviderCall(
    () => nativeRequest('/conta/excluir', { method: 'POST', body: { confirmar }, autenticado: true }, contexto),
    contexto
  );
};

/**
 * Resposta do servidor à transferência: o novo dono e se o destino foi promovido a administrador.
 * @typedef {{ dono?: { id?: string, nome?: string } | null, destino_promovido_a_administrador?: boolean }} RespostaTransferirPropriedade
 */

/**
 * Transfere a propriedade da organização (só o dono). Confirma com o nome da organização.
 * @returns {Promise<RespostaTransferirPropriedade>}
 */
export const transferirPropriedade = (usuarioDestinoId, nomeOrganizacao) => {
  const contexto = ctx('transferirPropriedade');
  assertArgument(typeof usuarioDestinoId === 'string' && usuarioDestinoId.trim().length > 0, 'usuario_destino_id', contexto);
  assertArgument(typeof nomeOrganizacao === 'string' && nomeOrganizacao.trim().length > 0, 'nome_organizacao', contexto);
  return runProviderCall(
    () =>
      nativeRequest(
        '/conta/organizacao/transferir-propriedade',
        { method: 'POST', body: { usuario_destino_id: usuarioDestinoId, nome_organizacao: nomeOrganizacao }, autenticado: true },
        contexto
      ),
    contexto
  );
};

/**
 * Exclui a organização inteira (só o dono; o servidor confere o nome).
 * @param {string} nomeOrganizacao
 * @param {{ guardar30Dias?: boolean }} [opcoes] guardada, o dono pode voltar atrás em 30 dias (D-PROD-735)
 */
export const excluirOrganizacao = (nomeOrganizacao, { guardar30Dias = false } = {}) => {
  const contexto = ctx('excluirOrganizacao');
  assertArgument(typeof nomeOrganizacao === 'string' && nomeOrganizacao.trim().length > 0, 'nome_organizacao', contexto);
  return runProviderCall(
    () => nativeRequest('/conta/organizacao/excluir', { method: 'POST', body: { nome_organizacao: nomeOrganizacao, ...(guardar30Dias ? { guardar_30_dias: true } : {}) }, autenticado: true }, contexto),
    contexto
  );
};

/**
 * O dono volta atrás dentro dos 30 dias. Sem sessão (a organização está fechada): o servidor confere login e senha.
 * @param {{ login: string, senha: string }} credenciais
 */
export const restaurarOrganizacao = ({ login, senha }) => {
  const contexto = ctx('restaurarOrganizacao');
  assertArgument(typeof login === 'string' && login.trim().length > 0, 'login', contexto);
  assertArgument(typeof senha === 'string' && senha.length > 0, 'senha', contexto);
  return runProviderCall(() => nativeRequest('/conta/organizacao/restaurar', { method: 'POST', body: { login, senha } }, contexto), contexto);
};

/**
 * D-PROD-759 — o WhatsApp do MAK IA nesta conta. `ligado: false` = desligado ou fora do piloto; `simulado` = só o
 * simulador responde. Nos dois a tela diz que ainda não está disponível e não oferece código.
 * @typedef {{ id: string, canal: string, numero: string|null, ligado_em: string, ultimo_uso_em: string|null, empresa_id: string|null, avisos: 'nenhum'|'criticos'|'todos' }} NumeroLigado
 * @returns {Promise<{ ligado: boolean, simulado: boolean, numero_do_canal: string|null, vinculos: NumeroLigado[] }>}
 */
export const getWhatsappDaConta = () => {
  const contexto = ctx('getWhatsappDaConta');
  return /** @type {any} */ (runProviderCall(() => nativeRequest('/conta/whatsapp', { method: 'GET', autenticado: true }, contexto), contexto));
};

/** O código que a pessoa manda pelo WhatsApp; vale uma vez. @returns {Promise<{ codigo: string, expira_em: string, vale_segundos: number }>} */
export const pedirCodigoDoWhatsapp = () => {
  const contexto = ctx('pedirCodigoDoWhatsapp');
  return /** @type {any} */ (runProviderCall(() => nativeRequest('/conta/whatsapp/codigo', { method: 'POST', body: {}, autenticado: true }, contexto), contexto));
};

/** @param {string} id @param {'nenhum'|'criticos'|'todos'} avisos */
export const escolherAvisosDoWhatsapp = (id, avisos) => {
  const contexto = ctx('escolherAvisosDoWhatsapp');
  assertArgument(typeof id === 'string' && id.length > 0, 'id', contexto);
  return runProviderCall(() => nativeRequest(`/conta/whatsapp/${encodeURIComponent(id)}/avisos`, { method: 'PUT', body: { avisos }, autenticado: true }, contexto), contexto);
};

/** @param {string} id */
export const desligarNumeroDoWhatsapp = (id) => {
  const contexto = ctx('desligarNumeroDoWhatsapp');
  assertArgument(typeof id === 'string' && id.length > 0, 'id', contexto);
  return runProviderCall(() => nativeRequest(`/conta/whatsapp/${encodeURIComponent(id)}`, { method: 'DELETE', autenticado: true }, contexto), contexto);
};
