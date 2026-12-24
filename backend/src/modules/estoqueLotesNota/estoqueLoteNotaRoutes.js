/**
 * Rotas de EstoqueLoteNota (P5.4).
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { schemaMudancas, schemaConferencia, conferirExistentes } from '../../shared/sincronizacao/mudancasIncrementais.js';
import { listar, mudancas, buscarPorId, criar, atualizar, excluir } from './estoqueLoteNotaService.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';

const ID_SCHEMA = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

const CRIAR_SCHEMA = {
  body: { type: 'object', additionalProperties: true, minProperties: 1 },
};

const ATUALIZAR_SCHEMA = {
  ...ID_SCHEMA,
  body: { type: 'object', additionalProperties: true, minProperties: 1 },
};

const LISTAR_SCHEMA = {
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: {
      empresa_id: { type: 'string', minLength: 1, maxLength: 64 },
      produto_id: { type: 'string', minLength: 1, maxLength: 64 },
      local_estoque_id: { type: 'string', minLength: 1, maxLength: 64 }
    },
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarEstoqueLoteNotaRoutes = async (app) => {
  app.get('/estoque-lotes-nota', { onRequest: [app.autenticar], schema: LISTAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const query = /** @type {Record<string, string>} */ (request.query ?? {});
    return listar(request.contexto, query);
  });

  // D-PROD-874: só o que mudou desde a última sincronização, em páginas (mesma permissão da listagem).
  app.get('/estoque-lotes-nota/mudancas', { onRequest: [app.autenticar], schema: schemaMudancas() }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return mudancas(request.contexto, /** @type {any} */ (request.query ?? {}));
  });
  // Dos ids que o aparelho guardou, quais não existem mais (D-PROD-557).
  app.post('/estoque-lotes-nota/mudancas/conferir', { onRequest: [app.autenticar], schema: schemaConferencia() }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    return conferirExistentes({ clienteId: auth.clienteId, modelo: 'estoqueLoteNota', ids: /** @type {any} */ (request.body ?? {}).ids });
  });

  app.get('/estoque-lotes-nota/:id', { onRequest: [app.autenticar], schema: ID_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return buscarPorId(request.contexto, id);
  });

  app.post('/estoque-lotes-nota', { onRequest: [app.autenticar], preHandler: [GUARDAS.estoqueLoteNota.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const registro = await criar(request.contexto, /** @type {Record<string, unknown>} */ (request.body));
    return reply.status(201).send(registro);
  });

  app.patch('/estoque-lotes-nota/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.estoqueLoteNota.editar], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, /** @type {Record<string, unknown>} */ (request.body));
  });

  app.delete('/estoque-lotes-nota/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.estoqueLoteNota.excluir], schema: ID_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });
};
