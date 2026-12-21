/** Porta do registro de erros do aplicativo (D-PROD-656). Só envia; não lê, não usa a fila de lançamentos. */
import { nativeRequest } from '../_core/nativeHttpClient.js';

/** @param {{ versao?: string, perfil: string, erros: object[] }} corpo */
export const enviarErrosDoAppNativo = (corpo) =>
  nativeRequest('/erros-do-app', { method: 'POST', body: corpo, autenticado: true }, { operation: 'enviarErrosDoApp', resource: 'ErroDoApp' });
