/**
 * A baixa do depósito e o lançamento do cocho numa transação só (`lancamento-com-lotes` com `saida`): lançamento recusado
 * não baixa o estoque. O formato antigo (dois pedidos) continua valendo, um não repete a baixa do outro, e a baixa que
 * ficou sem lançamento volta ao depósito (`devolver-baixa`). PostgreSQL real + HTTP autenticado.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

process.env.MAIKE_TESTE_AGORA ??= '2027-06-15T15:00:00.000Z';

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

const BAIXA = '/movimentacoes-estoque/comandos/saida-suplementacao';
const LANCAMENTO = '/suplementacao-eventos/comandos/lancamento-com-lotes';
const DEVOLVER = '/suplementacao-eventos/comandos/devolver-baixa';
const chamar = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload !== undefined ? { payload } : {}) });
const op = (p = 'lanc') => `${p}-${randomUUID()}`;
const ok = (r, status = 200) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
const recusa = (r) => [r.statusCode, r.json().code, r.json().details?.reason ?? r.json().reason ?? null];

let seq = 0;
/** Fazenda com 1000 kg de sal no galpão (900 a R$ 2,00 e 100 a R$ 3,00) e um cocho. */
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const p = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 3000), nome_produto: 'Sal mineral', unidade_principal_estoque: 'KG' } });
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 7000), nome: 'Galpão' } });
  const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const compra = ok(await chamar('GET', '/estoque/motivos-entrada', token)).items.find((m) => m.nome === 'Compra').id;
  const x = { c, e, p, galpao, token, compra, ponto: `ponto-${randomUUID().slice(0, 8)}` };
  for (const [kg, custo] of [['900', '2'], ['100', '3']]) {
    ok(await chamar('POST', '/estoque/entradas', token, {
      empresa_id: e.id, operation_id: op('ent'), motivo_id: compra, data_entrada: '2027-05-20',
      itens: [{ produto_id: p.id, local_estoque_id: galpao.id, unidade: 'KG', quantidade: kg, custo_unitario: custo }],
    }), 201);
  }
  return x;
};
const corpoDaBaixa = (x, { kg, data }) => ({
  empresa_id: x.e.id, produto_id: x.p.id, local_origem_id: x.galpao.id, local_origem_nome: 'Galpão', quantidade: kg, ponto_suplementacao_id: x.ponto, data_movimentacao: data,
});
const evento = (x, { kg, data, extra = {} }) => ({
  empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, ponto_nome: 'Cocho 1', area_id: 'area-1', area_ids: ['area-1'], data_lancamento: data,
  produto: 'Sal mineral', produto_id: x.p.id, quantidade_total_kg: kg, sobra_kg: 0, dias_periodo: null, consumo_diario_grupo_kg: null, total_cabecas_afetadas: 10, ...extra,
});
/** O pedido único do app novo. */
const corpoNovo = (x, o) => ({
  operation_id: o.chave ?? op(), evento: evento(x, o), lotes: [], saida: corpoDaBaixa(x, o), evento_anterior_id: o.anterior ?? null,
});
const lancar = (x, corpo) => chamar('POST', LANCAMENTO, x.token, corpo);
/** O app antigo: a baixa num pedido, o lançamento (com a baixa e o custo dela) em outro. */
const lancarNoFormatoAntigo = async (x, o) => {
  const chave = o.chave ?? op();
  const mov = ok(await chamar('POST', BAIXA, x.token, { operation_id: chave, ...corpoDaBaixa(x, o) }), o.statusDaBaixa ?? 201).movimentacao;
  const corpo = {
    operation_id: chave,
    evento: { ...evento(x, o), movimentacao_estoque_id: mov.id, custo_unitario_kg: Number(mov.valor_unitario) },
    lotes: [], evento_anterior_id: o.anterior ?? null,
  };
  return { chave, mov, corpo, r: await lancar(x, corpo) };
};
const estoque = async (x) => Number((await prisma().produto.findUnique({ where: { id: x.p.id } })).estoque_atual);
const camadas = async (x) =>
  (await prisma().estoqueLoteNota.findMany({ where: { cliente_id: x.c, produto_id: x.p.id }, orderBy: { createdAt: 'asc' } })).map((l) => Number(l.quantidade_disponivel));
const lancamentos = (x) => prisma().suplementacaoEvento.count({ where: { cliente_id: x.c } });
const baixas = (x) => prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c, tipo_detalhado: 'suplementacao' } });
const reconciliacaoLimpa = async (x) => {
  const rec = ok(await chamar('GET', `/estoque-fisico/reconciliacao?${new URLSearchParams({ empresa_id: x.e.id })}`, x.token));
  assert.deepEqual(rec.achados, [], JSON.stringify(rec).slice(0, 1500));
};

describe('cocho — a baixa dentro do lançamento', () => {
  test('grava os dois: o lançamento cita a baixa e o custo dela, a resposta traz o movimento, e dá para excluir depois', async () => {
    const x = await cenario();
    const r = ok(await lancar(x, corpoNovo(x, { kg: 300, data: '2027-06-10' })), 201);
    assert.equal(r.evento.movimentacao_estoque_id, r.saida.movimentacao.id);
    assert.equal(r.evento.custo_unitario_kg, 2.1, 'o custo médio do depósito, o mesmo da baixa');
    assert.equal(Number(r.saida.movimentacao.valor_unitario), 2.1);
    assert.match(String(r.saida.movimentacao.numero_movimentacao), /^\d+$/);
    assert.equal(await estoque(x), 700);
    await reconciliacaoLimpa(x);
    // O cancelamento do lançamento acha a prova da baixa (o recibo dela) e o estoque volta.
    ok(await chamar('POST', `/suplementacao-eventos/${r.evento.id}/cancelamento`, x.token, { empresa_id: x.e.id, operation_id: op('canc'), motivo: 'lancei errado' }));
    assert.equal(await estoque(x), 1000);
    await reconciliacaoLimpa(x);
  });

  test('lançamento atrasado recusado: o estoque não baixa, nem no "Tentar de novo"; corrigida a data, sobe com o mesmo código', async () => {
    const x = await cenario();
    const a = ok(await lancar(x, corpoNovo(x, { kg: 300, data: '2027-06-10' })), 201);
    const atrasado = corpoNovo(x, { kg: 100, data: '2027-06-08' });
    assert.deepEqual(recusa(await lancar(x, atrasado)).slice(0, 2), [409, 'LANCAMENTO_DESATUALIZADO']);
    const denovo = await lancar(x, { ...atrasado, evento_anterior_id: a.evento.id });
    assert.deepEqual(recusa(denovo).slice(0, 2), [409, 'DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO']);
    assert.equal(denovo.json().details.baixa_gravada, undefined);
    assert.deepEqual([await estoque(x), await lancamentos(x), await baixas(x)], [700, 1, 1]);
    assert.deepEqual(await camadas(x), [600, 100]);
    await reconciliacaoLimpa(x);
    const data = '2027-06-12';
    ok(await lancar(x, { ...corpoNovo(x, { kg: 120, data, chave: atrasado.operation_id, anterior: a.evento.id }) }), 201);
    assert.equal(await estoque(x), 580);
  });

  test('falta estoque: nada é gravado (nem o lançamento)', async () => {
    const x = await cenario();
    const r = await lancar(x, corpoNovo(x, { kg: 5000, data: '2027-06-10' }));
    assert.deepEqual(recusa(r), [422, 'ESTOQUE_SALDO_INSUFICIENTE', 'saldo_lote_insuficiente']);
    assert.deepEqual([await estoque(x), await lancamentos(x), await baixas(x)], [1000, 0, 0]);
  });

  test('repetir o pedido devolve o mesmo lançamento e a mesma baixa; dois ao mesmo tempo também', async () => {
    const x = await cenario();
    const corpo = corpoNovo(x, { kg: 300, data: '2027-06-10' });
    const [a, b] = await Promise.all([lancar(x, corpo), lancar(x, corpo)]);
    assert.deepEqual([a.statusCode, b.statusCode].sort(), [200, 201], `${a.body}\n${b.body}`);
    const c = ok(await lancar(x, corpo));
    assert.equal(c.replay, true);
    assert.deepEqual([a, b].map((r) => [r.json().evento.id, r.json().saida.movimentacao.id]), [[c.evento.id, c.saida.movimentacao.id], [c.evento.id, c.saida.movimentacao.id]]);
    assert.deepEqual([await estoque(x), await lancamentos(x), await baixas(x)], [700, 1, 1]);
  });

  test('a sobra devolvida ao depósito na mesma gravação: baixa e devolução entram juntas', async () => {
    const x = await cenario();
    const a = ok(await lancar(x, corpoNovo(x, { kg: 300, data: '2027-06-05' })), 201);
    // Custo (R$ 2,10/kg) e quantidade com casas: antes, erro interno.
    const sobra = { sobra_medida_kg: 40.5, sobra_descartada_kg: 0, sobra_devolvida_estoque_kg: 40.5, vazio_dias: null, sobra_kg: 0 };
    const b = ok(await lancar(x, corpoNovo(x, { kg: 50, data: '2027-06-10', anterior: a.evento.id, extra: sobra })), 201);
    assert.deepEqual([b.devolucao.quantidade, b.devolucao.valor_unitario], [40.5, 2.1]);
    assert.equal(await estoque(x), 1000 - 300 - 50 + 40.5);
    await reconciliacaoLimpa(x);
    ok(await chamar('POST', `/suplementacao-eventos/${b.evento.id}/cancelamento`, x.token, { empresa_id: x.e.id, operation_id: op('canc'), motivo: 'lancei errado' }));
    assert.equal(await estoque(x), 700);
    await reconciliacaoLimpa(x);
  });

  test('a baixa de outro cocho ou de outra fazenda é recusada antes de gravar', async () => {
    const x = await cenario();
    const corpo = corpoNovo(x, { kg: 10, data: '2027-06-10' });
    assert.deepEqual(recusa(await lancar(x, { ...corpo, saida: { ...corpo.saida, ponto_suplementacao_id: 'outro' } })), [400, 'REQUEST_VALIDATION_FAILED', 'cocho_divergente']);
    assert.deepEqual(recusa(await lancar(x, { ...corpo, saida: { ...corpo.saida, empresa_id: 'outra' } })), [400, 'REQUEST_VALIDATION_FAILED', 'empresa_divergente']);
    assert.equal(await estoque(x), 1000);
  });
});

describe('cocho — formato antigo (dois pedidos) e as filas já guardadas', () => {
  test('o app antigo continua lançando; o app novo repetindo o mesmo código não baixa nem lança outra vez, e vice-versa', async () => {
    const x = await cenario();
    const o = { kg: 300, data: '2027-06-10' };
    const antigo = await lancarNoFormatoAntigo(x, o);
    const primeiro = ok(antigo.r, 201);
    const novo = ok(await lancar(x, corpoNovo(x, { ...o, chave: antigo.chave })));
    assert.deepEqual([novo.replay, novo.evento.id, novo.saida.movimentacao.id], [true, primeiro.evento.id, antigo.mov.id]);
    assert.deepEqual([await estoque(x), await lancamentos(x), await baixas(x)], [700, 1, 1]);

    const o2 = { kg: 50, data: '2027-06-12', anterior: primeiro.evento.id, chave: op() };
    const doNovo = ok(await lancar(x, corpoNovo(x, o2)), 201);
    const repetido = await lancarNoFormatoAntigo(x, { ...o2, statusDaBaixa: 200 });
    assert.equal(ok(repetido.r).evento.id, doNovo.evento.id);
    assert.deepEqual([await estoque(x), await lancamentos(x), await baixas(x)], [650, 2, 2]);
  });

  test('a fila antiga com a baixa já gravada sobe pelo pedido único sem baixar duas vezes', async () => {
    const x = await cenario();
    const chave = op();
    const o = { kg: 100, data: '2027-06-10', chave };
    const mov = ok(await chamar('POST', BAIXA, x.token, { operation_id: chave, ...corpoDaBaixa(x, o) }), 201).movimentacao;
    const r = ok(await lancar(x, corpoNovo(x, o)), 201);
    assert.equal(r.evento.movimentacao_estoque_id, mov.id);
    assert.deepEqual([await estoque(x), await baixas(x)], [900, 1]);
  });

  test('baixa gravada e lançamento recusado: a recusa avisa, e descartar devolve o estoque; o código não sobe mais', async () => {
    const x = await cenario();
    const a = ok(await lancar(x, corpoNovo(x, { kg: 300, data: '2027-06-10' })), 201);
    const antigo = await lancarNoFormatoAntigo(x, { kg: 100, data: '2027-06-08' });
    assert.equal(antigo.r.statusCode, 409, antigo.r.body);
    assert.equal(await estoque(x), 600, 'a baixa antiga ficou');
    const corpo = corpoNovo(x, { kg: 100, data: '2027-06-08', chave: antigo.chave, anterior: a.evento.id });
    const recusado = await lancar(x, corpo);
    assert.deepEqual([recusado.statusCode, recusado.json().code, recusado.json().details.baixa_gravada], [409, 'DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO', { movimentacao_id: antigo.mov.id, quantidade: 100 }]);

    const pedido = { empresa_id: x.e.id, operation_id: antigo.chave };
    const d = ok(await chamar('POST', DEVOLVER, x.token, pedido));
    assert.deepEqual([d.estorno.movimentacao_original_id, d.estorno.quantidade], [antigo.mov.id, 100]);
    assert.equal(await estoque(x), 700);
    assert.deepEqual(await camadas(x), [600, 100]);
    await reconciliacaoLimpa(x);
    assert.equal(ok(await chamar('POST', DEVOLVER, x.token, pedido)).replay, true);
    assert.equal(await estoque(x), 700, 'repetir não devolve de novo');
    // Nenhum formato grava o lançamento descartado (senão ele ficaria sem baixa).
    assert.deepEqual(recusa(await lancar(x, { ...corpo, evento: { ...corpo.evento, data_lancamento: '2027-06-12' } })), [409, 'SUPLEMENTACAO_REGISTRO_CANCELADO', 'saida_estornada']);
    assert.deepEqual(recusa(await lancar(x, { ...antigo.corpo, evento_anterior_id: a.evento.id, evento: { ...antigo.corpo.evento, data_lancamento: '2027-06-12' } })), [409, 'SUPLEMENTACAO_REGISTRO_CANCELADO', 'saida_estornada']);
    assert.deepEqual([await estoque(x), await lancamentos(x)], [700, 1]);
  });

  test('com registro depois no depósito, a devolução espera (só o último sai): recusa sem mexer em nada; excluído o de depois, volta', async () => {
    const x = await cenario();
    const chave = op();
    ok(await chamar('POST', BAIXA, x.token, { operation_id: chave, ...corpoDaBaixa(x, { kg: 850, data: '2027-06-08' }) }), 201);
    const depois = ok(await lancar(x, corpoNovo(x, { kg: 100, data: '2027-06-10' })), 201);
    const pedido = { empresa_id: x.e.id, operation_id: chave };
    assert.deepEqual(recusa(await chamar('POST', DEVOLVER, x.token, pedido)), [409, 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR', 'registro_posterior']);
    assert.equal(await estoque(x), 50);
    ok(await chamar('POST', `/suplementacao-eventos/${depois.evento.id}/cancelamento`, x.token, { empresa_id: x.e.id, operation_id: op('canc'), motivo: 'lancei errado' }));
    ok(await chamar('POST', DEVOLVER, x.token, pedido));
    assert.equal(await estoque(x), 1000);
    await reconciliacaoLimpa(x);
  });

  test('o que tem lançamento não se devolve por aqui, nem o que não tem baixa, nem o de outro cliente', async () => {
    const x = await cenario();
    const corpo = corpoNovo(x, { kg: 300, data: '2027-06-10' });
    ok(await lancar(x, corpo), 201);
    const devolver = (token, chave) => chamar('POST', DEVOLVER, token, { empresa_id: x.e.id, operation_id: chave });
    assert.deepEqual(recusa(await devolver(x.token, corpo.operation_id)), [409, 'SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO', 'lancamento_gravado']);
    assert.deepEqual(recusa(await devolver(x.token, op())), [409, 'SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO', 'sem_baixa']);
    const outro = await cenario();
    assert.equal((await devolver(outro.token, corpo.operation_id)).statusCode, 404);
    assert.equal(await estoque(x), 700);
  });
});
