/**
 * D-PROD-255 (Estoque E1 + E2, P1-04) — consultas SOMENTE LEITURA do estoque.
 *
 * Todas guardadas pela tela `sup-estoque` (`GUARDAS.estoque.ver`, ação
 * `visualizar`), menos os lotes disponíveis (D-PROD-282 em todas as telas:
 * `GUARDAS.estoque.lotesDisponiveis`, também quem lança no cocho, no
 * financeiro, na atividade ou no abastecimento). Os GETs antigos (`/movimentacoes-estoque`, `/estoque-lotes-nota`)
 * continuam como estão: o Mapa depende deles. Querystring fechada
 * (`additionalProperties: false`): `cliente_id` ou qualquer chave extra é 400;
 * o tenant vem do `auth_context`. `empresa_id` é obrigatória.
 *
 *  GET /estoque/saldo               produto × depósito (camadas disponíveis)
 *  GET /estoque/movimentos          kardex paginado (keyset + cursor assinado; sem os excluídos, salvo
 *                                   `incluir_excluidos=true`, D-PROD-273)
 *  GET /estoque/movimentos/:id      detalhe de um movimento
 *  GET /estoque/documentos          os movimentos agrupados por documento, com os produtos (D-PROD-418)
 *  GET /estoque/opcoes/produtos     filtro de produto (por nome, keyset)
 *  GET /estoque/opcoes/locais       filtro de depósito (por nome, keyset)
 *  GET /estoque/relatorio/estoque-atual  relatório do estoque atual por categoria, com o cabeçalho da empresa (D-PROD-386)
 *  GET /estoque/reservas            reserva de insumos pelo planejamento: saldo, reservado e disponível por produto (D-PROD-577)
 *  GET /estoque/reposicao           ponto de reposição de cada produto em cada depósito, com o saldo (D-PROD-578)
 *  PUT /estoque/reposicao           grava o ponto (e o máximo) de um produto num depósito — ação `ajuste` (D-PROD-578)
 *  DELETE /estoque/reposicao/:id    tira o ponto — ação `ajuste` (D-PROD-578)
 *
 * Entrada/ajuste (escrita) NÃO existem aqui: a chave futura é uma ação extra da
 * mesma tela (`entrada`/`ajuste`, D-PROD-255), separada de `visualizar`.
 */
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { LIMITE_MAXIMO, LIMITE_PADRAO } from '../../shared/pagination/keysetCursor.js';
import { LIMITE_OPCOES_MAXIMO, LIMITE_OPCOES_PADRAO } from '../patrimonio/patrimonioComum.js';
import { TAMANHO_MAXIMO_CURSOR } from './estoqueConsultaCursor.js';
import { documentos, lotesDisponiveis, movimento, movimentos, opcoesLocais, opcoesProdutos, relatorioEstoqueAtual, saldo } from './estoqueConsultaService.js';
import { reservas } from './estoqueReservas.js';
import { excluirReposicao, gravarReposicao, listarReposicao } from './estoqueReposicao.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const DIA = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const LIMITE = { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO, default: LIMITE_PADRAO };
const CURSOR = { type: 'string', minLength: 1, maxLength: TAMANHO_MAXIMO_CURSOR };
const BUSCA = { type: 'string', maxLength: 64 };

const SALDO = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: {
      empresa_id: ID,
      produto_id: ID,
      local_estoque_id: ID,
      q: BUSCA,
      somente_com_saldo: { type: 'boolean', default: true },
      limit: LIMITE,
      cursor: CURSOR,
    },
  },
};

const MOVIMENTOS = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: {
      empresa_id: ID,
      produto_id: ID,
      local_estoque_id: ID,
      origem_sistema: { type: 'string', maxLength: 32 },
      tipo_movimentacao: { type: 'string', enum: ['Entrada', 'Saída'] },
      data_de: DIA,
      data_ate: DIA,
      q: BUSCA,
      // D-PROD-273 (fatia 2): o par excluído (original 'Estornada' + estorno) só aparece com true, marcado `excluido`.
      incluir_excluidos: { type: 'boolean', default: false },
      limit: LIMITE,
      cursor: CURSOR,
    },
  },
};

const DETALHE = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } },
  querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } },
};

/** D-PROD-282: lotes disponíveis de um produto num depósito (FEFO). */
const LOTES = {
  querystring: {
    type: 'object', required: ['empresa_id', 'produto_id', 'local_estoque_id'], additionalProperties: false,
    properties: { empresa_id: ID, produto_id: ID, local_estoque_id: ID },
  },
};

const OPCOES_BASE = {
  q: { type: 'string', maxLength: 120 },
  cursor: { type: 'string', minLength: 1, maxLength: 2200 },
  limit: { type: 'integer', minimum: 1, maximum: LIMITE_OPCOES_MAXIMO, default: LIMITE_OPCOES_PADRAO },
};
const OPCOES_PRODUTOS = { querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID, ...OPCOES_BASE } } };
const OPCOES_LOCAIS = { querystring: { type: 'object', additionalProperties: false, properties: OPCOES_BASE } };

/** D-PROD-386: relatório do estoque atual (só a fazenda). */
const RELATORIO = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    // D-PROD-388: os mesmos filtros da aba Saldo (depósito, busca, com/sem saldo).
    properties: { empresa_id: ID, local_estoque_id: ID, q: BUSCA, somente_com_saldo: { type: 'boolean', default: true } },
  },
};

/** D-PROD-577: reserva de insumos pelo planejamento (só a fazenda; produto e data limite opcionais). */
const RESERVAS = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: { empresa_id: ID, produto_id: ID, ate: DIA },
  },
};

/** D-PROD-578: ponto de reposição por depósito. */
const QUANTIDADE = { anyOf: [{ type: 'number', minimum: 0 }, { type: 'string', minLength: 1, maxLength: 24 }] };
const REPOSICAO_LISTA = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: { empresa_id: ID, produto_id: ID, local_estoque_id: ID, so_pedindo: { type: 'boolean', default: false } },
  },
};
const REPOSICAO_GRAVAR = {
  body: {
    type: 'object',
    required: ['empresa_id', 'produto_id', 'local_estoque_id', 'ponto_reposicao'],
    additionalProperties: false,
    properties: {
      empresa_id: ID, produto_id: ID, local_estoque_id: ID, ponto_reposicao: QUANTIDADE,
      estoque_maximo: { anyOf: [{ type: 'null' }, QUANTIDADE] },
    },
  },
};
const REPOSICAO_EXCLUIR = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } },
  querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } },
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarEstoqueConsultaRoutes = async (app) => {
  const guarda = { onRequest: [app.autenticar], preHandler: [GUARDAS.estoque.ver] };

  app.get('/estoque/saldo', { ...guarda, schema: SALDO }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return saldo(request.contexto, /** @type {any} */ (request.query));
  });

  // D-PROD-282 em todas as telas: guarda própria (quem lança no cocho, no financeiro, na atividade ou no abastecimento).
  app.get('/estoque/lotes-disponiveis', { onRequest: [app.autenticar], preHandler: [GUARDAS.estoque.lotesDisponiveis], schema: LOTES }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return lotesDisponiveis(request.contexto, /** @type {any} */ (request.query));
  });

  app.get('/estoque/movimentos', { ...guarda, schema: MOVIMENTOS }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return movimentos(request.contexto, /** @type {any} */ (request.query));
  });

  // D-PROD-418: os mesmos filtros de /estoque/movimentos, uma linha por documento.
  app.get('/estoque/documentos', { ...guarda, schema: MOVIMENTOS }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return documentos(request.contexto, /** @type {any} */ (request.query));
  });

  app.get('/estoque/movimentos/:id', { ...guarda, schema: DETALHE }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const { id } = /** @type {{ id: string }} */ (request.params);
    return movimento(request.contexto, id, /** @type {any} */ (request.query));
  });

  app.get('/estoque/opcoes/produtos', { ...guarda, schema: OPCOES_PRODUTOS }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesProdutos(request.contexto, /** @type {any} */ (request.query));
  });

  app.get('/estoque/opcoes/locais', { ...guarda, schema: OPCOES_LOCAIS }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return opcoesLocais(request.contexto, /** @type {any} */ (request.query));
  });

  // D-PROD-386: relatório do estoque atual (por categoria, com o total e o cabeçalho da empresa).
  app.get('/estoque/relatorio/estoque-atual', { ...guarda, schema: RELATORIO }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return relatorioEstoqueAtual(request.contexto, /** @type {any} */ (request.query));
  });

  // D-PROD-577: a reserva de insumos pelo planejamento (o que as etapas em aberto ainda vão gastar).
  app.get('/estoque/reservas', { ...guarda, schema: RESERVAS }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return reservas(request.contexto, /** @type {any} */ (request.query));
  });

  // D-PROD-578: o ponto de reposição de cada produto em cada depósito (ler: visualizar; gravar e tirar: ajuste).
  app.get('/estoque/reposicao', { ...guarda, schema: REPOSICAO_LISTA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarReposicao(request.contexto, /** @type {any} */ (request.query));
  });
  const guardaAjuste = { onRequest: [app.autenticar], preHandler: [GUARDAS.estoque.ajuste] };
  app.put('/estoque/reposicao', { ...guardaAjuste, schema: REPOSICAO_GRAVAR }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return gravarReposicao(request.contexto, /** @type {any} */ (request.body));
  });
  app.delete('/estoque/reposicao/:id', { ...guardaAjuste, schema: REPOSICAO_EXCLUIR }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    await excluirReposicao(request.contexto, /** @type {any} */ (request.params).id, /** @type {any} */ (request.query));
    return reply.code(204).send();
  });
};
