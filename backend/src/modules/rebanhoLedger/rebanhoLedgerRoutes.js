/**
 * Rotas do ledger do rebanho por posição — R2E-P1 (D-PROD-107).
 * Corpo estrito: saldo, posição de destino, tenant, autor e efeitos são do
 * servidor; qualquer outro campo é 400.
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { ativarLedger, listarPosicoes, MAX_ITENS_TRANSFERENCIA, MODOS_ATIVACAO, saldosNaData, transferir, verificarLedger } from './rebanhoLedgerService.js';
import { porMapa } from '../../shared/auth/autorizacaoTela.js';
import { editarInformacaoPosicao } from './rebanhoLedgerInformacao.js';
import { ativarModeloNovo, simularModeloNovo, situacaoModeloNovo } from './rebanhoLedgerModeloNovo.js';
import { MOTIVO_VOLTA_MAX, voltarModeloNovo } from './rebanhoLedgerVolta.js';
import { executarComandoIdentificador } from './rebanhoLedgerIdentificador.js';

const ID = { type: 'string', minLength: 1, maxLength: 64 };
const OPERATION_ID = { type: 'string', minLength: 8, maxLength: 160, pattern: '^[A-Za-z0-9_.:-]+$' };

const TRANSFERENCIA_SCHEMA = {
  body: {
    type: 'object',
    required: ['operation_id', 'empresa_id', 'area_destino_id', 'data_movimentacao', 'itens'],
    additionalProperties: false,
    properties: {
      operation_id: OPERATION_ID,
      empresa_id: ID,
      area_destino_id: ID,
      data_movimentacao: { type: 'string', minLength: 10, maxLength: 40 },
      observacoes: { type: 'string', maxLength: 4000 },
      itens: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_ITENS_TRANSFERENCIA,
        items: {
          type: 'object',
          required: ['posicao_id', 'quantidade'],
          additionalProperties: false,
          properties: { posicao_id: ID, quantidade: { type: 'integer', minimum: 1, maximum: 1000000 } },
        },
      },
    },
  },
};
const ATIVACAO_SCHEMA = {
  body: {
    type: 'object',
    required: ['operation_id', 'empresa_id'],
    additionalProperties: false,
    properties: { operation_id: OPERATION_ID, empresa_id: ID, modo: { type: 'string', enum: [...MODOS_ATIVACAO] }, data_corte: { type: 'string', minLength: 10, maxLength: 10 } },
  },
};
/**
 * D-PROD-139: Editar Informação da posição. Só os campos descritivos; qualquer
 * outro (quantidade, área, peso, categoria, sexo, manejo, identidade, linhagem,
 * entrada, tenant) → 400 pelo schema fechado. Pelo menos um campo além da empresa.
 */
const TEXTO_OPCIONAL = (max) => ({ type: ['string', 'null'], maxLength: max });
const INFORMACAO_POSICAO_SCHEMA = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } },
  body: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    minProperties: 2,
    properties: {
      empresa_id: ID,
      nome: { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' },
      identificador_nome: TEXTO_OPCIONAL(255),
      identificador_sigla: TEXTO_OPCIONAL(32),
      identificador_cor: TEXTO_OPCIONAL(32),
    },
  },
};
/**
 * Etapa 3A (D-PROD-400): o modelo pasto × categoria por fazenda. Admin do tenant (relido dentro da transação, no
 * serviço); corpo estrito. A assinatura é o sha256 (hex) do relatório da simulação.
 */
const MODELO_NOVO_SIMULACAO_SCHEMA = {
  body: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } },
};
const MODELO_NOVO_ATIVACAO_SCHEMA = {
  body: {
    type: 'object',
    required: ['operation_id', 'empresa_id', 'assinatura_simulacao'],
    additionalProperties: false,
    properties: { operation_id: OPERATION_ID, empresa_id: ID, assinatura_simulacao: { type: 'string', minLength: 64, maxLength: 64, pattern: '^[0-9a-f]{64}$' } },
  },
};
const MODELO_NOVO_VOLTA_SCHEMA = {
  body: {
    type: 'object',
    required: ['operation_id', 'empresa_id', 'motivo'],
    additionalProperties: false,
    properties: { operation_id: OPERATION_ID, empresa_id: ID, motivo: { type: 'string', minLength: 1, maxLength: MOTIVO_VOLTA_MAX, pattern: '\\S' } },
  },
};
/**
 * Etapa 4: o comando do identificador (modelo pasto × categoria). `identificador: null` (ou sem sigla e sem nome) =
 * tirar o identificador. A origem nunca vem do cliente: é repartida pela regra proporcional no servidor.
 */
const IDENTIFICADOR_SCHEMA = {
  body: {
    type: 'object',
    required: ['operation_id', 'empresa_id', 'posicao_id', 'quantidade', 'data_movimentacao', 'identificador'],
    additionalProperties: false,
    properties: {
      operation_id: OPERATION_ID,
      empresa_id: ID,
      posicao_id: ID,
      quantidade: { type: 'integer', minimum: 1, maximum: 1000000 },
      data_movimentacao: { type: 'string', minLength: 10, maxLength: 40 },
      identificador: {
        type: ['object', 'null'],
        additionalProperties: false,
        properties: { nome: TEXTO_OPCIONAL(255), sigla: TEXTO_OPCIONAL(32), cor: TEXTO_OPCIONAL(32) },
      },
      observacoes: { type: 'string', maxLength: 4000 },
    },
  },
};
const EMPRESA_QUERY = (extra = {}, required = []) => ({
  querystring: { type: 'object', required: ['empresa_id', ...required], additionalProperties: false, properties: { empresa_id: ID, ...extra } },
});

/** @param {import('fastify').FastifyInstance} app */
export const registrarRebanhoLedgerRoutes = async (app) => {
  app.get('/rebanho/posicoes', { onRequest: [app.autenticar], schema: EMPRESA_QUERY({ incluir_vazias: { type: 'string', enum: ['true', 'false'] } }) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarPosicoes(request.contexto, /** @type {any} */ (request.query));
  });
  app.get('/rebanho/saldos', { onRequest: [app.autenticar], schema: EMPRESA_QUERY({ data: { type: 'string', minLength: 10, maxLength: 10 }, area_id: ID }, ['data']) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return saldosNaData(request.contexto, /** @type {any} */ (request.query));
  });
  app.get('/rebanho/verificacao', { onRequest: [app.autenticar], schema: EMPRESA_QUERY() }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return verificarLedger(request.contexto, /** @type {any} */ (request.query));
  });
  app.post('/rebanho/ativacao', { onRequest: [app.autenticar], schema: ATIVACAO_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { status, body } = await ativarLedger(request.contexto, /** @type {any} */ (request.body));
    return reply.status(status).send(body);
  });
  app.post('/rebanho/modelo-novo/simulacao', { onRequest: [app.autenticar], schema: MODELO_NOVO_SIMULACAO_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { status, body } = await simularModeloNovo(request.contexto, /** @type {any} */ (request.body));
    return reply.status(status).send(body);
  });
  app.post('/rebanho/modelo-novo/ativacao', { onRequest: [app.autenticar], schema: MODELO_NOVO_ATIVACAO_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { status, body } = await ativarModeloNovo(request.contexto, /** @type {any} */ (request.body));
    return reply.status(status).send(body);
  });
  app.post('/rebanho/modelo-novo/volta', { onRequest: [app.autenticar], schema: MODELO_NOVO_VOLTA_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { status, body } = await voltarModeloNovo(request.contexto, /** @type {any} */ (request.body));
    return reply.status(status).send(body);
  });
  app.get('/rebanho/modelo-novo/situacao', { onRequest: [app.autenticar], schema: EMPRESA_QUERY() }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return situacaoModeloNovo(request.contexto, /** @type {any} */ (request.query));
  });
  app.patch('/rebanho/posicoes/:id/informacoes', { onRequest: [app.autenticar], preHandler: [porMapa('renomear_lotes')], schema: INFORMACAO_POSICAO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{ id: string }} */ (request.params);
    return editarInformacaoPosicao(request.contexto, id, /** @type {any} */ (request.body));
  });
  app.post('/rebanho/comandos/identificador', { onRequest: [app.autenticar], preHandler: [porMapa('renomear_lotes')], schema: IDENTIFICADOR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { status, body } = await executarComandoIdentificador(request.contexto, /** @type {any} */ (request.body));
    return reply.status(status).send(body);
  });
  app.post('/rebanho/comandos/transferencia', { onRequest: [app.autenticar], preHandler: [porMapa('mover_lotes')], schema: TRANSFERENCIA_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { status, body } = await transferir(request.contexto, /** @type {any} */ (request.body));
    return reply.status(status).send(body);
  });
};
