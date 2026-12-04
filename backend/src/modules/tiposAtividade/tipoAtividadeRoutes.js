/**
 * Rotas de TipoAtividade (ATIVIDADES-A). Espelho das de TipoTarefa.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { listar, criar, atualizar, excluir, VALE_PARA, MEDIDO_EM } from './tipoAtividadeService.js';

/** Os dias de carência só são conferidos (1 a 365) no serviço, com a frase clara (422). */
const CAMPOS = Object.freeze({
  nome: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  grupo_atividade_id: { type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' },
  vale_para: { type: 'string', enum: [...VALE_PARA] },
  medido_em: { type: 'string', enum: [...MEDIDO_EM] },
  pede_produto: { type: 'boolean' },
  pede_maquina: { type: 'boolean' },
  pede_mao_de_obra: { type: 'boolean' },
  tem_carencia: { type: 'boolean' },
  dias_carencia: { type: ['integer', 'null'] },
  descricao: { type: ['string', 'null'], maxLength: 2000 },
  ativo: { type: 'boolean' },
});

const ID = Object.freeze({
  type: 'object',
  required: ['id'],
  additionalProperties: false,
  properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
});

const CRIAR_SCHEMA = {
  body: { type: 'object', required: ['nome', 'grupo_atividade_id'], additionalProperties: false, properties: { ...CAMPOS } },
};

const ATUALIZAR_SCHEMA = {
  params: ID,
  body: { type: 'object', minProperties: 1, additionalProperties: false, properties: { ...CAMPOS } },
};

const EXCLUIR_SCHEMA = { params: ID };

/** @param {unknown} corpo @returns {Record<string, unknown>} */
const corpoValidado = (corpo) => /** @type {Record<string, unknown>} */ (corpo);

/** @param {import('fastify').FastifyInstance} app */
export const registrarTipoAtividadeRoutes = async (app) => {
  // Leitura para qualquer usuário logado, como /tipos-tarefa: o formulário do tipo de tarefa lista os ativos.
  app.get('/tipos-atividade', { onRequest: [app.autenticar] }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listar(request.contexto);
  });

  app.post('/tipos-atividade', { onRequest: [app.autenticar], preHandler: [GUARDAS.tipoAtividade.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const tipo = await criar(request.contexto, corpoValidado(request.body));
    return reply.status(201).send(tipo);
  });

  app.patch('/tipos-atividade/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.tipoAtividade.editar], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, corpoValidado(request.body));
  });

  app.delete('/tipos-atividade/:id', { onRequest: [app.autenticar], preHandler: [GUARDAS.tipoAtividade.excluir], schema: EXCLUIR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });
};
