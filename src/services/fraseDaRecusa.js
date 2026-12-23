/** O que dizer quando uma parte do MAK Studio não conseguiu falar com o servidor, ou foi recusada (D-PROD-778). */
import { API_ERROR_CODES, getApiErrorMessage, hasApiErrorCode } from '@/apis/_core/ApiError';
import { t } from '@/lib/i18n';

/** O código que o servidor deu para a recusa. @param {unknown} erro @returns {string|null} */
export const motivoDaRecusa = (erro) => { const c = /** @type {any} */ (erro)?.cause?.code; return typeof c === 'string' ? c : null; };
export const passouDoLimite = (/** @type {unknown} */ erro) => motivoDaRecusa(erro) === 'RATE_LIMITED';
/**
 * A frase do servidor ou a do sistema. A internet só entra na conversa quando ninguém respondeu.
 * @param {unknown} erro @param {string} semInternet @returns {string}
 */
export const fraseDaRecusa = (erro, semInternet) => {
  const m = /** @type {any} */ (erro)?.mensagemDaFila;
  if (typeof m === 'string' && m) return `${m.charAt(0).toUpperCase()}${m.slice(1)}`;
  if (!erro || hasApiErrorCode(erro, API_ERROR_CODES.PROVIDER_UNAVAILABLE)) return semInternet;
  return passouDoLimite(erro) ? t('common.muitosPedidos', 'Muitos pedidos em pouco tempo. Espere um minuto e tente de novo.') : getApiErrorMessage(erro, semInternet);
};
