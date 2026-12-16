/**
 * D-PROD-590 — Etiquetas QR e NFC.
 *
 *  GET /etiquetas/resolver?codigo=&empresa_id=   o item da etiqueta e as operações que a pessoa pode fazer nele
 *
 * Só login (como o assistente): quem filtra é o catálogo, pela permissão de cada operação. Querystring fechada;
 * o tenant vem do token.
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { TAMANHO_MAXIMO_CODIGO, resolverEtiqueta } from './etiquetaService.js';

const RESOLVER = {
  querystring: {
    type: 'object',
    required: ['codigo', 'empresa_id'],
    additionalProperties: false,
    properties: {
      codigo: { type: 'string', minLength: 1, maxLength: TAMANHO_MAXIMO_CODIGO },
      empresa_id: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' },
    },
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarEtiquetaRoutes = async (app) => {
  app.get('/etiquetas/resolver', { onRequest: [app.autenticar], schema: RESOLVER }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return resolverEtiqueta(request.contexto, /** @type {any} */ (request.query));
  });
};
