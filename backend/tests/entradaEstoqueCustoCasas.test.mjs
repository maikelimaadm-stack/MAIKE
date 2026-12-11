/**
 * D-PROD-552 — o custo unitário da entrada de estoque com 8 casas (DECIMAL(18,8)). Regras PURAS, sem banco:
 * o formato aceito, o arredondamento do custo e do custo por kg e o total da linha, que continua com 4 casas.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { PADRAO_CUSTO, PADRAO_DECIMAL, efeitoDoItem, normalizarCriacao } from '../src/modules/estoqueEntradas/entradaEstoqueRegras.js';
import { CASAS_CUSTO, CASAS_CUSTO_UNITARIO } from '../src/modules/financeiro/decimalFinanceiro.js';

const corpo = (item) => ({
  empresa_id: 'e1', operation_id: 'op-12345678', motivo_id: 'm1', data_entrada: '2026-12-11',
  itens: [{ produto_id: 'p1', local_estoque_id: 'l1', unidade: 'KG', quantidade: '3', custo_unitario: '333.33333333', ...item }],
});
const KG = { unidade_principal_estoque: 'KG', peso_por_saco_kg: null };

describe('D-PROD-552 — custo da entrada com 8 casas (regras puras)', () => {
  test('as escalas: custo unitário 8, total e custo médio 4', () => {
    assert.equal(CASAS_CUSTO_UNITARIO, 8);
    assert.equal(CASAS_CUSTO, 4);
  });

  test('o formato do custo aceita até 8 casas e 10 dígitos inteiros; a quantidade continua com até 4', () => {
    for (const ok of ['0', '1', '3.5', '333.33333333', '9999999999.99999999']) assert.ok(PADRAO_CUSTO.test(ok), ok);
    for (const nao of ['1.123456789', '12345678901', '-1', '1,5', '.5', '1.']) assert.ok(!PADRAO_CUSTO.test(nao), nao);
    assert.ok(PADRAO_DECIMAL.test('1.1234'));
    assert.ok(!PADRAO_DECIMAL.test('1.12345'));
  });

  test('a normalização guarda o custo com 8 casas e a quantidade com 4; 9 casas é recusado', () => {
    const n = normalizarCriacao(corpo({}));
    assert.equal(n.itens[0].custo_unitario, '333.33333333');
    assert.equal(n.itens[0].quantidade, '3.0000');
    assert.equal(normalizarCriacao(corpo({ custo_unitario: '3.5' })).itens[0].custo_unitario, '3.50000000');
    assert.throws(() => normalizarCriacao(corpo({ custo_unitario: '1.123456789' })), /custo_unitario tem formato inválido/);
    assert.throws(() => normalizarCriacao(corpo({ quantidade: '1.12345' })), /quantidade tem formato inválido/);
  });

  test('o total digitado volta exato: 3 × 333,33333333 = 1.000,0000; o custo por kg tem 8 casas', () => {
    const n = normalizarCriacao(corpo({}));
    const ef = efeitoDoItem(n.itens[0], KG);
    assert.equal(ef.custoKg.toFixed(8), '333.33333333');
    assert.equal(ef.valorTotal.toFixed(4), '1000.0000');
    assert.equal(ef.valorTotal.decimalPlaces() <= CASAS_CUSTO, true, 'o total da linha continua com 4 casas');
  });

  test('com 4 casas o mesmo total ficaria 999,9999: é o caso que a mudança resolve', () => {
    const ef = efeitoDoItem(normalizarCriacao(corpo({ custo_unitario: '333.3333' })).itens[0], KG);
    assert.equal(ef.valorTotal.toFixed(4), '999.9999');
  });

  test('SACO: o custo por kg é o custo do saco ÷ peso do saco, arredondado em 8 casas', () => {
    const n = normalizarCriacao(corpo({ unidade: 'SACO', custo_unitario: '33.33333333' }));
    const ef = efeitoDoItem(n.itens[0], { unidade_principal_estoque: 'KG', peso_por_saco_kg: '25' });
    assert.equal(ef.custoKg.toFixed(8), '1.33333333');
    assert.equal(ef.valorTotal.toFixed(4), '100.0000');
  });
});
