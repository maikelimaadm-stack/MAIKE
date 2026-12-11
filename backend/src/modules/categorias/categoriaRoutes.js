/**
 * Rotas de Categoria (P5.2, D-PROD-48).
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { listar, criar, atualizar, excluir } from './categoriaService.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { SCHEMA_ID_DO_APARELHO } from '../../shared/idempotency/idDoAparelho.js';

const CAMPOS = Object.freeze({
  nome: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  categoria_pai_id: { type: ['string', 'null'], minLength: 1, maxLength: 64 },
  descricao: { type: ['string', 'null'], maxLength: 2000 },
  ordem: { type: ['integer', 'null'] },
  ativo: { type: 'boolean' },
});

const CRIAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['nome'],
    additionalProperties: false,
    // id gerado no aparelho (D-PROD-308): repetir a criação não duplica.
    properties: { ...CAMPOS, id: SCHEMA_ID_DO_APARELHO },
  },
};

const ATUALIZAR_SCHEMA = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
  body: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: { ...CAMPOS },
  },
};

const EXCLUIR_SCHEMA = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

/** @param {unknown} corpo @returns {Record<string, unknown>} */
const corpoValidado = (corpo) => /** @type {Record<string, unknown>} */ (corpo);

/** @param {import('fastify').FastifyInstance} app */
export const registrarCategoriaRoutes = async (app) => {
  app.get('/categorias', { onRequest: [app.autenticar] }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listar(request.contexto);
  });

  app.post('/categorias', { onRequest: [app.autenticar], preHandler: [GUARDAS.categoria.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const categoria = await criar(request.contexto, corpoValidado(request.body));
    return reply.status(201).send(categoria);
  });

  app.patch('/categorias/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.categoria.editar], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, corpoValidado(request.body));
  });

  app.delete('/categorias/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.categoria.excluir], schema: EXCLUIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });
};
