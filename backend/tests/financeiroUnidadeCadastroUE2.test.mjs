/**
 * D-PROD-371 (UE-2) — o financeiro aceita produto com qualquer unidade de estoque do cadastro (SC, UN, LT...), como o
 * estoque já faz. Testes PUROS (sem banco): o plano e as referências.
 *
 *  F1. produto em SC: item SC (fator 1); item KG pela conversão "1 KG = 0,04 SC" (500 KG → 20 SC); custo por SC;
 *  F2. produto em UN: item UN; item CX pela conversão ×12; mercadoria em UN não é mais recusada no formato;
 *  F3. produto em LT: item LT; item L só com a conversão L; KG e L sem conversão → `unidade_nao_cadastrada`;
 *  F4. uso da direção: conversão sem uso em venda → `unidade_sem_uso` só na venda; desativada → `unidade_inativa`;
 *  F5. mensagens na sigla do estoque (nada de "kg"): resíduo e quantidade zero;
 *  F6. referências: produto do cadastro não recebe a recusa antiga de unidade (o plano confere);
 *  F7. produto sem unidade de estoque (vazio) continua recusado (`unidade_produto_invalida`); KG/SACO/L como antes.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { estoqueNoCadastro, normalizarDocumento, planejarOperacao } from '../src/modules/financeiro/operacaoFinanceiraPlano.js';
import { problemasDeReferencia } from '../src/modules/financeiro/operacaoFinanceiraService.js';

const conv = (sigla, operacao, fator, extra = {}) => ({ id: `C-${sigla}`, sigla, operacao, fator, uso_compra: true, uso_venda: true, ativa: true, ordem: 1, ...extra });

const produto = (unidade, conversoes = [], extra = {}) => ({
  id: 'P1', empresa_id: 'E', nome_produto: 'PRODUTO', ativo: true, unidade_principal_estoque: unidade, peso_por_saco_kg: null, estoque_atual: '0',
  unidadesConversao: conversoes, ...extra,
});

const corpo = (unidade, quantidade, valorUnitario, { direcao = 'PAGAR', desconto = null, parcela = '1' } = {}) => ({
  empresa_id: 'E', direcao, conteudo: 'COM_PRODUTOS', condicao: 'PRAZO', parceiro_id: 'F', data_emissao: '2027-06-10', data_operacional: '2027-06-10',
  efeito_fisico_confirmado: true, valor_desconto: desconto, rateio_modo: 'PERCENTUAL', rateios: [{ natureza_id: 'N', percentual: '100' }],
  parcelas: [{ vencimento: '2027-07-10', valor: parcela }],
  itens: [{ tipo_item: 'MERCADORIA', produto_id: 'P1', local_estoque_id: 'L1', unidade, quantidade, valor_unitario: valorUnitario }],
});

/** Plano (com a parcela acertada) ou `[code, field, reason]` da recusa. */
const plano = (p, unidade, quantidade, valorUnitario, opcoes = {}) => {
  const refs = { casas: 2, moeda: 'BRL', produtos: new Map([['P1', p]]) };
  const tentar = (parcela) => planejarOperacao(normalizarDocumento(corpo(unidade, quantidade, valorUnitario, { ...opcoes, parcela }), 2), refs);
  try {
    return tentar('1');
  } catch (e) {
    const z = /** @type {any} */ (e);
    if (z?.details?.reason === 'soma_diferente') return tentar(z.details.esperado);
    return [z?.code, z?.details?.field ?? null, z?.details?.reason ?? null, z?.message];
  }
};
const recusa = (r) => (Array.isArray(r) ? r.slice(0, 3) : 'ok');
const item = (r) => {
  assert.ok(!Array.isArray(r), `esperava plano, veio ${JSON.stringify(r)}`);
  const i = r.itens[0];
  return { fator: i.fator_kg.toFixed(4), estoque: i.quantidade_estoque.toFixed(4), custo: i.custo_kg?.toFixed(4) ?? null };
};

describe('F1 — produto em SC', () => {
  test('item SC tem fator 1; KG pela conversão "1 KG = 0,04 SC" dá 500 KG → 20 SC; custo por SC', () => {
    const sc = produto('SC', [conv('KG', 'MULTIPLICA', '0.04')]);
    assert.deepEqual(item(plano(sc, 'SC', '20', '50')), { fator: '1.0000', estoque: '20.0000', custo: '50.0000' });
    assert.deepEqual(item(plano(sc, 'KG', '500', '2')), { fator: '0.0400', estoque: '20.0000', custo: '50.0000' });
    const r = /** @type {any} */ (plano(sc, 'KG', '500', '2'));
    assert.deepEqual(r.efeitos_estoque.entradas.map((e) => [e.kg.toFixed(4), e.custo_kg.toFixed(4)]), [['20.0000', '50.0000']]);
  });
  test('sem a conversão KG, o item KG é recusado pelo motor (422, nada de fator 1 escondido)', () => {
    assert.deepEqual(recusa(plano(produto('SC'), 'KG', '10', '1')), ['OPERACAO_VALORES_INVALIDOS', 'unidade', 'unidade_nao_cadastrada']);
  });
});

describe('F2 — produto em UN', () => {
  test('item UN (fator 1) e CX pela conversão ×12; UN não é mais recusado no formato da mercadoria', () => {
    const un = produto('UN', [conv('CX', 'MULTIPLICA', '12')]);
    assert.deepEqual(item(plano(un, 'UN', '24', '3')), { fator: '1.0000', estoque: '24.0000', custo: '3.0000' });
    assert.deepEqual(item(plano(un, 'CX', '2', '36')), { fator: '12.0000', estoque: '24.0000', custo: '3.0000' });
    assert.equal(normalizarDocumento(corpo('UN', '1', '1'), 2).itens[0].unidade, 'UN');
  });
  test('UN numa conversão de produto em KG ("1 UN = 50 KG") também passa', () => {
    assert.deepEqual(item(plano(produto('KG', [conv('UN', 'MULTIPLICA', '50')]), 'UN', '2', '100')), { fator: '50.0000', estoque: '100.0000', custo: '2.0000' });
  });
});

describe('F3 — produto em LT', () => {
  test('item LT; L só com a conversão L; KG e L sem conversão → unidade_nao_cadastrada', () => {
    assert.deepEqual(item(plano(produto('LT'), 'LT', '100', '6')), { fator: '1.0000', estoque: '100.0000', custo: '6.0000' });
    assert.deepEqual(item(plano(produto('LT', [conv('L', 'MULTIPLICA', '1')]), 'L', '100', '6')), { fator: '1.0000', estoque: '100.0000', custo: '6.0000' });
    for (const u of ['L', 'KG', 'SACO', 'XX']) {
      assert.deepEqual(recusa(plano(produto('LT'), u, '1', '1')), ['OPERACAO_VALORES_INVALIDOS', 'unidade', 'unidade_nao_cadastrada'], u);
    }
  });
  test('a conversão DIVIDE (1 ML = 0,001 LT) usa a conta exata', () => {
    assert.deepEqual(item(plano(produto('LT', [conv('ML', 'DIVIDE', '1000')]), 'ML', '2500', '0.01')), { fator: '0.0010', estoque: '2.5000', custo: '10.0000' });
  });
});

describe('F4 — uso da direção e conversão desativada', () => {
  test('sem uso em venda: compra passa e venda recusa; desativada recusa nas duas', () => {
    const sc = produto('SC', [conv('SACO', 'MULTIPLICA', '2', { uso_venda: false }), conv('FD', 'MULTIPLICA', '5', { ativa: false })]);
    assert.equal(recusa(plano(sc, 'SACO', '1', '10')), 'ok');
    assert.deepEqual(recusa(plano(sc, 'SACO', '1', '10', { direcao: 'RECEBER' })), ['OPERACAO_VALORES_INVALIDOS', 'unidade', 'unidade_sem_uso']);
    assert.deepEqual(recusa(plano(sc, 'FD', '1', '10')), ['OPERACAO_VALORES_INVALIDOS', 'unidade', 'unidade_inativa']);
    // O SACO de um produto em SC é conversão: nunca o SACO legado em kg.
    assert.deepEqual(item(plano(sc, 'SACO', '3', '10')), { fator: '2.0000', estoque: '6.0000', custo: '5.0000' });
  });
  test('a venda sai na unidade de estoque do produto', () => {
    const r = /** @type {any} */ (plano(produto('SC'), 'SC', '4', '70', { direcao: 'RECEBER' }));
    assert.deepEqual(r.efeitos_estoque.saidas.map((s) => s.kg.toFixed(4)), ['4.0000']);
  });
});

describe('F5 — mensagens na unidade do estoque', () => {
  test('resíduo e quantidade zero não falam em kg num produto em SC', () => {
    const r = /** @type {any} */ (plano(produto('SC'), 'SC', '7', '1', { desconto: '1.00' }));
    const aviso = r.avisos.find((a) => a.codigo === 'residuo_custo_estoque');
    assert.ok(aviso, JSON.stringify(r.avisos));
    assert.doesNotMatch(aviso.mensagem, /kg/);
    const zero = plano(produto('SC', [conv('G', 'DIVIDE', '10000')]), 'G', '0.0001', '100000');
    assert.deepEqual(recusa(zero), ['OPERACAO_VALORES_INVALIDOS', 'quantidade', 'quantidade_estoque_zero']);
    assert.match(/** @type {any[]} */ (zero)[3], /em SC/);
  });
});

describe('F6 — referências', () => {
  const refs = (p, direcao = 'PAGAR') => ({
    parceiro: { id: 'F', empresa_id: 'E', ativo: true, tipos: ['fornecedor', 'cliente'] },
    naturezas: new Map([['N', { id: 'N', nome: 'N', tipo: direcao === 'PAGAR' ? 'DESPESA' : 'RECEITA', ativo: true }]]),
    sinteticas: new Set(),
    centrosCusto: new Map(),
    centrosResultado: new Map(),
    produtos: new Map([['P1', p]]),
    locais: new Map([['L1', { id: 'L1', nome: 'L1', ativo: true }]]),
  });
  const problemas = (p, unidade) => problemasDeReferencia(normalizarDocumento(corpo(unidade, '1', '1'), 2), refs(p), { pais: 'BR', moeda: 'BRL' });
  test('produto do cadastro: nenhuma recusa de unidade nas referências (o plano confere pelo motor)', () => {
    for (const u of ['SC', 'KG', 'L', 'XX']) assert.deepEqual(problemas(produto('SC'), u), [], u);
    assert.deepEqual(problemas(produto('LT', [conv('L', 'MULTIPLICA', '1')]), 'L'), []);
  });
  test('produto em KG, SACO e L: as recusas de antes (L × KG, SACO sem peso)', () => {
    assert.deepEqual(problemas(produto('KG'), 'L').map((x) => x.reason), ['unidade_invalida']);
    assert.deepEqual(problemas(produto('L'), 'KG').map((x) => x.reason), ['unidade_invalida']);
    assert.deepEqual(problemas(produto('KG'), 'SACO').map((x) => x.reason), ['unidade_invalida']);
    assert.deepEqual(problemas(produto('KG'), 'KG'), []);
  });
});

describe('F7 — domínio do produto', () => {
  test('estoqueNoCadastro: só a sigla fora de KG, SACO e L; vazio não', () => {
    for (const u of ['SC', 'UN', 'LT', 'CX', 'kg', ' KG']) assert.equal(estoqueNoCadastro({ unidade_principal_estoque: u }), true, u);
    for (const u of ['KG', 'SACO', 'L', '', '  ', null, undefined]) assert.equal(estoqueNoCadastro({ unidade_principal_estoque: u }), false, String(u));
  });
  test('produto sem unidade de estoque continua recusado; KG/SACO/L passam como antes', () => {
    for (const vazio of [null, '', '  ']) {
      assert.deepEqual(recusa(plano(produto(vazio), 'KG', '1', '1')), ['OPERACAO_VALORES_INVALIDOS', 'unidade', 'unidade_produto_invalida'], String(vazio));
    }
    assert.deepEqual(item(plano(produto('KG'), 'KG', '10', '2')), { fator: '1.0000', estoque: '10.0000', custo: '2.0000' });
    assert.deepEqual(item(plano(produto('SACO', [], { peso_por_saco_kg: '30' }), 'SACO', '2', '90')), { fator: '30.0000', estoque: '60.0000', custo: '3.0000' });
    assert.deepEqual(item(plano(produto('L'), 'L', '100', '6')), { fator: '1.0000', estoque: '100.0000', custo: '6.0000' });
    assert.deepEqual(recusa(plano(produto('KG'), 'L', '1', '1')), ['OPERACAO_VALORES_INVALIDOS', 'unidade', 'unidade_incompativel']);
  });
});
