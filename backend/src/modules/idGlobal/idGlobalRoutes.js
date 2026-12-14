/**
 * Rotas de leitura do ID Global (MAIKE-ID-GLOBAL).
 *
 * Só leitura, autenticadas; o tenant vem da sessão (`request.contexto.auth`),
 * nunca da URL. Número ou lançamento de outro tenant responde 404, igual a
 * inexistente — o 403 diria que o registro existe em outro lugar.
 *
 *   GET /registros-globais/numero/:idGlobal          → o lançamento daquele número
 *   GET /registros-globais/:entidade/:registroId     → o número daquele lançamento
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { obterPorNumero, obterPorRegistro } from './idGlobalService.js';

const NUMERO_SCHEMA = {
  params: {
    type: 'object',
    required: ['idGlobal'],
    additionalProperties: false,
    // Só dígitos, sem zero à esquerda; o limite da coluna é conferido no service (404).
    properties: { idGlobal: { type: 'string', pattern: '^[1-9][0-9]{0,9}$' } },
  },
};

const REGISTRO_SCHEMA = {
  params: {
    type: 'object',
    required: ['entidade', 'registroId'],
    additionalProperties: false,
    properties: {
      entidade: { type: 'string', minLength: 1, maxLength: 128 },
      registroId: { type: 'string', minLength: 1, maxLength: 128 },
    },
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarIdGlobalRoutes = async (app) => {
  app.get('/registros-globais/numero/:idGlobal', { onRequest: [app.autenticar], schema: NUMERO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { idGlobal } = /** @type {{idGlobal: string}} */ (request.params);
    return obterPorNumero(request.contexto, Number(idGlobal));
  });

  app.get('/registros-globais/:entidade/:registroId', { onRequest: [app.autenticar], schema: REGISTRO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { entidade, registroId } = /** @type {{entidade: string, registroId: string}} */ (request.params);
    return obterPorRegistro(request.contexto, entidade, registroId);
  });
};
