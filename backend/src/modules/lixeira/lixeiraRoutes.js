/** D-PROD-730 — rotas da lixeira: ver o que saiu e restaurar. Excluir continua na rota de cada módulo. */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { listar, restaurar } from './lixeiraService.js';
import { TIPOS_DA_LIXEIRA } from './lixeiraTipos.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };

/** @param {import('fastify').FastifyInstance} app */
export const registrarLixeiraRoutes = async (app) => {
  app.get('/lixeira', {
    onRequest: [app.autenticar],
    preHandler: [GUARDAS.lixeira],
    schema: {
      querystring: {
        type: 'object',
        additionalProperties: false,
        properties: {
          empresa_id: ID,
          tipo: { type: 'string', enum: Object.keys(TIPOS_DA_LIXEIRA) },
          busca: { type: 'string', maxLength: 200 },
          situacao: { type: 'string', enum: ['na_lixeira', 'restaurados'] },
          cursor: { type: 'string', minLength: 1, maxLength: 512 },
          limite: { type: 'integer', minimum: 1, maximum: 100, default: 50 },
        },
      },
    },
  }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listar(request.contexto, /** @type {any} */ (request.query ?? {}));
  });

  app.post('/lixeira/:id/restaurar', {
    onRequest: [app.autenticar],
    preHandler: [GUARDAS.lixeira],
    schema: { params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } } },
  }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return restaurar(request.contexto, /** @type {{ id: string }} */ (request.params).id);
  });
};
