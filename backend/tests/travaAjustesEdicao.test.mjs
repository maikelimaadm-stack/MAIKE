/**
 * D-PROD-670 — trava dos ajustes na edição (Estoque × Financeiro, depois da etapa 03 / D-PROD-672).
 *
 * A edição é substituição completa e a tela atual ainda não conhece os campos novos: um corpo SEM a chave de um campo
 * que o documento gravado tem com valor é recusado (nada gravado); a chave explícita (null ou [] para tirar) passa;
 * documento sem esses campos (legado) segue como antes. PostgreSQL real, HTTP autenticado, prova pelas linhas gravadas.
 *
 *  T0. regra pura (ordem das linhas, linha sem correspondente);
 *  T1. Financeiro, PUT do rascunho: cada tipo ausente → 422 `OPERACAO_VALORES_INVALIDOS`, reason
 *      `ajustes_ausentes_na_edicao`, `field` (e `colecao`/`indice` na linha), fotografia igual;
 *  T2. Financeiro, PUT: chave explícita null/[] tira o ajuste; documento legado sem a chave passa;
 *  T3. Financeiro, PUT: linhas trocadas de ordem / a menos;
 *  T4. Financeiro, retificação: ausente → 422 sem nada gravado (nem recibo); null explícito → retificado;
 *  T5. Estoque, PATCH da entrada: ausente (linha e geral) → 422 `ENTRADA_ESTOQUE_INVALIDA`, nada gravado; null passa;
 *      entrada sem ajuste segue como antes; só a observação (METADADOS) não exige as chaves.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { acoes, codigo, docCom, docSem, foto, montarTenant, motivo, opId, prisma } from './gestaoP3Cenario.mjs';
import { montarAbastecimento } from './patrimonioP1AbastecimentoCenario.mjs';
import { ajusteAusenteNaEdicao } from '../src/modules/financeiro/travaAjustesEdicao.js';

const MOTIVO = 'ajustes_ausentes_na_edicao';

describe('T0 — regra pura (D-PROD-670)', () => {
  test('documento, linha por ordem, linha a menos e chave explícita', () => {
    // D-PROD-671: troca explícita para sem produtos não exige chave de linha; a do documento continua exigida
    assert.equal(ajusteAusenteNaEdicao({ documento: [], linhas: [['desconto']] }, { conteudo: 'SEM_PRODUTOS' }), null);
    assert.deepEqual(ajusteAusenteNaEdicao({ documento: ['despesas'], linhas: [['desconto']] }, { conteudo: 'SEM_PRODUTOS' }), { field: 'despesas' });
    assert.deepEqual(ajusteAusenteNaEdicao({ documento: [], linhas: [['desconto']] }, { conteudo: 'COM_PRODUTOS', itens: [{}] }), { field: 'desconto', indice: 0 });
    const g = { documento: ['despesas'], linhas: [[], ['desconto']] };
    assert.deepEqual(ajusteAusenteNaEdicao(g, { itens: [{}, { desconto: null }] }), { field: 'despesas' });
    assert.equal(ajusteAusenteNaEdicao(g, { despesas: [], itens: [{}, { desconto: null }] }), null);
    assert.deepEqual(ajusteAusenteNaEdicao(g, { despesas: [], itens: [{ desconto: null }, {}] }), { field: 'desconto', indice: 1 });
    // linha a menos: recusa se nenhuma linha do corpo conhece o campo; aceita se alguma conhece
    assert.deepEqual(ajusteAusenteNaEdicao(g, { despesas: [], itens: [{}] }), { field: 'desconto', indice: 1 });
    assert.equal(ajusteAusenteNaEdicao(g, { despesas: [], itens: [{ desconto: null }] }), null);
    // legado: nada a exigir
    assert.equal(ajusteAusenteNaEdicao({ documento: [], linhas: [[], []] }, { itens: [{}] }), null);
  });
});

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

let seq = 0;
const novoProduto = (s, e) => {
  seq += 1;
  return prisma().produto.create({ data: { cliente_id: s.c, empresa_id: e.id, numero_produto: `9${seq}`, nome_produto: `TRAVA ${seq}`, unidade_principal_estoque: 'KG' } });
};
/** docCom com as chaves da linha repassadas COMO VIERAM (inclusive null). */
const doc = (e, local, itens, extra = {}) => {
  const base = docCom(e, local, itens, extra);
  base.itens = base.itens.map((linha, k) => {
    const out = { ...linha };
    for (const chave of ['desconto', 'acrescimo']) if (chave in itens[k]) out[chave] = itens[k][chave];
    return out;
  });
  return base;
};
const item = (produto, quantidade, valor_unitario, extra = {}) => ({ produto, quantidade, valor_unitario, ...extra });
const PCT = (percentual) => ({ tipo: 'PERCENTUAL', percentual });
const FRETE = { tipo: 'FRETE', valor: '100.00', criterio: 'VALOR', cobranca: 'NESTE_DOCUMENTO' };
/** Corpo sem a chave dada (no documento ou na linha `indice`). */
const sem = (corpo, chave, indice) => {
  const c = structuredClone(corpo);
  if (indice === undefined) delete c[chave];
  else delete c.itens[indice][chave];
  return c;
};
const recusa = (r, field, indice) => {
  assert.equal(r.statusCode, 422, r.body);
  assert.deepEqual([codigo(r), motivo(r)], ['OPERACAO_VALORES_INVALIDOS', MOTIVO], r.body);
  const b = r.json();
  assert.equal(b.field, field, r.body);
  if (indice === undefined) assert.equal(b.details?.indice, undefined, r.body);
  else assert.deepEqual([b.details?.colecao, b.details?.indice], ['itens', indice], r.body);
};
const put = (s, d, corpo) => A.req('PUT', `/operacoes-financeiras/${d.id}`, s.token, { ...corpo, versao: d.versao });

// ─────────────────────────────────────────────────────────────────────────────
describe('T1 — Financeiro, PUT do rascunho: chave ausente é recusada, nada gravado', () => {
  test('cada tipo: desconto e acréscimo da linha, percentual do documento (desconto e acréscimo) e despesas', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const casos = [
      [doc(e, s.local, [item(p1, '100', '10', { desconto: PCT('10') })], { total: '900.00' }), 'desconto', 0],
      [doc(e, s.local, [item(p1, '100', '10', { acrescimo: PCT('5') })], { total: '1050.00' }), 'acrescimo', 0],
      [doc(e, s.local, [item(p1, '100', '10')], { desconto_percentual: '10', total: '900.00' }), 'desconto_percentual', undefined],
      [doc(e, s.local, [item(p1, '100', '10')], { acrescimo_percentual: '5', total: '1050.00' }), 'acrescimo_percentual', undefined],
      [doc(e, s.local, [item(p1, '100', '10')], { despesas: [FRETE], total: '1100.00' }), 'despesas', undefined],
    ];
    for (const [corpo, campo, indice] of casos) {
      const d = await A.criar(s.token, corpo);
      const antes = await foto(s.c);
      recusa(await put(s, d, sem(corpo, campo, indice)), campo, indice);
      assert.equal(await foto(s.c), antes, `nada gravado (${campo})`);
      // a mesma edição COM a chave passa (a trava só olha a chave)
      const r = await A.ok(put(s, d, { ...corpo, descricao: 'EDITADO' }));
      assert.equal(r.versao, d.versao + 1);
    }
  });
});

describe('T2 — Financeiro, PUT: tirar explicitamente passa; legado segue como antes', () => {
  test('null na linha, null no percentual e [] nas despesas tiram o ajuste', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const corpo = doc(e, s.local, [item(p1, '100', '10', { desconto: PCT('10'), acrescimo: PCT('5') })], {
      acrescimo_percentual: '10', despesas: [FRETE], total: '1145.00',
    });
    const d = await A.criar(s.token, corpo);
    assert.deepEqual([d.valor_total, d.despesas.length], ['1145.00', 1]);
    const limpo = doc(e, s.local, [item(p1, '100', '10', { desconto: null, acrescimo: null })], { acrescimo_percentual: null, despesas: [], total: '1000.00' });
    const r = await A.ok(put(s, d, limpo));
    assert.deepEqual([r.valor_total, r.despesas, r.itens[0].desconto, r.itens[0].acrescimo], ['1000.00', [], null, null]);
    const op = await prisma().operacaoFinanceira.findUnique({ where: { id: d.id } });
    assert.notEqual(op.acrescimo_tipo, 'PERCENTUAL');
    assert.equal(await prisma().operacaoFinanceiraDespesa.count({ where: { cliente_id: s.c, operacao_id: d.id } }), 0);
    // sem nenhum ajuste gravado, o corpo antigo (sem as chaves) volta a passar
    const r2 = await A.ok(put(s, r, doc(e, s.local, [item(p1, '100', '10')], { total: '1000.00' })));
    assert.equal(r2.versao, r.versao + 1);
  });

  test('documento legado (sem as colunas da etapa 03, tipo do geral NULL): PUT sem as chaves passa', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const corpo = doc(e, s.local, [item(p1, '100', '10')], { valor_desconto: '50.00', total: '950.00' });
    const d = await A.criar(s.token, corpo);
    await prisma().operacaoFinanceira.update({ where: { id: d.id }, data: { desconto_tipo: null, acrescimo_tipo: null } });
    const r = await A.ok(put(s, d, { ...corpo, descricao: 'LEGADO EDITADO' }));
    assert.deepEqual([r.versao, r.valor_total, r.descricao], [d.versao + 1, '950.00', 'LEGADO EDITADO']);
  });
});

describe('T2b — Financeiro, PUT: trocar para sem produtos (D-PROD-671)', () => {
  test('com desconto na linha: a troca explícita para SEM_PRODUTOS passa; com produtos e sem a chave segue recusada', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const d = await A.criar(s.token, doc(e, s.local, [item(p1, '100', '10', { desconto: PCT('10') })], { total: '900.00' }));
    const antes = await foto(s.c);
    const omitiu = await put(s, d, doc(e, s.local, [item(p1, '100', '10')], { total: '1000.00' }));
    assert.deepEqual([omitiu.statusCode, motivo(omitiu)], [422, 'ajustes_ausentes_na_edicao'], omitiu.body);
    assert.equal(await foto(s.c), antes, 'nada gravado');
    const r = await A.ok(put(s, d, docSem(e)));
    assert.deepEqual([r.conteudo, r.itens.length, r.valor_total], ['SEM_PRODUTOS', 0, '500.00']);
  });
});

describe('T3 — Financeiro, PUT: linhas por ordem', () => {
  test('linhas trocadas de ordem: a 2ª gravada com desconto e a 2ª do corpo sem a chave → recusa (indice 1)', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const [pa, pb] = [await novoProduto(s, e), await novoProduto(s, e)];
    const corpo = doc(e, s.local, [item(pa, '100', '10'), item(pb, '100', '10', { desconto: PCT('10') })], { total: '1900.00' });
    const d = await A.criar(s.token, corpo);
    const antes = await foto(s.c);
    // a tela antiga reordena: B (com o desconto, mas sem a chave na 2ª posição) e A
    const trocado = doc(e, s.local, [item(pb, '100', '10', { desconto: PCT('10') }), item(pa, '100', '10')], { total: '1900.00' });
    recusa(await put(s, d, trocado), 'desconto', 1);
    // uma linha a menos e nenhuma linha com a chave → recusa (a linha com desconto sumiu sem o cliente conhecer o campo)
    recusa(await put(s, d, doc(e, s.local, [item(pa, '100', '10')], { total: '1000.00' })), 'desconto', 1);
    assert.equal(await foto(s.c), antes, 'nada gravado');
    // com a chave em todas as linhas (o cliente conhece o campo), a troca passa
    const r = await A.ok(put(s, d, doc(e, s.local, [item(pb, '100', '10', { desconto: PCT('10') }), item(pa, '100', '10', { desconto: null })], { total: '1900.00' })));
    assert.deepEqual(r.itens.map((i) => [i.produto_id, i.desconto]), [[pb.id, { tipo: 'PERCENTUAL', percentual: '10.000000' }], [pa.id, null]]);
  });
});

describe('T4 — Financeiro, retificação', () => {
  test('desconto da linha e despesas ausentes → 422, nada gravado (nem recibo); null/[] explícitos → retificado', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const corpo = doc(e, s.local, [item(p1, '100', '10', { desconto: PCT('10') })], { despesas: [FRETE], total: '1000.00' });
    const c = await A.criarConfirmar(s.token, corpo);
    assert.equal(c.status, 'CONFIRMADO');
    const ret = (b) => A.req('POST', `/operacoes-financeiras/${c.id}/retificar`, s.token, { ...b, versao: c.versao, operation_id: opId(), motivo: 'correção' });
    const antes = await foto(s.c);
    recusa(await ret({ ...sem(corpo, 'desconto', 0), descricao: 'X' }), 'desconto', 0);
    recusa(await ret({ ...sem(corpo, 'despesas'), descricao: 'X' }), 'despesas', undefined);
    assert.equal(await foto(s.c), antes, 'nada gravado');
    const r = await A.ok(ret(doc(e, s.local, [item(p1, '100', '10', { desconto: null })], { despesas: [], total: '1000.00' })));
    // 900 + frete 100 no documento = 1.000 sem desconto e sem frete: mesmo custo, NO_LUGAR
    assert.deepEqual([r.retificacao.modo, r.itens[0].desconto, r.despesas, r.valor_total], ['NO_LUGAR', null, [], '1000.00']);
    assert.equal(await prisma().operacaoFinanceiraDespesa.count({ where: { cliente_id: s.c, operacao_id: c.id } }), 0);
  });

  test('documento confirmado sem ajustes: retificação sem as chaves segue como antes (NO_LUGAR)', async () => {
    const s = await montarTenant(app);
    const e = s.e1;
    const p1 = await novoProduto(s, e);
    const corpo = doc(e, s.local, [item(p1, '100', '10')]);
    const c = await A.criarConfirmar(s.token, corpo);
    const r = await A.ok(A.req('POST', `/operacoes-financeiras/${c.id}/retificar`, s.token, {
      ...corpo, descricao: 'SO A DESCRICAO', versao: c.versao, operation_id: opId(), motivo: 'descrição',
    }));
    assert.equal(r.retificacao.modo, 'NO_LUGAR');
  });
});

// ─── Estoque: entrada documentada ───────────────────────────────────────────
describe('T5 — Estoque, PATCH da entrada', () => {
  const hoje = () => new Date().toISOString().slice(0, 10);
  const linha = (x, produto, kg, custo, extra = {}) => ({ produto_id: produto.id, local_estoque_id: x.local.id, unidade: 'KG', quantidade: kg, custo_unitario: custo, ...extra });
  const montar = async () => {
    const s = await montarAbastecimento(app, { lotes: false });
    const p = prisma();
    const suf = randomUUID().slice(0, 6);
    const novo = (prefixo, nome) => p.produto.create({ data: { cliente_id: s.c, empresa_id: s.e1.id, numero_produto: `${prefixo}-${suf}`, nome_produto: `${nome} ${suf}`, unidade_principal_estoque: 'KG' } });
    const sal = await novo('SAL', 'Sal mineral');
    const ureia = await novo('UR', 'Ureia');
    const motivos = (await A.ok(A.req('GET', '/estoque/motivos-entrada', s.token))).items;
    return { ...s, sal, ureia, compra: motivos.find((m) => m.nome === 'Compra').id };
  };
  const entrar = async (x, itens, extra = {}) =>
    A.ok(A.req('POST', '/estoque/entradas', x.token, { empresa_id: x.e1.id, operation_id: `en-${randomUUID()}`, motivo_id: x.compra, data_entrada: hoje(), itens, ...extra }), 201);
  const editar = (x, d, itens, extra = {}) =>
    A.req('PATCH', `/estoque/entradas/${d.id}`, x.token, {
      empresa_id: x.e1.id, operation_id: `ed-${randomUUID()}`, motivo_id: x.compra, data_entrada: hoje(), versao: d.versao, motivo_edicao: 'conferência', itens, ...extra,
    });
  const replacer = (_k, v) => (typeof v === 'bigint' ? v.toString() : v);
  const fotoEntrada = async (c) => {
    const p = /** @type {any} */ (prisma());
    const out = {};
    for (const m of ['entradaEstoque', 'entradaEstoqueItem', 'entradaEstoqueEvento', 'entradaEstoqueDespesa', 'movimentacaoEstoque', 'estoqueLoteNota', 'produto', 'auditLog', 'operacaoIdempotente']) {
      out[m] = await p[m].findMany({ where: { cliente_id: c }, orderBy: { id: 'asc' } });
    }
    return JSON.stringify(out, replacer);
  };
  const recusaEntrada = (r, field, indice) => {
    assert.equal(r.statusCode, 422, r.body);
    const b = r.json();
    assert.deepEqual([b.code, b.reason, b.field, b.details?.indice], ['ENTRADA_ESTOQUE_INVALIDA', MOTIVO, field, indice], r.body);
  };

  test('desconto/acréscimo da linha e gerais ausentes → 422, nada gravado; null explícito tira; sem ajuste segue como antes; só a observação não exige', async () => {
    const x = await montar();
    const itens = [linha(x, x.sal, '100', '20', { desconto: PCT('10') }), linha(x, x.ureia, '100', '10', { acrescimo: PCT('5') })];
    const d = await entrar(x, itens, { desconto_geral: { tipo: 'VALOR', valor: '50' }, acrescimo_geral: PCT('1') });
    const antes = await fotoEntrada(x.c);
    const corpoSem = (k, i) => {
      const its = structuredClone(itens);
      if (i !== undefined) delete its[i][k];
      const extra = { desconto_geral: { tipo: 'VALOR', valor: '50' }, acrescimo_geral: PCT('1') };
      if (i === undefined) delete extra[k];
      return [its, extra];
    };
    for (const [k, i] of [['desconto', 0], ['acrescimo', 1], ['desconto_geral', undefined], ['acrescimo_geral', undefined]]) {
      const [its, extra] = corpoSem(k, i);
      recusaEntrada(await editar(x, d, its, { ...extra, observacao: 'X' }), k, i);
    }
    // o corpo antigo inteiro (sem nenhuma chave nova): recusado pelo primeiro campo do documento
    recusaEntrada(await editar(x, d, [linha(x, x.sal, '100', '20'), linha(x, x.ureia, '100', '10')]), 'desconto_geral', undefined);
    assert.equal(await fotoEntrada(x.c), antes, 'nada gravado');
    // só a observação (METADADOS): não é substituição, nada a exigir
    const meta = await A.ok(A.req('PATCH', `/estoque/entradas/${d.id}`, x.token, { empresa_id: x.e1.id, versao: d.versao, motivo_edicao: 'obs', observacao: 'nota conferida' }));
    assert.equal(meta.observacao, 'nota conferida');
    // null explícito em tudo: tira os ajustes (custo volta ao bruto)
    const limpo = await A.ok(editar(x, meta, [linha(x, x.sal, '100', '20', { desconto: null }), linha(x, x.ureia, '100', '10', { acrescimo: null })], {
      desconto_geral: null, acrescimo_geral: null,
    }));
    assert.deepEqual(limpo.itens.map((i) => i.custo_kg), ['20.00000000', '10.00000000']);
    // agora sem ajuste gravado: o corpo antigo passa como antes
    const r = await A.ok(editar(x, limpo, [linha(x, x.sal, '100', '21'), linha(x, x.ureia, '100', '10')]));
    assert.deepEqual(r.itens.map((i) => i.custo_kg), ['21.00000000', '10.00000000']);
  });
});
