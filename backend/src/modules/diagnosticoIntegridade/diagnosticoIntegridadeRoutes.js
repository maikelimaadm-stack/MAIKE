/**
 * Rotas do diagnóstico de integridade (D-PROD-702) — SOMENTE LEITURA, só do administrador real do cliente
 * (`GUARDAS.diagnosticoIntegridade.ver`).
 *
 * GET /diagnostico/integridade         roda as regras e devolve os achados (`empresa_id`, `modulo`, `codigo`, `limite`, `cursor`)
 * GET /diagnostico/integridade/regras  o catálogo das regras (não vai ao banco dos dados)
 *
 * O cliente vem do `auth_context`; a querystring é fechada (`cliente_id` ou qualquer chave extra é 400). O contrato da
 * resposta, dos limites e do cursor está em `diagnosticoIntegridadeService.js`.
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { CODIGOS, MODULOS, listarRegras } from './catalogoRegras.js';
import { LIMITE_MAXIMO, TAMANHO_MAXIMO_CURSOR, executarDiagnostico } from './diagnosticoIntegridadeService.js';

const DIAGNOSTICO_SCHEMA = {
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: {
      empresa_id: { type: 'string', minLength: 1, maxLength: 64 },
      modulo: { type: 'string', enum: [...MODULOS] },
      codigo: { type: 'string', enum: [...CODIGOS] },
      limite: { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO },
      cursor: { type: 'string', minLength: 1, maxLength: TAMANHO_MAXIMO_CURSOR, pattern: '^[A-Za-z0-9_-]+$' },
    },
  },
};
const REGRAS_SCHEMA = { querystring: { type: 'object', additionalProperties: false, properties: {} } };

/** @param {import('fastify').FastifyInstance} app */
export const registrarDiagnosticoIntegridadeRoutes = async (app) => {
  const protecao = { onRequest: [app.autenticar], preHandler: [GUARDAS.diagnosticoIntegridade.ver] };
  app.get('/diagnostico/integridade', { ...protecao, schema: DIAGNOSTICO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const q = /** @type {{ empresa_id?: string, modulo?: string, codigo?: string, limite?: number, cursor?: string }} */ (request.query ?? {});
    return executarDiagnostico(request.contexto, { empresaId: q.empresa_id, modulo: q.modulo, codigo: q.codigo, limite: q.limite, cursor: q.cursor }, {
      aoFalhar: ({ codigo, motivo, erro }) => request.log.warn({ regra: codigo, motivo, err: erro }, 'diagnóstico de integridade: a regra não rodou'),
    });
  });
  app.get('/diagnostico/integridade/regras', { ...protecao, schema: REGRAS_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return { regras: listarRegras() };
  });
};
