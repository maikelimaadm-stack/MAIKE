/**
 * D-PROD-576 — RATEIO das despesas da entrada (frete, seguro, imposto, descarga, outra) entre as linhas, por valor ou por
 * quantidade, e a fatura que chega DEPOIS (POST /estoque/entradas/:id/despesas). A parte de cada linha entra no custo da
 * camada e no valor do movimento; com saída pelo custo médio depois, o recálculo refaz o custo dela. Uma saída por lote
 * que já gravou o custo do lote → 409, nada muda. Regras puras e PostgreSQL real, HTTP autenticado; no fim de cada
 * cenário, o replay do produto bate com o gravado e a reconciliação fica limpa.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { http, prisma } from './patrimonioP1Cenario.mjs';
import { montarAbastecimento } from './patrimonioP1AbastecimentoCenario.mjs';
import { auditarReplayDoProduto } from '../src/modules/estoqueRecalculo/estoqueRecalculoService.js';
import { emLeituraSomente } from '../src/modules/estoqueRecalculo/estoqueRecalculoLeitor.js';
import { normalizarDespesas, ratearDespesas } from '../src/modules/estoqueEntradas/entradaEstoqueRegras.js';

describe('D-PROD-576 — regras puras do rateio', () => {
  const linhas = [{ valor_total: '300', quantidade_estoque: '100' }, { valor_total: '700', quantidade_estoque: '100' }];
  const txt = (xs) => xs.map((x) => x.toFixed(4));

  test('por valor e por quantidade', () => {
    assert.deepEqual(txt(ratearDespesas(linhas, [{ valor: '100', criterio: 'VALOR' }])), ['30.0000', '70.0000']);
    assert.deepEqual(txt(ratearDespesas(linhas, [{ valor: '100', criterio: 'QUANTIDADE' }])), ['50.0000', '50.0000']);
    assert.deepEqual(txt(ratearDespesas(linhas, [{ valor: '100', criterio: 'VALOR' }, { valor: '10', criterio: 'QUANTIDADE' }])), ['35.0000', '75.0000']);
  });

  test('sem sobra nem falta: os centésimos de centavo vão às linhas de maior resto (empate: a primeira)', () => {
    const tres = [1, 2, 3].map(() => ({ valor_total: '10', quantidade_estoque: '1' }));
    const partes = ratearDespesas(tres, [{ valor: '10', criterio: 'VALOR' }]);
    assert.deepEqual(txt(partes), ['3.3334', '3.3333', '3.3333']);
    assert.equal(partes.reduce((t, p) => t.plus(p)).toFixed(4), '10.0000');
  });

  test('no valor com todas as linhas sem custo, divide pela quantidade', () => {
    const zero = [{ valor_total: '0', quantidade_estoque: '30' }, { valor_total: '0', quantidade_estoque: '10' }];
    assert.deepEqual(txt(ratearDespesas(zero, [{ valor: '40', criterio: 'VALOR' }])), ['30.0000', '10.0000']);
  });

  test('normalização: critério padrão VALOR, "outra" exige descrição, valor > 0', () => {
    assert.deepEqual(normalizarDespesas([{ tipo: 'frete', valor: '12.5' }]), [{ tipo: 'FRETE', descricao: null, valor: '12.5000', criterio: 'VALOR', fornecedor_id: null, documento_numero: null }]);
    assert.equal(normalizarDespesas(undefined), undefined);
    assert.throws(() => normalizarDespesas([{ tipo: 'OUTRA', valor: '1' }]), (e) => e.details?.reason === 'obrigatorio');
    assert.throws(() => normalizarDespesas([{ tipo: 'FRETE', valor: '0' }]), (e) => e.details?.reason === 'despesa_zero');
    assert.throws(() => normalizarDespesas([{ tipo: 'PEDAGIO', valor: '1' }]), (e) => e.details?.reason === 'tipo_despesa');
  });
});

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof http>} */
let H;
before(async () => {
  app = await criarApp();
  await app.ready();
  H = http(app);
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const hoje = () => new Date().toISOString().slice(0, 10);
const v4 = (d) => (d === null || d === undefined ? null : Number(d).toFixed(4));
const ok = (r, status = 200) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
const falha = (r, status, reason) => {
  assert.equal(r.statusCode, status, r.body);
  const b = r.json();
  assert.equal(b.details?.reason ?? b.reason, reason, r.body);
  return b;
};

const montar = async () => {
  const s = await montarAbastecimento(app, { lotes: false });
  const p = prisma();
  const suf = randomUUID().slice(0, 6);
  const novo = (prefixo, nome) => p.produto.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_produto: `${prefixo}-${suf}`, nome_produto: `${nome} ${suf}`, unidade_principal_estoque: 'KG' } });
  const sal = await novo('SAL', 'Sal mineral');
  const ureia = await novo('UR', 'Ureia');
  const motivosEntrada = (await H.ok(H.req('GET', '/estoque/motivos-entrada', s.token))).items;
  const motivosSaida = (await H.ok(H.req('GET', '/estoque/motivos-saida', s.token))).items;
  ok(await H.req('PUT', '/perfis-financeiros-empresa', s.token, { empresa_id: s.e1.id, pais: 'BR', moeda: 'BRL', locale: 'pt-BR' }));
  return {
    ...s, sal, ureia,
    compra: motivosEntrada.find((m) => m.nome === 'Compra').id,
    implantacao: motivosEntrada.find((m) => m.nome === 'Saldo de implantação').id,
    perda: motivosSaida.find((m) => m.nome === 'Perda').id,
  };
};

const linha = (x, produto, kg, custo, extra = {}) => ({ produto_id: produto.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade: kg, custo_unitario: custo, ...extra });
const entrar = async (x, itens, extra = {}) =>
  ok(await H.req('POST', '/estoque/entradas', x.token, { empresa_id: x.e1.id, operation_id: `en-${randomUUID()}`, motivo_id: x.compra, data_entrada: hoje(), itens, ...extra }), 201);
const sair = async (x, produto, kg) =>
  ok(await H.req('POST', '/estoque/saidas', x.token, {
    empresa_id: x.e1.id, operation_id: `sa-${randomUUID()}`, motivo_id: x.perda, data_saida: hoje(),
    itens: [{ produto_id: produto.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade: kg }],
  }), 201);
const despesasDepois = (x, doc, despesas, extra = {}) =>
  H.req('POST', `/estoque/entradas/${doc.id}/despesas`, x.token, { empresa_id: x.e1.id, versao: doc.versao, motivo: 'fatura do frete chegou', operation_id: `de-${randomUUID()}`, despesas, ...extra });
const mov = (id) => prisma().movimentacaoEstoque.findUnique({ where: { id } });
const camadaDe = async (movimentoId) => prisma().estoqueLoteNota.findFirst({ where: { movimentacao_entrada_id: movimentoId } });
const provarReplay = async (x, produto) => {
  const r = await emLeituraSomente((tx) => auditarReplayDoProduto(tx, x.c, x.e1.id, produto.id));
  assert.equal(r.reproduzivel, true, JSON.stringify({ problemas: r.problemas, parada: r.parada }));
  assert.deepEqual(r.divergencias, [], JSON.stringify(r.divergencias.slice(0, 5)));
};
const reconciliacaoLimpa = async (x) => {
  const rec = ok(await H.req('GET', `/estoque-fisico/reconciliacao?empresa_id=${x.e1.id}`, x.token));
  assert.deepEqual(rec.achados, [], JSON.stringify(rec.achados).slice(0, 800));
};

describe('D-PROD-576 — despesas na entrada', () => {
  test('frete por valor e seguro por quantidade entram no custo de cada linha (sal 100 kg a 3, ureia 50 kg a 4)', async () => {
    const x = await montar();
    // Frete R$ 50 por valor (300 : 200) → 30 e 20; seguro R$ 15 por quantidade (100 : 50) → 10 e 5.
    const doc = await entrar(x, [linha(x, x.sal, '100', '3'), linha(x, x.ureia, '50', '4')], {
      despesas: [{ tipo: 'FRETE', valor: '50' }, { tipo: 'SEGURO', valor: '15', criterio: 'QUANTIDADE' }],
    });
    assert.deepEqual(doc.itens.map((i) => [i.custo_unitario, i.custo_kg, i.valor_total, i.custo_despesas]), [
      ['3.00000000', '3.40000000', '300.0000', '40.0000'],
      ['4.00000000', '4.50000000', '200.0000', '25.0000'],
    ]);
    assert.deepEqual(doc.despesas.map((d) => [d.tipo, d.valor, d.criterio]), [['FRETE', '50.0000', 'VALOR'], ['SEGURO', '15.0000', 'QUANTIDADE']]);
    const [m1, m2] = await Promise.all(doc.itens.map((i) => mov(i.movimentacao_estoque_id)));
    assert.deepEqual([v4(m1.valor_unitario), v4(m1.valor_total), v4(m2.valor_unitario), v4(m2.valor_total)], ['3.4000', '340.0000', '4.5000', '225.0000']);
    assert.equal(v4((await camadaDe(m1.id)).custo_unitario), '3.4000');
    await provarReplay(x, x.sal);
    await reconciliacaoLimpa(x);
  });

  test('o saldo de implantação não tem despesas', async () => {
    const x = await montar();
    const r = await H.req('POST', '/estoque/entradas', x.token, {
      empresa_id: x.e1.id, operation_id: `en-${randomUUID()}`, motivo_id: x.implantacao, data_entrada: hoje(),
      itens: [linha(x, x.sal, '10', '3')], despesas: [{ tipo: 'FRETE', valor: '5' }],
    });
    falha(r, 422, 'implantacao_sem_despesas');
  });

  test('editar a entrada sem mandar despesas mantém as vigentes e reparte de novo sobre as linhas novas', async () => {
    const x = await montar();
    const doc = await entrar(x, [linha(x, x.sal, '100', '3')], { despesas: [{ tipo: 'FRETE', valor: '60' }] });
    assert.equal(doc.itens[0].custo_kg, '3.60000000');
    const ed = ok(await H.req('PATCH', `/estoque/entradas/${doc.id}`, x.token, {
      empresa_id: x.e1.id, operation_id: `ed-${randomUUID()}`, motivo_id: x.compra, data_entrada: hoje(), versao: doc.versao, motivo_edicao: 'conferência da nota',
      itens: [linha(x, x.sal, '100', '3'), linha(x, x.ureia, '100', '3')],
    }));
    assert.deepEqual(ed.itens.map((i) => [i.custo_kg, i.custo_despesas]), [['3.30000000', '30.0000'], ['3.30000000', '30.0000']]);
    assert.equal(ed.despesas.length, 1);
    await provarReplay(x, x.sal);
    await reconciliacaoLimpa(x);
  });
});

describe('D-PROD-576 — a fatura que chega depois', () => {
  test('frete R$ 100 depois de uma saída pelo custo médio: a camada passa a 5 e a saída de 50 kg passa a R$ 250; tirar a despesa volta a 4', async () => {
    const x = await montar();
    const doc = await entrar(x, [linha(x, x.sal, '100', '4')]);
    const s = await sair(x, x.sal, '50');
    const ms = await mov(s.itens[0].movimentacao_estoque_id);
    assert.equal(v4(ms.valor_total), '200.0000');

    const operation_id = `de-${randomUUID()}`;
    const r = ok(await despesasDepois(x, doc, [{ tipo: 'FRETE', valor: '100', documento_numero: 'CT-e 77' }], { operation_id }));
    assert.equal(r.versao, doc.versao + 1);
    assert.deepEqual([r.itens[0].custo_kg, r.itens[0].custo_despesas], ['5.00000000', '100.0000']);
    const me = await mov(doc.itens[0].movimentacao_estoque_id);
    assert.deepEqual([v4(me.valor_unitario), v4(me.valor_total)], ['5.0000', '500.0000']);
    const camada = await camadaDe(me.id);
    assert.deepEqual([v4(camada.custo_unitario), v4(camada.quantidade_disponivel)], ['5.0000', '50.0000']);
    assert.deepEqual([v4((await mov(ms.id)).valor_unitario), v4((await mov(ms.id)).valor_total)], ['5.0000', '250.0000']);
    await provarReplay(x, x.sal);
    await reconciliacaoLimpa(x);

    // reenvio com a mesma operation_id: replay, nada muda
    const rep = ok(await despesasDepois(x, doc, [{ tipo: 'FRETE', valor: '100', documento_numero: 'CT-e 77' }], { operation_id }));
    assert.equal(rep.replay, true);
    // a mesma lista na versão nova: nada a alterar
    falha(await despesasDepois(x, r, [{ tipo: 'FRETE', valor: '100', documento_numero: 'CT-e 77' }]), 422, 'nada_a_alterar');
    // versão velha
    assert.equal((await despesasDepois(x, doc, [])).statusCode, 409);

    const sem = ok(await despesasDepois(x, r, []));
    assert.deepEqual([sem.itens[0].custo_kg, sem.itens[0].custo_despesas, sem.despesas.length], ['4.00000000', null, 0]);
    assert.equal(v4((await mov(ms.id)).valor_total), '200.0000');
    await provarReplay(x, x.sal);
    await reconciliacaoLimpa(x);
  });

  test('produto com lote: a saída gravou o custo do lote; a fatura depois é recusada e nada muda', async () => {
    const x = await montar();
    ok(await H.req('PATCH', `/produtos/${x.sal.id}`, x.token, { controla_lote: true }));
    const doc = await entrar(x, [linha(x, x.sal, '100', '4', { lote_fabricante: 'A1' })]);
    const s = await sair(x, x.sal, '30');
    const ms = await mov(s.itens[0].movimentacao_estoque_id);
    const antes = JSON.stringify([await mov(doc.itens[0].movimentacao_estoque_id), ms, await camadaDe(doc.itens[0].movimentacao_estoque_id)]);
    falha(await despesasDepois(x, doc, [{ tipo: 'FRETE', valor: '100' }]), 409, 'custo_gravado_reavaliado');
    assert.equal(JSON.stringify([await mov(doc.itens[0].movimentacao_estoque_id), await mov(ms.id), await camadaDe(doc.itens[0].movimentacao_estoque_id)]), antes);
    const d = ok(await H.req('GET', `/estoque/entradas/${doc.id}?empresa_id=${x.e1.id}`, x.token));
    assert.deepEqual([d.versao, d.despesas.length], [doc.versao, 0]);
  });

  test('sem saída depois, a fatura com lote entra normalmente', async () => {
    const x = await montar();
    ok(await H.req('PATCH', `/produtos/${x.sal.id}`, x.token, { controla_lote: true }));
    const doc = await entrar(x, [linha(x, x.sal, '100', '4', { lote_fabricante: 'A1' })]);
    const r = ok(await despesasDepois(x, doc, [{ tipo: 'DESCARGA', valor: '20' }]));
    assert.equal(r.itens[0].custo_kg, '4.20000000');
    assert.equal(v4((await camadaDe(doc.itens[0].movimentacao_estoque_id)).custo_unitario), '4.2000');
    await provarReplay(x, x.sal);
    await reconciliacaoLimpa(x);
  });
});
