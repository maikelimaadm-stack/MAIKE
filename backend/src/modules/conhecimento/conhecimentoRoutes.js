/**
 * D-PROD-592 — Base de conhecimento e anotações do MAK IA.
 *
 *  GET    /conhecimento?empresa_id=&busca=&limite=&inativos=   lista ou busca (conta ativa; inativos só administrador)
 *  GET    /conhecimento/:id?empresa_id=                        um documento inteiro (conta ativa)
 *  POST   /conhecimento                                        cria (só administrador; auditado)
 *  PATCH  /conhecimento/:id                                    altera, sobe a versão (só administrador; auditado)
 *  DELETE /conhecimento/:id                                    exclui (só administrador; auditado)
 *  GET    /assistente/memoria                                  as anotações da própria pessoa
 *  POST   /assistente/memoria                                  guarda uma anotação
 *  DELETE /assistente/memoria/:id                              apaga uma anotação da própria pessoa
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { TELAS, apenasAdminTenant, porTela } from '../../shared/auth/autorizacaoTela.js';
import { MAX_MEMORIA, MAX_TEXTO, MAX_TITULO, SITUACOES, TIPOS, alterarDocumento, criarDocumento, criarMemoria, excluirDocumento, excluirMemoria, lerDocumento, listarDocumentos, listarMemorias } from './conhecimentoService.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const CAMPOS = {
  empresa_id: { anyOf: [ID, { type: 'null' }] },
  tipo: { type: 'string', enum: [...TIPOS] },
  titulo: { type: 'string', minLength: 1, maxLength: MAX_TITULO },
  texto: { type: 'string', minLength: 1, maxLength: MAX_TEXTO },
  ativo: { type: 'boolean' },
  // D-PROD-627 (P4): situação, validade e substituição.
  situacao: { type: 'string', enum: [...SITUACOES] },
  vigente_de: { anyOf: [{ type: 'string', minLength: 10, maxLength: 40 }, { type: 'null' }] },
  vigente_ate: { anyOf: [{ type: 'string', minLength: 10, maxLength: 40 }, { type: 'null' }] },
  substitui_id: { anyOf: [ID, { type: 'null' }] },
};
const COM_ID = { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } };
const SO_EMPRESA = { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } };

/** @param {import('fastify').FastifyInstance} app */
export const registrarConhecimentoRoutes = async (app) => {
  const admin = { onRequest: [app.autenticar], preHandler: [apenasAdminTenant()] };
  const logado = { onRequest: [app.autenticar] };
  // D-PROD-595: as anotações são do chat do MAK IA; seguem a mesma permissão (`mak-ia-chat`).
  const chat = { onRequest: [app.autenticar], preHandler: [porTela(TELAS.MAK_IA_CHAT, 'visualizar')] };

  app.get('/conhecimento', {
    ...logado,
    schema: {
      querystring: {
        type: 'object', required: ['empresa_id'], additionalProperties: false,
        properties: { empresa_id: ID, busca: { type: 'string', minLength: 1, maxLength: 200 }, limite: { type: 'integer', minimum: 1, maximum: 200 }, inativos: { type: 'boolean' } },
      },
    },
  }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarDocumentos(request.contexto, /** @type {any} */ (request.query));
  });

  app.get('/conhecimento/:id', { ...logado, schema: { params: COM_ID, querystring: SO_EMPRESA } }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return lerDocumento(request.contexto, /** @type {any} */ (request.params).id, /** @type {any} */ (request.query));
  });

  app.post('/conhecimento', {
    ...admin,
    schema: { body: { type: 'object', required: ['tipo', 'titulo', 'texto'], additionalProperties: false, properties: CAMPOS } },
  }, async (request, reply) => reply.code(201).send(await criarDocumento(request.contexto, /** @type {any} */ (request.body))));

  app.patch('/conhecimento/:id', {
    ...admin,
    schema: { params: COM_ID, body: { type: 'object', minProperties: 1, additionalProperties: false, properties: CAMPOS } },
  }, async (request) => alterarDocumento(request.contexto, /** @type {any} */ (request.params).id, /** @type {any} */ (request.body)));

  app.delete('/conhecimento/:id', { ...admin, schema: { params: COM_ID } }, async (request) =>
    excluirDocumento(request.contexto, /** @type {any} */ (request.params).id));

  app.get('/assistente/memoria', chat, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarMemorias(request.contexto);
  });

  app.post('/assistente/memoria', {
    ...chat,
    schema: { body: { type: 'object', required: ['texto'], additionalProperties: false, properties: { texto: { type: 'string', minLength: 1, maxLength: MAX_MEMORIA, pattern: '\\S' } } } },
  }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    return reply.code(201).send(await criarMemoria(request.contexto, /** @type {any} */ (request.body)));
  });

  app.delete('/assistente/memoria/:id', { ...chat, schema: { params: COM_ID } }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return excluirMemoria(request.contexto, /** @type {any} */ (request.params).id);
  });
};
