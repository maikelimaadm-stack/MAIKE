/**
 * Editar uma saída ou uma transferência sem perder o que a pessoa escolheu, e a lista por documento com os excluídos à vista:
 *  - a saída editada sem `lotes` no corpo (também o corpo do app antigo) fica nos lotes que já tinha, até onde a quantidade
 *    permite; o que aumenta sai dos mesmos lotes e só depois do que vence primeiro; linhas repetidas não trocam de lote;
 *  - o detalhe da saída e a lista de movimentos devolvem os lotes usados, a observação e as unidades para a tela de edição;
 *  - a transferência com o mesmo produto em duas linhas é excluída mesmo com a numeração cruzando 9 → 10;
 *  - o documento editado não soma a versão trocada.
 * PostgreSQL real e HTTP autenticado.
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

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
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
  const vacina = await produto(c, e.id, 'Vacina', 'UN', { controla_lote: true });
  const ureia = await produto(c, e.id, 'Ureia', 'KG');
  const galpao = await local(c, 'Galpão');
  const barracao = await local(c, 'Barracão');
  const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const compra = (await chamar('GET', '/estoque/motivos-entrada', token)).json().items.find((m) => m.nome === 'Compra').id;
  const perda = (await chamar('GET', '/estoque/motivos-saida', token)).json().items.find((m) => m.nome === 'Perda').id;
  return { c, e, vacina, ureia, galpao, barracao, token, compra, perda };
};
const entrar = async (x, p, quantidade, custo, lote = null, data = hoje()) => {
  const r = await chamar('POST', '/estoque/entradas', x.token, {
    empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, motivo_id: x.compra, data_entrada: data,
    itens: [{ produto_id: p.id, local_estoque_id: x.galpao.id, unidade: p.unidade_principal_estoque, quantidade, custo_unitario: custo, ...(lote ? { lote_fabricante: lote } : {}) }],
  });
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};
/** Lotes A (o mais antigo), B e C da vacina no galpão, com custos diferentes. */
const comLotes = async (x) => {
  await entrar(x, x.vacina, '100', '1', 'A');
  await entrar(x, x.vacina, '20', '9', 'B');
  await entrar(x, x.vacina, '50', '5', 'C');
  const linhas = await prisma().estoqueLoteNota.findMany({ where: { cliente_id: x.c }, select: { id: true, lote_fabricante: true } });
  return Object.fromEntries(linhas.map((l) => [l.lote_fabricante, l.id]));
};
/** O disponível de cada lote no galpão: `{ A: 100, B: 20, C: 50 }`. */
const saldos = async (x) => Object.fromEntries((await prisma().estoqueLoteNota.findMany({ where: { cliente_id: x.c, local_estoque_id: x.galpao.id }, orderBy: { lote_fabricante: 'asc' } }))
  .map((l) => [l.lote_fabricante, Number(l.quantidade_disponivel)]));
const linha = (x, quantidade, extra = {}) => ({ produto_id: x.vacina.id, local_estoque_id: x.galpao.id, unidade: 'UN', quantidade, ...extra });
const corpoSaida = (x, itens) => ({ empresa_id: x.e.id, operation_id: `op-${randomUUID()}`, motivo_id: x.perda, data_saida: hoje(), itens });
const sair = async (x, itens) => {
  const r = await chamar('POST', '/estoque/saidas', x.token, corpoSaida(x, itens));
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};
const editar = async (x, s, itens, extra = {}) => {
  const r = await chamar('PATCH', `/estoque/saidas/${s.id}`, x.token, { ...corpoSaida(x, itens), versao: s.versao, motivo_edicao: 'quantidade refeita', ...extra });
  assert.equal(r.statusCode, 200, r.body);
  return r.json();
};
const doLote = (id, quantidade) => [{ estoque_lote_nota_id: id, quantidade }];
const usados = (item) => item.lotes.map((l) => [l.lote_fabricante, Number(l.quantidade)]);
const semAchados = async (x) => {
  const rec = await chamar('GET', `/estoque-fisico/reconciliacao${qs({ empresa_id: x.e.id })}`, x.token);
  assert.deepEqual(rec.json().achados, [], rec.body.slice(0, 600));
};

describe('editar a saída mantém o lote escolhido', () => {
  test('sem `lotes` no corpo (app antigo): aumentar e diminuir a quantidade fica no lote da linha, com o custo dele', async () => {
    const x = await cenario();
    const id = await comLotes(x);
    let s = await sair(x, [linha(x, '10', { lotes: doLote(id.B, '10') })]);
    assert.deepEqual(usados(s.itens[0]), [['B', 10]]);
    assert.equal(s.itens[0].controla_lote, true);

    s = await editar(x, s, [linha(x, '12')]);
    assert.deepEqual(await saldos(x), { A: 100, B: 8, C: 50 });
    assert.equal(s.valor_total, '108.0000');
    s = await editar(x, s, [linha(x, '4')]);
    assert.deepEqual(await saldos(x), { A: 100, B: 16, C: 50 });
    // O aumento que não cabe no lote da linha completa pelo que vence primeiro.
    s = await editar(x, s, [linha(x, '25')]);
    assert.deepEqual(await saldos(x), { A: 95, B: 0, C: 50 });
    assert.deepEqual(usados(s.itens[0]), [['B', 20], ['A', 5]]);
    // Outra saída continua saindo do que vence primeiro, e a escolha no corpo continua mandando.
    s = await editar(x, s, [linha(x, '5', { lotes: doLote(id.C, '5') })]);
    assert.deepEqual(await saldos(x), { A: 100, B: 20, C: 45 });
    await sair(x, [linha(x, '5')]);
    assert.deepEqual(await saldos(x), { A: 95, B: 20, C: 45 });
    await semAchados(x);
  });

  test('linhas repetidas do mesmo produto: cada uma fica no lote dela, também ao tirar uma ou incluir outra', async () => {
    const x = await cenario();
    const id = await comLotes(x);
    let s = await sair(x, [linha(x, '10', { lotes: doLote(id.B, '10') }), linha(x, '6', { lotes: doLote(id.C, '6') })]);
    // A primeira pede mais do que o lote dela tem: completa pelo A, sem tomar o C da segunda.
    s = await editar(x, s, [linha(x, '120'), linha(x, '6')]);
    assert.deepEqual(s.itens.map(usados), [[['B', 20], ['A', 100]], [['C', 6]]]);
    // Corpo antigo sem a primeira linha: a que ficou (mesma quantidade) segue no C.
    s = await editar(x, s, [linha(x, '6')]);
    assert.deepEqual(s.itens.map(usados), [[['C', 6]]]);
    // Com `item_id`, a linha diz qual ela continua; `null` é linha nova (o que vence primeiro).
    s = await editar(x, s, [linha(x, '3', { item_id: null }), linha(x, '7', { item_id: s.itens[0].id })]);
    assert.deepEqual(s.itens.map(usados), [[['A', 3]], [['C', 7]]]);
    await semAchados(x);
  });

  test('sem saldo para a quantidade nova: recusa e nada muda; outro depósito não herda lote', async () => {
    const x = await cenario();
    const id = await comLotes(x);
    const s = await sair(x, [linha(x, '10', { lotes: doLote(id.B, '10') })]);
    const antes = await saldos(x);
    const r = await chamar('PATCH', `/estoque/saidas/${s.id}`, x.token, { ...corpoSaida(x, [linha(x, '171')]), versao: s.versao, motivo_edicao: 'demais' });
    assert.equal(r.statusCode, 422, r.body);
    const outro = await chamar('PATCH', `/estoque/saidas/${s.id}`, x.token, { ...corpoSaida(x, [linha(x, '10', { local_estoque_id: x.barracao.id })]), versao: s.versao, motivo_edicao: 'outro depósito' });
    assert.equal(outro.statusCode, 422, outro.body);
    assert.deepEqual(await saldos(x), antes);
  });

  test('só o número do documento muda: não mexe no estoque', async () => {
    const x = await cenario();
    const id = await comLotes(x);
    const s = await sair(x, [linha(x, '10', { lotes: doLote(id.B, '10') })]);
    const depois = await editar(x, s, [linha(x, '10', { item_id: s.itens[0].id })], { documento_numero: 'NF 1' });
    assert.equal(depois.itens[0].movimentacao_estoque_id, s.itens[0].movimentacao_estoque_id);
    assert.deepEqual(await saldos(x), { A: 100, B: 10, C: 50 });
  });

  test('produto sem lote: a edição segue pelo custo médio, sem lista de lotes', async () => {
    const x = await cenario();
    await entrar(x, x.ureia, '100', '2');
    const item = { produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG' };
    let s = await sair(x, [{ ...item, quantidade: '10' }]);
    assert.deepEqual([s.itens[0].controla_lote, s.itens[0].lotes], [false, []]);
    s = await editar(x, s, [{ ...item, quantidade: '15' }]);
    assert.equal(s.valor_total, '30.0000');
  });
});

const transferir = async (x, itens, extra = {}) => {
  const r = await chamar('POST', '/movimentacoes-estoque/comandos/transferencia-locais-varios', x.token, {
    operation_id: `t-${randomUUID()}`, empresa_id: x.e.id, local_origem_id: x.galpao.id, local_destino_id: x.barracao.id, data_movimentacao: hoje(), itens, ...extra,
  });
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};
const documentos = async (x, extra = {}) => {
  const r = await chamar('GET', `/estoque/documentos${qs({ empresa_id: x.e.id, ...extra })}`, x.token);
  assert.equal(r.statusCode, 200, r.body);
  return r.json().items;
};

describe('transferência', () => {
  test('a lista por documento e a por produto trazem a observação, os lotes e as unidades para editar', async () => {
    const x = await cenario();
    const id = await comLotes(x);
    await prisma().produtoUnidadeConversao.create({ data: { cliente_id: x.c, produto_id: x.vacina.id, sigla: 'CX', operacao: 'MULTIPLICA', fator: '4', ativa: true, ordem: 1 } });
    await transferir(x, [{ produto_id: x.vacina.id, quantidade: 8, unidade_lancamento: 'CX', quantidade_lancamento: '2', lotes: doLote(id.B, '8') }], { observacoes: 'para o curral\nde baixo' });
    const [doc] = (await documentos(x)).filter((d) => d.tipo_documento === 'transferencia');
    assert.equal(doc.observacao, 'para o curral\nde baixo');
    const [item] = doc.itens;
    assert.deepEqual([item.unidade_lancamento, item.quantidade_lancamento, usados(item)], ['CX', '2.0000', [['B', 8]]]);
    assert.deepEqual(item.produto_unidades_conversao.map((c) => [c.sigla, c.fator]), [['CX', '4.000000']]);
    const porProduto = (await chamar('GET', `/estoque/movimentos${qs({ empresa_id: x.e.id })}`, x.token)).json().items;
    const pernas = porProduto.filter((m) => m.tipo_detalhado?.startsWith('transferencia_'));
    assert.equal(pernas.length, 2);
    for (const p of pernas) assert.deepEqual([p.observacao, p.lotes[0].lote_id], ['para o curral\nde baixo', id.B]);
    assert.ok(porProduto.filter((m) => !m.tipo_detalhado?.startsWith('transferencia_')).every((m) => m.lotes === undefined));
  });

  test('o mesmo produto em duas linhas, com os números 8 a 11: a exclusão passa e desfaz as duas', async () => {
    const x = await cenario();
    for (let i = 0; i < 7; i += 1) await entrar(x, x.ureia, '10', '2');
    await transferir(x, [{ produto_id: x.ureia.id, quantidade: 5 }, { produto_id: x.ureia.id, quantidade: 6 }]);
    const pernas = await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: x.c, tipo_detalhado: 'transferencia_enviada' } });
    assert.deepEqual(pernas.map((m) => Number(m.numero_movimentacao)).sort((a, b) => a - b), [8, 10]);
    const r = await chamar('POST', `/movimentacoes-estoque/transferencias/${pernas[0].lancamento_origem_id}/cancelar`, x.token, { empresa_id: x.e.id, motivo: 'lançada errada', operation_id: `c-${randomUUID()}` });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json().pares.map((p) => Number(p.movimentacao_saida.quantidade)), [5, 6]);
    const noGalpao = await prisma().estoqueLoteNota.aggregate({ _sum: { quantidade_disponivel: true }, where: { cliente_id: x.c, local_estoque_id: x.galpao.id, status: 'Disponivel' } });
    assert.equal(Number(noGalpao._sum.quantidade_disponivel), 70);
    await semAchados(x);
  });
});

describe('documento com os excluídos à vista', () => {
  test('o editado mostra só a versão que vale; o todo excluído, a última versão', async () => {
    const x = await cenario();
    const ent = await entrar(x, x.ureia, '100', '2', null, '2026-01-10');
    const corpo = {
      empresa_id: x.e.id, versao: 1, motivo_edicao: 'peso certo', operation_id: `e-${randomUUID()}`, motivo_id: x.compra, data_entrada: '2026-01-05', fornecedor_id: null, documento_numero: null,
      centro_custo_id: null, centro_resultado_id: null, observacao: null, despesas: [], desconto_geral: null, acrescimo_geral: null,
      itens: [{ produto_id: x.ureia.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: '50', custo_unitario: '2', lote_fabricante: null, data_validade: null, desconto: null, acrescimo: null }],
    };
    const ed = await chamar('PATCH', `/estoque/entradas/${ent.id}`, x.token, corpo);
    assert.equal(ed.statusCode, 200, ed.body);
    const resumo = (d) => [d.valor_total, d.itens_quantidade, d.status, d.excluido, d.data];
    const valendo = ['100.0000', 1, 'Ativa', false, '2026-01-05'];
    assert.deepEqual((await documentos(x)).map(resumo), [valendo]);
    assert.deepEqual((await documentos(x, { incluir_excluidos: 'true' })).map(resumo), [valendo]);
    // A data da versão trocada não traz o documento para um período em que ele não está.
    assert.deepEqual(await documentos(x, { incluir_excluidos: 'true', data_de: '2026-01-08' }), []);

    const ex = await chamar('POST', `/estoque/entradas/${ent.id}/excluir`, x.token, { empresa_id: x.e.id, versao: ed.json().versao, motivo: 'não chegou', operation_id: `x-${randomUUID()}` });
    assert.equal(ex.statusCode, 200, ex.body);
    assert.deepEqual(await documentos(x), []);
    const [todo] = await documentos(x, { incluir_excluidos: 'true' });
    assert.deepEqual([todo.excluido, todo.valor_total, todo.itens_quantidade], [true, '100.0000', 1]);
  });
});
