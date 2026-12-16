/**
 * D-PROD-591 — Automações do MAK IA e avisos internos.
 *
 *  GET    /automacoes?empresa_id=        lista as automações da empresa (só administrador)
 *  POST   /automacoes                    cria (só administrador; auditado)
 *  PATCH  /automacoes/:id                altera (só administrador; auditado)
 *  DELETE /automacoes/:id                exclui (só administrador; auditado)
 *  GET    /avisos?empresa_id=&limite=    avisos dos módulos que a pessoa lê
 *  GET|POST /automacoes/rodar            o agendador (sem sessão; exige `Authorization: Bearer <segredo>`)
 *
 * O segredo do agendador vem de AUTOMACOES_SEGREDO (ou CRON_SECRET, o nome que o cron da Vercel usa). Sem segredo
 * configurado, ou com o segredo errado, a rota responde 404: não existe para quem não tem a chave.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { apenasAdminTenant } from '../../shared/auth/autorizacaoTela.js';
import { alterarAutomacao, criarAutomacao, excluirAutomacao, listarAutomacoes, listarAvisos, rodarAutomacoes } from './automacaoService.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const CAMPOS = {
  nome: { type: 'string', minLength: 1, maxLength: 120 },
  ativo: { type: 'boolean' },
  gatilho: { type: 'string', enum: ['evento', 'agenda'] },
  eventos: { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 80 } },
  agenda_hora: { type: ['integer', 'null'], minimum: 0, maximum: 23 },
  acao: { type: 'string', minLength: 1, maxLength: 32 },
};
const SO_EMPRESA = { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } };
const COM_ID = { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } };

/** Segredo do agendador; vazio = rota desligada. */
const segredoDoAgendador = (env = process.env) => String(env.AUTOMACOES_SEGREDO || env.CRON_SECRET || '').trim();

/** Compara o `Authorization: Bearer ...` com o segredo sem vazar tempo. Pura. */
export const agendadorAutorizado = (cabecalho, segredo) => {
  if (!segredo || segredo.length < 16 || typeof cabecalho !== 'string') return false;
  const m = /^Bearer\s+(.+)$/.exec(cabecalho.trim());
  if (!m) return false;
  const h = (t) => createHash('sha256').update(t, 'utf8').digest();
  return timingSafeEqual(h(m[1].trim()), h(segredo));
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarAutomacaoRoutes = async (app) => {
  const admin = { onRequest: [app.autenticar], preHandler: [apenasAdminTenant()] };

  app.get('/automacoes', { ...admin, schema: { querystring: SO_EMPRESA } }, async (request) =>
    listarAutomacoes(request.contexto, /** @type {any} */ (request.query)));

  app.post('/automacoes', {
    ...admin,
    schema: { body: { type: 'object', required: ['empresa_id', 'nome', 'gatilho', 'acao'], additionalProperties: false, properties: { empresa_id: ID, ...CAMPOS } } },
  }, async (request, reply) => {
    const r = await criarAutomacao(request.contexto, /** @type {any} */ (request.body));
    return reply.code(201).send(r);
  });

  app.patch('/automacoes/:id', {
    ...admin,
    schema: { params: COM_ID, body: { type: 'object', minProperties: 1, additionalProperties: false, properties: CAMPOS } },
  }, async (request) => alterarAutomacao(request.contexto, /** @type {any} */ (request.params).id, /** @type {any} */ (request.body)));

  app.delete('/automacoes/:id', { ...admin, schema: { params: COM_ID } }, async (request) =>
    excluirAutomacao(request.contexto, /** @type {any} */ (request.params).id));

  app.get('/avisos', {
    onRequest: [app.autenticar],
    schema: { querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID, limite: { type: 'integer', minimum: 1, maximum: 100 } } } },
  }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarAvisos(request.contexto, /** @type {any} */ (request.query));
  });

  const rodar = async (/** @type {any} */ request, /** @type {any} */ reply) => {
    // Sem a chave, a resposta é a mesma de uma rota que não existe.
    if (!agendadorAutorizado(request.headers.authorization, segredoDoAgendador())) return reply.callNotFound();
    return rodarAutomacoes();
  };
  app.get('/automacoes/rodar', rodar);
  app.post('/automacoes/rodar', rodar);
};
