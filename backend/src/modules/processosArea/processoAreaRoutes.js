/**
 * Rotas do Processo na área (ATIVIDADES-C). Espelho das de ModeloProcesso. Só com internet: sem fila offline.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { listar, criar, atualizar, cancelar, excluir } from './processoAreaService.js';

const ID_TEXTO = Object.freeze({ type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' });
/** Data pura `AAAA-MM-DD` (passada ou futura). O dia inexistente (ex.: 30/02) é recusado pelo formato `date`. */
const DATA = Object.freeze({ type: 'string', format: 'date', pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
/** "Maior que zero e até o tamanho do pasto" é conferido no serviço, com a frase clara (422). */
const AREA_TRABALHADA = Object.freeze({ type: 'number' });
const OBSERVACAO = Object.freeze({ type: ['string', 'null'], maxLength: 2000 });

const ID = Object.freeze({
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
});

const LISTAR_SCHEMA = {
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: { empresa_id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

const CRIAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['modelo_processo_id', 'area_ids', 'data_inicio'],
    additionalProperties: false,
    properties: {
      modelo_processo_id: ID_TEXTO,
      area_ids: { type: 'array', minItems: 1, maxItems: 500, items: ID_TEXTO },
      data_inicio: DATA,
      area_trabalhada_ha: AREA_TRABALHADA,
      observacao: OBSERVACAO,
    },
  },
};

/** Só estes três campos mudam num processo aberto. */
const ATUALIZAR_SCHEMA = {
  params: ID,
  body: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: { data_inicio: DATA, area_trabalhada_ha: AREA_TRABALHADA, observacao: OBSERVACAO },
  },
};

/** O motivo vazio é recusado no serviço, com a frase clara (422). */
const CANCELAR_SCHEMA = {
  params: ID,
  body: {
    type: 'object',
    required: ['motivo'],
    additionalProperties: false,
    properties: { motivo: { type: ['string', 'null'], maxLength: 2000 } },
  },
};

const EXCLUIR_SCHEMA = { params: ID };

/** @param {unknown} valor @returns {any} */
const comoObjeto = (valor) => valor ?? {};

/** @param {import('fastify').FastifyInstance} app */
export const registrarProcessoAreaRoutes = async (app) => {
  const guarda = GUARDAS.processoArea;

  // Leitura para qualquer usuário logado, como /modelos-processo.
  app.get('/processos-area', { onRequest: [app.autenticar], schema: LISTAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listar(request.contexto, comoObjeto(request.query));
  });

  app.post('/processos-area', { onRequest: [app.autenticar], preHandler: [guarda.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const processos = await criar(request.contexto, comoObjeto(request.body));
    return reply.status(201).send(processos);
  });

  app.patch('/processos-area/:id', { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, comoObjeto(request.body));
  });

  app.post('/processos-area/:id/cancelar', { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: CANCELAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return cancelar(request.contexto, id, comoObjeto(request.body));
  });

  app.delete('/processos-area/:id', { onRequest: [app.autenticar], preHandler: [guarda.excluir], schema: EXCLUIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });
};
