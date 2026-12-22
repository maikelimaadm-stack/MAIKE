/** Porta nativa dos Vínculos (D-PROD-770): o que prende um registro. SOMENTE LEITURA, só online; o tenant vem só do JWT. */

import { nativeRequest } from '../_core/nativeHttpClient.js';

const RESOURCE = 'Vinculos';

export const operacoesNativas = Object.freeze({
  /** @param {string} entidade @param {string} id @param {{ grupo?: string, cursor?: string }} [pagina] */
  vinculos: (entidade, id, pagina = {}) => {
    const params = new URLSearchParams();
    if (pagina.grupo) params.set('grupo', pagina.grupo);
    if (pagina.cursor) params.set('cursor', pagina.cursor);
    const qs = params.toString();
    return nativeRequest(`/vinculos/${encodeURIComponent(entidade)}/${encodeURIComponent(id)}${qs ? `?${qs}` : ''}`, { autenticado: true }, { operation: 'getVinculos', resource: RESOURCE, details: { entidade, id } });
  },
});
