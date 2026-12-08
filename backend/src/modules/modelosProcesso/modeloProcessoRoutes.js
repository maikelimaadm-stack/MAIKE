/**
 * Rotas de ModeloProcesso (ATIVIDADES-B). Espelho das de TipoAtividade.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { listar, criar, atualizar, excluir, VALE_PARA, DIAS_APOS_ANTERIOR_MAX, PADRAO_DOSE } from './modeloProcessoService.js';

/** ATIVIDADES-E1: produto previsto da etapa (a dose em texto decimal; o limite de 20 é conferido no serviço, com a frase). */
const PRODUTO_PREVISTO = Object.freeze({
  type: 'object',
  required: ['produto_id', 'dose_por_ha'],
  additionalProperties: false,
  properties: {
    produto_id: { type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' },
    dose_por_ha: { type: 'string', pattern: PADRAO_DOSE.source },
  },
});

const ETAPA = Object.freeze({
  type: 'object',
  required: ['tipo_atividade_id'],
  additionalProperties: false,
  properties: {
    tipo_atividade_id: { type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' },
    dias_apos_anterior: { type: 'integer', minimum: 0, maximum: DIAS_APOS_ANTERIOR_MAX },
    observacao: { type: ['string', 'null'], maxLength: 2000 },
    produtos: { type: 'array', maxItems: 50, items: PRODUTO_PREVISTO },
  },
});

/** "Sem etapa" é conferido no serviço, com a frase clara (422); aqui só o limite de tamanho. */
const CAMPOS = Object.freeze({
  nome: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  vale_para: { type: 'string', enum: [...VALE_PARA] },
  descricao: { type: ['string', 'null'], maxLength: 2000 },
  ativo: { type: 'boolean' },
  etapas: { type: 'array', maxItems: 100, items: ETAPA },
});

const ID = Object.freeze({
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
});

const CRIAR_SCHEMA = {
  body: { type: 'object', required: ['nome', 'etapas'], additionalProperties: false, properties: { ...CAMPOS } },
};

const ATUALIZAR_SCHEMA = {
  params: ID,
  body: { type: 'object', minProperties: 1, additionalProperties: false, properties: { ...CAMPOS } },
};

const EXCLUIR_SCHEMA = { params: ID };

/** @param {unknown} corpo @returns {Record<string, unknown>} */
const corpoValidado = (corpo) => /** @type {Record<string, unknown>} */ (corpo);

/** @param {import('fastify').FastifyInstance} app */
export const registrarModeloProcessoRoutes = async (app) => {
  // Leitura para qualquer usuário logado, como /tipos-atividade.
  app.get('/modelos-processo', { onRequest: [app.autenticar] }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listar(request.contexto);
  });

  app.post('/modelos-processo', { onRequest: [app.autenticar], preHandler: [GUARDAS.modeloProcesso.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const modelo = await criar(request.contexto, corpoValidado(request.body));
    return reply.status(201).send(modelo);
  });

  app.patch('/modelos-processo/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.modeloProcesso.editar], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, corpoValidado(request.body));
  });

  app.delete('/modelos-processo/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.modeloProcesso.excluir], schema: EXCLUIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });
};
