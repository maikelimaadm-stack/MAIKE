/**
 * D-PROD-386 — relatório "Estoque atual" (GET /estoque/relatorio/estoque-atual), PostgreSQL real.
 *
 * Cada produto com saldo (somando os depósitos), por categoria, com código, unidade de estoque, saldo, custo médio
 * e valor; subtotal por categoria e total geral; cabeçalho da empresa. Mesma fonte do Saldo (camadas disponíveis).
 * Permissão da tela `sup-estoque` (visualizar), isolamento por tenant e querystring fechada.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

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

const get = (url, token) => app.inject({ method: 'GET', url, headers: token ? { authorization: `Bearer ${token}` } : {} });
const qs = (obj) => '?' + new URLSearchParams(obj).toString();
const URL_RELATORIO = '/estoque/relatorio/estoque-atual';

let seq = 0;
const produto = (c, e, nome, unidade, extra = {}) =>
  prisma().produto.create({ data: { cliente_id: c, empresa_id: e, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: unidade, ...extra } });
const local = (c, nome) => prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome } });
const camada = (c, e, p, l, disponivel, custo, status = 'Disponivel') =>
  prisma().estoqueLoteNota.create({
    data: {
      cliente_id: c, empresa_id: e, produto_id: p.id, produto_nome: p.nome_produto, local_estoque_id: l.id, local_estoque_nome: l.nome,
      custo_unitario: custo, quantidade_entrada: disponivel === '0' ? '5' : disponivel, quantidade_disponivel: disponivel, status,
    },
  });

/** Fazenda com produtos em três categorias (uma vazia de nome), dois depósitos e camadas variadas. */
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), {
    data: { cliente_id: c, numero_empresa: 1, apelido: 'FAZENDA KAIMAN I', nome: 'ZIGOMAR', endereco: 'GLEBA RICARDO FRANCO SN - ZONA RURAL', cidade: 'Cuiabá', estado: 'MT', logotipo_url: 'data:image/png;base64,AAAA' },
  });
  const diesel = await produto(c, e.id, 'Diesel S10', 'L', { categoria: 'Combustíveis' });
  const ureia = await produto(c, e.id, 'Ureia', 'KG', { categoria: 'Suplementos minerais' });
  const sal = await produto(c, e.id, 'Sal mineral', 'SACO', { categoria: 'Suplementos minerais' });
  const li = await produto(c, e.id, 'LI 700', 'LT', { categoria: null });
  const zerado = await produto(c, e.id, 'Vacina', 'UN', { categoria: 'Medicamentos' });
  const tanque = await local(c, 'Tanque diesel sede');
  const galpao = await local(c, 'Galpão insumos');
  await camada(c, e.id, diesel, tanque, '100', '5.0000');
  await camada(c, e.id, diesel, galpao, '50', '6.0000');
  await camada(c, e.id, ureia, galpao, '200', '3.0000');
  await camada(c, e.id, sal, galpao, '10.5', '40.0000');
  await camada(c, e.id, sal, galpao, '999', '1.0000', 'Estornado');
  await camada(c, e.id, li, galpao, '50', '41.2000');
  await camada(c, e.id, zerado, galpao, '0', '2.0000', 'Esgotado');
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  return { c, e, diesel, ureia, sal, li, zerado, tanque, galpao, token: corpo.token, adm };
};

describe('D-PROD-386 — relatório do estoque atual', () => {
  test('por categoria PRINCIPAL (o pai do cadastro) com a subcategoria na linha; soma os depósitos; ignora estornado e saldo zero; subtotais, total e cabeçalho', async () => {
    const x = await cenario();
    // "Suplementos minerais" é filha de "Nutrição animal"; "Combustíveis" não tem pai.
    const pai = await prisma().categoria.create({ data: { cliente_id: x.c, numero_categoria: '1', nome: 'Nutrição animal' } });
    await prisma().categoria.create({ data: { cliente_id: x.c, numero_categoria: '2', nome: 'Suplementos minerais', categoria_pai_id: pai.id } });
    await prisma().categoria.create({ data: { cliente_id: x.c, numero_categoria: '3', nome: 'Combustíveis' } });
    const r = await get(`${URL_RELATORIO}${qs({ empresa_id: x.e.id })}`, x.token);
    assert.equal(r.statusCode, 200, r.body);
    const corpo = r.json();
    assert.deepEqual(corpo.empresa, { nome: 'ZIGOMAR', apelido: 'FAZENDA KAIMAN I', endereco: 'GLEBA RICARDO FRANCO SN - ZONA RURAL', cidade: 'Cuiabá', estado: 'MT', logotipo_url: 'data:image/png;base64,AAAA' });
    assert.ok(!Number.isNaN(Date.parse(corpo.gerado_em)));
    assert.deepEqual(corpo.filtros, { deposito: null, busca: null, somente_com_saldo: true });
    assert.deepEqual(corpo.categorias.map((g) => g.categoria), ['Combustíveis', 'Nutrição animal', 'Sem categoria']);

    const [comb, nut, sem] = corpo.categorias;
    // Diesel: 100 × 5 + 50 × 6 = 800 em 150 L (dois depósitos somados); custo médio 5,3333; sem pai → sem subcategoria.
    assert.deepEqual(comb.itens, [{ produto_id: x.diesel.id, subcategoria: null, codigo: x.diesel.numero_produto, nome: 'Diesel S10', unidade: 'L', saldo: '150.0000', custo_medio: '5.3333', valor: '800.0000' }]);
    assert.equal(comb.valor, '800.0000');
    // Sal (SACO legado guarda kg) e Ureia na principal, com a subcategoria; a camada estornada não conta.
    assert.deepEqual(nut.itens.map((i) => [i.subcategoria, i.nome, i.unidade, i.saldo, i.valor]), [['Suplementos minerais', 'Sal mineral', 'KG', '10.5000', '420.0000'], ['Suplementos minerais', 'Ureia', 'KG', '200.0000', '600.0000']]);
    assert.equal(nut.valor, '1020.0000');
    assert.deepEqual(sem.itens.map((i) => [i.subcategoria, i.nome, i.unidade, i.custo_medio, i.valor]), [[null, 'LI 700', 'LT', '41.2000', '2060.0000']]);
    assert.ok(!corpo.categorias.some((g) => g.itens.some((i) => i.produto_id === x.zerado.id)));
    assert.deepEqual(corpo.total, { categorias: 3, produtos: 4, valor: '3880.0000' });
    assert.ok(!r.body.includes(x.c));
  });

  test('D-PROD-394 — o Saldo traz a categoria principal e a subcategoria de cada linha (cartões agrupados)', async () => {
    const x = await cenario();
    const pai = await prisma().categoria.create({ data: { cliente_id: x.c, numero_categoria: '1', nome: 'Nutrição animal' } });
    await prisma().categoria.create({ data: { cliente_id: x.c, numero_categoria: '2', nome: 'Suplementos minerais', categoria_pai_id: pai.id } });
    const r = await get(`/estoque/saldo${qs({ empresa_id: x.e.id })}`, x.token);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json().items.map((i) => [i.produto_nome, i.categoria, i.subcategoria]), [
      ['Diesel S10', 'Combustíveis', null],
      ['Diesel S10', 'Combustíveis', null],
      ['LI 700', 'Sem categoria', null],
      ['Sal mineral', 'Nutrição animal', 'Suplementos minerais'],
      ['Ureia', 'Nutrição animal', 'Suplementos minerais'],
    ]);
  });

  test('D-PROD-388 — filtros da aba Saldo: depósito, busca e "com e sem saldo"', async () => {
    const x = await cenario();
    const rel = async (extra) => (await get(`${URL_RELATORIO}${qs({ empresa_id: x.e.id, ...extra })}`, x.token)).json();
    // Só o tanque: o diesel de lá (100 L × 5).
    const tanque = await rel({ local_estoque_id: x.tanque.id });
    assert.deepEqual(tanque.categorias.flatMap((g) => g.itens.map((i) => [i.nome, i.saldo, i.valor])), [['Diesel S10', '100.0000', '500.0000']]);
    assert.equal(tanque.filtros.deposito, 'Tanque diesel sede');
    assert.equal(tanque.total.valor, '500.0000');
    // Busca por nome do produto e por nome do depósito.
    assert.deepEqual((await rel({ q: 'ureia' })).categorias.flatMap((g) => g.itens.map((i) => i.nome)), ['Ureia']);
    assert.equal((await rel({ q: 'ureia' })).filtros.busca, 'ureia');
    assert.deepEqual((await rel({ q: 'tanque' })).categorias.flatMap((g) => g.itens.map((i) => i.nome)), ['Diesel S10']);
    // Com e sem saldo: a vacina zerada entra, sem custo médio.
    const todos = await rel({ somente_com_saldo: 'false' });
    const vacina = todos.categorias.flatMap((g) => g.itens).find((i) => i.produto_id === x.zerado.id);
    assert.deepEqual([vacina.saldo, vacina.custo_medio, vacina.valor], ['0.0000', null, '0.0000']);
    assert.equal(todos.filtros.somente_com_saldo, false);
    assert.equal(todos.total.produtos, 5);
  });

  test('fazenda sem estoque: categorias vazias e total zero', async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: adm.cliente.id, numero_empresa: 1, apelido: 'VAZIA', nome: 'Vazia' } });
    const { corpo: login } = await autenticarNoApp(app, adm.credenciais);
    const r = await get(`${URL_RELATORIO}${qs({ empresa_id: e.id })}`, login.token);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json().categorias, []);
    assert.deepEqual(r.json().total, { categorias: 0, produtos: 0, valor: '0.0000' });
    assert.equal(r.json().empresa.logotipo_url, null);
  });

  test('isolamento: empresa de outro tenant → 404; querystring fechada (cliente_id ou chave extra) → 400; sem empresa_id → 400', async () => {
    const a = await cenario();
    const b = await cenario();
    assert.equal((await get(`${URL_RELATORIO}${qs({ empresa_id: b.e.id })}`, a.token)).statusCode, 404);
    assert.equal((await get(`${URL_RELATORIO}${qs({ empresa_id: a.e.id, cliente_id: a.c })}`, a.token)).statusCode, 400);
    assert.equal((await get(`${URL_RELATORIO}${qs({ empresa_id: a.e.id, produto_id: 'x' })}`, a.token)).statusCode, 400);
    assert.equal((await get(URL_RELATORIO, a.token)).statusCode, 400);
    assert.equal((await get(`${URL_RELATORIO}${qs({ empresa_id: a.e.id })}`)).statusCode, 401);
  });

  test('permissão: só com visualizar da tela sup-estoque (sem a linha ou com visualizar=false → 403)', async () => {
    const x = await cenario();
    const hash = (await prisma().usuario.findUnique({ where: { id: x.adm.usuario.id } })).senha_hash;
    const conta = async (permissoes_telas) => {
      const login = `op-${randomUUID().slice(0, 8)}`;
      await prisma().usuario.create({ data: { cliente_id: x.c, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
      await prisma().permissao.create({ data: { cliente_id: x.c, user_email: login, user_nome: 'Op', modulos_permitidos: ['suporte-mapa'], permissoes_telas } });
      const { corpo } = await autenticarNoApp(app, { login, senha: x.adm.credenciais.senha });
      return corpo.token;
    };
    const linha = (visualizar) => ({ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false });
    const url = `${URL_RELATORIO}${qs({ empresa_id: x.e.id })}`;
    assert.equal((await get(url, await conta([]))).statusCode, 403);
    assert.equal((await get(url, await conta([linha(false)]))).statusCode, 403);
    assert.equal((await get(url, await conta([linha(true)]))).statusCode, 200);
  });
});
