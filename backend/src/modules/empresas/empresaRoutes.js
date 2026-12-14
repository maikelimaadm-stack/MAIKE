/**
 * Rotas de Empresa (P5.4).
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { listar, criar, atualizar, excluir, configurarFusoHorario, configurarVisualizacaoRebanho } from './empresaService.js';
import { VISUALIZACOES_REBANHO } from '../rebanhoLedger/loteOperacionalRegras.js';
import { porTela, TELAS } from '../../shared/auth/autorizacaoTela.js';

const CAMPOS = Object.freeze({
  apelido: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  nome: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
  tipo_pessoa: { type: 'string', minLength: 1, maxLength: 32 },
  cpf: { type: ['string', 'null'], maxLength: 32 },
  rg: { type: ['string', 'null'], maxLength: 32 },
  cnpj: { type: ['string', 'null'], maxLength: 32 },
  inscricao_estadual: { type: ['string', 'null'], maxLength: 64 },
  telefone: { type: ['string', 'null'], maxLength: 64 },
  email: { type: ['string', 'null'], maxLength: 255 },
  endereco: { type: ['string', 'null'], maxLength: 255 },
  cidade: { type: ['string', 'null'], maxLength: 128 },
  estado: { type: ['string', 'null'], maxLength: 8 },
  cep: { type: ['string', 'null'], maxLength: 16 },
  logotipo_url: { type: ['string', 'null'], maxLength: 2000 },
  observacoes: { type: ['string', 'null'], maxLength: 2000 },
});

const CRIAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['apelido', 'nome', 'tipo_pessoa'],
    additionalProperties: false,
    // D-PROD-122: o fuso pode nascer com a empresa (auditado no create). Depois,
    // só pela rota administrativa PUT /empresas/:id/fuso-horario.
    properties: { ...CAMPOS, fuso_horario: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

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
    properties: { ...CAMPOS },
  },
};

const ID_SCHEMA = {
  params: {
    type: 'object',
    required: ['id'],
    additionalProperties: false,
    properties: { id: { type: 'string', minLength: 1, maxLength: 64 } },
  },
};

/** D-PROD-122: fuso IANA da fazenda — rota própria, só administrador, auditada. */
const FUSO_SCHEMA = {
  params: ID_SCHEMA.params,
  body: {
    type: 'object',
    required: ['fuso_horario'],
    additionalProperties: false,
    properties: {
      fuso_horario: { type: 'string', minLength: 1, maxLength: 64 },
      motivo: { type: 'string', minLength: 3, maxLength: 500 },
    },
  },
};

/** MAIKE-REBANHO-LOTES-01: organização visual padrão do rebanho no mapa — só administrador, auditada. */
const VISUALIZACAO_REBANHO_SCHEMA = {
  params: ID_SCHEMA.params,
  body: {
    type: 'object',
    required: ['visualizacao_rebanho'],
    additionalProperties: false,
    properties: {
      visualizacao_rebanho: { type: 'string', enum: [...VISUALIZACOES_REBANHO] },
    },
  },
};

const LISTAR_SCHEMA = {
  querystring: {
    type: 'object',
    additionalProperties: false,
    properties: {},
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarEmpresaRoutes = async (app) => {
  app.get('/empresas', { onRequest: [app.autenticar], schema: LISTAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const query = /** @type {Record<string, string>} */ (request.query ?? {});
    let registros = await listar(request.contexto, query);

    return registros;
  });

  app.post('/empresas', { onRequest: [app.autenticar], preHandler: [porTela(TELAS.EMPRESA, 'novo')], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const registro = await criar(request.contexto, /** @type {Record<string, unknown>} */ (request.body));
    return reply.status(201).send(registro);
  });

  app.patch('/empresas/:id', { onRequest: [app.autenticar], preHandler: [porTela(TELAS.EMPRESA, 'editar')], schema: ATUALIZAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return atualizar(request.contexto, id, /** @type {Record<string, unknown>} */ (request.body));
  });

  app.put('/empresas/:id/fuso-horario', { onRequest: [app.autenticar], schema: FUSO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return configurarFusoHorario(request.contexto, id, /** @type {Record<string, unknown>} */ (request.body));
  });

  app.put('/empresas/:id/visualizacao-rebanho', { onRequest: [app.autenticar], schema: VISUALIZACAO_REBANHO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return configurarVisualizacaoRebanho(request.contexto, id, /** @type {Record<string, unknown>} */ (request.body));
  });

  app.delete('/empresas/:id', { onRequest: [app.autenticar], preHandler: [porTela(TELAS.EMPRESA, 'excluir')], schema: ID_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    await excluir(request.contexto, id);
    return reply.status(204).send();
  });
};
