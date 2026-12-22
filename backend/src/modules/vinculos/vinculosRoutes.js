/** D-PROD-740 — rota da janela Vínculos: o que prende um registro. Só leitura. */

import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { listarVinculos } from './vinculosService.js';
import { ENTIDADES_COM_VINCULOS } from './vinculosTipos.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };

/** @param {import('fastify').FastifyInstance} app */
export const registrarVinculosRoutes = async (app) => {
  app.get('/vinculos/:entidade/:id', {
    onRequest: [app.autenticar],
    preHandler: [GUARDAS.vinculos.ver],
    schema: {
      params: { type: 'object', required: ['entidade', 'id'], additionalProperties: false, properties: { entidade: { type: 'string', enum: [...ENTIDADES_COM_VINCULOS] }, id: ID } },
      querystring: {
        type: 'object',
        additionalProperties: false,
        properties: {
          grupo: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[a-z_]+$' },
          cursor: { type: 'string', minLength: 1, maxLength: 512 },
          limite: { type: 'integer', minimum: 1, maximum: 100 },
        },
      },
    },
  }, async (request) => listarVinculos(request.contexto, /** @type {any} */ (request.params), /** @type {any} */ (request.query ?? {})));
};
