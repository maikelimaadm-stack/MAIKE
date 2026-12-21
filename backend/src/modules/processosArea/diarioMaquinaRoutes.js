/**
 * Rotas do diário da máquina do serviço (registradas dentro das rotas de `/processos-area`, para valer o mesmo gancho
 * que tira `custo`, `custo_unitario` e `valor_total` de quem não tem "ver custo").
 *
 * - GET    /processos-area/diario-maquina?empresa_id=…[&maquina_servico_id=…][&servico_id=…]
 * - POST   /processos-area/diario-maquina          (idempotente por `operation_id`)
 * - PATCH  /processos-area/diario-maquina/:id      (só fecha o deslocamento aberto: `hora_fim` e/ou `horimetro_final`)
 * - GET    /processos-area/maquinas/:bemId/historico?empresa_id=…[&de=…][&ate=…]   (D-PROD-643: o histórico da máquina)
 *
 * O corpo nunca leva cliente, fazenda nem usuário: a fazenda sai da máquina do serviço; o resto, da sessão. Decimais só
 * como TEXTO com ponto ("2.5"); número do JSON é recusado antes do schema.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { AppError } from '../../shared/errors/AppError.js';
import { PADRAO_DECIMAL, PADRAO_OPERATION_ID } from '../estoqueSaidas/saidaEstoqueRegras.js';
import { fecharDeslocamento, lancarDiario, listarDiario } from './diarioMaquinaService.js';
import { historicoDaMaquina } from './historicoMaquinaService.js';

const ID_TEXTO = Object.freeze({ type: 'string', minLength: 1, maxLength: 64, pattern: '\\S' });
const ID_OU_NULO = Object.freeze({ anyOf: [ID_TEXTO, { type: 'null' }] });
const DATA = Object.freeze({ type: 'string', format: 'date', pattern: '^\\d{4}-\\d{2}-\\d{2}$' });
const HORA = Object.freeze({ type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' });
const HORA_OU_NULO = Object.freeze({ anyOf: [HORA, { type: 'null' }] });
const DECIMAL_OU_NULO = Object.freeze({ anyOf: [{ type: 'string', pattern: PADRAO_DECIMAL.source }, { type: 'null' }] });
/** @param {number} max */
const TEXTO_OU_NULO = (max) => Object.freeze({ type: ['string', 'null'], maxLength: max });

/** Os decimais do corpo (no topo); os da lista de produtos são conferidos à parte. */
const DECIMAIS_DO_TOPO = Object.freeze(['horimetro_inicial', 'horimetro_final', 'horas_deslocamento', 'area_feita', 'volume_l', 'litros', 'leitura', 'horas_parada', 'custo']);

/** Decimal só como TEXTO (o número do JSON já chega corrompido pelo float), como no lançamento da atividade. @param {any} request */
export const recusarDecimalNumero = async (request) => {
  const corpo = request.body && typeof request.body === 'object' ? request.body : {};
  for (const campo of DECIMAIS_DO_TOPO) {
    if (corpo[campo] !== undefined && corpo[campo] !== null && typeof corpo[campo] !== 'string') {
      throw new AppError('REQUEST_VALIDATION_FAILED', `${campo} deve ser texto decimal (ex.: "2.5"), nunca número`, {
        details: { field: campo, reason: 'valor_deve_ser_texto', campo },
      });
    }
  }
  for (const item of Array.isArray(corpo.produtos) ? corpo.produtos : []) {
    if (item && typeof item === 'object' && item.quantidade !== undefined && item.quantidade !== null && typeof item.quantidade !== 'string') {
      throw new AppError('REQUEST_VALIDATION_FAILED', 'a quantidade do produto deve ser texto decimal (ex.: "2.5"), nunca número', {
        details: { field: 'quantidade', reason: 'valor_deve_ser_texto', campo: 'quantidade', lista: 'produtos' },
      });
    }
  }
};

/** Produto da calda: todos saem do depósito do registro (`local_estoque_id`). O teto de 20 e "maior que zero" ficam no serviço (422). */
const PRODUTO_INSUMO = Object.freeze({
  type: 'object',
  required: ['produto_id', 'quantidade', 'unidade'],
  additionalProperties: false,
  properties: {
    produto_id: ID_TEXTO,
    quantidade: { type: 'string', pattern: PADRAO_DECIMAL.source },
    unidade: { type: 'string', minLength: 1, maxLength: 64 },
  },
});

const LISTAR_SCHEMA = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: { empresa_id: ID_TEXTO, maquina_servico_id: ID_TEXTO, servico_id: ID_TEXTO },
  },
};

/** O tipo é conferido no serviço (422 `tipo_invalido`), com a lista dos tipos na frase. */
export const LANCAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['maquina_servico_id', 'tipo', 'data', 'operador_id', 'operation_id'],
    additionalProperties: false,
    properties: {
      maquina_servico_id: ID_TEXTO,
      tipo: { type: 'string', minLength: 1, maxLength: 24 },
      data: DATA,
      hora_inicio: HORA_OU_NULO,
      hora_fim: HORA_OU_NULO,
      operador_id: ID_TEXTO,
      // O nome que a tela mostrou: o gravado é o do cadastro.
      operador_nome: TEXTO_OU_NULO(255),
      implemento_bem_id: ID_OU_NULO,
      motivo_troca_implemento: TEXTO_OU_NULO(500),
      horimetro_inicial: DECIMAL_OU_NULO,
      horimetro_final: DECIMAL_OU_NULO,
      horas_deslocamento: DECIMAL_OU_NULO,
      area_feita: DECIMAL_OU_NULO,
      parou: { type: 'boolean' },
      motivo_parada: TEXTO_OU_NULO(500),
      observacao: TEXTO_OU_NULO(2000),
      operation_id: { type: 'string', pattern: PADRAO_OPERATION_ID.source },
      // insumos (calda, sobra, uso de sobra, transferência e descarte)
      volume_l: DECIMAL_OU_NULO,
      produtos: { anyOf: [{ type: 'array', maxItems: 50, items: PRODUTO_INSUMO }, { type: 'null' }] },
      local_estoque_id: ID_OU_NULO,
      litros: DECIMAL_OU_NULO,
      destino_implemento_id: ID_OU_NULO,
      motivo: TEXTO_OU_NULO(500),
      origem_servico_id: ID_OU_NULO,
      // abastecimento
      produto_id: ID_OU_NULO,
      leitura: DECIMAL_OU_NULO,
      // manutenção (o custo com até 2 casas é conferido no serviço)
      tipo_manutencao: TEXTO_OU_NULO(64),
      descricao: TEXTO_OU_NULO(2000),
      horas_parada: DECIMAL_OU_NULO,
      custo: DECIMAL_OU_NULO,
      // D-PROD-643: o uso acima do salto máximo do medidor volta para a pessoa confirmar.
      confirmar_salto: { type: 'boolean' },
    },
  },
};

const FECHAR_SCHEMA = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: { type: 'string', minLength: 1, maxLength: 64 } } },
  // D-PROD-643: a chegada é a hora e/ou a leitura do medidor (o serviço exige a que o cadastro do bem pede).
  body: {
    type: 'object',
    additionalProperties: false,
    minProperties: 1,
    properties: { hora_fim: HORA_OU_NULO, horimetro_final: DECIMAL_OU_NULO, confirmar_salto: { type: 'boolean' } },
  },
};

const HISTORICO_SCHEMA = {
  params: { type: 'object', required: ['bemId'], additionalProperties: false, properties: { bemId: { type: 'string', minLength: 1, maxLength: 64 } } },
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: { empresa_id: ID_TEXTO, de: DATA, ate: DATA },
  },
};

/** @param {unknown} valor @returns {any} */
const comoObjeto = (valor) => valor ?? {};

/** @param {import('fastify').FastifyInstance} app */
export const registrarDiarioMaquinaRoutes = (app) => {
  app.get('/processos-area/diario-maquina', { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.ver], schema: LISTAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarDiario(request.contexto, comoObjeto(request.query));
  });

  app.post(
    '/processos-area/diario-maquina',
    { onRequest: [app.autenticar], preValidation: [recusarDecimalNumero], preHandler: [GUARDAS.lancarAtividade.criar], schema: LANCAR_SCHEMA },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const registro = await lancarDiario(request.contexto, comoObjeto(request.body));
      return reply.status(201).send(registro);
    }
  );

  app.patch(
    '/processos-area/diario-maquina/:id',
    { onRequest: [app.autenticar], preValidation: [recusarDecimalNumero], preHandler: [GUARDAS.lancarAtividade.editar], schema: FECHAR_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { id } = /** @type {{id: string}} */ (request.params);
      return fecharDeslocamento(request.contexto, id, comoObjeto(request.body));
    }
  );

  app.get(
    '/processos-area/maquinas/:bemId/historico',
    { onRequest: [app.autenticar], preHandler: [GUARDAS.lancarAtividade.ver], schema: HISTORICO_SCHEMA },
    async (request) => {
      exigirAuthContext(request.contexto.auth);
      const { bemId } = /** @type {{bemId: string}} */ (request.params);
      return historicoDaMaquina(request.contexto, bemId, comoObjeto(request.query));
    }
  );
};
