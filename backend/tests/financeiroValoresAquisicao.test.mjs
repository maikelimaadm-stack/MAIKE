/**
 * D-PROD-672 (Estoque × Financeiro, etapa 03) — valores da compra na Central de Lançamentos.
 * PostgreSQL real, HTTP autenticado, prova pelas linhas gravadas (documento, itens, despesas, lote, movimento, títulos).
 *
 *  V1. cenários do proprietário pela API: rascunho → prévia → confirmação → lote, movimento, títulos e resumo:
 *      (01) 100 × 20,00 → custo 20; (02) desconto 10% na linha → 18; (03) acréscimo 5% na linha → 21;
 *      (04) desconto geral 300 + frete 600 por valor no documento → A 11, B 22, títulos 3.300;
 *      (09) frete 1.500 fora do documento → títulos 10.000, custo 11.500;
 *  V2. geral em percentual só entre as mercadorias; geral em valor também (o serviço fica fora);
 *  V3. PUT substitui as despesas; despesa na venda ou sem mercadoria → 422; percentual e valor juntos → 400;
 *      percentual acima de 100 → 400; desconto da linha que zera → 422; rateio por quantidade entre unidades
 *      diferentes → 422; fornecedor da despesa de outra empresa → 422;
 *  V4. confirmação idempotente (mesmo operation_id: um efeito só); cancelamento estorna pelo custo e devolve o estoque;
 *  V5. retificação: trocar só a despesa de fora é mudança física (SUBSTITUIÇÃO); trocar a descrição é NO_LUGAR e
 *      mantém as despesas; o evento guarda as despesas no snapshot.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { acoes, codigo, docCom, foto, montarTenant, motivo, opId, prisma } from './gestaoP3Cenario.mjs';

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {ReturnType<typeof acoes>} */
let A;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
  A = acoes(app);
});
after(async () => {
  await app.close();
  await encerrar();
});

const D = (v) => new Prisma.Decimal(v);
const q4 = (v) => D(v).toFixed(4);
const q8 = (v) => D(v).toFixed(8);

let seq = 0;
/** Produto novo da empresa (estoque isolado por teste). */
const novoProduto = (s, e, unidade = 'KG') => {
  seq += 1;
  return prisma().produto.create({
    data: { cliente_id: s.c, empresa_id: e.id, numero_produto: `8${seq}`, nome_produto: `AQUISICAO ${seq}`, unidade_principal_estoque: unidade },
  });
};
const estoqueAtual = async (produto) => (await prisma().produto.findUnique({ where: { id: produto.id } })).estoque_atual.toFixed(4);
const item = (produto, quantidade, valor_unitario, extra = {}) => ({ produto, quantidade, valor_unitario, ...extra });
/** docCom com os ajustes da linha (o docCom do cenário não os repassa). */
const doc = (e, local, itens, extra = {}) => {
  const base = docCom(e, local, itens, extra);
  base.itens = base.itens.map((linha, k) => ({
    ...linha, ...(itens[k].desconto ? { desconto: itens[k].desconto } : {}), ...(itens[k].acrescimo ? { acrescimo: itens[k].acrescimo } : {}),
  }));
  return base;
};
/** Lote e movimento de entrada de cada mercadoria do documento confirmado. */
const efeitos = async (confirmado) => {
  const p = prisma();
  const out = [];
  for (const it of confirmado.itens.filter((i) => i.tipo_item === 'MERCADORIA')) {
    const lote = await p.estoqueLoteNota.findUnique({ where: { id: it.estoque_lote_nota_id } });
    const mov = await p.movimentacaoEstoque.findUnique({ where: { id: it.movimentacao_estoque_id } });
    out.push({ custo_lote: q8(lote.custo_unitario), mov_valor: q4(mov.valor_total), mov_unitario: q8(mov.valor_unitario), kg: q4(mov.quantidade) });
  }
  return out;
};

// ─────────────────────────────────────────────────────────────────────────────
describe('V1 — cenários do proprietário (rascunho → prévia → confirmação → lote, movimento, títulos)', () => {
  test('(01) 100 × 20,00: bruto 2.000,00, títulos 2.000,00, custo 20,00/kg', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const d = await A.criar(s.token, doc(e, s.local, [item(p1, '100', '20')]));
    const prev = await A.previa(s.token, d.id, e.id);
    assert.deepEqual(prev.bloqueios, []);
    assert.equal(prev.plano.resumo_valores.custo_total_aquisicao, '2000.00');
    const c = await A.confirmar(s.token, d, e.id);
    assert.deepEqual([c.valor_bruto, c.valor_total, c.titulos.map((t) => t.valor), c.itens[0].custo_kg, c.itens[0].custo_total], ['2000.00', '2000.00', ['2000.00'], '20.00000000', '2000.00']);
    assert.deepEqual(await efeitos(c), [{ custo_lote: '20.00000000', mov_valor: '2000.0000', mov_unitario: '20.00000000', kg: '100.0000' }]);
    // documento novo grava o geral explícito em VALOR (NULL só nos anteriores)
    const op = await prisma().operacaoFinanceira.findUnique({ where: { id: d.id } });
    assert.deepEqual([op.desconto_tipo, op.acrescimo_tipo, q4(op.valor_desconto_geral), q4(op.valor_despesas_documento)], ['VALOR', 'VALOR', '0.0000', '0.0000']);
  });

  test('D-PROD-828: o total digitado da linha vale ao centavo, na conta, nos títulos e no estoque; total que não vem do unitário é recusado', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const corpo = (valor_total) => {
      const d = doc(e, s.local, [item(p1, '100000', '0.777778')], { total: '77777.77' });
      d.itens[0].valor_total = valor_total;
      return d;
    };
    // 100.000 × 0,777778 = 77.777,80: sem o total, a nota de 77.777,77 não fecha.
    const d = await A.criar(s.token, corpo('77777.77'));
    assert.deepEqual([d.valor_total, d.itens[0].valor_total, d.itens[0].valor_unitario], ['77777.77', '77777.77', '0.777778']);
    const c = await A.confirmar(s.token, d, e.id);
    assert.deepEqual([c.valor_total, c.titulos.map((t) => t.valor), c.itens[0].valor_total], ['77777.77', ['77777.77'], '77777.77']);
    assert.equal((await efeitos(c))[0].mov_valor, '77777.7700');
    const errado = corpo('77000.00');
    errado.parcelas[0].valor = '77000.00';
    errado.rateios[0].valor = '77000.00';
    const r = await app.inject({ method: 'POST', url: '/operacoes-financeiras', headers: { authorization: `Bearer ${s.token}` }, payload: { ...errado, operation_id: opId() } });
    assert.deepEqual([r.statusCode, r.json().details?.reason ?? r.json().reason], [422, 'total_do_item_nao_confere'], r.body);
  });

  test('(02) desconto de 10% na linha: líquido 1.800,00, custo 18,00/kg; o informado volta no mesmo formato', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const d = await A.criar(s.token, doc(e, s.local, [item(p1, '100', '20', { desconto: { tipo: 'PERCENTUAL', percentual: '10' } })], { total: '1800.00' }));
    assert.deepEqual([d.itens[0].desconto, d.itens[0].valor_desconto_item, d.itens[0].valor_desconto_rateado, d.valor_desconto], [{ tipo: 'PERCENTUAL', percentual: '10.000000' }, '200.00', '200.00', '200.00']);
    const c = await A.confirmar(s.token, d, e.id);
    assert.deepEqual([c.valor_total, c.titulos.map((t) => t.valor), c.itens[0].custo_kg], ['1800.00', ['1800.00'], '18.00000000']);
    assert.deepEqual((await efeitos(c))[0], { custo_lote: '18.00000000', mov_valor: '1800.0000', mov_unitario: '18.00000000', kg: '100.0000' });
    assert.deepEqual([c.resumo_valores.descontos_itens, c.resumo_valores.desconto_geral, c.resumo_valores.subtotal], ['200.00', '0.00', '1800.00']);
  });

  test('(03) acréscimo de 5% na linha: líquido 2.100,00, custo 21,00/kg', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const c = await A.criarConfirmar(s.token, doc(e, s.local, [item(p1, '100', '20', { acrescimo: { tipo: 'PERCENTUAL', percentual: '5' } })], { total: '2100.00' }));
    assert.deepEqual([c.valor_total, c.valor_acrescimo, c.itens[0].valor_acrescimo_item, c.itens[0].custo_kg], ['2100.00', '100.00', '100.00', '21.00000000']);
    assert.equal((await efeitos(c))[0].mov_valor, '2100.0000');
  });

  test('(04) A 100 × 10 + B 100 × 20, desconto geral 300 e frete 600 por valor no documento: custo A 1.100 (11/kg), B 2.200 (22/kg), títulos 3.300', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const [pa, pb] = [await novoProduto(s, e), await novoProduto(s, e)];
    const corpo = doc(e, s.local, [item(pa, '100', '10'), item(pb, '100', '20')], {
      valor_desconto: '300.00', total: '3300.00', despesas: [{ tipo: 'FRETE', descricao: 'FRETE DA NOTA', valor: '600.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' }],
    });
    const d = await A.criar(s.token, corpo);
    assert.deepEqual([d.valor_bruto, d.valor_desconto, d.valor_acrescimo, d.valor_total], ['3000.00', '300.00', '600.00', '3300.00']);
    assert.deepEqual(d.despesas.map((x) => [x.ordem, x.tipo, x.valor, x.criterio, x.cobranca, x.descricao]), [[1, 'FRETE', '600.00', 'VALOR', 'NESTE_DOCUMENTO', 'FRETE DA NOTA']]);
    const prev = await A.previa(s.token, d.id, e.id);
    assert.deepEqual(prev.bloqueios, []);
    assert.deepEqual(prev.plano.despesas[0].partes, [{ item_ordem: 1, valor: '200.00' }, { item_ordem: 2, valor: '400.00' }]);
    assert.deepEqual(prev.plano.avisos.map((a) => a.codigo), ['desconto_acrescimo_rateados', 'despesas_no_custo']);
    assert.deepEqual(prev.plano.efeitos_estoque.entradas.map((x) => x.custo_kg), ['11.00000000', '22.00000000']);
    const c = await A.confirmar(s.token, d, e.id);
    assert.deepEqual(c.itens.map((i) => [i.valor_desconto_rateado, i.valor_acrescimo_rateado, i.valor_despesas_documento, i.valor_liquido, i.custo_total, i.custo_kg]), [
      ['100.00', '200.00', '200.00', '1100.00', '1100.00', '11.00000000'],
      ['200.00', '400.00', '400.00', '2200.00', '2200.00', '22.00000000'],
    ]);
    assert.deepEqual((await efeitos(c)).map((x) => [x.custo_lote, x.mov_valor]), [['11.00000000', '1100.0000'], ['22.00000000', '2200.0000']]);
    assert.deepEqual(c.titulos.map((t) => t.valor), ['3300.00']);
    assert.deepEqual(c.resumo_valores, {
      subtotal_bruto: '3000.00', descontos_itens: '0.00', acrescimos_itens: '0.00', subtotal: '3000.00', desconto_geral: '300.00', acrescimo_geral: '0.00',
      valor_liquido_produtos: '2700.00', despesas_documento: '600.00', despesas_externas: '0.00', custo_total_aquisicao: '3300.00', valor_titulos: '3300.00',
    });
    const gravadas = await prisma().operacaoFinanceiraDespesa.findMany({ where: { cliente_id: s.c, operacao_id: d.id } });
    assert.deepEqual(gravadas.map((x) => [x.empresa_id, x.ordem, q4(x.valor), x.cobranca]), [[e.id, 1, '600.0000', 'NESTE_DOCUMENTO']]);
  });

  test('(09) produtos 10.000 + frete 1.500 FORA do documento (transportadora): títulos 10.000, custo 11.500 (11,50/kg); o vínculo fica gravado', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const corpo = doc(e, s.local, [item(p1, '1000', '10')], {
      despesas: [{ tipo: 'FRETE', valor: '1500.00', criterio: 'VALOR', cobranca: 'FORA_DO_DOCUMENTO', fornecedor_id: e.prest.id, documento_numero: 'CTE-123' }],
    });
    const c = await A.criarConfirmar(s.token, corpo);
    assert.deepEqual([c.valor_total, c.titulos.map((t) => t.valor), c.valor_despesas_externas, c.valor_despesas_documento], ['10000.00', ['10000.00'], '1500.00', '0.00']);
    assert.deepEqual([c.itens[0].valor_liquido, c.itens[0].valor_despesas_externas, c.itens[0].custo_total, c.itens[0].custo_kg], ['10000.00', '1500.00', '11500.00', '11.50000000']);
    assert.deepEqual((await efeitos(c))[0], { custo_lote: '11.50000000', mov_valor: '11500.0000', mov_unitario: '11.50000000', kg: '1000.0000' });
    assert.deepEqual([c.despesas[0].fornecedor_id, c.despesas[0].fornecedor_nome, c.despesas[0].documento_numero], [e.prest.id, e.prest.nome, 'CTE-123']);
    assert.deepEqual([c.resumo_valores.custo_total_aquisicao, c.resumo_valores.valor_titulos, c.resumo_valores.despesas_externas], ['11500.00', '10000.00', '1500.00']);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('V2 — geral só entre as mercadorias', () => {
  const servico = (descricao, valor_unitario) => ({ tipo_item: 'SERVICO', unidade: 'UN', quantidade: '1', valor_unitario, descricao });

  test('desconto geral de 10%: base = só a mercadoria; o serviço fica intacto', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const corpo = doc(e, s.local, [item(p1, '10', '10')], { desconto_percentual: '10', total: '140.00' });
    corpo.itens.push(servico('MAO DE OBRA', '50'));
    const c = await A.criarConfirmar(s.token, corpo);
    assert.deepEqual([c.desconto_tipo, c.desconto_percentual, c.valor_desconto_geral, c.valor_desconto, c.valor_total], ['PERCENTUAL', '10.000000', '10.00', '10.00', '140.00']);
    assert.deepEqual(c.itens.map((i) => [i.valor_desconto_rateado, i.valor_liquido]), [['10.00', '90.00'], ['0.00', '50.00']]);
    assert.equal((await efeitos(c))[0].mov_valor, '90.0000');
  });

  test('desconto geral em valor também fica só nas mercadorias (D-PROD-672 muda o documento com serviço)', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const corpo = doc(e, s.local, [item(p1, '10', '10')], { valor_desconto: '20.00', total: '130.00' });
    corpo.itens.push(servico('FRETE', '50'));
    const d = await A.criar(s.token, corpo);
    assert.deepEqual(d.itens.map((i) => [i.valor_desconto_rateado, i.valor_liquido, i.custo_kg]), [['20.00', '80.00', '8.00000000'], ['0.00', '50.00', null]]);
  });

  test('sem mercadoria (só serviços) o geral vai entre todas as linhas, como antes', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const corpo = doc(e, s.local, [], { valor_desconto: '15.00', total: '135.00', data_operacional: undefined, efeito_fisico_confirmado: undefined });
    corpo.itens = [servico('FRETE', '100'), servico('MAO DE OBRA', '50')];
    const d = await A.criar(s.token, corpo);
    assert.deepEqual(d.itens.map((i) => [i.valor_desconto_rateado, i.valor_liquido]), [['10.00', '90.00'], ['5.00', '45.00']]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('V3 — validações e PUT', () => {
  test('PUT substitui as despesas (troca, remove) e regrava os valores', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const p = prisma();
    const base = (despesas, total) => doc(e, s.local, [item(p1, '100', '10')], { despesas, total });
    const d = await A.criar(s.token, base([
      { tipo: 'FRETE', valor: '100.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' },
      { tipo: 'SEGURO', valor: '50.00', criterio: 'VALOR', cobranca: 'FORA_DO_DOCUMENTO' },
    ], '1100.00'));
    assert.deepEqual([d.valor_total, d.itens[0].custo_total], ['1100.00', '1150.00']);
    const put = await A.ok(A.req('PUT', `/operacoes-financeiras/${d.id}`, s.token, {
      ...base([{ tipo: 'DESCARGA', valor: '30.00', criterio: 'QUANTIDADE', cobranca: 'FORA_DO_DOCUMENTO' }], '1000.00'), versao: d.versao,
    }));
    assert.deepEqual([put.valor_total, put.valor_acrescimo, put.itens[0].valor_despesas_externas, put.itens[0].custo_total, put.despesas.map((x) => x.tipo)], ['1000.00', '0.00', '30.00', '1030.00', ['DESCARGA']]);
    assert.equal(await p.operacaoFinanceiraDespesa.count({ where: { cliente_id: s.c, operacao_id: d.id } }), 1);
    // D-PROD-670: tirar as despesas é mandar [] (sem a chave o PUT é recusado; ver travaAjustesEdicao.test.mjs)
    const sem = await A.ok(A.req('PUT', `/operacoes-financeiras/${d.id}`, s.token, { ...base([], '1000.00'), versao: put.versao }));
    assert.deepEqual([sem.despesas, sem.itens[0].custo_total, sem.valor_despesas_externas], [[], '1000.00', '0.00']);
    assert.equal(await p.operacaoFinanceiraDespesa.count({ where: { cliente_id: s.c, operacao_id: d.id } }), 0);
    // descartar apaga as despesas junto
    const d2 = await A.criar(s.token, base([{ tipo: 'FRETE', valor: '1.00', criterio: 'VALOR', cobranca: 'FORA_DO_DOCUMENTO' }], '1000.00'));
    const r = await A.req('DELETE', `/operacoes-financeiras/${d2.id}?empresa_id=${e.id}&versao=${d2.versao}`, s.token);
    assert.equal(r.statusCode, 204, r.body);
  });

  test('recusas: despesa na venda ou sem mercadoria (422); valor e percentual juntos (400); percentual acima de 100 (400); desconto da linha que zera (422); quantidade entre unidades diferentes (422); fornecedor de outra empresa (422); número em vez de texto (400) — nada gravado', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const litro = await novoProduto(s, e, 'L');
    const frete = { tipo: 'FRETE', valor: '10.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' };
    const antes = await foto(s.c);
    const casos = [
      [doc(e, s.local, [item(p1, '10', '10')], { direcao: 'RECEBER', despesas: [frete] }), 422, 'OPERACAO_VALORES_INVALIDOS', 'despesas_so_compra_com_mercadoria'],
      [{ ...doc(e, s.local, [], { despesas: [frete], data_operacional: undefined, efeito_fisico_confirmado: undefined }), itens: [{ tipo_item: 'SERVICO', unidade: 'UN', quantidade: '1', valor_unitario: '100', descricao: 'X' }] },
        422, 'OPERACAO_VALORES_INVALIDOS', 'despesas_so_compra_com_mercadoria'],
      [doc(e, s.local, [item(p1, '10', '10')], { valor_desconto: '5.00', desconto_percentual: '10' }), 400, 'REQUEST_VALIDATION_FAILED', 'valor_e_percentual'],
      [doc(e, s.local, [item(p1, '10', '10')], { acrescimo_percentual: '100.5' }), 400, 'REQUEST_VALIDATION_FAILED', 'percentual_acima_de_100'],
      [doc(e, s.local, [item(p1, '10', '10', { desconto: { tipo: 'PERCENTUAL', percentual: '100.000001' } })]), 400, 'REQUEST_VALIDATION_FAILED', 'percentual_acima_de_100'],
      [doc(e, s.local, [item(p1, '10', '10', { desconto: { tipo: 'VALOR', valor: '100.00' } })]), 422, 'OPERACAO_VALORES_INVALIDOS', 'item_liquido_nao_positivo'],
      [doc(e, s.local, [item(p1, '10', '10', { desconto: { tipo: 'VALOR', valor: '1.001' } })]), 400, 'REQUEST_VALIDATION_FAILED', 'casas_decimais_excedidas'],
      [doc(e, s.local, [item(p1, '10', '10'), item(litro, '10', '5', { unidade: 'L' })], { despesas: [{ ...frete, criterio: 'QUANTIDADE' }] }),
        422, 'OPERACAO_VALORES_INVALIDOS', 'criterio_quantidade_unidades_diferentes'],
      [doc(e, s.local, [item(p1, '10', '10')], { despesas: [{ ...frete, cobranca: 'FORA_DO_DOCUMENTO', fornecedor_id: s.e2.forn.id }] }),
        422, 'OPERACAO_REFERENCIA_INVALIDA', 'fornecedor_despesa_nao_encontrado'],
      [doc(e, s.local, [item(p1, '10', '10')], { despesas: [{ ...frete, valor: 10 }] }), 400, 'REQUEST_VALIDATION_FAILED', 'valor_deve_ser_texto'],
      [doc(e, s.local, [item(p1, '10', '10', { desconto: { tipo: 'PERCENTUAL', percentual: 10 } })]), 400, 'REQUEST_VALIDATION_FAILED', 'valor_deve_ser_texto'],
      // D-PROD-672: ajuste informado com mais de 12 dígitos inteiros não cabe na coluna (DECIMAL(18,6)).
      [doc(e, s.local, [item(p1, '10', '10', { desconto: { tipo: 'VALOR', valor: '1000000000000' } })]), 400, 'REQUEST_VALIDATION_FAILED', 'numero_invalido'],
    ];
    for (const [corpo, status, code, reason] of casos) {
      const r = await A.req('POST', '/operacoes-financeiras', s.token, { ...corpo, operation_id: opId() });
      assert.deepEqual([r.statusCode, codigo(r), motivo(r)], [status, code, reason], r.body);
    }
    const r = await A.req('POST', '/operacoes-financeiras', s.token, { ...doc(e, s.local, [item(p1, '10', '10', { desconto: { tipo: 'PERCENTUAL', percentual: '100' } })]), operation_id: opId() });
    assert.deepEqual([r.statusCode, motivo(r), r.json().field, r.json().details.indice], [422, 'item_liquido_nao_positivo', 'desconto', 0], r.body);
    // 21 despesas: o schema fecha em 20
    const muitas = Array.from({ length: 21 }, () => frete);
    const r21 = await A.req('POST', '/operacoes-financeiras', s.token, { ...doc(e, s.local, [item(p1, '10', '10')], { despesas: muitas }), operation_id: opId() });
    assert.equal(r21.statusCode, 400, r21.body);
    assert.equal(await foto(s.c), antes, 'nada gravado');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('V3b — total conferido depois de todos os ajustes (D-PROD-672)', () => {
  test('bruto 100, acréscimo de 100% na linha e desconto geral 150: total 50, aceito como na prévia da tela', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const d = await A.criar(s.token, doc(e, s.local, [item(p1, '100', '1', { acrescimo: { tipo: 'PERCENTUAL', percentual: '100' } })], { valor_desconto: '150.00', total: '50.00' }));
    assert.deepEqual([d.valor_total, d.itens[0].valor_liquido], ['50.00', '50.00']);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('V4 — idempotência e cancelamento', () => {
  test('confirmação repetida (mesmo operation_id) devolve o mesmo resultado sem segundo efeito; o cancelamento estorna pelo custo (com a despesa de fora) e devolve o estoque', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p = prisma();
    const p1 = await novoProduto(s, e);
    const d = await A.criar(s.token, doc(e, s.local, [item(p1, '100', '10', { desconto: { tipo: 'VALOR', valor: '100.00' } })], {
      total: '900.00', despesas: [{ tipo: 'FRETE', valor: '90.00', criterio: 'VALOR', cobranca: 'FORA_DO_DOCUMENTO' }],
    }));
    const corpo = { empresa_id: e.id, operation_id: opId(), versao: d.versao };
    const r1 = await A.ok(A.req('POST', `/operacoes-financeiras/${d.id}/confirmar`, s.token, corpo));
    const r2 = await A.ok(A.req('POST', `/operacoes-financeiras/${d.id}/confirmar`, s.token, corpo));
    assert.deepEqual([r1.replay, r2.replay], [false, true]);
    assert.deepEqual([r2.itens[0].custo_total, r2.itens[0].custo_kg, r2.resumo_valores], [r1.itens[0].custo_total, r1.itens[0].custo_kg, r1.resumo_valores]);
    assert.deepEqual([r1.itens[0].custo_total, r1.itens[0].custo_kg], ['990.00', '9.90000000']);
    assert.deepEqual([await p.movimentacaoEstoque.count({ where: { cliente_id: s.c } }), await estoqueAtual(p1)], [1, '100.0000']);
    const canc = await A.ok(A.cancelarReq(s.token, d.id, e.id));
    const estorno = await p.movimentacaoEstoque.findUnique({ where: { id: canc.itens[0].movimentacao_estorno_id } });
    assert.deepEqual([estorno.tipo_detalhado, q4(estorno.quantidade), q4(estorno.valor_total)], ['estorno_compra', '100.0000', '990.0000']);
    assert.equal(await estoqueAtual(p1), '0.0000');
    assert.deepEqual([canc.status, canc.despesas.length, canc.titulos.map((t) => t.status)], ['CANCELADO', 1, ['CANCELADO']]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('V5 — retificação', () => {
  test('trocar só a despesa de fora muda o custo do lote: SUBSTITUIÇÃO (estorno + documento novo); trocar a descrição: NO_LUGAR, despesas mantidas; o snapshot guarda as despesas', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p = prisma();
    const p1 = await novoProduto(s, e);
    const base = (valorFrete, extra = {}) => doc(e, s.local, [item(p1, '100', '10')], {
      despesas: [{ tipo: 'FRETE', valor: valorFrete, criterio: 'VALOR', cobranca: 'FORA_DO_DOCUMENTO' }], ...extra,
    });
    const c = await A.criarConfirmar(s.token, base('100.00'));
    assert.equal(c.itens[0].custo_kg, '11.00000000');
    // NO_LUGAR: só a descrição muda
    const r1 = await A.ok(A.req('POST', `/operacoes-financeiras/${c.id}/retificar`, s.token, {
      ...base('100.00', { descricao: 'NOTA CORRIGIDA' }), versao: c.versao, operation_id: opId(), motivo: 'descrição',
    }));
    assert.deepEqual([r1.retificacao.modo, r1.id, r1.despesas.map((x) => x.valor), r1.itens[0].custo_kg, r1.itens[0].movimentacao_estoque_id], ['NO_LUGAR', c.id, ['100.00'], '11.00000000', c.itens[0].movimentacao_estoque_id]);
    const ev1 = await p.operacaoFinanceiraEvento.findFirst({ where: { cliente_id: s.c, operacao_id: c.id }, orderBy: { createdAt: 'desc' } });
    assert.deepEqual(/** @type {any} */ (ev1.snapshot_anterior).despesas.map((x) => [x.tipo, x.valor, x.cobranca]), [['FRETE', '100.0000', 'FORA_DO_DOCUMENTO']]);
    // SUBSTITUIÇÃO: o frete de fora passa a 200 → custo 12/kg
    const r2 = await A.ok(A.req('POST', `/operacoes-financeiras/${c.id}/retificar`, s.token, {
      ...base('200.00', { descricao: 'NOTA CORRIGIDA' }), versao: r1.versao, operation_id: opId(), motivo: 'frete',
    }));
    assert.equal(r2.retificacao.modo, 'SUBSTITUICAO');
    assert.notEqual(r2.id, c.id);
    assert.deepEqual([r2.valor_total, r2.itens[0].custo_total, r2.itens[0].custo_kg], ['1000.00', '1200.00', '12.00000000']);
    assert.deepEqual((await efeitos(r2))[0], { custo_lote: '12.00000000', mov_valor: '1200.0000', mov_unitario: '12.00000000', kg: '100.0000' });
    assert.equal(await estoqueAtual(p1), '100.0000');
    assert.equal(await p.operacaoFinanceiraDespesa.count({ where: { cliente_id: s.c, operacao_id: r2.id } }), 1);
  });
});
