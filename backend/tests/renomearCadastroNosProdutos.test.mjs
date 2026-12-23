/**
 * Renomear Categoria, Marca ou Unidade leva o nome novo aos produtos que guardam o antigo por texto (A-09). PostgreSQL
 * real e HTTP autenticado.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => { app = await criarApp(); await app.ready(); });
after(async () => { await app.close(); await encerrar(); });
beforeEach(async () => { await limparBanco(); });

let seq = 0;
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const chamar = async (method, url, payload, status) => {
    const r = await app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
    if (status) assert.equal(r.statusCode, status, r.body);
    return r;
  };
  const criar = async (url, payload) => (await chamar('POST', url, payload, 201)).json();
  const produto = (dados) => criar('/produtos', { empresa_id: e.id, nome_produto: `PRODUTO ${++seq}`, ...dados });
  const lido = (id) => prisma().produto.findUnique({ where: { id }, include: { unidadesConversao: true } });
  return { c, e, chamar, criar, produto, lido };
};

test('categoria: o produto acompanha o nome novo e ela continua sem poder ser excluída; o outro cliente não muda', async () => {
  const x = await cenario();
  const y = await cenario();
  const cat = await x.criar('/categorias', { nome: 'RAÇÃO' });
  const p = await x.produto({ categoria: 'RAÇÃO', unidade_medida: 'KG' });
  const alheio = await y.produto({ categoria: 'RAÇÃO', unidade_medida: 'KG' });
  await x.chamar('PATCH', `/categorias/${cat.id}`, { nome: 'RAÇÕES' }, 200);
  assert.equal((await x.lido(p.id)).categoria, 'RAÇÕES');
  assert.equal((await y.lido(alheio.id)).categoria, 'RAÇÃO');
  assert.equal((await x.chamar('DELETE', `/categorias/${cat.id}`)).statusCode, 409);
});

test('categoria: com outra de mesmo nome, o produto fica no nome que ainda existe', async () => {
  const x = await cenario();
  const um = await x.criar('/categorias', { nome: 'OUTROS' });
  await x.criar('/categorias', { nome: 'OUTROS' });
  const p = await x.produto({ categoria: 'OUTROS', unidade_medida: 'KG' });
  await x.chamar('PATCH', `/categorias/${um.id}`, { nome: 'DIVERSOS' }, 200);
  assert.equal((await x.lido(p.id)).categoria, 'OUTROS');
});

test('marca: acompanha na mesma fazenda', async () => {
  const x = await cenario();
  const outra = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: x.c, numero_empresa: 2, apelido: 'E2', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda 2 ${x.c}` } });
  const m = await x.criar('/marcas', { empresa_id: x.e.id, nome: 'TORTUGA' });
  const p = await x.produto({ marca: 'TORTUGA', unidade_medida: 'KG' });
  const q = await x.produto({ marca: 'TORTUGA', unidade_medida: 'KG', empresa_id: outra.id });
  await x.chamar('PATCH', `/marcas/${m.id}`, { nome: 'DSM' }, 200);
  assert.deepEqual([(await x.lido(p.id)).marca, (await x.lido(q.id)).marca], ['DSM', 'TORTUGA']);
});

test('unidade: medida, estoque, conversão e documento acompanham; o saldo não muda e a entrada seguinte usa a sigla nova', async () => {
  const x = await cenario();
  const u = await x.criar('/unidades-medida', { sigla: 'FR', descricao: 'FRASCO' });
  const p = await x.produto({ unidade_medida: 'FR' });
  const conv = await x.produto({ unidade_medida: 'KG', unidades_conversao: [{ sigla: 'FR', operacao: 'MULTIPLICA', fator: 5 }] });
  const local = await prisma().localEstoque.create({ data: { cliente_id: x.c, numero_local: String(++seq + 5000), nome: 'GALPÃO' } });
  const motivo = (await x.chamar('GET', '/estoque/motivos-entrada', null, 200)).json().items.find((m) => m.nome === 'Compra').id;
  const entrar = (unidade) => x.criar('/estoque/entradas', {
    empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, motivo_id: motivo, data_entrada: '2027-06-10',
    itens: [p, conv].map((i) => ({ produto_id: i.id, local_estoque_id: local.id, unidade, quantidade: '10', custo_unitario: '2' })),
  });
  await entrar('FR');
  await x.chamar('PATCH', `/unidades-medida/${u.id}`, { sigla: 'FRA' }, 200);
  const [a, b] = [await x.lido(p.id), await x.lido(conv.id)];
  assert.deepEqual([a.unidade_medida, a.unidade_principal_estoque, Number(a.estoque_atual)], ['FRA', 'FRA', 10]);
  assert.deepEqual([b.unidade_medida, b.unidade_principal_estoque, b.unidadesConversao[0].sigla, Number(b.estoque_atual)], ['KG', 'KG', 'FRA', 50]);
  assert.deepEqual((await prisma().entradaEstoqueItem.findMany({ where: { cliente_id: x.c } })).map((i) => i.unidade), ['FRA', 'FRA']);
  await entrar('FRA');
  assert.deepEqual([Number((await x.lido(p.id)).estoque_atual), Number((await x.lido(conv.id)).estoque_atual)], [20, 100]);
});

test('unidade em uso: KG, sigla longa e sigla que o produto já tem são recusadas e nada muda; sem uso, passa', async () => {
  const x = await cenario();
  const kg = await x.criar('/unidades-medida', { sigla: 'KG', descricao: 'QUILO' });
  const sc = await x.criar('/unidades-medida', { sigla: 'SC', descricao: 'SACA' });
  const livre = await x.criar('/unidades-medida', { sigla: 'L', descricao: 'LITRO' });
  await x.produto({ unidade_medida: 'KG' });
  const p = await x.produto({ unidade_medida: 'SC', unidades_conversao: [{ sigla: 'BAG', operacao: 'MULTIPLICA', fator: 10 }] });
  for (const [id, sigla, reason] of [[kg.id, 'QUILO', 'unidade_do_sistema'], [sc.id, 'SACO', 'unidade_do_sistema'], [sc.id, 'SACAGRANDE', 'sigla_longa'], [sc.id, 'BAG', 'sigla_ja_no_produto']]) {
    const r = await x.chamar('PATCH', `/unidades-medida/${id}`, { sigla }, 409);
    assert.deepEqual([r.json().code, r.json().details?.reason ?? r.json().reason], ['UNIDADE_MEDIDA_RENAME_BLOCKED', reason]);
  }
  assert.equal((await x.lido(p.id)).unidade_principal_estoque, 'SC');
  assert.deepEqual((await prisma().unidadeMedida.findMany({ where: { cliente_id: x.c }, orderBy: { sigla: 'asc' } })).map((u) => u.sigla), ['KG', 'L', 'SC']);
  await x.chamar('PATCH', `/unidades-medida/${livre.id}`, { sigla: 'LITRO' }, 200);
});
