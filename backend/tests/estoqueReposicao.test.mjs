/**
 * D-PROD-578 — ponto de reposição por depósito (GET/PUT /estoque/reposicao, DELETE /estoque/reposicao/:id), contra
 * PostgreSQL real e HTTP autenticado.
 *
 * - grava o ponto e o máximo de um produto num depósito; gravar de novo troca (uma linha por fazenda × produto × local);
 * - o saldo é o do depósito: no ponto ou abaixo, pede reposição; repor até o máximo (sem máximo, até o ponto);
 * - só vale para depósito que já tem o produto (regra do dono); máximo maior que o ponto; números válidos;
 * - tirar o ponto; auditoria; querystring e corpo fechados; o banco recusa o que o serviço deixaria passar.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { situacaoReposicao } from '../src/modules/estoqueConsulta/estoqueReposicao.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();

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

const hojeReal = () => new Date().toISOString().slice(0, 10);
let seq = 0;

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const produto = (nome) =>
    prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: 'KG' } });
  const local = (nome) => prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome } });
  const ureia = await produto('Ureia');
  const sal = await produto('Sal mineral');
  const galpao = await local('Galpão');
  const silo = await local('Silo');
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const req = (method, url, payload) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${corpo.token}` }, ...(payload === undefined ? {} : { payload }) });
  const compra = (await req('GET', '/estoque/motivos-entrada')).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = async (p, l, kg) => {
    const r = await req('POST', '/estoque/entradas', {
      empresa_id: e.id, operation_id: `op-${randomUUID()}`, motivo_id: compra, data_entrada: hojeReal(),
      itens: [{ produto_id: p.id, local_estoque_id: l.id, unidade: 'KG', quantidade: kg, custo_unitario: '2' }],
    });
    assert.equal(r.statusCode, 201, r.body);
  };
  const gravar = (corpo) => req('PUT', '/estoque/reposicao', { empresa_id: e.id, ...corpo });
  const listar = async (extra = '') => {
    const r = await req('GET', `/estoque/reposicao?empresa_id=${e.id}${extra}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json();
  };
  return { c, e, ureia, sal, galpao, silo, req, entrar, gravar, listar };
};

describe('D-PROD-578 — ponto de reposição por depósito', () => {
  test('grava, lista com o saldo do depósito, pede reposição no ponto e abaixo, repõe até o máximo; gravar de novo troca', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '100');
    await x.entrar(x.sal, x.galpao, '30');

    let r = await x.gravar({ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: 120, estoque_maximo: '300' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().ponto_reposicao, '120.0000');
    assert.equal(r.json().estoque_maximo, '300.0000');
    r = await x.gravar({ produto_id: x.sal.id, local_estoque_id: x.galpao.id, ponto_reposicao: '20' });
    assert.equal(r.statusCode, 200, r.body);

    let l = await x.listar();
    assert.equal(l.pedindo, 1);
    assert.deepEqual(l.items.map((i) => [i.produto_nome, i.local_nome, i.saldo, i.pede_reposicao, i.repor]), [
      ['Ureia', 'Galpão', '100.0000', true, '200.0000'],
      ['Sal mineral', 'Galpão', '30.0000', false, '0.0000'],
    ]);

    // Gravar de novo troca a mesma linha; sem máximo, repõe até o ponto.
    r = await x.gravar({ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: '150', estoque_maximo: null });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(await prisma().produtoReposicaoLocal.count({ where: { cliente_id: x.c } }), 2);
    l = await x.listar('&so_pedindo=true');
    assert.deepEqual(l.items.map((i) => [i.produto_nome, i.estoque_maximo, i.repor]), [['Ureia', null, '50.0000']]);
    l = await x.listar(`&produto_id=${x.sal.id}`);
    assert.deepEqual(l.items.map((i) => i.produto_nome), ['Sal mineral']);

    const eventos = await prisma().auditLog.findMany({ where: { cliente_id: x.c, entidade: 'ProdutoReposicaoLocal' }, orderBy: { createdAt: 'asc' } });
    assert.deepEqual(eventos.map((ev) => ev.acao), ['reposicao_local.criar', 'reposicao_local.criar', 'reposicao_local.editar']);
  });

  test('o saldo é o do depósito: o mesmo produto em outro depósito não conta', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '10');
    await x.entrar(x.ureia, x.silo, '500');
    const r = await x.gravar({ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: '10' });
    assert.equal(r.statusCode, 200, r.body);
    const l = await x.listar(`&local_estoque_id=${x.galpao.id}`);
    assert.deepEqual(l.items.map((i) => [i.saldo, i.pede_reposicao, i.repor]), [['10.0000', true, '0.0000']]);
  });

  test('depósito sem o produto, máximo que não passa do ponto e números inválidos são recusados; nada é gravado', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '10');
    const casos = [
      [{ produto_id: x.ureia.id, local_estoque_id: x.silo.id, ponto_reposicao: '5' }, 'deposito_sem_o_produto'],
      [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: '5', estoque_maximo: '5' }, 'maximo_menor_ou_igual_ao_ponto'],
      [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: '-1' }, 'numero_invalido'],
      [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: '1.23456' }, 'casas'],
      [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: 'abc' }, 'numero_invalido'],
    ];
    for (const [corpo, motivo] of casos) {
      const r = await x.gravar(corpo);
      assert.equal(r.statusCode, 400, `${motivo}: ${r.body}`);
      assert.equal(r.json().reason, motivo);
    }
    const semProduto = await x.gravar({ produto_id: 'nao-existe', local_estoque_id: x.galpao.id, ponto_reposicao: '1' });
    assert.equal(semProduto.statusCode, 404, semProduto.body);
    const semLocal = await x.gravar({ produto_id: x.ureia.id, local_estoque_id: 'nao-existe', ponto_reposicao: '1' });
    assert.equal(semLocal.statusCode, 404, semLocal.body);
    const extra = await x.gravar({ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: '1', cliente_id: x.c });
    assert.equal(extra.statusCode, 400, extra.body);
    const q = await x.req('GET', `/estoque/reposicao?empresa_id=${x.e.id}&cliente_id=${x.c}`);
    assert.equal(q.statusCode, 400, q.body);
    assert.equal(await prisma().produtoReposicaoLocal.count({ where: { cliente_id: x.c } }), 0);
  });

  test('tirar o ponto; id de outra fazenda ou inexistente é 404; o banco recusa máximo menor que o ponto', async () => {
    const x = await cenario();
    await x.entrar(x.ureia, x.galpao, '10');
    const g = await x.gravar({ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: '5' });
    const id = g.json().id;
    const outra = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: x.c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Outra ${x.c}` } });
    let r = await x.req('DELETE', `/estoque/reposicao/${id}?empresa_id=${outra.id}`);
    assert.equal(r.statusCode, 404, r.body);
    r = await x.req('DELETE', `/estoque/reposicao/${id}?empresa_id=${x.e.id}`);
    assert.equal(r.statusCode, 204, r.body);
    r = await x.req('DELETE', `/estoque/reposicao/${id}?empresa_id=${x.e.id}`);
    assert.equal(r.statusCode, 404, r.body);
    assert.deepEqual((await x.listar()).items, []);

    await assert.rejects(
      prisma().produtoReposicaoLocal.create({ data: { cliente_id: x.c, empresa_id: x.e.id, produto_id: x.ureia.id, local_estoque_id: x.galpao.id, ponto_reposicao: '10', estoque_maximo: '3' } }),
      /ProdutoReposicaoLocal_valores_check/,
    );
  });

  test('situacaoReposicao: no ponto pede; acima não; repor nunca abaixo de zero', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(situacaoReposicao({ ponto: '10', maximo: null, saldo: '10' }))), { pede_reposicao: true, repor: '0' });
    assert.equal(situacaoReposicao({ ponto: '10', maximo: '40', saldo: '4' }).repor.toString(), '36');
    assert.equal(situacaoReposicao({ ponto: '10', maximo: null, saldo: '11' }).pede_reposicao, false);
  });
});
