/**
 * Rotas do Processo na área (ATIVIDADES-C). Espelho das de ModeloProcesso. Só com internet: sem fila offline.
 * ATIVIDADES-D: lançar, editar e excluir apontamento; pular, desfazer pulo e reabrir etapa. Toda escrita devolve o
 * processo inteiro, já com a situação recalculada. O corpo nunca leva situação, empresa nem usuário.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { AppError } from '../../shared/errors/AppError.js';
import { PADRAO_DECIMAL, PADRAO_OPERATION_ID } from '../estoqueSaidas/saidaEstoqueRegras.js';
import { opcoesProdutos, opcoesLocais } from '../estoqueEntradas/entradaEstoqueService.js';
import { LIMITE_OPCOES_MAXIMO, LIMITE_OPCOES_PADRAO } from '../patrimonio/patrimonioComum.js';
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

/**
 * ATIVIDADES-E1 — produto gasto: cada linha é uma saída do estoque. A quantidade é TEXTO decimal (até 4 casas), como na
 * saída manual; o teto de 20 linhas e "maior que zero" são conferidos no serviço, com a frase clara (422).
 */
const PRODUTO_GASTO = Object.freeze({
  type: 'object',
  required: ['produto_id', 'local_estoque_id', 'unidade', 'quantidade'],
  additionalProperties: false,
  properties: {
    produto_id: ID_TEXTO,
    local_estoque_id: ID_TEXTO,
    unidade: { type: 'string', minLength: 1, maxLength: 8 },
    quantidade: { type: 'string', pattern: PADRAO_DECIMAL.source },
  },
});
const PRODUTOS = Object.freeze({ type: 'array', maxItems: 50, items: PRODUTO_GASTO });
const OPERATION_ID = Object.freeze({ type: 'string', pattern: PADRAO_OPERATION_ID.source });

/** Decimal só como TEXTO (nunca número do JSON, já corrompido pelo float), como na saída manual. @param {any} request */
const recusarQuantidadeNumero = async (request) => {
  const produtos = request.body && typeof request.body === 'object' && Array.isArray(request.body.produtos) ? request.body.produtos : [];
  for (const item of produtos) {
    if (item && typeof item === 'object' && item.quantidade !== undefined && item.quantidade !== null && typeof item.quantidade !== 'string') {
      throw new AppError('REQUEST_VALIDATION_FAILED', 'quantidade do produto deve ser texto decimal (ex.: "80.5"), nunca número', {
        details: { field: 'quantidade', reason: 'valor_deve_ser_texto', campo: 'quantidade' },
      });
    }
  }
};

/** Sem situação, empresa nem usuário: o servidor decide (additionalProperties: false recusa com 400). */
const LANCAR_SCHEMA = {
  params: ID_ETAPA,
  body: {
    type: 'object',
    required: ['data', 'quantidade'],
    additionalProperties: false,
    properties: {
      data: DATA_APONTAMENTO,
      quantidade: QUANTIDADE,
      concluiu_etapa: { type: 'boolean' },
      observacao: OBSERVACAO,
      produtos: PRODUTOS,
      operation_id: OPERATION_ID,
    },
  },
};

const EDITAR_APONTAMENTO_SCHEMA = {
  params: ID_APONTAMENTO,
  body: {
    type: 'object',
    minProperties: 1,
    additionalProperties: false,
    properties: {
      data: DATA_APONTAMENTO,
      quantidade: QUANTIDADE,
      concluiu_etapa: { type: 'boolean' },
      observacao: OBSERVACAO,
      produtos: PRODUTOS,
      operation_id: OPERATION_ID,
    },
  },
};

/** @param {string[]} obrigatorios */
const OPCOES_SCHEMA = (obrigatorios) => ({
  querystring: {
    type: 'object',
    required: obrigatorios,
    additionalProperties: false,
    properties: {
      empresa_id: ID_TEXTO,
      q: { type: 'string', maxLength: 120 },
      cursor: { type: 'string', minLength: 1, maxLength: 2200 },
      limit: { type: 'integer', minimum: 1, maximum: LIMITE_OPCOES_MAXIMO, default: LIMITE_OPCOES_PADRAO },
    },
  },
});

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
  // ATIVIDADES-E1 — as opções do formulário (produtos ativos da fazenda, com as conversões; depósitos ativos). Leitura
  // para qualquer usuário logado, como a lista de processos: o modelo e o Lançar escolhem o produto sem a tela do estoque.
  app.get('/processos-area/opcoes/produtos', { onRequest: [app.autenticar], schema: OPCOES_SCHEMA(['empresa_id']) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesProdutos(request.contexto, comoObjeto(request.query));
  });
  app.get('/processos-area/opcoes/locais', { onRequest: [app.autenticar], schema: OPCOES_SCHEMA([]) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesLocais(request.contexto, comoObjeto(request.query));
  });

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
    { onRequest: [app.autenticar], preValidation: [recusarQuantidadeNumero], preHandler: [guarda.criar], schema: LANCAR_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const { id, etapaId } = /** @type {{id: string, etapaId: string}} */ (request.params);
      const processo = await lancar(request.contexto, id, etapaId, comoObjeto(request.body));
      return reply.status(201).send(processo);
    }
  );

  app.patch(
    '/processos-area/:id/apontamentos/:apontamentoId',
    { onRequest: [app.autenticar], preValidation: [recusarQuantidadeNumero], preHandler: [guarda.editar], schema: EDITAR_APONTAMENTO_SCHEMA },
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
