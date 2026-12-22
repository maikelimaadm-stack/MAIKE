/**
 * D-PROD-703 — `GET /registros-globais/:entidade/:registroId/linha-do-tempo`. Só leitura.
 *
 * O cliente vem da sessão; a query é fechada (`cliente_id` ou qualquer chave a mais é 400). Entidade fora da lista,
 * registro inexistente, de outra fazenda ou de outro cliente respondem o MESMO 404. Sem a tela do módulo, 403.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { LIMITE_MAXIMO, TAMANHO_MAXIMO_CURSOR, linhaDoTempo } from './linhaDoTempoService.js';

const SCHEMA = {
  params: {
    type: 'object',
    required: ['entidade', 'registroId'],
    additionalProperties: false,
    properties: {
      entidade: { type: 'string', minLength: 1, maxLength: 128 },
      registroId: { type: 'string', minLength: 1, maxLength: 128 },
    },
  },
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: {
      empresa_id: { type: 'string', minLength: 1, maxLength: 64 },
      cursor: { type: 'string', minLength: 1, maxLength: TAMANHO_MAXIMO_CURSOR, pattern: '^[A-Za-z0-9_-]+$' },
      limite: { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO },
    },
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarLinhaDoTempoRoutes = async (app) => {
  app.get(
    '/registros-globais/:entidade/:registroId/linha-do-tempo',
    { onRequest: [app.autenticar], preHandler: [GUARDAS.linhaDoTempo.ver], schema: SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const { entidade, registroId } = /** @type {{ entidade: string, registroId: string }} */ (request.params);
      reply.header('cache-control', 'no-store');
      return linhaDoTempo(request.contexto, entidade, registroId, /** @type {any} */ (request.query));
    }
  );
};
