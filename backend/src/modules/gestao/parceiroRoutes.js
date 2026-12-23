/**
 * D-PROD-146 — rotas de Parceiros (sobre o model Fornecedor). Schemas fechados;
 * guardas da tela Parceiros; sem DELETE (a tela inativa). As rotas antigas de
 * `/fornecedores` (seletor do Cadastro de Lotes) não mudam.
 */

import { CORPO_DOS_EXTRAS, comExtras } from '../../plataforma/porta/camposExtras.js';
import { SCHEMA_ID_DO_APARELHO } from '../../shared/idempotency/idDoAparelho.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { LIMITE_MAXIMO, LIMITE_PADRAO } from '../../shared/pagination/keysetCursor.js';
import { CUSTOS_FUNCIONARIO } from '../fornecedores/fornecedorDominio.js';
import { invalido } from './gestaoComum.js';
import { PAPEIS, TIPOS_FUNCIONARIO, TIPOS_PESSOA, atualizar, criar, detalhar, listar } from './parceiroService.js';

/** Texto decimal não negativo, até 10 dígitos e 4 casas (D-PROD-208: custos do funcionário). */
const DECIMAL = { type: ['string', 'null'], pattern: '^\\d{1,10}(\\.\\d{1,4})?$' };

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const TEXTO = (max) => ({ type: ['string', 'null'], maxLength: max });
const PARAMS = { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } };

const CAMPOS = Object.freeze({
  tipo_pessoa: { type: 'string', enum: [...TIPOS_PESSOA] },
  nome: { type: 'string', minLength: 1, maxLength: 255 },
  razao_social: TEXTO(255),
  cpf: TEXTO(32),
  cnpj: TEXTO(32),
  rg: TEXTO(32),
  data_nascimento: TEXTO(10),
  inscricao_estadual: TEXTO(64),
  nome_responsavel: TEXTO(255),
  telefone: TEXTO(64),
  email: TEXTO(255),
  endereco: TEXTO(255),
  cidade: TEXTO(128),
  codigo_ibge: TEXTO(16),
  estado: TEXTO(8),
  cep: TEXTO(16),
  observacoes: TEXTO(2000),
  papeis: { type: 'array', maxItems: PAPEIS.length, uniqueItems: true, items: { type: 'string', enum: [...PAPEIS] } },
  ativo: { type: 'boolean' },
  // D-PROD-208 — dados do papel funcionário (só com o papel; o serviço confere). Custos em TEXTO decimal.
  funcionario_tipo: { type: ['string', 'null'], enum: [...TIPOS_FUNCIONARIO, null] },
  funcionario_cargo: TEXTO(120),
  funcionario_custo_hora: DECIMAL,
  funcionario_custo_diaria: DECIMAL,
});

const LISTAR = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: {
      empresa_id: ID,
      limit: { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO, default: LIMITE_PADRAO },
      cursor: { type: 'string', minLength: 1, maxLength: 512 },
      q: { type: 'string', maxLength: 120 },
      ativo: { type: 'string', enum: ['true', 'false'] },
      papel: { type: 'string', enum: [...PAPEIS] },
    },
  },
};
// D-PROD-600: `id` opcional, gerado no aparelho (UUID, D-PROD-308): repetir a criação devolve o mesmo parceiro (o cartão do
// MAK IA tocado duas vezes não cria dois).
const CRIAR = { body: { type: 'object', required: ['empresa_id', 'tipo_pessoa', 'nome'], additionalProperties: false, properties: { empresa_id: ID, id: SCHEMA_ID_DO_APARELHO, ...CAMPOS, ...CORPO_DOS_EXTRAS } } };
const ATUALIZAR = { params: PARAMS, body: { type: 'object', required: ['empresa_id'], minProperties: 2, additionalProperties: false, properties: { empresa_id: ID, ...CAMPOS, ...CORPO_DOS_EXTRAS } } };
const DETALHE = { params: PARAMS, querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } } };

const ctx = (request) => {
  exigirAuthContext(request.contexto.auth);
  return request.contexto;
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarParceiroRoutes = async (app) => {
  const g = GUARDAS.parceiro;
  // D-PROD-208: custo em número JSON → 400 antes da coerção do AJV (o `Number` perderia casas).
  app.addHook('preValidation', async (request) => {
    const corpo = /** @type {Record<string, unknown>|null} */ (request.body && typeof request.body === 'object' ? request.body : null);
    for (const campo of CUSTOS_FUNCIONARIO) {
      const v = corpo?.[campo];
      if (v !== null && v !== undefined && typeof v !== 'string') {
        throw invalido(`${campo} deve ser texto decimal (ex.: "12.5"), nunca número`, { field: campo, reason: 'valor_deve_ser_texto' });
      }
    }
  });
  app.get('/parceiros', { onRequest: [app.autenticar], preHandler: [g.ver], schema: LISTAR }, async (request) =>
    comExtras(ctx(request), 'parceiro', await listar(ctx(request), /** @type {any} */ (request.query))));
  app.get('/parceiros/:id', { onRequest: [app.autenticar], preHandler: [g.ver], schema: DETALHE }, async (request) =>
    comExtras(ctx(request), 'parceiro', await detalhar(ctx(request), /** @type {any} */ (request.params).id, /** @type {any} */ (request.query))));
  app.post('/parceiros', { onRequest: [app.autenticar], preHandler: [g.criar], schema: CRIAR }, async (request, reply) =>
    reply.status(201).send(await comExtras(ctx(request), 'parceiro', await criar(ctx(request), /** @type {any} */ (request.body)))));
  app.patch('/parceiros/:id', { onRequest: [app.autenticar], preHandler: [g.editar], schema: ATUALIZAR }, async (request) =>
    comExtras(ctx(request), 'parceiro', await atualizar(ctx(request), /** @type {any} */ (request.params).id, /** @type {any} */ (request.body))));
};
