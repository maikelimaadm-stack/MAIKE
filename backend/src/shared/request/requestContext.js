/**
 * Contexto de requisição: correlation id + `auth_context`.
 *
 * O `request_id` é obrigatório no `AuditLog` (contrato: campo `request_id`,
 * required). Ele é gerado aqui, no início da requisição, e atravessa service e
 * repository sem passar pelo corpo da requisição.
 *
 * Um `x-request-id` recebido do cliente é aceito apenas como **rótulo de
 * correlação**, sanitizado e truncado. Ele nunca influencia tenancy nem
 * autorização — é só para casar log de cliente com log de servidor.
 */

import { randomUUID } from 'node:crypto';

import { idDoAparelhoDe } from '../idempotency/idDoAparelho.js';
import { comFazendaDaRequisicao } from './fazendaDaRequisicao.js';
import { origemDaRequisicao } from './origemDaRequisicao.js';

/**
 * MAIKE-ID-GLOBAL — cabeçalho com o UUID do aparelho (gerado uma vez por
 * instalação do app). Como o `x-request-id`, é só rastreabilidade: vai para o
 * `RegistroGlobal.aparelho_id` e nunca influencia tenancy nem autorização (R11).
 * Valor ausente ou que não seja UUID vira `null` — nunca erro.
 */
export const CABECALHO_APARELHO = 'x-maike-aparelho';

const REQUEST_ID_MAXIMO = 64;
const CARACTERES_VALIDOS = /^[A-Za-z0-9._:-]+$/;

/**
 * @param {unknown} bruto
 * @returns {string}
 */
export const normalizarRequestId = (bruto) => {
  if (typeof bruto !== 'string') return randomUUID();
  const limpo = bruto.trim().slice(0, REQUEST_ID_MAXIMO);
  if (!limpo || !CARACTERES_VALIDOS.test(limpo)) return randomUUID();
  return limpo;
};

/**
 * O id do aparelho do cabeçalho, normalizado (UUID em minúsculas), ou `null`.
 * Cabeçalho repetido chega como lista: aí não há um aparelho só, e vale `null`.
 * @param {unknown} bruto
 * @returns {string|null}
 */
export const normalizarAparelhoId = (bruto) => idDoAparelhoDe(bruto);

const OPERACAO_VALIDA = /^[\x20-\x7E]{1,128}$/;

/**
 * D-PROD-703 — o `operation_id` do comando (a chave de idempotência que o app gera), para a trilha juntar tudo o que a mesma
 * operação gravou. Só rótulo, como o `x-request-id`: ausente ou fora do formato vira `null`.
 * @param {unknown} corpo o corpo já conferido pelo schema da rota
 * @returns {string|null}
 */
export const operacaoDoCorpo = (corpo) => {
  const id = corpo && typeof corpo === 'object' ? /** @type {Record<string, unknown>} */ (corpo).operation_id : null;
  return typeof id === 'string' && OPERACAO_VALIDA.test(id) ? id : null;
};

/**
 * `origem` NÃO é parâmetro: vem da cadeia interna do servidor, nunca da requisição (`origemDaRequisicao.js`).
 * @param {{requestId?: unknown, aparelhoId?: unknown, auth?: import('../auth/authContext.js').AuthContext | null}} entrada
 */
export const criarRequestContext = ({ requestId, aparelhoId, auth = null } = {}) => ({
  requestId: normalizarRequestId(requestId),
  aparelhoId: normalizarAparelhoId(aparelhoId),
  origem: origemDaRequisicao(),
  /** @type {string|null} */
  operacaoId: null,
  auth,
});

/**
 * Plugin de ciclo de vida: instala `request.contexto` em toda requisição.
 * @param {import('fastify').FastifyInstance} app
 */
export const registrarRequestContext = (app) => {
  app.decorateRequest('contexto', null);

  app.addHook('onRequest', async (request, reply) => {
    request.contexto = criarRequestContext({
      requestId: request.headers['x-request-id'],
      aparelhoId: request.headers[CABECALHO_APARELHO],
    });
    reply.header('x-request-id', request.contexto.requestId);
  });
  // D-PROD-703: com o corpo já conferido. Em callback, para a cadeia assíncrona seguir até o handler.
  app.addHook('preHandler', (request, _reply, seguir) => {
    request.contexto.operacaoId = operacaoDoCorpo(request.body);
    comFazendaDaRequisicao(seguir);
  });
};
