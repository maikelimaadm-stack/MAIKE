/**
 * Rotas do Processo na área (ATIVIDADES-C). Espelho das de ModeloProcesso. Só com internet: sem fila offline.
 * ATIVIDADES-D: lançar, editar e excluir apontamento; pular, desfazer pulo e reabrir etapa. Toda escrita devolve o
 * processo inteiro, já com a situação recalculada. O corpo nunca leva situação, empresa nem usuário.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { listar, criar, atualizar, cancelar, excluir } from './processoAreaService.js';
import { lancar, editarApontamento, excluirApontamento, reabrirEtapa, pularEtapa, desfazerPulo } from './apontamentoAtividadeService.js';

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

// ---------------------------------------------------------------------------
// ATIVIDADES-D — apontamentos e etapas.
// ---------------------------------------------------------------------------

/** Data pura do apontamento. "Não futura" e "não antes do início" são conferidos no serviço, com a frase clara (422). */
const DATA_APONTAMENTO = DATA;
/** "Maior que zero" e o teto em ha são conferidos no serviço, com a frase clara (422). */
const QUANTIDADE = Object.freeze({ type: 'number' });

const ID_ETAPA = Object.freeze({
  type: 'object',
  required: ['id', 'etapaId'],
  additionalProperties: false,
  properties: { id: { type: 'string', minLength: 1, maxLength: 64 }, etapaId: { type: 'string', minLength: 1, maxLength: 64 } },
});

const ID_APONTAMENTO = Object.freeze({
  type: 'object',
  required: ['id', 'apontamentoId'],
  additionalProperties: false,
  properties: { id: { type: 'string', minLength: 1, maxLength: 64 }, apontamentoId: { type: 'string', minLength: 1, maxLength: 64 } },
});

/** Sem situação, empresa nem usuário: o servidor decide (additionalProperties: false recusa com 400). */
const LANCAR_SCHEMA = {
  params: ID_ETAPA,
  body: {
    type: 'object',
    required: ['data', 'quantidade'],
    additionalProperties: false,
    properties: { data: DATA_APONTAMENTO, quantidade: QUANTIDADE, concluiu_etapa: { type: 'boolean' }, observacao: OBSERVACAO },
  },
};

const EDITAR_APONTAMENTO_SCHEMA = {
  params: ID_APONTAMENTO,
  body: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: { data: DATA_APONTAMENTO, quantidade: QUANTIDADE, concluiu_etapa: { type: 'boolean' }, observacao: OBSERVACAO },
  },
};

const EXCLUIR_APONTAMENTO_SCHEMA = { params: ID_APONTAMENTO };

/** O motivo vazio é recusado no serviço, com a frase clara (422). */
const PULAR_SCHEMA = {
  params: ID_ETAPA,
  body: {
    type: 'object',
    required: ['motivo'],
    additionalProperties: false,
    properties: { motivo: { type: ['string', 'null'], maxLength: 2000 } },
  },
};

const ETAPA_SEM_CORPO_SCHEMA = { params: ID_ETAPA };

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

  // ATIVIDADES-D — Lançar a etapa.
  app.post(
    '/processos-area/:id/etapas/:etapaId/apontamentos',
    { onRequest: [app.autenticar], preHandler: [guarda.criar], schema: LANCAR_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      const processo = await lancar(request.contexto, id, etapaId, comoObjeto(request.body));
      return reply.status(201).send(processo);
    }
  );

  app.patch(
    '/processos-area/:id/apontamentos/:apontamentoId',
    { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: EDITAR_APONTAMENTO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, apontamentoId } = /** @type {{id: string, apontamentoId: string}} */ (request.params);
      return editarApontamento(request.contexto, id, apontamentoId, comoObjeto(request.body));
    }
  );

  app.delete(
    '/processos-area/:id/apontamentos/:apontamentoId',
    { onRequest: [app.autenticar], preHandler: [guarda.excluir], schema: EXCLUIR_APONTAMENTO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, apontamentoId } = /** @type {{id: string, apontamentoId: string}} */ (request.params);
      return excluirApontamento(request.contexto, id, apontamentoId);
    }
  );

  app.post(
    '/processos-area/:id/etapas/:etapaId/pular',
    { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: PULAR_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      return pularEtapa(request.contexto, id, etapaId, comoObjeto(request.body));
    }
  );

  app.post(
    '/processos-area/:id/etapas/:etapaId/desfazer-pulo',
    { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: ETAPA_SEM_CORPO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      return desfazerPulo(request.contexto, id, etapaId);
    }
  );

  app.post(
    '/processos-area/:id/etapas/:etapaId/reabrir',
    { onRequest: [app.autenticar], preHandler: [guarda.editar], schema: ETAPA_SEM_CORPO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      return reabrirEtapa(request.contexto, id, etapaId);
    }
  );
};
