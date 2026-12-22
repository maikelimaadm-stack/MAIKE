/**
 * D-PROD-730 — a lixeira dos lançamentos da Central (OperacaoFinanceira). PostgreSQL real, HTTP autenticado, prova pelas
 * linhas gravadas (todas as colunas, menos id, número, autoria e datas de gravação).
 *
 *  LF1. sem produtos, à vista e parcelado: excluir → lixeira; restaurar → documento igual, número novo, títulos em aberto;
 *  LF2. compra com despesas, descontos, serviço, rateio por item, lote e validade: volta igual, inclusive no estoque, e com
 *       o peso do saco do recebimento, mesmo que o cadastro tenha mudado;
 *  LF2b. lançamento antigo: o total volta igual e o desconto refeito entre as linhas é avisado;
 *  LF3. venda: baixa de novo; produto com lote sai dos mesmos lotes; custo refeito vira aviso;
 *  LF4. só financeiro e ligado ao Estoque; o vínculo que não serve mais vira aviso; a conta da compra de animais religa;
 *  LF5. a regra não deixa (saldo, documento repetido, parceiro inativo): erro do módulo, nada gravado, o item fica;
 *  LF6. repetir e restaurar ao mesmo tempo não duplica;
 *  LF7. rascunho descartado volta como rascunho;
 *  LF8. sem permissão, outra organização; cancelar e retificar não criam item.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { acoes, codigo, docAvista, docCom, docSem, foto, linhaTela, loteLegado, montarTenant, motivo, opId, prisma } from './gestaoP3Cenario.mjs';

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
  await limparBanco();
  await app.close();
  await encerrar();
});

// ─── apoio ──────────────────────────────────────────────────────────────────
const excluirReq = (token, d, empresaId, extra = {}) =>
  A.req('POST', `/operacoes-financeiras/${d.id}/excluir`, token, { empresa_id: empresaId, versao: d.versao, operation_id: opId(), motivo: 'lançado errado', ...extra });
const excluir = (s, d, e) => A.ok(excluirReq(s.token, d, e.id));
const descartar = (s, d, e, token = s.token) => A.ok(A.req('DELETE', `/operacoes-financeiras/${d.id}?empresa_id=${e.id}&versao=${d.versao}`, token), 204);
const lixeira = async (s, token = s.token) => (await A.ok(A.req('GET', '/lixeira', token))).itens.filter((i) => i.tipo.startsWith('OperacaoFinanceira'));
const itemDe = async (s, id) => {
  const itens = (await lixeira(s)).filter((i) => i.registro_id === id);
  assert.equal(itens.length, 1, 'um item só na lixeira');
  return itens[0];
};
const restaurarReq = (s, item, token = s.token) => A.req('POST', `/lixeira/${item.id}/restaurar`, token);
const restaurar = async (s, item) => {
  const r = await A.ok(restaurarReq(s, item));
  assert.equal(r.item.situacao, 'RESTAURADO');
  return r;
};
const itemNoBanco = (id) => prisma().itemLixeira.findUnique({ where: { id } });

const FORA = new Set([
  'id', 'numero', 'versao', 'operacao_id', 'item_id', 'createdAt', 'updatedAt', 'criado_por_usuario_id', 'confirmado_por_usuario_id', 'confirmado_em',
  'cancelado_por_usuario_id', 'cancelado_em', 'motivo_cancelamento', 'excluido_em', 'movimentacao_estoque_id', 'movimentacao_estorno_id', 'estoque_lote_nota_id',
]);
const limpa = (linha) => Object.fromEntries(Object.entries(linha).filter(([k]) => !FORA.has(k)).map(([k, v]) => [k, v && typeof v === 'object' && 'toFixed' in v ? v.toFixed() : v]));
/** O lançamento inteiro no banco, com TODAS as colunas que dizem o que ele é (coluna nova entra sozinha na comparação). */
const retrato = async (id) => {
  const p = prisma();
  const w = { where: { operacao_id: id } };
  const itens = await p.operacaoFinanceiraItem.findMany({ ...w, orderBy: { ordem: 'asc' } });
  const doItem = await p.operacaoFinanceiraItemRateio.findMany({ ...w, orderBy: { ordem: 'asc' } });
  return {
    cabecalho: limpa(await p.operacaoFinanceira.findFirst({ where: { id } })),
    itens: itens.map((i) => ({ ...limpa(i), rateios: doItem.filter((r) => r.item_id === i.id).map(limpa) })),
    rateios: (await p.operacaoFinanceiraRateio.findMany({ ...w, orderBy: { ordem: 'asc' } })).map(limpa),
    despesas: (await p.operacaoFinanceiraDespesa.findMany({ ...w, orderBy: { ordem: 'asc' } })).map(limpa),
    titulos: (await p.tituloFinanceiro.findMany({ ...w, orderBy: { numero_parcela: 'asc' } })).map(limpa),
  };
};
const estoque = async (produto) => (await prisma().produto.findUnique({ where: { id: produto.id } })).estoque_atual.toFixed(4);
/** Camadas com saldo do produto: quantidade, custo, lote e validade. */
const camadas = async (produto) =>
  (await prisma().estoqueLoteNota.findMany({ where: { produto_id: produto.id, quantidade_disponivel: { gt: 0 } } }))
    .map((c) => [c.quantidade_disponivel.toFixed(4), c.custo_unitario.toFixed(8), c.lote_fabricante, c.data_validade?.toISOString().slice(0, 10) ?? null]).sort();
const emAberto = (s) => prisma().tituloFinanceiro.count({ where: { cliente_id: s.c, status: 'ABERTO' } });

/** Compra com tudo o que o documento aceita: 10 sacos + 50 kg com lote + serviço, descontos, despesas e rateio por item. */
const compraCheia = (e, local, extra = {}) => ({
  empresa_id: e.id, direcao: 'PAGAR', conteudo: 'COM_PRODUTOS', condicao: 'PARCELADO', parceiro_id: e.forn.id, data_emissao: '2027-06-08', data_operacional: '2027-06-09',
  efeito_fisico_confirmado: true, descricao: 'Compra da seca', documento_referencia: 'NF-900', metodo_preferido: 'PIX', desconto_percentual: '3.333333', valor_acrescimo: '7.01',
  itens: [
    { tipo_item: 'MERCADORIA', produto_id: e.racao.id, local_estoque_id: local.id, unidade: 'SACO', quantidade: '10.5', valor_unitario: '91.123456', descricao: 'Ração 1', desconto: { tipo: 'PERCENTUAL', percentual: '1.5' },
      rateios: [{ natureza_id: e.desp.id, centro_custo_id: e.cc.id, centro_resultado_id: e.cr.id, percentual: '33.333333' }, { natureza_id: e.desp2.id, percentual: '66.666667' }] },
    { tipo_item: 'MERCADORIA', produto_id: e.milho.id, local_estoque_id: local.id, unidade: 'KG', quantidade: '50', valor_unitario: '2.00', lote_fabricante: 'L-77', data_validade: '2028-01-31', acrescimo: { tipo: 'VALOR', valor: '1.99' },
      rateios: [{ natureza_id: e.desp.id, centro_custo_id: e.cc2.id, percentual: '100' }] },
    { tipo_item: 'SERVICO', unidade: 'UN', quantidade: '2', valor_unitario: '40.00', descricao: 'Descarga', rateios: [{ natureza_id: e.desp3.id, percentual: '100' }] },
  ],
  despesas: [
    { tipo: 'FRETE', descricao: 'Frete da nota', valor: '30.05', criterio: 'QUANTIDADE', cobranca: 'NESTE_DOCUMENTO' },
    { tipo: 'SEGURO', valor: '12.34', criterio: 'VALOR', cobranca: 'FORA_DO_DOCUMENTO', fornecedor_id: e.prest.id, documento_numero: 'SEG-1' },
  ],
  rateio_modo: 'PERCENTUAL', rateio_escopo: 'POR_ITEM', rateios: [],
  ...extra,
});
/** Manda o documento com uma parcela errada, lê o total certo no erro e devolve o documento em 2 parcelas. */
const emDuasParcelas = async (s, doc) => {
  const tentativa = await A.req('POST', '/operacoes-financeiras', s.token, { ...doc, operation_id: opId(), parcelas: [{ vencimento: '2027-07-10', valor: '1.00' }, { vencimento: '2027-08-10', valor: '1.00' }] });
  assert.equal(codigo(tentativa), 'OPERACAO_PARCELAS_INVALIDAS', tentativa.body);
  const total = Math.round(Number(tentativa.json().details.total ?? tentativa.json().details.valor_total ?? tentativa.json().details.esperado) * 100);
  const texto = (n) => `${Math.trunc(n / 100)}.${String(n % 100).padStart(2, '0')}`;
  return { ...doc, parcelas: [{ vencimento: '2027-07-10', valor: '100.01' }, { vencimento: '2027-08-10', valor: texto(total - 10001) }] };
};
const comLote = (s, produto) => A.ok(A.req('PATCH', `/produtos/${produto.id}`, s.token, { controla_lote: true, controla_validade: true }));

// ─────────────────────────────────────────────────────────────────────────────
describe('LF1 — sem produtos', () => {
  test('parcelado com desconto, acréscimo, rateio em valor e centros: sai dos títulos, volta igual com número novo', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const d = await A.criarConfirmar(s.token, docSem(e, {
      condicao: 'PARCELADO', valor_bruto: '1000.00', valor_desconto: '50.55', valor_acrescimo: '10.10', descricao: 'Energia do poço', documento_referencia: 'FAT-1', metodo_preferido: 'DINHEIRO',
      rateios: [{ natureza_id: e.desp3.id, centro_custo_id: e.cc.id, valor: '900.00' }, { natureza_id: e.desp2.id, centro_resultado_id: e.cr.id, valor: '59.55' }],
      parcelas: [{ vencimento: '2027-07-10', valor: '300.00' }, { vencimento: '2027-08-15', valor: '300.00' }, { vencimento: '2027-09-20', valor: '359.55' }],
    }));
    const antes = await retrato(d.id);
    assert.equal(await emAberto(s), 3);

    await excluir(s, d, e);
    assert.equal(await emAberto(s), 0);
    const item = await itemDe(s, d.id);
    assert.equal(item.nome, `A pagar nº ${d.numero}: ${e.forn.nome}`);
    assert.equal(item.empresa_id, e.id);
    assert.equal(item.como_volta, 'lancado_de_novo');
    assert.equal(item.pode_restaurar, true);

    const r = await restaurar(s, item);
    assert.deepEqual(r.avisos, []);
    const novoId = r.item.restaurado_como_id;
    assert.notEqual(novoId, d.id);
    assert.deepEqual(await retrato(novoId), antes);
    const novo = await A.detalhe(s.token, novoId, e.id);
    assert.notEqual(novo.numero, d.numero);
    assert.equal(novo.status, 'CONFIRMADO');
    assert.equal(await emAberto(s), 3);
    // O excluído continua como histórico e a lixeira fica vazia.
    assert.ok((await prisma().operacaoFinanceira.findFirst({ where: { id: d.id } })).excluido_em);
    assert.deepEqual(await lixeira(s), []);
    // O que voltou é um lançamento como outro: sai e volta de novo.
    await excluir(s, novo, e);
    assert.deepEqual(await retrato((await restaurar(s, await itemDe(s, novoId))).item.restaurado_como_id), antes);
  });

  test('à vista, a receber', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const d = await A.criarConfirmar(s.token, docAvista(e, '80.00', { direcao: 'RECEBER', parceiro_id: e.cli.id, rateios: [{ natureza_id: e.rec.id, valor: '80.00' }] }));
    const antes = await retrato(d.id);
    await excluir(s, d, e);
    const item = await itemDe(s, d.id);
    assert.equal(item.nome, `A receber nº ${d.numero}: ${e.cli.nome}`);
    assert.deepEqual(await retrato((await restaurar(s, item)).item.restaurado_como_id), antes);
  });
});

describe('LF2 — compra com tudo', () => {
  test('volta igual coluna a coluna, com o mesmo estoque, lote, custo e o peso do saco do recebimento', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    await comLote(s, e.milho);
    const d = await A.criarConfirmar(s.token, await emDuasParcelas(s, compraCheia(e, s.local)));
    const antes = await retrato(d.id);
    assert.equal(antes.itens[0].quantidade_estoque, '315');
    const fisico = [await estoque(e.racao), await estoque(e.milho), await camadas(e.racao), await camadas(e.milho)];

    await excluir(s, d, e);
    assert.deepEqual([await estoque(e.racao), await estoque(e.milho), await camadas(e.racao), await camadas(e.milho)], ['0.0000', '0.0000', [], []]);
    // Só o lançamento vai para a lixeira, não a mercadoria dele.
    assert.equal((await A.ok(A.req('GET', '/lixeira', s.token))).itens.length, 1);
    await prisma().produto.update({ where: { id: e.racao.id }, data: { peso_por_saco_kg: '25' } });

    const r = await restaurar(s, await itemDe(s, d.id));
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(await retrato(r.item.restaurado_como_id), antes);
    assert.deepEqual([await estoque(e.racao), await estoque(e.milho), await camadas(e.racao), await camadas(e.milho)], fisico);
  });

  test('o lote informado só na confirmação também volta', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    await comLote(s, e.sal);
    const d = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '40', valor_unitario: '3' }]), { lotes_por_item: [{ item_ordem: 1, lote_fabricante: 'S-1', data_validade: '2028-03-01' }] });
    // Como os lançamentos de antes da D-PROD-678: o lote real só existe na camada do estoque.
    await prisma().operacaoFinanceiraItem.updateMany({ where: { operacao_id: d.id }, data: { lote_fabricante: null, data_validade: null } });
    const fisico = await camadas(e.sal);
    await excluir(s, d, e);
    await restaurar(s, await itemDe(s, d.id));
    assert.deepEqual(await camadas(e.sal), fisico);
  });
});

describe('LF2b — lançamento de antes da D-PROD-672 (o desconto geral ia também para o serviço)', () => {
  test('volta com o mesmo total e parcelas; o desconto refeito entre as linhas é avisado', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const doc = docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '10' }], { valor_desconto: '20.00', total: '180.00' });
    const d = await A.criarConfirmar(s.token, { ...doc, itens: [...doc.itens, { tipo_item: 'SERVICO', unidade: 'UN', quantidade: '1', valor_unitario: '100', descricao: 'Frete' }] });
    await prisma().operacaoFinanceiraItem.updateMany({ where: { operacao_id: d.id }, data: { valor_desconto_rateado: '10', valor_liquido: '90' } });
    await prisma().operacaoFinanceira.updateMany({ where: { id: d.id }, data: { desconto_tipo: null, acrescimo_tipo: null, valor_desconto_geral: null, valor_acrescimo_geral: null, rateio_escopo: null } });
    const antes = await retrato(d.id);
    await excluir(s, d, e);
    const r = await restaurar(s, await itemDe(s, d.id));
    assert.equal(r.avisos.length, 1);
    assert.match(r.avisos[0], /desconto ou acréscimo geral foi dividido de novo/);
    const novo = await retrato(r.item.restaurado_como_id);
    assert.deepEqual([novo.titulos, novo.rateios, novo.cabecalho.valor_total, novo.cabecalho.valor_desconto], [antes.titulos, antes.rateios, '180', '20']);
  });
});

describe('LF3 — venda', () => {
  const venda = (s, e, produto, quantidade, extra = {}) => docCom(e, s.local, [{ produto, quantidade, valor_unitario: '5' }], { direcao: 'RECEBER', ...extra });

  test('a baixa volta igual; se o custo do estoque mudou, avisa', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '100', valor_unitario: '2' }]));
    const d = await A.criarConfirmar(s.token, venda(s, e, e.sal, '30'));
    const antes = await retrato(d.id);
    await excluir(s, d, e);
    assert.equal(await estoque(e.sal), '100.0000');
    const r = await restaurar(s, await itemDe(s, d.id));
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(await retrato(r.item.restaurado_como_id), antes);
    assert.equal(await estoque(e.sal), '70.0000');

    await excluir(s, await A.detalhe(s.token, r.item.restaurado_como_id, e.id), e);
    await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '100', valor_unitario: '4' }]));
    const outra = await restaurar(s, await itemDe(s, r.item.restaurado_como_id));
    assert.deepEqual(outra.avisos, ['O custo da mercadoria vendida foi calculado de novo com o estoque de agora.']);
    assert.deepEqual(await retrato(outra.item.restaurado_como_id), antes);
  });

  test('produto com lote: sai dos mesmos lotes escolhidos, não dos que vencem primeiro; sem saldo neles, recusa', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    await comLote(s, e.sal);
    const compra = (lote, validade) => A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '20', valor_unitario: '2' }]), { lotes_por_item: [{ item_ordem: 1, lote_fabricante: lote, data_validade: validade }] });
    await compra('VENCE-ANTES', '2028-01-01');
    await compra('VENCE-DEPOIS', '2029-01-01');
    const depois = await prisma().estoqueLoteNota.findFirst({ where: { cliente_id: s.c, lote_fabricante: 'VENCE-DEPOIS' } });
    const lotes = [{ item_ordem: 1, lotes: [{ estoque_lote_nota_id: depois.id, quantidade: '15' }] }];
    const d = await A.criarConfirmar(s.token, venda(s, e, e.sal, '15'), { lotes_por_item: lotes });
    const fisico = await camadas(e.sal);
    await excluir(s, d, e);
    const r = await restaurar(s, await itemDe(s, d.id));
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(await camadas(e.sal), fisico);

    await excluir(s, await A.detalhe(s.token, r.item.restaurado_como_id, e.id), e);
    await A.criarConfirmar(s.token, venda(s, e, e.sal, '10'), { lotes_por_item: [{ item_ordem: 1, lotes: [{ estoque_lote_nota_id: depois.id, quantidade: '10' }] }] });
    const antes = await foto(s.c);
    const semSaldo = await restaurarReq(s, await itemDe(s, r.item.restaurado_como_id));
    assert.equal(codigo(semSaldo), 'ESTOQUE_LOTE_INVALIDO', semSaldo.body);
    assert.equal(motivo(semSaldo), 'lote_sem_saldo');
    assert.equal(await foto(s.c), antes);
  });

  test('a venda e a entrada do Estoque que trouxe o lote saíram: restaurada a entrada, a venda volta no lote novo', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    await comLote(s, e.sal);
    const motivoCompra = (await A.ok(A.req('GET', '/estoque/motivos-entrada', s.token))).items.find((m) => m.nome === 'Compra').id;
    const entrada = await A.ok(A.req('POST', '/estoque/entradas', s.token, {
      empresa_id: e.id, operation_id: opId(), motivo_id: motivoCompra, data_entrada: new Date().toISOString().slice(0, 10),
      itens: [{ produto_id: e.sal.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade: '20', custo_unitario: '2', lote_fabricante: 'L-1', data_validade: '2029-01-01' }],
    }), 201);
    const lote = async () => prisma().estoqueLoteNota.findFirst({ where: { cliente_id: s.c, lote_fabricante: 'L-1', quantidade_disponivel: { gt: 0 } } });
    const antigo = await lote();
    const d = await A.criarConfirmar(s.token, venda(s, e, e.sal, '15'), { lotes_por_item: [{ item_ordem: 1, lotes: [{ estoque_lote_nota_id: antigo.id, quantidade: '15' }] }] });
    const fisico = await camadas(e.sal);
    await excluir(s, d, e);
    await A.ok(A.req('POST', `/estoque/entradas/${entrada.id}/excluir`, s.token, { empresa_id: e.id, versao: entrada.versao, motivo: 'engano', operation_id: opId() }));
    await restaurar(s, (await A.ok(A.req('GET', '/lixeira', s.token))).itens.find((i) => i.tipo === 'EntradaEstoque'));
    assert.notEqual((await lote()).id, antigo.id);
    await restaurar(s, await itemDe(s, d.id));
    assert.deepEqual(await camadas(e.sal), fisico);
  });
});

describe('LF4 — ligações com o Estoque e com a compra de animais', () => {
  const doc = (s, e) => docCom(e, s.local, [{ produto: e.sal, quantidade: '100', valor_unitario: '20' }], { documento_referencia: 'NF-55' });
  const entrada = async (s, e) => {
    const motivoId = (await A.ok(A.req('GET', '/estoque/motivos-entrada', s.token))).items.find((m) => m.nome === 'Compra').id;
    return A.ok(A.req('POST', '/estoque/entradas', s.token, {
      empresa_id: e.id, operation_id: `en-${randomUUID()}`, motivo_id: motivoId, data_entrada: '2027-06-10', fornecedor_id: e.forn.id, documento_numero: 'NF-55',
      itens: [{ produto_id: e.sal.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade: '100', custo_unitario: '20' }],
    }), 201);
  };

  test('só financeiro volta só financeiro', async () => {
    const s = await montarTenant(app);
    const d = await A.criarConfirmar(s.token, doc(s, s.e1), { efeito_estoque: 'NENHUM' });
    const antes = await retrato(d.id);
    await excluir(s, d, s.e1);
    const r = await restaurar(s, await itemDe(s, d.id));
    assert.deepEqual(r.avisos, []);
    assert.equal(antes.cabecalho.efeito_estoque, 'NENHUM');
    assert.deepEqual(await retrato(r.item.restaurado_como_id), antes);
    assert.equal(await estoque(s.e1.sal), '0.0000');
  });

  test('ligado volta ligado à mesma entrada; se a entrada saiu, volta só no financeiro, com aviso', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const en = await entrada(s, e);
    const d = await A.criarConfirmar(s.token, doc(s, e), { vinculo_estoque_id: en.id });
    const antes = await retrato(d.id);
    await excluir(s, d, e);
    const r = await restaurar(s, await itemDe(s, d.id));
    const novo = await A.detalhe(s.token, r.item.restaurado_como_id, e.id);
    assert.deepEqual(r.avisos, []);
    assert.deepEqual(novo.vinculo_estoque, { tipo: 'entrada', id: en.id, numero: en.numero });
    assert.deepEqual(await retrato(novo.id), antes);
    assert.equal(await estoque(e.sal), '100.0000');

    await excluir(s, novo, e);
    const versao = (await prisma().entradaEstoque.findFirst({ where: { id: en.id } })).versao;
    await A.ok(A.req('POST', `/estoque/entradas/${en.id}/excluir`, s.token, { empresa_id: e.id, versao, motivo: 'errada', operation_id: `ex-${randomUUID()}` }));
    const sem = await restaurar(s, await itemDe(s, novo.id));
    assert.deepEqual(sem.avisos, [`O lançamento voltou sem a ligação à entrada nº ${en.numero} do estoque. Ligue de novo pela tela do lançamento.`]);
    const final = await A.detalhe(s.token, sem.item.restaurado_como_id, e.id);
    assert.equal(final.efeito_estoque, 'NENHUM');
    assert.equal(final.vinculo_estoque, null);
    assert.equal(await estoque(e.sal), '0.0000');
  });

  test('a conta da compra de animais volta ligada à entrada; se a entrada saiu, avisa', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p = prisma();
    const base = { cliente_id: s.c, empresa_id: e.id };
    const setor = await p.setor.create({ data: { ...base, numero_setor: '1', nome: 'Setor 1' } });
    const area = await p.areaPastagem.create({ data: { ...base, setor_id: setor.id, setor_nome: setor.nome, numero_area: '4', nome: 'PASTO 4', tamanho_hectares: 10 } });
    const lote = await A.ok(A.req('POST', '/lotes', s.token, {
      empresa_id: e.id, setor_id: setor.id, area_destino_id: area.id, area_atual_id: area.id, data_entrada: '2027-06-10', tipo: 'Compra', status: 'Ativo', fornecedor_id: e.forn.id, fornecedor_nome: 'F',
      linhas: [{ categoria: 'Garrote', sexo: 'Macho', cabecas: 4, peso_medio_kg: 300 }], preco_forma: 'por_cabeca', preco_valor: 3000, pagamento: { forma: 'a_vista', natureza_id: e.desp.id },
    }), 201);
    const conta = async () => (await p.entradaAnimais.findFirst({ where: { id: lote.id } })).operacao_financeira_id;
    const d = await A.detalhe(s.token, await conta(), e.id);
    await excluir(s, d, e);
    const r = await restaurar(s, await itemDe(s, d.id));
    assert.deepEqual(r.avisos, []);
    assert.equal(await conta(), r.item.restaurado_como_id);

    await excluir(s, await A.detalhe(s.token, r.item.restaurado_como_id, e.id), e);
    await p.entradaAnimais.updateMany({ where: { id: lote.id }, data: { excluido_em: new Date() } });
    const sem = await restaurar(s, await itemDe(s, r.item.restaurado_como_id));
    assert.deepEqual(sem.avisos, ['A entrada de animais desta conta foi excluída ou já tem outra conta: o lançamento voltou sem a ligação com ela.']);
    assert.equal(await conta(), sem.item.restaurado_como_id, 'se a entrada voltar depois, já aponta para a conta que vale');
  });
});

describe('LF5 — a regra não deixa: nada gravado e o item continua na lixeira', () => {
  const recusado = async (s, item, code, reason) => {
    const antes = await foto(s.c);
    const r = await restaurarReq(s, item);
    assert.equal(codigo(r), code, r.body);
    if (reason) assert.equal(motivo(r), reason);
    assert.equal(await foto(s.c), antes);
    assert.equal((await itemNoBanco(item.id)).situacao, 'NA_LIXEIRA');
    assert.equal((await lixeira(s)).some((i) => i.id === item.id), true);
    return r;
  };

  test('venda sem saldo; depois da compra, o mesmo item volta', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    await loteLegado(s, e, e.sal, s.local, { kg: '30' });
    await prisma().produto.update({ where: { id: e.sal.id }, data: { estoque_atual: '30' } });
    const venda = (quantidade) => docCom(e, s.local, [{ produto: e.sal, quantidade, valor_unitario: '5' }], { direcao: 'RECEBER' });
    const d = await A.criarConfirmar(s.token, venda('30'));
    await excluir(s, d, e);
    await A.criarConfirmar(s.token, venda('10'));
    const item = await itemDe(s, d.id);
    const r = await recusado(s, item, 'ESTOQUE_SALDO_INSUFICIENTE');
    assert.equal(r.statusCode, 422);
    await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '2' }]));
    await restaurar(s, item);
    assert.equal(await estoque(e.sal), '0.0000');
  });

  test('número de documento já usado, parceiro inativo e moeda trocada', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const doc = docSem(e, { documento_referencia: 'BOL-7' });
    const d = await A.criarConfirmar(s.token, doc);
    await excluir(s, d, e);
    const item = await itemDe(s, d.id);
    const outro = await A.criarConfirmar(s.token, doc);
    await recusado(s, item, 'OPERACAO_DOCUMENTO_DUPLICADO', 'documento_duplicado');
    await A.ok(A.cancelarReq(s.token, outro.id, e.id));
    await prisma().fornecedor.updateMany({ where: { id: e.forn.id }, data: { ativo: false } });
    await recusado(s, item, 'OPERACAO_REFERENCIA_INVALIDA', 'parceiro_inativo');
    await prisma().fornecedor.updateMany({ where: { id: e.forn.id }, data: { ativo: true } });
    await prisma().perfilFinanceiroEmpresa.updateMany({ where: { empresa_id: e.id }, data: { moeda: 'USD' } });
    await recusado(s, item, 'LIXEIRA_SEM_VOLTA');
  });
});

describe('LF6 — repetir não duplica', () => {
  test('de novo e ao mesmo tempo: um lançamento só; excluir com a mesma chave deixa um item só', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const d = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '2' }]));
    const operationId = opId();
    await A.ok(excluirReq(s.token, d, e.id, { operation_id: operationId }));
    assert.equal((await A.ok(excluirReq(s.token, d, e.id, { operation_id: operationId }))).replay, true);
    const item = await itemDe(s, d.id);
    const juntos = await Promise.all([1, 2, 3].map(() => restaurarReq(s, item)));
    assert.deepEqual(juntos.map((r) => r.statusCode), [200, 200, 200], juntos.map((r) => r.body).join('\n'));
    const repetido = await A.ok(restaurarReq(s, item));
    assert.equal(repetido.repetido, true);
    assert.equal(new Set([...juntos.map((r) => r.json()), repetido].map((r) => r.item.restaurado_como_id)).size, 1);
    assert.equal(await prisma().operacaoFinanceira.count({ where: { cliente_id: s.c } }), 2);
    assert.equal(await estoque(e.sal), '10.0000');
  });
});

describe('LF7 — rascunho descartado', () => {
  test('volta como rascunho com o mesmo conteúdo, sem título em aberto nem estoque; confirma como outro qualquer', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    await comLote(s, e.milho);
    const d = await A.criar(s.token, await emDuasParcelas(s, compraCheia(e, s.local)));
    const antes = await retrato(d.id);
    await descartar(s, d, e);
    assert.equal(await prisma().operacaoFinanceira.count({ where: { cliente_id: s.c } }), 0);
    const item = await itemDe(s, d.id);
    assert.equal(item.nome, `Rascunho a pagar nº ${d.numero}: ${e.forn.nome}`);
    // Nenhum valor vira número no JSON guardado (só ordem e número da parcela, que são inteiros).
    const numeros = [];
    JSON.stringify((await itemNoBanco(item.id)).dados, (k, v) => { if (typeof v === 'number') numeros.push(k); return v; });
    assert.deepEqual([...new Set(numeros)].sort(), ['numero_parcela', 'ordem']);

    const r = await restaurar(s, item);
    assert.deepEqual(r.avisos, []);
    const novo = await A.detalhe(s.token, r.item.restaurado_como_id, e.id);
    assert.equal(novo.status, 'RASCUNHO');
    assert.deepEqual(await retrato(novo.id), antes);
    assert.equal(await emAberto(s), 0);
    assert.equal(await estoque(e.racao), '0.0000');
    assert.equal((await A.confirmar(s.token, novo, e.id)).status, 'CONFIRMADO');
    assert.equal(await emAberto(s), 2);
  });

  test('sem produtos e cadastro inativo: recusa, nada gravado, e volta depois de reativar', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const d = await A.criar(s.token, docSem(e));
    const antes = await retrato(d.id);
    await descartar(s, d, e);
    const item = await itemDe(s, d.id);
    await prisma().naturezaFinanceira.updateMany({ where: { id: e.desp.id }, data: { ativo: false } });
    const parado = await foto(s.c);
    const r = await restaurarReq(s, item);
    assert.equal(motivo(r), 'natureza_inativa', r.body);
    assert.equal(await foto(s.c), parado);
    await prisma().naturezaFinanceira.updateMany({ where: { id: e.desp.id }, data: { ativo: true } });
    assert.deepEqual(await retrato((await restaurar(s, item)).item.restaurado_como_id), antes);
  });
});

describe('LF8 — quem vê e restaura, e o que não vai para a lixeira', () => {
  test('sem excluir, sem criar ou sem a ação do Estoque: 403 e nada gravado; outra organização: 404', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const d = await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '2' }]));
    await excluir(s, d, e);
    const item = await itemDe(s, d.id);
    const antes = await foto(s.c);
    const podeTudo = { cancelar: true, excluir: true, confirmar: true, novo: true };
    const semExcluir = await s.contaCom({ ...podeTudo, excluir: false });
    const semCriar = await s.contaCom({ ...podeTudo, novo: false });
    const semEstoque = await s.contaCom(podeTudo);
    for (const conta of [semExcluir, semCriar, semEstoque]) {
      const r = await restaurarReq(s, item, conta.token);
      assert.equal(r.statusCode, 403, r.body);
      assert.equal(codigo(r), 'ACAO_NAO_PERMITIDA');
    }
    assert.equal((await A.req('GET', '/lixeira', semExcluir.token)).statusCode, 403);
    const t = await montarTenant(app);
    assert.equal((await restaurarReq(t, item)).statusCode, 404);
    assert.deepEqual(await lixeira(t), []);
    assert.equal(await foto(s.c), antes);
    assert.equal((await itemNoBanco(item.id)).situacao, 'NA_LIXEIRA');

    const comEstoque = await s.conta({
      modulos_permitidos: ['gestao-rural', 'suporte-mapa'], permissoes_telas: [linhaTela({ visualizar: true, ...podeTudo }), { modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, entrada: true }],
    });
    await A.ok(restaurarReq(s, item, comEstoque.token));
  });

  test('retificar (nos dois modos), cancelar e a exclusão recusada não criam item', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const doc = docCom(e, s.local, [{ produto: e.sal, quantidade: '10', valor_unitario: '2' }]);
    const retificar = (d, corpo) => A.ok(A.req('POST', `/operacoes-financeiras/${d.id}/retificar`, s.token, { ...corpo, versao: d.versao, operation_id: opId(), motivo: 'correção' }));
    let d = await A.criarConfirmar(s.token, doc);
    d = await retificar(d, { ...doc, descricao: 'outra' });
    assert.equal(d.retificacao.modo, 'NO_LUGAR');
    d = await retificar(d, docCom(e, s.local, [{ produto: e.sal, quantidade: '12', valor_unitario: '2' }]));
    assert.equal(d.retificacao.modo, 'SUBSTITUICAO');
    await A.ok(A.cancelarReq(s.token, d.id, e.id));
    const comBaixa = await A.criarConfirmar(s.token, docSem(e));
    await A.ok(A.liquidarReq(s.token, comBaixa.titulos[0].id, e.id), 201);
    assert.equal((await excluirReq(s.token, comBaixa, e.id)).statusCode, 409);
    assert.equal(await prisma().itemLixeira.count({ where: { cliente_id: s.c } }), 0);
  });
});
