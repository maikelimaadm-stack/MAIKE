/**
 * D-PROD-159 (Patrimônio P1-02), revisto pela D-PROD-162 (SIMPLIFICA-01) —
 * rotas dos abastecimentos de bens (tela `pat-abastecimentos`, 14 rotas):
 *
 *  - `GET  /patrimonio-abastecimentos` (ver) — lista keyset com filtros
 *  - `GET  /patrimonio-abastecimentos/:id` (ver) — detalhe
 *  - `POST /patrimonio-abastecimentos-previa` (criar) — plano sem escrita
 *  - `POST /patrimonio-abastecimentos` (criar) — confirma (201; replay 200)
 *  - `PATCH /patrimonio-abastecimentos/:id` (corrigir) — corrige no próprio registro (D-PROD-760)
 *  - `POST /patrimonio-abastecimentos/:id/cancelar` (cancelar) — estorno exato
 *  - `GET  /patrimonio-abastecimentos-consumo` (ver) — consumo do bem
 *  - `GET  /patrimonio-abastecimentos-opcoes/{bens,tanques,produtos-filtro}` (ver)
 *  - `GET  /patrimonio-abastecimentos-opcoes/produtos-do-bem` (ver) — os Produtos
 *    aceitos pelos tanques ativos do bem, com os tanques de cada um, mais o
 *    `resumo` do conjunto inteiro (só leitura)
 *  - `GET  /patrimonio-abastecimentos-opcoes/locais` (criar) — locais com saldo
 *  - `GET  /patrimonio-abastecimentos-opcoes/formulario` (criar) — tudo o que a tela do lançamento escolhe, de uma vez
 *    (serve sem internet), e `GET …/medidor` (criar) — a última leitura da máquina (D-PROD-760)
 *
 * D-PROD-162: saem as opções de tipos e de produtos por tipo e as 3 rotas do
 * fator kg/L (`/patrimonio-conversoes-combustivel*`): respondem 404 (rota
 * inexistente). A quantidade é a do Produto (`L` ou `KG`), sem conversão.
 *
 * Corpo e query FECHADOS (`additionalProperties: false`; `cliente_id` → 400;
 * campo antigo `quantidade_litros`, `tipo_combustivel_id`, `conversao_*` → 400,
 * nunca falso sucesso); tenant só da sessão. Decimais chegam como TEXTO: o
 * `preValidation` deste plugin (encapsulado) recusa número em `quantidade`,
 * `medidor_leitura` e `custo_total` antes da coerção do AJV.
 *
 * D-PROD-211 (Fatia 5): o corpo da prévia e da confirmação ganha `origem`
 * (ESTOQUE | EXTERNO) e `custo_total` (só EXTERNO); `local_estoque_id` deixa de ser obrigatório no schema (o
 * serviço o exige no ESTOQUE e o recusa no EXTERNO). A lista filtra também por `origem`.
 * D-PROD-760 (abastecimento único): `tanque_id` deixa de ser obrigatório; entram a atividade (`maquina_servico_id`), o
 * responsável, o setor, a área e as confirmações. Quem lança pelo mapa (`pec-lancar-atividade`) também lança, corrige e
 * vê aqui; sem a tela de Abastecimentos nem "ver custo", as respostas saem sem valores.
 * D-PROD-875: lançar e corrigir aceitam os campos criados no MAK Studio (`extras`), e a resposta os traz só para quem os vê.
 *   Entram na resposta aqui, na rota: o recibo do reenvio é um só para todos e nunca os guarda.
 * D-PROD-383: o vínculo com a atividade saiu; `apontamento_id` só entra nulo (reenvio de versão antiga do app).
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { TELAS, carregarAutorizacao, telaPermite } from '../../shared/auth/autorizacaoTela.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { CORPO_DOS_EXTRAS, comExtras } from '../../plataforma/porta/camposExtras.js';
import { LIMITE_MAXIMO, LIMITE_PADRAO } from '../../shared/pagination/keysetCursor.js';
import { consumoDoBem } from './abastecimentoConsumo.js';
import { corrigir } from './abastecimentoCorrecao.js';
import { opcoesFormulario, opcoesMedidor } from './abastecimentoOpcoesFormulario.js';
import { opcoesBens, opcoesLocais, opcoesProdutosDoBem, opcoesProdutosFiltro, opcoesTanques } from './abastecimentoOpcoesService.js';
import { ORIGENS_ABASTECIMENTO, PADRAO_CUSTO_TOTAL, PADRAO_LEITURA, PADRAO_QUANTIDADE, recusarCoercaoAbastecimento } from './abastecimentoPlano.js';
import { cancelar, confirmar, detalhar, listar, previa } from './abastecimentoService.js';
import { LIMITE_OPCOES_MAXIMO, LIMITE_OPCOES_PADRAO } from './patrimonioComum.js';
import { LOTES_ESCOLHIDOS } from '../estoqueFisico/loteEscolhaSchema.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const ID_NULO = { type: ['string', 'null'], minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const VERSAO = { type: 'integer', minimum: 1 };
const DIA = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const QUANTIDADE = { type: 'string', pattern: PADRAO_QUANTIDADE.source };
const LEITURA_NULA = { type: ['string', 'null'], pattern: PADRAO_LEITURA.source };
const OPERATION_ID = { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' };
const TEXTO_NULO = (max) => ({ type: ['string', 'null'], maxLength: max });
const PARAMS = { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } };
const LIMITE = { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO, default: LIMITE_PADRAO };
const CURSOR = { type: 'string', minLength: 1, maxLength: 512 };
/** @param {string[]} req @param {Record<string, unknown>} [extra] */
const OPCOES = (req, extra = {}) => ({
  querystring: {
    type: 'object',
    required: req,
    additionalProperties: false,
    properties: {
      empresa_id: ID,
      q: { type: 'string', maxLength: 120 },
      cursor: { type: 'string', minLength: 1, maxLength: 2200 },
      limit: { type: 'integer', minimum: 1, maximum: LIMITE_OPCOES_MAXIMO, default: LIMITE_OPCOES_PADRAO },
      ...extra,
    },
  },
});
const CORPO_BASE = {
  empresa_id: ID,
  bem_id: ID,
  tanque_id: ID,
  produto_id: ID,
  local_estoque_id: ID,
  data_operacional: DIA,
  quantidade: QUANTIDADE,
  medidor_leitura: LEITURA_NULA,
  tanque_cheio: { type: 'boolean' },
  observacao: TEXTO_NULO(2000), // D-PROD-760: o tamanho da observação do diário da máquina
  referencia_externa: TEXTO_NULO(64),
  // D-PROD-211
  origem: { type: 'string', enum: [...ORIGENS_ABASTECIMENTO] },
  apontamento_id: { type: 'null' },
  custo_total: { type: ['string', 'null'], pattern: PADRAO_CUSTO_TOTAL.source },
  // D-PROD-282 em todas as telas: a escolha dos lotes do produto com lote (sem ela, FEFO).
  lotes: LOTES_ESCOLHIDOS,
  // D-PROD-760
  maquina_servico_id: ID_NULO,
  responsavel_id: ID_NULO,
  setor_id: ID_NULO,
  area_id: ID_NULO,
  sem_leitura: { type: 'boolean' },
  confirmar_salto: { type: 'boolean' },
  confirmar_repetido: { type: 'boolean' },
};
const REQUERIDOS_PREVIA = ['empresa_id', 'bem_id', 'produto_id', 'data_operacional', 'quantidade'];

const LISTAR = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: {
      empresa_id: ID,
      bem_id: ID,
      tanque_id: ID,
      produto_id: ID,
      status: { type: 'string', enum: ['CONFIRMADO', 'CANCELADO'] },
      origem: { type: 'string', enum: [...ORIGENS_ABASTECIMENTO] },
      data_de: DIA,
      data_ate: DIA,
      operation_id: OPERATION_ID,
      q: { type: 'string', maxLength: 64 },
      limit: LIMITE,
      cursor: CURSOR,
    },
  },
};
const DETALHE = { params: PARAMS, querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } } };
const PREVIA = { body: { type: 'object', required: REQUERIDOS_PREVIA, additionalProperties: false, properties: CORPO_BASE } };
const CONFIRMAR = {
  body: {
    type: 'object',
    required: [...REQUERIDOS_PREVIA, 'tanque_cheio', 'operation_id'],
    additionalProperties: false,
    properties: { ...CORPO_BASE, ...CORPO_DOS_EXTRAS, operation_id: OPERATION_ID },
  },
};
/** D-PROD-760: só o que a tela do lançamento muda; o tanque é do servidor e o posto externo não se corrige. */
const CORRIGIVEIS = Object.fromEntries(Object.entries(CORPO_BASE).filter(([k]) => !['empresa_id', 'tanque_id', 'origem', 'apontamento_id', 'custo_total'].includes(k)));
const CORRIGIR = {
  params: PARAMS,
  body: {
    type: 'object',
    required: ['empresa_id', 'versao', 'operation_id'],
    additionalProperties: false,
    properties: { empresa_id: ID, versao: VERSAO, operation_id: OPERATION_ID, ...CORRIGIVEIS, ...CORPO_DOS_EXTRAS },
  },
};
const CANCELAR = {
  params: PARAMS,
  body: {
    type: 'object',
    required: ['empresa_id', 'versao', 'motivo', 'operation_id'],
    additionalProperties: false,
    properties: { empresa_id: ID, versao: VERSAO, motivo: { type: 'string', minLength: 1, maxLength: 500 }, operation_id: OPERATION_ID },
  },
};
const CONSUMO = {
  querystring: {
    type: 'object',
    required: ['empresa_id', 'bem_id'],
    additionalProperties: false,
    properties: { empresa_id: ID, bem_id: ID, tanque_id: ID, limit: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
  },
};
const OPCOES_BENS = OPCOES(['empresa_id'], { uso: { type: 'string', enum: ['formulario', 'filtro'], default: 'formulario' } });
const OPCOES_TANQUES = { querystring: { type: 'object', required: ['empresa_id', 'bem_id'], additionalProperties: false, properties: { empresa_id: ID, bem_id: ID } } };
const OPCOES_PRODUTOS_FILTRO = OPCOES(['empresa_id']);
const OPCOES_PRODUTOS_DO_BEM = OPCOES(['empresa_id', 'bem_id'], { bem_id: ID });
const OPCOES_LOCAIS = { querystring: { type: 'object', required: ['empresa_id', 'produto_id'], additionalProperties: false, properties: { empresa_id: ID, produto_id: ID } } };

const OPCOES_FORMULARIO = { querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } } };
const OPCOES_MEDIDOR = OPCOES_TANQUES;

/** D-PROD-760: os campos de valor, para quem só lança pelo mapa e não tem "ver custo". */
const CAMPOS_DE_VALOR = Object.freeze(['custo_total', 'custo_unitario', 'custo_total_estimado', 'custo_unitario_estimado', 'valor', 'valor_unitario', 'valor_total']);
/** @param {any} v @returns {any} */
const semValores = (v) => {
  if (Array.isArray(v)) return v.map(semValores);
  if (v === null || typeof v !== 'object' || v instanceof Date) return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !CAMPOS_DE_VALOR.includes(k)).map(([k, x]) => [k, semValores(x)]));
};

const ctx = (request) => {
  exigirAuthContext(request.contexto.auth);
  return request.contexto;
};
/** A resposta com os campos criados que a pessoa vê. @template T @param {any} request @param {T} resposta */
const comCampos = (request, resposta) => comExtras(ctx(request), 'abastecimento', resposta);
const idDe = (request) => /** @type {any} */ (request.params).id;
const corpo = (request) => /** @type {any} */ (request.body);
const consulta = (request) => /** @type {any} */ (request.query);

/** @param {import('fastify').FastifyInstance} app */
export const registrarAbastecimentoRoutes = async (app) => {
  const g = GUARDAS.patrimonioAbastecimentos;
  const autenticado = { onRequest: [app.autenticar] };
  app.addHook('preValidation', async (request) => {
    recusarCoercaoAbastecimento(request.body);
  });
  app.addHook('preSerialization', async (request, reply, payload) => {
    if (reply.statusCode >= 400 || payload === null || typeof payload !== 'object') return payload;
    const aut = await carregarAutorizacao(request.contexto);
    return telaPermite(aut, TELAS.PATRIMONIO_ABASTECIMENTOS, 'visualizar') || telaPermite(aut, TELAS.PROCESSOS_AREA, 'ver_custo') ? payload : semValores(payload);
  });

  app.get('/patrimonio-abastecimentos', { ...autenticado, preHandler: [g.ver], schema: LISTAR }, async (request) =>
    comCampos(request, await listar(ctx(request), consulta(request))));
  app.get('/patrimonio-abastecimentos/:id', { ...autenticado, preHandler: [g.detalhar], schema: DETALHE }, async (request) =>
    comCampos(request, await detalhar(ctx(request), idDe(request), consulta(request))));
  app.post('/patrimonio-abastecimentos-previa', { ...autenticado, preHandler: [g.criar], schema: PREVIA }, async (request) => previa(ctx(request), corpo(request)));
  app.post('/patrimonio-abastecimentos', { ...autenticado, preHandler: [g.criar], schema: CONFIRMAR }, async (request, reply) => {
    const r = await confirmar(ctx(request), corpo(request));
    return reply.status(r.status).send(await comCampos(request, r.body));
  });
  app.patch('/patrimonio-abastecimentos/:id', { ...autenticado, preHandler: [g.corrigir], schema: CORRIGIR }, async (request) =>
    comCampos(request, await corrigir(ctx(request), idDe(request), corpo(request))));
  app.post('/patrimonio-abastecimentos/:id/cancelar', { ...autenticado, preHandler: [g.cancelar], schema: CANCELAR }, async (request) =>
    comCampos(request, await cancelar(ctx(request), idDe(request), corpo(request))));
  app.get('/patrimonio-abastecimentos-consumo', { ...autenticado, preHandler: [g.ver], schema: CONSUMO }, async (request) => consumoDoBem(ctx(request), consulta(request)));

  app.get('/patrimonio-abastecimentos-opcoes/bens', { ...autenticado, preHandler: [g.ver], schema: OPCOES_BENS }, async (request) => opcoesBens(ctx(request), consulta(request)));
  app.get('/patrimonio-abastecimentos-opcoes/tanques', { ...autenticado, preHandler: [g.ver], schema: OPCOES_TANQUES }, async (request) =>
    opcoesTanques(ctx(request), consulta(request)));
  app.get('/patrimonio-abastecimentos-opcoes/produtos-filtro', { ...autenticado, preHandler: [g.ver], schema: OPCOES_PRODUTOS_FILTRO }, async (request) =>
    opcoesProdutosFiltro(ctx(request), consulta(request)));
  app.get('/patrimonio-abastecimentos-opcoes/produtos-do-bem', { ...autenticado, preHandler: [g.ver], schema: OPCOES_PRODUTOS_DO_BEM }, async (request) =>
    opcoesProdutosDoBem(ctx(request), consulta(request)));
  app.get('/patrimonio-abastecimentos-opcoes/locais', { ...autenticado, preHandler: [g.criar], schema: OPCOES_LOCAIS }, async (request) =>
    opcoesLocais(ctx(request), consulta(request)));
  app.get('/patrimonio-abastecimentos-opcoes/formulario', { ...autenticado, preHandler: [g.formulario], schema: OPCOES_FORMULARIO }, async (request) =>
    opcoesFormulario(ctx(request), consulta(request)));
  app.get('/patrimonio-abastecimentos-opcoes/medidor', { ...autenticado, preHandler: [g.formulario], schema: OPCOES_MEDIDOR }, async (request) =>
    opcoesMedidor(ctx(request), consulta(request)));
};
