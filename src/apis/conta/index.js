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

/** Exclui a organização inteira (só o dono; o servidor confere o nome). */
export const excluirOrganizacao = (nomeOrganizacao) => {
  const contexto = ctx('excluirOrganizacao');
  assertArgument(typeof nomeOrganizacao === 'string' && nomeOrganizacao.trim().length > 0, 'nome_organizacao', contexto);
  return runProviderCall(
    () => nativeRequest('/conta/organizacao/excluir', { method: 'POST', body: { nome_organizacao: nomeOrganizacao }, autenticado: true }, contexto),
    contexto
  );
};
