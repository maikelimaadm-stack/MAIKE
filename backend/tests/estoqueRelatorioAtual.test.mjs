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

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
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
  const e = await prisma().empresa.create({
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
  return { c, e, diesel, ureia, sal, li, zerado, token: corpo.token, adm };
};

describe('D-PROD-386 — relatório do estoque atual', () => {
  test('por categoria (alfabética, "Sem categoria" por último), soma os depósitos, ignora estornado e saldo zero; subtotais, total e cabeçalho', async () => {
    const x = await cenario();
    const r = await get(`${URL_RELATORIO}${qs({ empresa_id: x.e.id })}`, x.token);
    assert.equal(r.statusCode, 200, r.body);
    const corpo = r.json();
    assert.deepEqual(corpo.empresa, { nome: 'ZIGOMAR', apelido: 'FAZENDA KAIMAN I', endereco: 'GLEBA RICARDO FRANCO SN - ZONA RURAL', cidade: 'Cuiabá', estado: 'MT', logotipo_url: 'data:image/png;base64,AAAA' });
    assert.ok(!Number.isNaN(Date.parse(corpo.gerado_em)));
    assert.deepEqual(corpo.categorias.map((g) => g.categoria), ['Combustíveis', 'Suplementos minerais', 'Sem categoria']);

    const [comb, sup, sem] = corpo.categorias;
    // Diesel: 100 × 5 + 50 × 6 = 800 em 150 L (dois depósitos somados); custo médio 5,3333.
    assert.deepEqual(comb.itens, [{ produto_id: x.diesel.id, codigo: x.diesel.numero_produto, nome: 'Diesel S10', unidade: 'L', saldo: '150.0000', custo_medio: '5.3333', valor: '800.0000' }]);
    assert.equal(comb.produtos, 1);
    assert.equal(comb.valor, '800.0000');
    // Sal (SACO legado guarda kg) e Ureia, por nome; a camada estornada do sal não conta.
    assert.deepEqual(sup.itens.map((i) => [i.nome, i.unidade, i.saldo, i.valor]), [['Sal mineral', 'KG', '10.5000', '420.0000'], ['Ureia', 'KG', '200.0000', '600.0000']]);
    assert.equal(sup.valor, '1020.0000');
    // Produto sem categoria vai para "Sem categoria", na unidade do cadastro (LT).
    assert.deepEqual(sem.itens.map((i) => [i.nome, i.unidade, i.saldo, i.custo_medio, i.valor]), [['LI 700', 'LT', '50.0000', '41.2000', '2060.0000']]);
    // A vacina sem saldo não entra.
    assert.ok(!corpo.categorias.some((g) => g.itens.some((i) => i.produto_id === x.zerado.id)));
    assert.deepEqual(corpo.total, { categorias: 3, produtos: 4, valor: '3880.0000' });
    // Nada do tenant vaza no corpo.
    assert.ok(!r.body.includes(x.c));
  });

  test('fazenda sem estoque: categorias vazias e total zero', async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const e = await prisma().empresa.create({ data: { cliente_id: adm.cliente.id, numero_empresa: 1, apelido: 'VAZIA', nome: 'Vazia' } });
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
    assert.equal((await get(`${URL_RELATORIO}${qs({ empresa_id: a.e.id, local_estoque_id: 'x' })}`, a.token)).statusCode, 400);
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
