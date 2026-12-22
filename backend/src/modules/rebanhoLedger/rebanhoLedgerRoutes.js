/**
 * Rotas do ledger do rebanho por posição — R2E-P1 (D-PROD-107).
 * Corpo estrito: saldo, posição de destino, tenant, autor e efeitos são do
 * servidor; qualquer outro campo é 400.
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { LIMITE_MAXIMO_DA_VERIFICACAO, listarPosicoes, MAX_ITENS_TRANSFERENCIA, saldosNaData, totaisNasDatas, transferir, verificarLedger } from './rebanhoLedgerService.js';
import { porMapa } from '../../shared/auth/autorizacaoTela.js';
import { editarInformacaoPosicao } from './rebanhoLedgerInformacao.js';
import { executarComandoIdentificador } from './rebanhoLedgerIdentificador.js';
import { ESCOPOS_LOTE, MODOS_CATEGORIA_LOTE, executarComandoLoteOperacional, listarLotesOperacionais } from './rebanhoLedgerLoteOperacional.js';
import { NOME_LOTE_MAX } from './loteOperacionalRegras.js';
import { cabecasNoPeriodo } from './rebanhoLedgerRetratos.js';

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
// Etapa 3C: sem a rota de ativação — toda fazenda nasce no ledger (`ativarEmpresaNova`, na criação da empresa).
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
/*
 * Etapa 3B-1 (D-PROD-410): as rotas da troca de modelo (`/rebanho/modelo-novo/simulacao`, `ativacao`, `volta` e
 * `situacao`, D-PROD-400) saíram — toda fazenda está no modelo pasto × categoria e nenhuma volta ao antigo.
 */
/**
 * Etapa 4: o comando do identificador. `identificador: null` (ou sem sigla e sem nome) =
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
const LOTE_OPERACIONAL_SCHEMA = {
  body: {
    type: 'object',
    required: ['operation_id', 'empresa_id', 'novo_nome'],
    additionalProperties: false,
    properties: {
      operation_id: OPERATION_ID,
      empresa_id: ID,
      escopo: { type: 'string', enum: [...ESCOPOS_LOTE] },
      area_id: { type: ['string', 'null'], maxLength: 64 },
      lote_origem_id: { type: ['string', 'null'], maxLength: 64 },
      novo_nome: { type: 'string', minLength: 1, maxLength: NOME_LOTE_MAX, pattern: '\\S' },
      modo_categorias: { type: 'string', enum: [...MODOS_CATEGORIA_LOTE] },
      categorias_selecionadas: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 128 } },
      categorias_manejo_selecionadas: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 160 } },
      posicao_ids: { type: ['array', 'null'], minItems: 1, maxItems: 200, items: ID },
      esperado_posicao_ids: { type: ['array', 'null'], maxItems: 200, items: ID },
      esperado_total_cabecas: { type: ['integer', 'null'], minimum: 0, maximum: 10000000 },
      esperado_saldos: {
        type: ['array', 'null'],
        maxItems: 200,
        items: {
          type: 'object',
          required: ['id', 'quantidade_cabecas'],
          additionalProperties: false,
          properties: {
            id: ID,
            quantidade_cabecas: { type: 'integer', minimum: 0, maximum: 10000000 },
          },
        },
      },
      confirmar_escopo_global: { type: 'boolean' },
      confirmar_lote_existente: { type: 'boolean' },
      confirmar_lote_existente_id: { type: ['string', 'null'], maxLength: 64 },
      data_movimentacao: { type: ['string', 'null'], minLength: 10, maxLength: 40 },
      observacoes: { type: ['string', 'null'], maxLength: 4000 },
    },
  },
};
const EMPRESA_QUERY = (extra = {}, required = []) => ({
  querystring: { type: 'object', required: ['empresa_id', ...required], additionalProperties: false, properties: { empresa_id: ID, ...extra } },
});
const SALDOS_SCHEMA = {
  querystring: {
    ...EMPRESA_QUERY({
      data: { type: 'string', minLength: 10, maxLength: 10 },
      datas: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}(,\\d{4}-\\d{2}-\\d{2}){0,30}$' },
      area_id: ID,
    }).querystring,
    oneOf: [{ required: ['data'] }, { required: ['datas'] }],
  },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarRebanhoLedgerRoutes = async (app) => {
  app.get('/rebanho/posicoes', { onRequest: [app.autenticar], schema: EMPRESA_QUERY({ incluir_vazias: { type: 'string', enum: ['true', 'false'] } }) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarPosicoes(request.contexto, /** @type {any} */ (request.query));
  });
  app.get('/rebanho/lotes-operacionais', { onRequest: [app.autenticar], schema: EMPRESA_QUERY({ updated_after: { type: 'string', minLength: 10, maxLength: 40 } }) }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarLotesOperacionais(request.contexto, /** @type {any} */ (request.query));
  });
  // `data`: posições, áreas e total do dia. `datas` (até 31 dias, separados por vírgula): só o total de cada um.
  app.get('/rebanho/saldos', { onRequest: [app.autenticar], schema: SALDOS_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const filtros = /** @type {any} */ (request.query);
    return filtros.datas === undefined ? saldosNaData(request.contexto, filtros) : totaisNasDatas(request.contexto, filtros);
  });
  // Etapa 5 (D-PROD-412): cabeças-dia de cada grupo num período (o fechamento do consumo do cocho reparte por elas).
  app.get('/rebanho/periodo', {
    onRequest: [app.autenticar],
    schema: EMPRESA_QUERY({ de: { type: 'string', minLength: 10, maxLength: 10 }, ate: { type: 'string', minLength: 10, maxLength: 10 }, posicao_ids: { type: 'string', maxLength: 13000 } }, ['de', 'ate', 'posicao_ids']),
  }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return cabecasNoPeriodo(request.contexto, /** @type {any} */ (request.query));
  });
  // D-PROD-702: lê a fazenda inteira e nenhuma tela usa: só o administrador.
  app.get('/rebanho/verificacao', {
    onRequest: [app.autenticar],
    preHandler: [GUARDAS.rebanhoVerificacao.ver],
    schema: EMPRESA_QUERY({ limite: { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO_DA_VERIFICACAO } }),
  }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { limite, ...filtros } = /** @type {any} */ (request.query);
    return verificarLedger(request.contexto, filtros, limite === undefined ? {} : { limite });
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
  app.post('/rebanho/comandos/lote-operacional', { onRequest: [app.autenticar], preHandler: [porMapa('renomear_lotes')], schema: LOTE_OPERACIONAL_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { status, body } = await executarComandoLoteOperacional(request.contexto, /** @type {any} */ (request.body));
    return reply.status(status).send(body);
  });
  app.post('/rebanho/comandos/transferencia', { onRequest: [app.autenticar], preHandler: [GUARDAS.rebanhoComandos.transferir], schema: TRANSFERENCIA_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { status, body } = await transferir(request.contexto, /** @type {any} */ (request.body));
    return reply.status(status).send(body);
  });
};
