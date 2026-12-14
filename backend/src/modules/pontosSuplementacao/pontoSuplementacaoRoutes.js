/**
 * Rotas de PontoSuplementacao (P5.4).
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { listar, criar, atualizar, excluir, elegibilidadeExclusao, mudancas } from './pontoSuplementacaoService.js';
import { schemaMudancas, schemaConferencia, conferirExistentes } from '../../shared/sincronizacao/mudancasIncrementais.js';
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
      empresa_id: { type: 'string', minLength: 1, maxLength: 64 }
    },
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarPontoSuplementacaoRoutes = async (app) => {
  app.get('/pontos-suplementacao', { onRequest: [app.autenticar], schema: LISTAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const query = /** @type {Record<string, string>} */ (request.query ?? {});
    let registros = await listar(request.contexto, query);

    return registros;
  });

  // D-PROD-309: o que mudou desde a última sincronização (mesma permissão da listagem).
  app.get('/pontos-suplementacao/mudancas', { onRequest: [app.autenticar], schema: schemaMudancas() }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return mudancas(request.contexto, /** @type {any} */ (request.query ?? {}));
  });
  // D-PROD-557: dos ids que o aparelho guardou, quais não existem mais (saíram sem passar pelo histórico).
  app.post('/pontos-suplementacao/mudancas/conferir', { onRequest: [app.autenticar], schema: schemaConferencia() }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    return conferirExistentes({ clienteId: auth.clienteId, modelo: 'pontoSuplementacao', ids: /** @type {any} */ (request.body ?? {}).ids });
  });

  // Só leitura: a tela pergunta antes de excluir o ponto do mapa (cocho/depósito com histórico não sai).
  app.get('/pontos-suplementacao/:id/elegibilidade-exclusao', { onRequest: [app.autenticar], schema: ID_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return elegibilidadeExclusao(request.contexto, id);
  });

  app.post('/pontos-suplementacao', { onRequest: [app.autenticar], preHandler: [GUARDAS.pontoSuplementacao.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const registro = await criar(request.contexto, /** @type {Record<string, unknown>} */ (request.body));
    return reply.status(201).send(registro);
  });

  app.patch('/pontos-suplementacao/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.pontoSuplementacao.editar], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, /** @type {Record<string, unknown>} */ (request.body));
  });

  app.delete('/pontos-suplementacao/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.pontoSuplementacao.excluir], schema: ID_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });
};
