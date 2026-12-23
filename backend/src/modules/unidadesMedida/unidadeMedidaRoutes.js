/**
 * Rotas de UnidadeMedida (P4.5, D-PROD-44).
 */

import { SCHEMA_VERSAO_ESPERADA } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { LIMITE_MAXIMO, LIMITE_PADRAO } from '../../shared/pagination/keysetCursor.js';
import { listar, listarPagina, criar, atualizar, excluir } from './unidadeMedidaService.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { SCHEMA_ID_DO_APARELHO } from '../../shared/idempotency/idDoAparelho.js';

const CAMPOS = Object.freeze({
  sigla: { type: 'string', minLength: 1, maxLength: 32, pattern: '\\S' },
  descricao: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  ativo: { type: 'boolean' },
});

const CRIAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['sigla', 'descricao'],
    additionalProperties: false,
    // id gerado no aparelho (D-PROD-308): repetir a criação não duplica.
    properties: { ...CAMPOS, id: SCHEMA_ID_DO_APARELHO },
  },
};

const CAMPOS_EDITAVEIS = Object.freeze({
  ...CAMPOS,
  numero_unidade: { type: 'string', minLength: 1, maxLength: 32, pattern: '\\S' },
});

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
    properties: { ...CAMPOS_EDITAVEIS, versao_esperada: SCHEMA_VERSAO_ESPERADA },
  },
};

const LISTAR_PAGINA_SCHEMA = {
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: {
      limit: { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO, default: LIMITE_PADRAO },
      cursor: { type: 'string', minLength: 1, maxLength: 512 },
      q: { type: 'string', maxLength: 200 },
      ativo: { anyOf: [{ type: 'boolean' }, { type: 'string', enum: ['true', 'false', '1', '0'] }] },
    },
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
export const registrarUnidadeMedidaRoutes = async (app) => {
  app.get('/unidades-medida', { onRequest: [app.autenticar] }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listar(request.contexto);
  });

  app.get(
    '/unidades-medida/page',
    { onRequest: [app.autenticar], schema: LISTAR_PAGINA_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      return listarPagina(request.contexto, /** @type {Record<string, unknown>} */ (request.query ?? {}));
    },
  );

  app.post('/unidades-medida', { onRequest: [app.autenticar], preHandler: [GUARDAS.unidadeMedida.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const unidade = await criar(request.contexto, corpoValidado(request.body));
    return reply.status(201).send(unidade);
  });

  app.patch('/unidades-medida/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.unidadeMedida.editar], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, corpoValidado(request.body));
  });

  app.delete('/unidades-medida/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.unidadeMedida.excluir], schema: EXCLUIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });
};
