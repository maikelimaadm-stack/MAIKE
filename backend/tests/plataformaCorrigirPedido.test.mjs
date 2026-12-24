/** D-PROD-844 — o que se corrige num lançamento pronto, e o que não se corrige por precisar fechar com outro valor. Puro. */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { corrigirPedido, oQueSeCorrige, semOsCorrigidos } from '../src/plataforma/porta/corrigirPedido.js';

const NUMERO = (casas) => ({ type: 'string', pattern: `^\\d{1,10}(\\.\\d{1,${casas}})?$` });
const DATA = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const item = { properties: { produto_id: {}, unidade: {}, quantidade: NUMERO(4), custo_unitario: { anyOf: [NUMERO(8), { type: 'null' }] }, lotes: {} }, required: ['quantidade'] };
const FORMATO = { required: ['data', 'data_emissao'], properties: {
  data: DATA, data_emissao: DATA, observacao: { type: ['string', 'null'], maxLength: 500 }, documento_numero: { type: ['string', 'null'], maxLength: 64 }, custo_total: { type: ['string', 'null'], pattern: NUMERO(2).pattern }, valor_bruto: NUMERO(4),
  itens: { type: 'array', items: item }, linhas: { type: 'array', items: { properties: { cabecas: { type: 'integer' }, peso_medio_kg: { type: ['number', 'null'] } }, required: ['cabecas'] } }, parcelas: { type: 'array', items: { properties: { vencimento: DATA, valor: NUMERO(4) }, required: ['vencimento', 'valor'] } },
} };
const pedido = (corpo) => ({ operacao: 'x', automacao_id: 'a', corpo: { empresa_id: 'e', operation_id: 'r', ...corpo } });
const ids = (corpo) => oQueSeCorrige(pedido(corpo), { formato: FORMATO }).map((c) => c.id);
const corrigir = (corpo, ...c) => corrigirPedido(pedido(corpo), c.map(([id, valor]) => ({ id, valor })), { formato: FORMATO });

test('obrigatório, casas e tamanho são os da rota; o tipo do valor não muda', () => {
  const corpo = { data: '2026-01-02', documento_numero: 'NF 1', custo_total: '10', itens: [{ produto_id: 'p', unidade: 'L', quantidade: '5', custo_unitario: '1.25' }, { produto_id: 'q', unidade: 'KG', quantidade: '7' }], linhas: [{ cabecas: 10, peso_medio_kg: 300.5 }] };
  assert.deepEqual(oQueSeCorrige(pedido(corpo), { formato: FORMATO }).map((c) => [c.id, c.nome, c.obrigatorio, c.casas ?? c.maximo ?? null]), [
    ['data', 'Data', true, null], ['documento_numero', 'Documento', false, 64], ['custo_total', 'Custo total', false, 2], ['itens.0.quantidade', 'Quantidade em L (item 1)', true, 4], ['itens.0.custo_unitario', 'Custo unitário (item 1)', false, 8],
    ['itens.1.quantidade', 'Quantidade em KG (item 2)', true, 4], ['linhas.0.cabecas', 'Cabeças', true, 0], ['linhas.0.peso_medio_kg', 'Peso médio (kg)', false, 4],
  ]);
  for (const [id, valor, motivo] of [['custo_total', '1.234', /até 2 casas/], ['linhas.0.cabecas', '10.5', /só número inteiro/], ['custo_total', '-3', /negativo/], ['custo_total', '7,45678', /escreva um número com até 2 casas/], ['documento_numero', 'x'.repeat(65), /até 64 letras/], ['itens.0.quantidade', '', /preencha/], ['empresa_id', 'z', /não pode ser corrigido/], ['itens.0.produto_id', 'z', /não pode ser corrigido/]]) assert.match(corrigir(corpo, [id, valor]).motivo, motivo, id);
  const r = corrigir(corpo, ['linhas.0.cabecas', '12'], ['itens.1.quantidade', '8.5'], ['documento_numero', ''], ['custo_total', '10.00']);
  assert.deepEqual([r.corpo.linhas[0].cabecas, r.corpo.itens[1].quantidade, 'documento_numero' in r.corpo, r.mudou.map((m) => m.campo)], [12, '8.5', false, ['linhas.0.cabecas', 'itens.1.quantidade', 'documento_numero']]);
  assert.equal(corpo.linhas[0].cabecas, 10, 'o de antes fica como estava');
  assert.deepEqual(semOsCorrigidos(corpo, oQueSeCorrige(pedido(corpo), { formato: FORMATO })).itens, [{ produto_id: 'p' }, { produto_id: 'q' }]);
});
test('o valor da nota só quando há uma parcela, e a parcela acompanha', () => {
  const nota = { data_emissao: '2026-01-02', valor_bruto: '100', rateio_modo: 'PERCENTUAL', parcelas: [{ vencimento: '2026-02-02', valor: '100' }] };
  assert.deepEqual(ids(nota), ['data_emissao', 'valor_bruto', 'parcelas.0.vencimento']);
  const r = corrigir(nota, ['valor_bruto', '120'], ['parcelas.0.vencimento', '2026-03-01']);
  assert.deepEqual([r.corpo.valor_bruto, r.corpo.parcelas], ['120', [{ vencimento: '2026-03-01', valor: '120' }]]);
  for (const outra of [{ parcelas: [{ vencimento: '2026-02-02', valor: '50' }, { vencimento: '2026-03-02', valor: '50' }] }, { rateio_modo: 'VALOR' }, { valor_desconto: '5' }, { despesas: [{ valor: '3' }] }]) assert.ok(!ids({ ...nota, ...outra }).includes('valor_bruto'), JSON.stringify(outra));
});
test('número que tem de concordar com outro não se corrige aqui', () => {
  const itens = [{ quantidade: '5', custo_unitario: '2' }];
  assert.deepEqual([ids({ itens }), ids({ itens, financeiro: { documento: {} } }), ids({ itens: [{ ...itens[0], lotes: [{ id: 'l' }] }] })], [['itens.0.quantidade', 'itens.0.custo_unitario'], [], []]);
  assert.deepEqual([ids({ linhas: [{ cabecas: 3 }] }), ids({ linhas: [{ cabecas: 3 }], valor_total_compra: 900 })], [['linhas.0.cabecas'], []]);
  assert.deepEqual(oQueSeCorrige({ ...pedido({ itens }), automacao_id: null }, { formato: FORMATO }), [], 'o que um registro deixou pronto se corrige no registro');
});
test('num módulo: o campo que a condição esconde não se oferece, e corrigir para escondido é recusado', () => {
  const documento = { formato: 1, tipo: 'modulo', nome: 'E', campos: [{ id: 'c_tipo', tipo: 'texto_curto', rotulo: 'Tipo' }, { id: 'c_frete', tipo: 'decimal', casas: 2, rotulo: 'Frete', visivel_se: { campo: 'c_tipo', op: 'igual', valor: 'nosso' } }] };
  const modulo = { documento, versao: 2, campos: { c_tipo: { nome: 'Tipo', especie: 'texto', obrigatorio: false }, c_frete: { nome: 'Frete', especie: 'numero', obrigatorio: false, casas: 2 } } };
  const no = (valores, versao_definicao = 2) => ({ operacao: 'studio.registro.criar', automacao_id: 'a', corpo: { modulo_id: 'm', versao_definicao, valores } });
  const oferece = (p) => oQueSeCorrige(p, { modulo }).map((c) => c.id);
  assert.deepEqual([oferece(no({ c_tipo: 'deles' })), oferece(no({ c_tipo: 'nosso' }))], [['c_tipo'], ['c_tipo', 'c_frete']]);
  assert.match(corrigirPedido(no({ c_tipo: 'nosso' }), [{ id: 'c_tipo', valor: 'deles' }, { id: 'c_frete', valor: '50' }], { modulo }).motivo, /"Frete" não aparece/);
  assert.deepEqual(oferece(no({ c_tipo: 'nosso' }, 1)), ['c_tipo'], 'o módulo mudou depois: só o que já estava no pedido');
});
