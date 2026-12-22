/**
 * Rotas de exclusão de conta e de organização (D-PROD-512).
 *
 * Todas autenticadas, menos restaurar (`app.autenticar`: conta e organização ativas, épocas
 * atuais) e NENHUMA passa por `Permissao`/menu: excluir a própria conta é
 * direito de qualquer usuário logado, mesmo sem acesso a tela alguma. O tenant
 * e o ator vêm do `auth_context`; o corpo só traz a confirmação.
 *
 *  - `GET  /conta/exclusao`              o que a tela precisa saber antes (papel, último administrador, nome a digitar);
 *  - `POST /conta/excluir`               `{ confirmar: "EXCLUIR" }` — exclui a PRÓPRIA conta;
 *  - `POST /conta/organizacao/excluir`   `{ nome_organizacao, guardar_30_dias? }` — só o dono da organização;
 *  - `POST /conta/organizacao/restaurar` `{ login, senha }` — SEM sessão: o dono volta atrás em 30 dias (D-PROD-730);
 *  - `POST /conta/organizacao/transferir-propriedade`  `{ usuario_destino_id, nome_organizacao }` — só o dono.
 *
 * `GET /conta/exclusao` também devolve `dono`, `eh_dono` e (só ao dono) `usuarios_candidatos`.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { autenticarDonoNaLixeira } from '../auth/authService.js';
import { esperarERegistrarRecusa } from '../auth/registroDeSessao.js';
import { excluirOrganizacao, excluirPropriaConta, restaurarOrganizacao, situacaoDaExclusao, transferirPropriedade } from './contaService.js';

const EXCLUIR_CONTA_SCHEMA = {
  body: {
    type: 'object',
    required: ['confirmar'],
    additionalProperties: false,
    properties: { confirmar: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

const EXCLUIR_ORGANIZACAO_SCHEMA = {
  body: {
    type: 'object',
    required: ['nome_organizacao'],
    additionalProperties: false,
    properties: { nome_organizacao: { type: 'string', minLength: 1, maxLength: 255 }, guardar_30_dias: { type: 'boolean' } },
  },
};

const RESTAURAR_ORGANIZACAO_SCHEMA = {
  body: {
    type: 'object',
    required: ['login', 'senha'],
    additionalProperties: false,
    properties: { login: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' }, senha: { type: 'string', minLength: 1, maxLength: 512 } },
  },
};

const TRANSFERIR_SCHEMA = {
  body: {
    type: 'object',
    required: ['usuario_destino_id', 'nome_organizacao'],
    additionalProperties: false,
    properties: {
      usuario_destino_id: { type: 'string', minLength: 1, maxLength: 64 },
      nome_organizacao: { type: 'string', minLength: 1, maxLength: 255 },
    },
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarContaRoutes = async (app) => {
  app.get('/conta/exclusao', { onRequest: [app.autenticar] }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    return reply.header('Cache-Control', 'no-store').send(await situacaoDaExclusao(request.contexto));
  });

  app.post('/conta/excluir', { onRequest: [app.autenticar], schema: EXCLUIR_CONTA_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const resultado = await excluirPropriaConta(request.contexto, /** @type {{confirmar: string}} */ (request.body));
    return reply.header('Cache-Control', 'no-store').send(resultado);
  });

  app.post('/conta/organizacao/excluir', { onRequest: [app.autenticar], schema: EXCLUIR_ORGANIZACAO_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const resultado = await excluirOrganizacao(request.contexto, /** @type {{nome_organizacao: string}} */ (request.body));
    return reply.header('Cache-Control', 'no-store').send(resultado);
  });

  // D-PROD-730 — sem sessão: a organização está fechada. Login e senha do dono, com a mesma espera e o mesmo teto do login.
  app.post('/conta/organizacao/restaurar', { schema: RESTAURAR_ORGANIZACAO_SCHEMA }, async (request, reply) => {
    const dono = await autenticarDonoNaLixeira(/** @type {{login: string, senha: string}} */ (request.body)).catch(async (erro) => {
      await esperarERegistrarRecusa(request.contexto, null, request.log);
      throw erro;
    });
    return reply.header('Cache-Control', 'no-store').send(await restaurarOrganizacao(request.contexto, dono));
  });

  app.post('/conta/organizacao/transferir-propriedade', { onRequest: [app.autenticar], schema: TRANSFERIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const resultado = await transferirPropriedade(request.contexto, /** @type {{usuario_destino_id: string, nome_organizacao: string}} */ (request.body));
    return reply.header('Cache-Control', 'no-store').send(resultado);
  });
};
