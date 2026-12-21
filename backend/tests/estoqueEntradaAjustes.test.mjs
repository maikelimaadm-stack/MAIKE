/**
 * D-PROD-672 (Estoque × Financeiro, etapa 03) — desconto e acréscimo na entrada do Estoque, com as mesmas regras da
 * compra na Central: por linha (valor ou percentual sobre o bruto) e gerais (valor ou percentual sobre a soma dos
 * subtotais, rateados pelo subtotal). O custo da camada é (líquido + despesas) ÷ quantidade de estoque, com 8 casas; no
 * rateio das despesas por valor pesa o líquido. PostgreSQL real, HTTP autenticado; no fim de cada cenário, o replay do
 * produto bate com o gravado e a reconciliação fica limpa.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { http, prisma } from './patrimonioP1Cenario.mjs';
import { montarAbastecimento } from './patrimonioP1AbastecimentoCenario.mjs';
import { auditarReplayDoProduto } from '../src/modules/estoqueRecalculo/estoqueRecalculoService.js';
import { emLeituraSomente } from '../src/modules/estoqueRecalculo/estoqueRecalculoLeitor.js';
import { calcularAjustes, fingerprintDaCriacao, normalizarCriacao } from '../src/modules/estoqueEntradas/entradaEstoqueRegras.js';

describe('D-PROD-672 — regras puras dos ajustes', () => {
  const t4 = (x) => x.toFixed(4);
  test('desconto da linha em percentual sobre o bruto; geral em valor rateado pelo subtotal', () => {
    const r = calcularAjustes(
      [{ valor_total: '1000', desconto: { tipo: 'PERCENTUAL', informado: '10' } }, { valor_total: '2000' }],
      { desconto_geral: { tipo: 'VALOR', informado: '290' } },
    );
    // subtotais 900 e 2000 (2900): 290 → 90 e 200
    assert.deepEqual(r.linhas.map((l) => [t4(l.subtotal), t4(l.descontoGeral), t4(l.valorDesconto), t4(l.liquido)]), [
      ['900.0000', '90.0000', '190.0000', '810.0000'], ['2000.0000', '200.0000', '200.0000', '1800.0000'],
    ]);
    assert.equal(t4(r.resumo.valor_liquido_produtos), '2610.0000');
  });
  test('rateio sem sobra nem falta (maiores restos em 0,0001; empate → a primeira)', () => {
    const r = calcularAjustes([1, 2, 3].map(() => ({ valor_total: '10' })), { acrescimo_geral: { tipo: 'VALOR', informado: '1' } });
    assert.deepEqual(r.linhas.map((l) => t4(l.acrescimoGeral)), ['0.3334', '0.3333', '0.3333']);
  });
  test('linha sem custo: não aceita ajuste e não entra no rateio do geral', () => {
    assert.throws(() => calcularAjustes([{ valor_total: '0', custo_zero: true, desconto: { tipo: 'VALOR', informado: '1' } }]), (e) => e.details?.reason === 'ajuste_em_custo_zero');
    const r = calcularAjustes([{ valor_total: '0', custo_zero: true }, { valor_total: '100' }], { desconto_geral: { tipo: 'VALOR', informado: '10' } });
    assert.deepEqual(r.linhas.map((l) => t4(l.liquido)), ['0.0000', '90.0000']);
  });
  test('sem ajuste: líquido = valor_total e nenhuma linha ajustada; fingerprint igual ao de antes', () => {
    const r = calcularAjustes([{ valor_total: '123.4567' }]);
    assert.equal(r.linhas[0].ajustada, false);
    assert.equal(t4(r.linhas[0].liquido), '123.4567');
    const corpo = { empresa_id: 'e', operation_id: 'op-12345678', motivo_id: 'm', data_entrada: '2027-01-01', itens: [{ produto_id: 'p', local_estoque_id: 'l', unidade: 'KG', quantidade: '1', custo_unitario: '1' }] };
    const fp = fingerprintDaCriacao(normalizarCriacao(corpo));
    assert.equal(fp.itens[0].length, 8);
    assert.equal('desconto_geral' in fp, false);
  });
  test('validação: percentual acima de 100, valor com 5 casas e tipo desconhecido → 400', () => {
    const corpo = (desconto) => ({ empresa_id: 'e', operation_id: 'op-12345678', motivo_id: 'm', data_entrada: '2027-01-01', itens: [{ produto_id: 'p', local_estoque_id: 'l', unidade: 'KG', quantidade: '1', custo_unitario: '1', desconto }] });
    assert.throws(() => normalizarCriacao(corpo({ tipo: 'PERCENTUAL', percentual: '100.5' })), (e) => e.details?.reason === 'percentual_acima_de_100');
    assert.throws(() => normalizarCriacao(corpo({ tipo: 'VALOR', valor: '1.12345' })), (e) => e.details?.reason === 'casas_decimais_excedidas');
    assert.throws(() => normalizarCriacao(corpo({ tipo: 'OUTRO', valor: '1' })), (e) => e.details?.reason === 'tipo_ajuste_invalido');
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
const v8 = (d) => (d === null || d === undefined ? null : Number(d).toFixed(8));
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

const PCT = (percentual) => ({ tipo: 'PERCENTUAL', percentual });
const VAL = (valor) => ({ tipo: 'VALOR', valor });
const linha = (x, produto, kg, custo, extra = {}) => ({ produto_id: produto.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade: kg, custo_unitario: custo, ...extra });
const corpoEntrada = (x, itens, extra = {}) => ({ empresa_id: x.e1.id, operation_id: `en-${randomUUID()}`, motivo_id: x.compra, data_entrada: hoje(), itens, ...extra });
const entrar = async (x, itens, extra = {}) => ok(await H.req('POST', '/estoque/entradas', x.token, corpoEntrada(x, itens, extra)), 201);
const editar = (x, doc, itens, extra = {}) =>
  H.req('PATCH', `/estoque/entradas/${doc.id}`, x.token, {
    empresa_id: x.e1.id, operation_id: `ed-${randomUUID()}`, motivo_id: x.compra, data_entrada: hoje(), versao: doc.versao, motivo_edicao: 'conferência da nota', itens, ...extra,
  });
const excluir = async (x, doc) =>
  ok(await H.req('POST', `/estoque/entradas/${doc.id}/excluir`, x.token, { empresa_id: x.e1.id, versao: doc.versao, motivo: 'lançada errada', operation_id: `ex-${randomUUID()}` }));
const sair = async (x, produto, kg) =>
  ok(await H.req('POST', '/estoque/saidas', x.token, {
    empresa_id: x.e1.id, operation_id: `sa-${randomUUID()}`, motivo_id: x.perda, data_saida: hoje(),
    itens: [{ produto_id: produto.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade: kg }],
  }), 201);
const despesasDepois = (x, doc, despesas) =>
  H.req('POST', `/estoque/entradas/${doc.id}/despesas`, x.token, { empresa_id: x.e1.id, versao: doc.versao, motivo: 'fatura do frete chegou', operation_id: `de-${randomUUID()}`, despesas });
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
/** Custo da camada e valor do movimento de cada linha vigente. */
const custos = async (doc) => Promise.all(doc.itens.map(async (i) => {
  const m = await mov(i.movimentacao_estoque_id);
  return [v8((await camadaDe(m.id)).custo_unitario), v4(m.valor_total)];
}));
/** Fim de cenário: exclui, e o replay e a reconciliação ficam limpos. */
const fechar = async (x, doc, produtos) => {
  for (const p of produtos) await provarReplay(x, p);
  await reconciliacaoLimpa(x);
  const ex = await excluir(x, doc);
  assert.equal(ex.status, 'EXCLUIDA');
  for (const p of produtos) await provarReplay(x, p);
  await reconciliacaoLimpa(x);
};

describe('D-PROD-672 — desconto e acréscimo na entrada', () => {
  test('100 kg a 20,00 com 10% de desconto na linha: camada 18,00000000 e movimento 1.800; replay de operation_id', async () => {
    const x = await montar();
    const corpo = corpoEntrada(x, [linha(x, x.sal, '100', '20', { desconto: PCT('10') })]);
    const doc = ok(await H.req('POST', '/estoque/entradas', x.token, corpo), 201);
    const it = doc.itens[0];
    assert.deepEqual([it.valor_bruto, it.valor_desconto, it.valor_acrescimo, it.valor_liquido, it.custo_kg, it.custo_total], ['2000.0000', '200.0000', '0.0000', '1800.0000', '18.00000000', '1800.0000']);
    assert.deepEqual(it.desconto, { tipo: 'PERCENTUAL', percentual: '10.000000' });
    assert.deepEqual(await custos(doc), [['18.00000000', '1800.0000']]);
    assert.deepEqual(doc.resumo_valores, {
      subtotal_bruto: '2000.0000', descontos_itens: '200.0000', acrescimos_itens: '0.0000', subtotal: '1800.0000', desconto_geral: '0.0000', acrescimo_geral: '0.0000',
      valor_liquido_produtos: '1800.0000', despesas: '0.0000', custo_total_aquisicao: '1800.0000',
    });
    const rep = ok(await H.req('POST', '/estoque/entradas', x.token, corpo));
    assert.equal(rep.replay, true);
    // o mesmo operation_id com outro desconto: conflito de idempotência
    const outro = await H.req('POST', '/estoque/entradas', x.token, { ...corpo, itens: [linha(x, x.sal, '100', '20', { desconto: PCT('11') })] });
    assert.equal(outro.statusCode, 409, outro.body);
    await fechar(x, doc, [x.sal]);
  });

  test('5% de acréscimo na linha: custo 21', async () => {
    const x = await montar();
    const doc = await entrar(x, [linha(x, x.sal, '100', '20', { acrescimo: PCT('5') })]);
    assert.deepEqual([doc.itens[0].valor_acrescimo, doc.itens[0].valor_liquido], ['100.0000', '2100.0000']);
    assert.deepEqual(await custos(doc), [['21.00000000', '2100.0000']]);
    await fechar(x, doc, [x.sal]);
  });

  test('desconto geral R$ 300 e frete R$ 600 por valor: A 100×10 → 1.100 (11), B 100×20 → 2.200 (22)', async () => {
    const x = await montar();
    const doc = await entrar(x, [linha(x, x.sal, '100', '10'), linha(x, x.ureia, '100', '20')], {
      desconto_geral: VAL('300'), despesas: [{ tipo: 'FRETE', valor: '600' }],
    });
    assert.deepEqual(doc.itens.map((i) => [i.valor_desconto, i.valor_liquido, i.custo_despesas, i.custo_total, i.custo_kg]), [
      ['100.0000', '900.0000', '200.0000', '1100.0000', '11.00000000'],
      ['200.0000', '1800.0000', '400.0000', '2200.0000', '22.00000000'],
    ]);
    assert.deepEqual(await custos(doc), [['11.00000000', '1100.0000'], ['22.00000000', '2200.0000']]);
    assert.deepEqual(doc.desconto_geral, { tipo: 'VALOR', valor: '300.0000' });
    assert.deepEqual(doc.resumo_valores, {
      subtotal_bruto: '3000.0000', descontos_itens: '0.0000', acrescimos_itens: '0.0000', subtotal: '3000.0000', desconto_geral: '300.0000', acrescimo_geral: '0.0000',
      valor_liquido_produtos: '2700.0000', despesas: '600.0000', custo_total_aquisicao: '3300.0000',
    });
    await fechar(x, doc, [x.sal, x.ureia]);
  });

  test('desconto geral de 10%: 9 e 18', async () => {
    const x = await montar();
    const doc = await entrar(x, [linha(x, x.sal, '100', '10'), linha(x, x.ureia, '100', '20')], { desconto_geral: PCT('10') });
    assert.equal(doc.resumo_valores.desconto_geral, '300.0000');
    assert.deepEqual(await custos(doc), [['9.00000000', '900.0000'], ['18.00000000', '1800.0000']]);
    await fechar(x, doc, [x.sal, x.ureia]);
  });

  test('o mesmo produto em dois lotes com descontos diferentes: duas camadas, 9 e 8', async () => {
    const x = await montar();
    const doc = await entrar(x, [
      linha(x, x.sal, '100', '10', { lote_fabricante: 'L1', desconto: VAL('100') }),
      linha(x, x.sal, '100', '10', { lote_fabricante: 'L2', desconto: PCT('20') }),
    ]);
    assert.deepEqual(await custos(doc), [['9.00000000', '900.0000'], ['8.00000000', '800.0000']]);
    await fechar(x, doc, [x.sal]);
  });

  test('recusas: linha sem custo com desconto (400), implantação com desconto (400), líquido ≤ 0 (422), número no JSON (400)', async () => {
    const x = await montar();
    falha(await H.req('POST', '/estoque/entradas', x.token, corpoEntrada(x, [linha(x, x.sal, '10', '0', { custo_zero: true, desconto: VAL('1') })])), 400, 'ajuste_em_custo_zero');
    falha(await H.req('POST', '/estoque/entradas', x.token, corpoEntrada(x, [linha(x, x.sal, '10', '3', { desconto: PCT('5') })], { motivo_id: x.implantacao })), 400, 'implantacao_sem_ajustes');
    falha(await H.req('POST', '/estoque/entradas', x.token, corpoEntrada(x, [linha(x, x.sal, '10', '3')], { motivo_id: x.implantacao, acrescimo_geral: VAL('5') })), 400, 'implantacao_sem_ajustes');
    falha(await H.req('POST', '/estoque/entradas', x.token, corpoEntrada(x, [linha(x, x.sal, '100', '20', { desconto: VAL('2000') })])), 422, 'liquido_nao_positivo');
    falha(await H.req('POST', '/estoque/entradas', x.token, corpoEntrada(x, [linha(x, x.sal, '100', '20')], { desconto_geral: PCT('100') })), 422, 'liquido_nao_positivo');
    falha(await H.req('POST', '/estoque/entradas', x.token, corpoEntrada(x, [linha(x, x.sal, '100', '20', { desconto: { tipo: 'VALOR', valor: 10 } })])), 400, 'valor_deve_ser_texto');
    // só linha sem custo: o geral não tem onde entrar
    falha(await H.req('POST', '/estoque/entradas', x.token, corpoEntrada(x, [linha(x, x.sal, '10', '0', { custo_zero: true })], { desconto_geral: VAL('1') })), 422, 'ajuste_geral_sem_linha');
    assert.equal(await prisma().entradaEstoque.count(), 0);
  });

  test('editar só o desconto é mudança de custo (SUBSTITUICAO); a mesma versão com outra observação é METADADOS; com saída depois → 409', async () => {
    const x = await montar();
    const doc = await entrar(x, [linha(x, x.sal, '100', '20')]);
    assert.equal(doc.itens[0].custo_kg, '20.00000000');
    const ed = ok(await editar(x, doc, [linha(x, x.sal, '100', '20', { desconto: PCT('10') })]));
    assert.equal(ed.revisao, doc.revisao + 1);
    assert.equal(ed.eventos.at(-1).modo, 'SUBSTITUICAO');
    assert.equal(ed.itens_historico.length, 1);
    assert.deepEqual(await custos(ed), [['18.00000000', '1800.0000']]);
    // a mesma versão física (com o mesmo desconto) e outra observação: METADADOS, nada no estoque
    const meta = ok(await editar(x, ed, [linha(x, x.sal, '100', '20', { desconto: PCT('10') })], { observacao: 'nota conferida' }));
    assert.equal(meta.eventos.at(-1).modo, 'METADADOS');
    assert.equal(meta.itens[0].id, ed.itens[0].id);
    // tirar o desconto (null explícito; sem a chave é recusado, D-PROD-670) volta a 20
    const sem = ok(await editar(x, meta, [linha(x, x.sal, '100', '20', { desconto: null })], { observacao: 'nota conferida' }));
    assert.equal(sem.eventos.at(-1).modo, 'SUBSTITUICAO');
    assert.deepEqual(await custos(sem), [['20.00000000', '2000.0000']]);
    await provarReplay(x, x.sal);
    await reconciliacaoLimpa(x);
    // com uma saída depois, a edição de custo segue a regra da substituição: recusada
    await sair(x, x.sal, '10');
    const r = await editar(x, sem, [linha(x, x.sal, '100', '20', { desconto: PCT('10') })], { observacao: 'nota conferida' });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'ENTRADA_ESTOQUE_DEPENDENCIAS_FISICAS', r.body);
    await provarReplay(x, x.sal);
    await reconciliacaoLimpa(x);
  });

  test('despesas que chegam depois numa entrada com desconto: o rateio por valor pesa o líquido', async () => {
    const x = await montar();
    // A: 100×20 com 10% → líquido 1.800; B: 100×20 → 2.000. Frete 380 por valor (1.800 : 2.000) → 180 e 200.
    const doc = await entrar(x, [linha(x, x.sal, '100', '20', { desconto: PCT('10') }), linha(x, x.ureia, '100', '20')]);
    await sair(x, x.sal, '50'); // saída pelo custo médio: o recálculo refaz o custo dela
    const r = ok(await despesasDepois(x, doc, [{ tipo: 'FRETE', valor: '380' }]));
    assert.deepEqual(r.itens.map((i) => [i.custo_despesas, i.custo_total, i.custo_kg]), [['180.0000', '1980.0000', '19.80000000'], ['200.0000', '2200.0000', '22.00000000']]);
    assert.deepEqual(await custos(r), [['19.80000000', '1980.0000'], ['22.00000000', '2200.0000']]);
    await provarReplay(x, x.sal);
    await provarReplay(x, x.ureia);
    await reconciliacaoLimpa(x);
    const sem = ok(await despesasDepois(x, r, []));
    assert.deepEqual(await custos(sem), [['18.00000000', '1800.0000'], ['20.00000000', '2000.0000']]);
    // (a exclusão com a saída depois é a regra de sempre: exclua primeiro a saída; aqui só o replay e a reconciliação)
    await provarReplay(x, x.sal);
    await provarReplay(x, x.ureia);
    await reconciliacaoLimpa(x);
  });
});
