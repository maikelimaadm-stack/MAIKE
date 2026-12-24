/**
 * D-PROD-644 — rotas da manutenção do bem e do plano de preventiva.
 *
 * - GET    /manutencoes-bem?empresa_id=…[&bem_id=…][&situacao=ABERTA|CONCLUIDA]
 * - POST   /manutencoes-bem                  (idempotente por `operation_id`)
 * - PATCH  /manutencoes-bem/:id              (corrige o próprio registro; com `itens`, exige `operation_id`)
 * - POST   /manutencoes-bem/:id/concluir
 * - DELETE /manutencoes-bem/:id              (exclusão lógica; as peças voltam ao estoque por dentro)
 * - GET    /planos-manutencao-bem?empresa_id=…[&bem_id=…]   (com a situação calculada)
 * - POST   /planos-manutencao-bem
 * - PATCH  /planos-manutencao-bem/:id
 * - DELETE /planos-manutencao-bem/:id        (desliga: `ativo` false)
 *
 * O corpo nunca leva cliente nem usuário; a fazenda é conferida contra o tenant. Decimais só como TEXTO com ponto
 * ("2.5"); número do JSON é recusado antes do schema. Os valores em R$ só saem para quem tem "ver custos" (a mesma
 * permissão do diário da máquina e do custo das atividades).
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { TELAS, carregarAutorizacao, telaPermite } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { PADRAO_DECIMAL, PADRAO_OPERATION_ID } from '../estoqueSaidas/saidaEstoqueRegras.js';
import { concluirManutencao, corrigirManutencao, criarManutencao, excluirManutencao, listarManutencoes } from './manutencaoBemService.js';
import { alterarPlano, criarPlano, desativarPlano, listarPlanos } from './planoManutencaoService.js';
import { SCHEMA_ID_DO_APARELHO } from '../../shared/idempotency/idDoAparelho.js';
import { SCHEMA_VERSAO_ESPERADA } from '../../shared/sincronizacao/versaoDoRegistro.js';

const ID_TEXTO = Object.freeze({ type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' });
const ID_OU_NULO = Object.freeze({ anyOf: [ID_TEXTO, { type: 'null' }] });
const DATA = Object.freeze({ type: 'string', format: 'date', pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const DATA_OU_NULO = Object.freeze({ anyOf: [DATA, { type: 'null' }] });
const DECIMAL = Object.freeze({ type: 'string', pattern: PADRAO_DECIMAL.source });
const DECIMAL_OU_NULO = Object.freeze({ anyOf: [DECIMAL, { type: 'null' }] });
/** @param {number} max */
const TEXTO_OU_NULO = (max) => Object.freeze({ type: ['string', 'null'], maxLength: max });
const PARAMS_ID = Object.freeze({ type: 'object', required: ['id'], additionalProperties: false, properties: { id: { type: 'string', minLength: 1, maxLength: 64 } } });

/** Os campos com valor em R$ nas respostas da manutenção. */
export const CAMPOS_DE_VALOR_MANUTENCAO = Object.freeze(['custo', 'valor_total', 'custo_pecas', 'custo_total', 'valor_mao_de_obra', 'valor_terceiro']);

/** A mesma resposta sem nenhum campo de valor, em qualquer profundidade. @param {unknown} valor @returns {any} */
export const semValoresManutencao = (valor) => {
  if (Array.isArray(valor)) return valor.map(semValoresManutencao);
  if (valor === null || typeof valor !== 'object' || valor instanceof Date) return valor;
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [chave, v] of Object.entries(valor)) if (!CAMPOS_DE_VALOR_MANUTENCAO.includes(chave)) saida[chave] = semValoresManutencao(v);
  return saida;
};

const DECIMAIS_DO_TOPO = Object.freeze(['leitura', 'valor_mao_de_obra', 'valor_terceiro', 'horas_parada', 'intervalo_medidor', 'ultima_leitura']);

/** Decimal só como TEXTO (o número do JSON já chega corrompido pelo float). @param {any} request */
const recusarDecimalNumero = async (request) => {
  const corpo = request.body && typeof request.body === 'object' ? request.body : {};
  for (const campo of DECIMAIS_DO_TOPO) {
    if (corpo[campo] !== undefined && corpo[campo] !== null && typeof corpo[campo] !== 'string') {
      throw new AppError('REQUEST_VALIDATION_FAILED', `${campo} deve ser texto decimal (ex.: "2.5"), nunca número`, {
        details: { field: campo, reason: 'valor_deve_ser_texto', campo },
      });
    }
  }
  for (const item of Array.isArray(corpo.itens) ? corpo.itens : []) {
    if (item && typeof item === 'object' && item.quantidade !== undefined && item.quantidade !== null && typeof item.quantidade !== 'string') {
      throw new AppError('REQUEST_VALIDATION_FAILED', 'a quantidade da peça deve ser texto decimal (ex.: "2.5"), nunca número', {
        details: { field: 'quantidade', reason: 'valor_deve_ser_texto', campo: 'quantidade', lista: 'itens' },
      });
    }
  }
};

/** A peça ou o produto que sai do estoque (cada um do seu depósito). O teto de 20 e "maior que zero" ficam no serviço. */
const ITEM = Object.freeze({
  type: 'object',
  required: ['produto_id', 'local_estoque_id', 'quantidade', 'unidade'],
  additionalProperties: false,
  properties: { produto_id: ID_TEXTO, local_estoque_id: ID_TEXTO, quantidade: DECIMAL, unidade: { type: 'string', minLength: 1, maxLength: 64 } },
});
const ITENS = Object.freeze({ type: 'array', maxItems: 50, items: ITEM });

/** Os campos que a correção também aceita (o bem e a máquina do serviço não mudam). */
const CAMPOS_EDITAVEIS = Object.freeze({
  tipo: { type: 'string', minLength: 1, maxLength: 16 },
  descricao: { type: 'string', minLength: 1, maxLength: 2000 },
  data: DATA,
  data_conclusao: DATA_OU_NULO,
  leitura: DECIMAL_OU_NULO,
  oficina_id: ID_OU_NULO,
  responsavel_usuario_id: ID_OU_NULO,
  valor_mao_de_obra: DECIMAL_OU_NULO,
  valor_terceiro: DECIMAL_OU_NULO,
  horas_parada: DECIMAL_OU_NULO,
  plano_id: ID_OU_NULO,
  observacao: TEXTO_OU_NULO(2000),
  itens: ITENS,
});

const LISTAR_SCHEMA = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: { empresa_id: ID_TEXTO, bem_id: ID_TEXTO, situacao: { type: 'string', enum: ['ABERTA', 'CONCLUIDA'] } },
  },
};

const CRIAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'bem_id', 'tipo', 'descricao', 'data', 'operation_id'],
    additionalProperties: false,
    properties: {
      empresa_id: ID_TEXTO,
      bem_id: ID_TEXTO,
      maquina_servico_id: ID_OU_NULO,
      operation_id: { type: 'string', pattern: PADRAO_OPERATION_ID.source },
      ...CAMPOS_EDITAVEIS,
    },
  },
};

const CORRIGIR_SCHEMA = {
  params: PARAMS_ID,
  body: {
    type: 'object',
    additionalProperties: false,
    minProperties: 1,
    // D-PROD-702: a versão que a pessoa viu (`updatedAt`); sem ela (app antigo), corrige como antes.
    properties: { operation_id: { type: 'string', pattern: PADRAO_OPERATION_ID.source }, versao_esperada: SCHEMA_VERSAO_ESPERADA, ...CAMPOS_EDITAVEIS },
  },
};

const CONCLUIR_SCHEMA = {
  params: PARAMS_ID,
  body: {
    type: 'object',
    required: ['data_conclusao'],
    additionalProperties: false,
    properties: { data_conclusao: DATA, leitura: DECIMAL_OU_NULO, horas_parada: DECIMAL_OU_NULO, observacao: TEXTO_OU_NULO(2000) },
  },
};

const LISTAR_PLANOS_SCHEMA = {
  querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID_TEXTO, bem_id: ID_TEXTO } },
};

const CAMPOS_PLANO = Object.freeze({
  nome: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
  intervalo_medidor: DECIMAL_OU_NULO,
  intervalo_dias: { anyOf: [{ type: 'integer', minimum: 1, maximum: 36500 }, { type: 'null' }] },
  ultima_leitura: DECIMAL_OU_NULO,
  ultima_data: DATA_OU_NULO,
  observacao: TEXTO_OU_NULO(2000),
});

const CRIAR_PLANO_SCHEMA = {
  body: { type: 'object', required: ['empresa_id', 'bem_id', 'nome'], additionalProperties: false, properties: { id: SCHEMA_ID_DO_APARELHO, empresa_id: ID_TEXTO, bem_id: ID_TEXTO, ...CAMPOS_PLANO } },
};
const ALTERAR_PLANO_SCHEMA = { params: PARAMS_ID, body: { type: 'object', additionalProperties: false, minProperties: 1, properties: CAMPOS_PLANO } };
const ID_SCHEMA = { params: PARAMS_ID };

/** @param {unknown} valor @returns {any} */
const comoObjeto = (valor) => valor ?? {};

/** @param {import('fastify').FastifyInstance} app */
export const registrarManutencaoRoutes = async (app) => {
  const g = GUARDAS.manutencaoBem;
  const autenticado = { onRequest: [app.autenticar] };

  // Os valores em R$ só saem para quem tem "ver custos" (a mesma permissão do diário e do custo das atividades).
  app.addHook('preSerialization', async (request, reply, payload) => {
    if (reply.statusCode >= 400 || payload === null || typeof payload !== 'object') return payload;
    const aut = await carregarAutorizacao(request.contexto);
    return telaPermite(aut, TELAS.PROCESSOS_AREA, 'ver_custo') ? payload : semValoresManutencao(payload);
  });

  app.get('/manutencoes-bem', { ...autenticado, preHandler: [g.ver], schema: LISTAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarManutencoes(request.contexto, comoObjeto(request.query));
  });
  app.post('/manutencoes-bem', { ...autenticado, preValidation: [recusarDecimalNumero], preHandler: [g.criar], schema: CRIAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    return reply.status(201).send(await criarManutencao(request.contexto, comoObjeto(request.body)));
  });
  app.patch('/manutencoes-bem/:id', { ...autenticado, preValidation: [recusarDecimalNumero], preHandler: [g.editar], schema: CORRIGIR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return corrigirManutencao(request.contexto, id, comoObjeto(request.body));
  });
  app.post('/manutencoes-bem/:id/concluir', { ...autenticado, preValidation: [recusarDecimalNumero], preHandler: [g.editar], schema: CONCLUIR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return concluirManutencao(request.contexto, id, /** @type {any} */ (comoObjeto(request.body)));
  });
  app.delete('/manutencoes-bem/:id', { ...autenticado, preHandler: [g.excluir], schema: ID_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return excluirManutencao(request.contexto, id);
  });

  app.get('/planos-manutencao-bem', { ...autenticado, preHandler: [g.ver], schema: LISTAR_PLANOS_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarPlanos(request.contexto, comoObjeto(request.query));
  });
  app.post('/planos-manutencao-bem', { ...autenticado, preValidation: [recusarDecimalNumero], preHandler: [g.criar], schema: CRIAR_PLANO_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    return reply.status(201).send(await criarPlano(request.contexto, comoObjeto(request.body)));
  });
  app.patch('/planos-manutencao-bem/:id', { ...autenticado, preValidation: [recusarDecimalNumero], preHandler: [g.editar], schema: ALTERAR_PLANO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return alterarPlano(request.contexto, id, comoObjeto(request.body));
  });
  app.delete('/planos-manutencao-bem/:id', { ...autenticado, preHandler: [g.excluir], schema: ID_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{id: string}} */ (request.params);
    return desativarPlano(request.contexto, id);
  });
};
