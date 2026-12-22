import { ApiError } from '../_core/ApiError.js';

/**
 * O servidor diz o motivo em `details.motivo` e a frase pronta para a pessoa; a fila guarda os dois.
 * @param {unknown} erro
 */
export const comMotivo = (erro) => {
  const { code, cause, details, operation, resource } = /** @type {any} */ (erro) ?? {};
  const motivo = cause?.details?.motivo;
  if (typeof motivo !== 'string') return erro;
  const novo = new ApiError(code, { operation, resource, details, cause: { ...cause, code: motivo } });
  const frase = typeof cause.message === 'string' ? cause.message.trim() : '';
  return frase ? Object.assign(novo, { mensagemDaFila: `${frase.charAt(0).toUpperCase()}${frase.slice(1)}.`.replace(/\.\.$/, '.') }) : novo;
};
