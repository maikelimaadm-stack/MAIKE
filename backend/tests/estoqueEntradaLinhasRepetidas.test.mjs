/**
 * D-PROD-574 — a entrada manual aceita o mesmo produto no mesmo depósito em várias linhas (lotes, validades ou
 * custos diferentes). Cada linha é identificada pela ordem e vira a sua camada e o seu movimento; nada é somado.
 * PostgreSQL real, HTTP autenticado: criação, edição (substituição), exclusão e reconciliação limpa.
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

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload ? { payload } : {}) });
const qs = (obj) => '?' + new URLSearchParams(obj).toString();
const hoje = () => new Date().toISOString().slice(0, 10);

let seq = 0;
const produto = (c, e, nome, unidade, extra = {}) =>
  prisma().produto.create({ data: { cliente_id: c, empresa_id: e, numero_produto: String(++seq + 1000), nome_produto: nome, unidade_principal_estoque: unidade, ...extra } });
const local = (c, nome) => prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 5000), nome } });

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const fertil = await produto(c, e.id, 'Fertilizante foliar', 'L', { controla_lote: true });
  const ureia = await produto(c, e.id, 'Ureia', 'KG');
  const galpao = await local(c, 'Galpão');
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const motivos = (await chamar('GET', '/estoque/motivos-entrada', corpo.token)).json().items;
  const compra = motivos.find((m) => m.nome === 'Compra').id;
  return { c, e, fertil, ureia, galpao, token: corpo.token, compra };
};

const corpoDe = (x, itens, extra = {}) => ({ empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, motivo_id: x.compra, data_entrada: hoje(), itens, ...extra });
const estoqueAtual = async (p) => Number((await prisma().produto.findUnique({ where: { id: p.id } })).estoque_atual);
const camadas = (x, p) =>
  prisma().estoqueLoteNota.findMany({ where: { cliente_id: x.c, produto_id: p.id, status: 'Disponivel' }, orderBy: [{ custo_unitario: 'asc' }, { quantidade_entrada: 'asc' }] });
const valor = (ls) => ls.reduce((s, l) => s + Number(l.quantidade_disponivel) * Number(l.custo_unitario), 0);
const reconciliacaoLimpa = async (x) => {
  const rec = await chamar('GET', `/estoque-fisico/reconciliacao${qs({ empresa_id: x.e.id })}`, x.token);
  assert.equal(rec.statusCode, 200, rec.body);
  assert.deepEqual(rec.json().achados, [], rec.body.slice(0, 800));
};

describe('D-PROD-574 — mesmo produto no mesmo depósito em várias linhas da entrada', () => {
  test('produto com lote: 3 lotes com custos diferentes viram 3 linhas, 3 camadas e 3 movimentos (400 L, R$ 5.300)', async () => {
    const x = await cenario();
    const linha = (quantidade, custo, lote) => ({ produto_id: x.fertil.id, local_estoque_id: x.galpao.id, unidade: 'L', quantidade, custo_unitario: custo, lote_fabricante: lote });
    const r = await chamar('POST', '/estoque/entradas', x.token, corpoDe(x, [linha('100', '12', 'A001'), linha('200', '13', 'A002'), linha('100', '15', 'A003')], { documento_numero: 'NF 900' }));
    assert.equal(r.statusCode, 201, r.body);
    const itens = r.json().itens;
    assert.equal(itens.length, 3);
    assert.deepEqual(itens.map((i) => i.ordem), [1, 2, 3]);
    assert.equal(new Set(itens.map((i) => i.movimentacao_estoque_id)).size, 3);
    assert.equal(await estoqueAtual(x.fertil), 400);
    const ls = await camadas(x, x.fertil);
    assert.deepEqual(ls.map((l) => [l.lote_fabricante, Number(l.quantidade_disponivel), Number(l.custo_unitario)]), [['A001', 100, 12], ['A002', 200, 13], ['A003', 100, 15]]);
    assert.equal(valor(ls), 5300);
    await reconciliacaoLimpa(x);
  });

  test('o mesmo lote em duas linhas com custos diferentes vira duas camadas do mesmo lote', async () => {
    const x = await cenario();
    const linha = (quantidade, custo) => ({ produto_id: x.fertil.id, local_estoque_id: x.galpao.id, unidade: 'L', quantidade, custo_unitario: custo, lote_fabricante: 'A001' });
    const r = await chamar('POST', '/estoque/entradas', x.token, corpoDe(x, [linha('100', '12'), linha('50', '14')]));
    assert.equal(r.statusCode, 201, r.body);
    const ls = await camadas(x, x.fertil);
    assert.deepEqual(ls.map((l) => [l.lote_fabricante, Number(l.quantidade_disponivel), Number(l.custo_unitario)]), [['A001', 100, 12], ['A001', 50, 14]]);
    await reconciliacaoLimpa(x);
  });

  test('produto sem lote: duas linhas no mesmo depósito, depois editar e excluir pelo motor, com a reconciliação limpa', async () => {
    const x = await cenario();
    const linha = (quantidade, custo) => ({ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade, custo_unitario: custo });
    const r = await chamar('POST', '/estoque/entradas', x.token, corpoDe(x, [linha('100', '3'), linha('50', '4')]));
    assert.equal(r.statusCode, 201, r.body);
    const a = r.json();
    assert.equal(a.itens.length, 2);
    assert.equal(await estoqueAtual(x.ureia), 150);
    assert.equal(valor(await camadas(x, x.ureia)), 500);
    await reconciliacaoLimpa(x);

    const ed = await chamar('PATCH', `/estoque/entradas/${a.id}`, x.token, {
      ...corpoDe(x, [linha('100', '3'), linha('40', '4'), linha('10', '5')]), versao: a.versao, motivo_edicao: 'conferência da nota', operation_id: `ed-${randomUUID()}`,
    });
    assert.equal(ed.statusCode, 200, ed.body);
    assert.equal(await estoqueAtual(x.ureia), 150);
    assert.equal(valor(await camadas(x, x.ureia)), 510);
    await reconciliacaoLimpa(x);

    const ex = await chamar('POST', `/estoque/entradas/${a.id}/excluir`, x.token, { empresa_id: x.e.id, versao: ed.json().versao, motivo: 'lançada errada', operation_id: `ex-${randomUUID()}` });
    assert.equal(ex.statusCode, 200, ex.body);
    assert.equal(await estoqueAtual(x.ureia), 0);
    await reconciliacaoLimpa(x);
  });
});
