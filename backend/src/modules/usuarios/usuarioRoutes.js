/**
 * Rotas de administração de Usuario (P6.0, D-PROD-34).
 *
 * GET/POST/PATCH autenticados. `GET /usuarios` (lista completa) fica como
 * compatibilidade para Permissões/Mapa — com projeção por quem pede
 * (D-PROD-137); a tela Usuários usa `GET /usuarios/page` (keyset
 * `createdAt DESC, id DESC`, SCALE-01), só do administrador real.
 * Sem DELETE — desativar com `ativo: false`.
 * `senha_hash` nunca entra nem sai; criação usa `senha`, edição usa `nova_senha`.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { LIMITE_MAXIMO, LIMITE_PADRAO } from '../../shared/pagination/keysetCursor.js';
import { listar, listarPagina, criar, atualizar } from './usuarioService.js';
import { apenasAdminTenant } from '../../shared/auth/autorizacaoTela.js';
import { SENHA_MAXIMA, SENHA_MINIMA, redefinirSenhaDeUsuario } from '../auth/senhaContaService.js';

const CAMPOS_CRIAR = Object.freeze({
  nome: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  login: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
  senha: { type: 'string', minLength: 8, maxLength: 512 },
});

const CAMPOS_ATUALIZAR = Object.freeze({
  nome: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  ativo: { type: 'boolean' },
  nova_senha: { type: 'string', minLength: 8, maxLength: 512 },
  /** Obrigatória (e conferida) só quando o usuário troca a PRÓPRIA senha. */
  senha_atual: { type: 'string', minLength: 1, maxLength: 512 },
});

const CRIAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['nome', 'login', 'senha'],
    additionalProperties: false,
    properties: { ...CAMPOS_CRIAR },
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

/** @param {unknown} corpo @returns {Record<string, unknown>} */
const corpoValidado = (corpo) => /** @type {Record<string, unknown>} */ (corpo);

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
    properties: { ...CAMPOS_ATUALIZAR },
  },
};

/** D-PROD-534: a senha nova duas vezes; a regra de tamanho é a do cadastro. */
const REDEFINIR_SENHA_SCHEMA = {
  params: ATUALIZAR_SCHEMA.params,
  body: {
    type: 'object',
    required: ['nova_senha', 'confirmacao_senha'],
    additionalProperties: false,
    properties: {
      nova_senha: { type: 'string', minLength: SENHA_MINIMA, maxLength: SENHA_MAXIMA },
      confirmacao_senha: { type: 'string', minLength: 1, maxLength: SENHA_MAXIMA },
    },
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarUsuarioRoutes = async (app) => {
  app.get('/usuarios', { onRequest: [app.autenticar] }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listar(request.contexto);
  });

  // D-PROD-137 (GET-02): o único chamador é a tela Usuários (só do administrador
  // real); a busca por login/nome e as contas desativadas são dado administrativo.
  app.get(
    '/usuarios/page',
    { onRequest: [app.autenticar], preHandler: [apenasAdminTenant()], schema: LISTAR_PAGINA_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      return listarPagina(request.contexto, /** @type {Record<string, unknown>} */ (request.query ?? {}));
    },
  );

  app.post('/usuarios', { onRequest: [app.autenticar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const usuario = await criar(request.contexto, corpoValidado(request.body));
    return reply.status(201).send(usuario);
  });

  app.patch('/usuarios/:id', { onRequest: [app.autenticar], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, corpoValidado(request.body));
  });

  // D-PROD-534 — o administrador redefine a senha de outra conta da organização
  // e todas as sessões dela caem. A resposta não traz senha nem hash.
  app.post('/usuarios/:id/redefinir-senha', { onRequest: [app.autenticar], schema: REDEFINIR_SENHA_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    const resultado = await redefinirSenhaDeUsuario(request.contexto, id, corpoValidado(request.body));
    return reply.header('Cache-Control', 'no-store').status(200).send(resultado);
  });
};
