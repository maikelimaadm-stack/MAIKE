/**
 * Categoria, LocalEstoque e Produto nativos (P5.2).
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { getPrismaClient } from '../src/database/prismaClient.js';
import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarFazendaDeTeste } from './helpers.mjs';

/** @type {import('fastify').FastifyInstance} */
let app;

before(async () => {
  app = await criarApp();
  await app.ready();
});

after(async () => {
  await app.close();
  await encerrar();
});

beforeEach(async () => {
  await limparBanco();
});

const EMPRESA = 'empresa-legada-1';

const tenantAutenticado = async () => {
  const { credenciais, cliente } = await criarTenant({ papelTenant: 'administrador' }); // R2: o preparo usa rotas legadas só do administrador real
  const { corpo } = await autenticarNoApp(app, credenciais);
  await criarFazendaDeTeste(getPrismaClient(), cliente.id, EMPRESA);
  return { token: corpo.token, clienteId: cliente.id };
};

/**
 * D-PROD-161 (MAIKE-ESTOQUE-P0-01, F3): o POST genérico de movimentação não
 * grava mais (409 ESTOQUE_ESCRITA_DIRETA_RECUSADA). O movimento que só serve
 * de VÍNCULO para os bloqueios de exclusão vira fixture de banco.
 */
const movimentoFixture = (clienteId, dados) =>
  getPrismaClient().movimentacaoEstoque.create({
    data: {
      cliente_id: clienteId,
      empresa_id: EMPRESA,
      numero_movimentacao: `fx-${randomUUID().slice(0, 8)}`,
      tipo_movimentacao: 'Entrada',
      data_movimentacao: new Date(),
      unidade_medida: 'KG',
      ...dados,
    },
  });

const auth = (token) => ({ authorization: `Bearer ${token}` });

describe('P5.2 — Categoria', () => {
  test('BE-P52-01 cria categoria numerada', async () => {
    const { token } = await tenantAutenticado();
    const r = await app.inject({
      method: 'POST',
      url: '/categorias',
      headers: auth(token),
      payload: { nome: 'Ração' },
    });
    assert.equal(r.statusCode, 201);
    assert.equal(r.json().numero_categoria, '1');
  });
});

describe('P5.2 — LocalEstoque', () => {
  test('BE-P52-02 cria local numerado', async () => {
    const { token } = await tenantAutenticado();
    const r = await app.inject({
      method: 'POST',
      url: '/locais-estoque',
      headers: auth(token),
      payload: { nome: 'Depósito central' },
    });
    assert.equal(r.statusCode, 201);
    assert.equal(r.json().numero_local, '1');
  });

  test('BE-P52-PAGE-03 GET /locais-estoque/page devolve envelope tenant-global', async () => {
    const { token } = await tenantAutenticado();
    await app.inject({
      method: 'POST',
      url: '/locais-estoque',
      headers: auth(token),
      payload: { nome: 'Galpão A' },
    });
    const page = await app.inject({
      method: 'GET',
      url: '/locais-estoque/page?limit=10',
      headers: auth(token),
    });
    assert.equal(page.statusCode, 200);
    const corpo = page.json();
    assert.equal(corpo.total, 1);
    assert.equal(corpo.items.length, 1);
    assert.match(corpo.items[0].nome, /galpão/i);
    assert.equal(typeof corpo.has_more, 'boolean');
  });

  test('BE-P52-PAGE-04 GET /locais-estoque legado continua array', async () => {
    const { token } = await tenantAutenticado();
    const r = await app.inject({
      method: 'GET',
      url: '/locais-estoque',
      headers: auth(token),
    });
    assert.equal(r.statusCode, 200);
    assert.ok(Array.isArray(r.json()));
  });

  test('BE-P52-06 DELETE bloqueado com movimentação (LOCAL_ESTOQUE_DELETE_BLOCKED)', async () => {
    const { token, clienteId } = await tenantAutenticado();
    const local = await app.inject({
      method: 'POST',
      url: '/locais-estoque',
      headers: auth(token),
      payload: { nome: 'Local bloqueado' },
    });
    const localId = local.json().id;
    const produto = await app.inject({
      method: 'POST',
      url: '/produtos',
      headers: auth(token),
      payload: { empresa_id: EMPRESA, nome_produto: 'Item teste' },
    });
    await movimentoFixture(clienteId, { produto_id: produto.json().id, quantidade: '3', local_estoque_destino: localId });
    const del = await app.inject({
      method: 'DELETE',
      url: `/locais-estoque/${localId}`,
      headers: auth(token),
    });
    assert.equal(del.statusCode, 409);
    assert.equal(del.json().code, 'LOCAL_ESTOQUE_DELETE_BLOCKED');
    assert.equal(del.json().details?.motivo, 'movimentacoes_vinculadas');
  });
});

describe('P5.2 — Produto', () => {
  test('BE-P52-03 cria produto numerado', async () => {
    const { token } = await tenantAutenticado();
    const r = await app.inject({
      method: 'POST',
      url: '/produtos',
      headers: auth(token),
      payload: { empresa_id: EMPRESA, nome_produto: 'Milho' },
    });
    assert.equal(r.statusCode, 201);
    assert.equal(r.json().numero_produto, '1');
    assert.equal(r.json().nome_produto, 'MILHO');
  });

  test('BE-P52-04 filtra por empresa_id', async () => {
    const { token } = await tenantAutenticado();
    await app.inject({
      method: 'POST',
      url: '/produtos',
      headers: auth(token),
      payload: { empresa_id: EMPRESA, nome_produto: 'Sal' },
    });
    const lista = await app.inject({
      method: 'GET',
      url: `/produtos?empresa_id=${EMPRESA}`,
      headers: auth(token),
    });
    assert.equal(lista.json().length, 1);
  });

  test('BE-P52-PAGE-01 GET /produtos/page exige empresa_id e devolve envelope', async () => {
    const { token } = await tenantAutenticado();
    await app.inject({
      method: 'POST',
      url: '/produtos',
      headers: auth(token),
      payload: { empresa_id: EMPRESA, nome_produto: 'Soja' },
    });
    const page = await app.inject({
      method: 'GET',
      url: `/produtos/page?empresa_id=${EMPRESA}&limit=10`,
      headers: auth(token),
    });
    assert.equal(page.statusCode, 200);
    const corpo = page.json();
    assert.equal(corpo.total, 1);
    assert.equal(corpo.items.length, 1);
    assert.equal(corpo.items[0].nome_produto, 'SOJA');
    assert.equal(typeof corpo.has_more, 'boolean');
  });

  test('BE-P52-PAGE-02 GET /produtos legado continua array', async () => {
    const { token } = await tenantAutenticado();
    const r = await app.inject({
      method: 'GET',
      url: `/produtos?empresa_id=${EMPRESA}`,
      headers: auth(token),
    });
    assert.equal(r.statusCode, 200);
    assert.ok(Array.isArray(r.json()));
  });

  test('BE-P52-05 DELETE bloqueado com movimentação (PRODUTO_DELETE_BLOCKED)', async () => {
    const { token, clienteId } = await tenantAutenticado();
    const criado = await app.inject({
      method: 'POST',
      url: '/produtos',
      headers: auth(token),
      payload: { empresa_id: EMPRESA, nome_produto: 'Ração bloqueada' },
    });
    const produtoId = criado.json().id;
    await movimentoFixture(clienteId, { produto_id: produtoId, quantidade: '5' });
    const del = await app.inject({
      method: 'DELETE',
      url: `/produtos/${produtoId}`,
      headers: auth(token),
    });
    assert.equal(del.statusCode, 409);
    assert.equal(del.json().code, 'PRODUTO_DELETE_BLOCKED');
    assert.equal(del.json().details?.quantidade, 1);
  });
});
