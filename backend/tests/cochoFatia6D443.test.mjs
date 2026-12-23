/**
 * D-PROD-443 — cocho, fatia 6: a sobra que o abastecimento tirou do cocho, no estoque e no custo.
 * PostgreSQL real + HTTP autenticado, montagem pelas rotas de sempre (entrada no depósito, baixa do cocho com a chave
 * do lançamento, comando de lançamento, PATCH de fechamento do anterior, cancelamento).
 *
 * Relógio de teste: MAIKE_TESTE_AGORA = 2027-06-15T15:00:00Z — o runner o define; rodando este arquivo sozinho, o
 * próprio arquivo fixa o mesmo instante.
 *
 * Exemplo E4 da missão: base 300 (o anterior colocou 300 a R$ 2/kg); o abastecimento novo mede 40, tira 30 e
 * deixa 10; colocou 275 → base nova 285; consumo do ciclo que fecha = 260.
 *
 * T6-01  E4 com DEVOLUÇÃO: os 30 kg voltam ao depósito da baixa anterior (Entrada `devolucao_suplementacao`, mesma
 *        chave, data do abastecimento, R$ 2/kg, do cocho); estoque 1000 − 300 − 275 + 30 = 455; o reenvio não devolve
 *        de novo; reconciliação limpa
 * T6-02  E4 com DESCARTE (MOLHADO): nenhum movimento; perda 30 kg × R$ 2 = R$ 60 no lançamento, do ciclo anterior;
 *        estoque 425
 * T6-03  Cancelar o lançamento com devolução: a devolução sai (estorno exato da camada) e a baixa volta; o estoque
 *        fica como antes do lançamento (700); o anterior reabre; reconciliação limpa
 * T6-04  Devolução já usada no depósito (outra baixa consumiu a camada) → cancelamento recusado
 *        (`devolucao_consumida`), nada muda
 * T6-05  Sem depósito (o anterior não baixou de depósito nenhum): a devolução só registra (`sem_deposito`) e a perda
 *        fica sem custo
 * T6-06  Os campos da perda e da devolução são do servidor: o corpo que os traz é recusado (400), nada é gravado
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

const chamar = (method, url, token, payload) => app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const qs = (obj) => '?' + new URLSearchParams(obj).toString();
const op = (p = 'op') => `${p}-${randomUUID()}`;
const ok = (r, status = 200) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
const razao = (r) => r.json().reason ?? r.json().details?.reason ?? null;

let seq = 0;
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const p = await prisma().produto.create({ data: { cliente_id: c, empresa_id: e.id, numero_produto: String(++seq + 3000), nome_produto: 'Sal mineral', unidade_principal_estoque: 'KG' } });
  const galpao = await prisma().localEstoque.create({ data: { cliente_id: c, numero_local: String(++seq + 7000), nome: 'Galpão' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  const token = corpo.token;
  const compra = ok(await chamar('GET', '/estoque/motivos-entrada', token)).items.find((m) => m.nome === 'Compra').id;
  return { c, e, p, galpao, token, compra, ponto: `ponto-${randomUUID().slice(0, 8)}` };
};

const entrar = async (x, kg, custo) =>
  ok(await chamar('POST', '/estoque/entradas', x.token, {
    empresa_id: x.e.id, operation_id: op(), motivo_id: x.compra, data_entrada: '2027-05-20',
    itens: [{ produto_id: x.p.id, local_estoque_id: x.galpao.id, unidade: 'KG', quantidade: kg, custo_unitario: custo }],
  }), 201);

const baixar = async (x, { kg, data, chave, ponto = x.ponto }) =>
  ok(await chamar('POST', '/movimentacoes-estoque/comandos/saida-suplementacao', x.token, {
    operation_id: chave, empresa_id: x.e.id, produto_id: x.p.id, local_origem_id: x.galpao.id, quantidade: kg, ponto_suplementacao_id: ponto, data_movimentacao: data,
  }), 201).movimentacao;

const lotesDoEvento = async (x, eventoId) =>
  (await prisma().suplementacaoLote.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' } })).filter((l) => l.dados?.suplementacao_evento_id === eventoId);
const evento = async (id) => (await prisma().suplementacaoEvento.findUnique({ where: { id } })).dados;
const mov = (id) => prisma().movimentacaoEstoque.findUnique({ where: { id } });
const estoqueAtual = async (x) => Number((await prisma().produto.findUnique({ where: { id: x.p.id } })).estoque_atual);
const poco = async (x) => {
  const camadas = await prisma().estoqueLoteNota.findMany({ where: { cliente_id: x.c, produto_id: x.p.id, local_estoque_id: x.galpao.id, status: 'Disponivel' } });
  return camadas.reduce((t, l) => t + Number(l.quantidade_disponivel), 0);
};
const reconciliacaoLimpa = async (x) => {
  const rec = ok(await chamar('GET', `/estoque-fisico/reconciliacao${qs({ empresa_id: x.e.id })}`, x.token));
  assert.deepEqual(rec.achados, [], JSON.stringify(rec).slice(0, 1500));
};

/**
 * Lançamento como o formulário: baixa do depósito (mesma chave, se `comDeposito`) → comando.
 * @param {any} x @param {{ kg: number, data: string, sobra?: Record<string, unknown>, anterior?: any, comDeposito?: boolean, chave?: string, extra?: Record<string, unknown> }} o
 */
const lancar = async (x, { kg, data, sobra = { sobra_kg: 0 }, anterior = null, comDeposito = true, chave = op('lanc'), extra = {} }) => {
  const movimentacao = comDeposito ? await baixar(x, { kg, data, chave }) : null;
  const corpo = {
    operation_id: chave,
    evento: {
      empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, ponto_nome: 'Cocho 1', area_id: 'area-1', area_ids: ['area-1'], data_lancamento: data,
      produto: 'Sal mineral', produto_id: x.p.id, quantidade_total_kg: kg, dias_periodo: null, consumo_diario_grupo_kg: null,
      total_cabecas_afetadas: 10, movimentacao_estoque_id: movimentacao?.id ?? null, custo_unitario_kg: movimentacao ? Number(movimentacao.valor_unitario) : null,
      ...sobra, ...extra,
    },
    lotes: [{ empresa_id: x.e.id, lote_id: 'lote-a', lote_nome: 'A', data_lancamento: data, percentual_consumo_lote: 1, dias_periodo: null, dias_ativos_periodo: null, animal_dias_periodo: null, consumo_unitario_dia: null, consumo_por_cabeca_dia_kg: null, consumo_total_lote_periodo_kg: null }],
    evento_anterior_id: anterior?.id ?? null,
  };
  const r = await chamar('POST', '/suplementacao-eventos/comandos/lancamento-com-lotes', x.token, corpo);
  return { r, mov: movimentacao, chave, corpo };
};

/** O fechamento do anterior que o formulário grava (PATCH com a sobra MEDIDA, D-PROD-439). */
const fecharAnterior = async (x, anterior, novo, { medida, custo }) => {
  ok(await chamar('PATCH', `/suplementacao-eventos/${anterior.id}`, x.token, {
    sobra_kg: medida, dias_periodo: 7, consumo_diario_grupo_kg: Number(((300 - medida) / 7).toFixed(4)), custo_unitario_kg: custo,
    custo_total_periodo: Number(((300 - medida) * (custo ?? 0)).toFixed(2)), sobra_herdada_kg: 0,
    sobra_final_camadas: custo === null ? [] : [{ kg: medida, custo_kg: custo }], farol_consumo: 'dentro',
    fechado_por_tipo: 'lancamento', fechado_por_evento_id: novo.id,
  }));
  for (const l of await lotesDoEvento(x, anterior.id)) {
    ok(await chamar('PATCH', `/suplementacao-lotes/${l.id}`, x.token, {
      dias_periodo: 7, consumo_unitario_dia: 1, consumo_por_cabeca_dia_kg: 0.1, consumo_total_lote_periodo_kg: 300 - medida, percentual_consumo_lote: 1, animal_dias_periodo: 70, dias_ativos_periodo: 7,
    }));
  }
};

const DEVOLVE = Object.freeze({ sobra_medida_kg: 40, sobra_devolvida_estoque_kg: 30, sobra_kg: 10 });
const DESCARTA = Object.freeze({ sobra_medida_kg: 40, sobra_descartada_kg: 30, sobra_motivo_descarte: 'MOLHADO', sobra_kg: 10 });

/** E4: 1000 kg a R$ 2 no galpão; o anterior (06-01) colocou 300; o novo (06-08) colocou 275 com a sobra informada. */
const e4 = async (x, sobra, { comDeposito = true } = {}) => {
  await entrar(x, '1000', '2');
  const a = await lancar(x, { kg: 300, data: '2027-06-01', comDeposito });
  const anterior = ok(a.r, 201).evento;
  const n = await lancar(x, { kg: 275, data: '2027-06-08', sobra, anterior, comDeposito });
  const novo = ok(n.r, 201);
  await fecharAnterior(x, anterior, novo.evento, { medida: 40, custo: comDeposito ? 2 : null });
  return { anterior, a, n, novo };
};

describe('D-PROD-443 — devolução e perda da sobra do cocho', () => {
  test('T6-01 E4 com devolução: 30 kg voltam ao depósito da baixa anterior, a R$ 2, com a mesma chave; reenvio não repete', async () => {
    const x = await cenario();
    const { anterior, a, n, novo } = await e4(x, DEVOLVE);

    // O movimento da devolução: Entrada `devolucao_suplementacao` no galpão, 30 kg a R$ 2, do cocho, com a chave do lançamento.
    assert.ok(novo.devolucao, 'a resposta traz a devolução');
    const d = await mov(novo.devolucao.movimentacao_id);
    assert.deepEqual(
      [d.tipo_movimentacao, d.tipo_detalhado, d.origem_sistema, d.local_estoque_destino, d.local_estoque_origem, d.ponto_suplementacao_id, d.lancamento_origem_id, d.status],
      ['Entrada', 'devolucao_suplementacao', 'suplementacao', x.galpao.id, null, x.ponto, n.chave, 'Ativa'],
    );
    assert.equal(Number(d.quantidade), 30);
    assert.equal(Number(d.valor_unitario), 2);
    assert.equal(Number(d.valor_total), 60);
    assert.equal(d.data_movimentacao.toISOString().slice(0, 10), '2027-06-08', 'na data do abastecimento');
    assert.match(d.numero_movimentacao, /^[0-9]+$/, 'numerado');
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: x.c, acao: 'create', entidade: 'MovimentacaoEstoque', entidade_id: d.id } }), 1);

    // O lançamento guarda a devolução (campos do servidor) e nenhuma perda.
    const N = await evento(novo.evento.id);
    assert.deepEqual(
      [N.devolucao_situacao, N.devolucao_movimentacao_id, N.devolucao_custo_kg, N.devolucao_valor, N.perda_descarte_kg],
      ['deposito', d.id, 2, 60, undefined],
    );
    // Consumo do ciclo que fechou: 300 − 40 = 260; o novo herda os 10 que ficaram (base 285).
    const P = await evento(anterior.id);
    assert.equal(Number(P.sobra_kg), 40);
    assert.equal(Math.round(P.consumo_diario_grupo_kg * 7), 260);
    assert.equal(Number(N.sobra_kg) + Number(N.quantidade_total_kg), 285);

    // Estoque: 1000 − 300 − 275 + 30 = 455 (cache e poço).
    assert.equal(await estoqueAtual(x), 455);
    assert.equal(await poco(x), 455);
    await reconciliacaoLimpa(x);

    // O reenvio (mesma chave, mesmo corpo) devolve a resposta gravada: não devolve de novo.
    const replay = ok(await chamar('POST', '/suplementacao-eventos/comandos/lancamento-com-lotes', x.token, n.corpo), 200);
    assert.equal(replay.replay, true);
    assert.equal(replay.devolucao.movimentacao_id, d.id);
    assert.equal(await estoqueAtual(x), 455);
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c, tipo_detalhado: 'devolucao_suplementacao' } }), 1);
    assert.ok(a.mov && n.mov);
  });

  test('T6-02 E4 com descarte: nenhum movimento; perda 30 kg × R$ 2 = R$ 60 do ciclo anterior; estoque 425', async () => {
    const x = await cenario();
    const { anterior, novo } = await e4(x, DESCARTA);
    assert.equal(novo.devolucao, null);
    const N = await evento(novo.evento.id);
    assert.deepEqual(
      [N.perda_descarte_kg, N.perda_custo_kg, N.perda_valor, N.perda_ciclo_evento_id, N.sobra_motivo_descarte, N.devolucao_situacao],
      [30, 2, 60, anterior.id, 'MOLHADO', undefined],
    );
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c, tipo_detalhado: 'devolucao_suplementacao' } }), 0);
    // O descarte não é consumo: o ciclo anterior consumiu 260 (300 − 40 medidos), não 290.
    assert.equal(Math.round((await evento(anterior.id)).consumo_diario_grupo_kg * 7), 260);
    assert.equal(await estoqueAtual(x), 425);
    await reconciliacaoLimpa(x);
  });

  test('T6-03 cancelar o lançamento com devolução: a devolução sai, a baixa volta, o estoque fica como antes (700), o anterior reabre', async () => {
    const x = await cenario();
    const { anterior, n, novo } = await e4(x, DEVOLVE);
    assert.equal(await estoqueAtual(x), 455);

    const corpo = ok(await chamar('POST', `/suplementacao-eventos/${novo.evento.id}/cancelamento`, x.token, { empresa_id: x.e.id, operation_id: op('canc'), motivo: 'lançado errado' }));
    assert.equal(corpo.evento.situacao, 'cancelado');
    assert.equal(corpo.periodo_reaberto.evento_id, anterior.id);
    assert.ok(corpo.estorno_devolucao, 'a resposta traz o estorno da devolução');

    const d = await mov(novo.devolucao.movimentacao_id);
    const estornoD = await mov(corpo.estorno_devolucao.movimentacao_estorno_id);
    assert.deepEqual([d.status, d.movimento_filho_id], ['Estornada', estornoD.id]);
    assert.deepEqual(
      [estornoD.tipo_movimentacao, estornoD.tipo_detalhado, estornoD.origem_sistema, estornoD.movimento_pai_id, estornoD.local_estoque_origem],
      ['Saída', 'estorno_devolucao_suplementacao', 'suplementacao', d.id, x.galpao.id],
    );
    assert.equal(estornoD.valor_total.toString(), d.valor_total.toString());
    assert.match(estornoD.numero_movimentacao, /^[0-9]+$/);
    const m = await mov(n.mov.id);
    assert.equal(m.status, 'Estornada', 'a baixa do lançamento também volta');
    assert.equal((await evento(novo.evento.id)).cancelamento.devolucao_estorno_id, estornoD.id);

    // 1000 − 300 (o anterior continua) = 700.
    assert.equal(await estoqueAtual(x), 700);
    assert.equal(await poco(x), 700);
    assert.equal((await evento(anterior.id)).dias_periodo, null, 'o anterior reabriu');
    await reconciliacaoLimpa(x);
  });

  test('T6-04 a devolução já foi usada no depósito → cancelamento recusado (devolucao_consumida), nada muda', async () => {
    const x = await cenario();
    await entrar(x, '600', '2');
    const a = await lancar(x, { kg: 300, data: '2027-06-01' });
    const anterior = ok(a.r, 201).evento;
    const n = await lancar(x, { kg: 275, data: '2027-06-08', sobra: DEVOLVE, anterior });
    const novo = ok(n.r, 201);
    await fecharAnterior(x, anterior, novo.evento, { medida: 40, custo: 2 });
    // Sobram 25 da compra + 30 devolvidos = 55; outro cocho tira 50 (passa pela camada da devolução).
    await baixar(x, { kg: 50, data: '2027-06-09', chave: op('outro'), ponto: `outro-${randomUUID().slice(0, 6)}` });
    assert.equal(await estoqueAtual(x), 5);

    const antes = JSON.stringify(await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' }, select: { id: true, status: true } }));
    const r = await chamar('POST', `/suplementacao-eventos/${novo.evento.id}/cancelamento`, x.token, { empresa_id: x.e.id, operation_id: op('canc'), motivo: 'lançado errado' });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO');
    assert.equal(razao(r), 'devolucao_consumida');
    assert.equal(JSON.stringify(await prisma().movimentacaoEstoque.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' }, select: { id: true, status: true } })), antes);
    assert.equal((await evento(novo.evento.id)).situacao, undefined);
    assert.equal(await estoqueAtual(x), 5);
  });

  test('T6-05 sem depósito: a devolução só registra (sem_deposito) e a perda fica sem custo', async () => {
    const x = await cenario();
    const dev = await e4(x, DEVOLVE, { comDeposito: false });
    assert.equal(dev.novo.devolucao, null);
    const N = await evento(dev.novo.evento.id);
    assert.deepEqual([N.devolucao_situacao, N.devolucao_movimentacao_id, N.devolucao_custo_kg, N.devolucao_valor], ['sem_deposito', null, null, null]);
    assert.equal(await prisma().movimentacaoEstoque.count({ where: { cliente_id: x.c, tipo_movimentacao: { not: undefined }, tipo_detalhado: 'devolucao_suplementacao' } }), 0);
    assert.equal(await estoqueAtual(x), 1000, 'sem depósito, nada sai nem volta');

    const y = await cenario();
    const des = await e4(y, DESCARTA, { comDeposito: false });
    const M = await evento(des.novo.evento.id);
    assert.deepEqual([M.perda_descarte_kg, M.perda_custo_kg, M.perda_valor, M.perda_ciclo_evento_id], [30, null, null, des.anterior.id]);
  });

  test('B-15 sobra medida maior que o que havia no cocho → 400, nada é gravado e o depósito não ganha saldo; a sobra inteira passa', async () => {
    const x = await cenario();
    await entrar(x, '1000', '2');
    const a = ok((await lancar(x, { kg: 100, data: '2027-06-05' })).r, 201).evento;
    const antes = await estoqueAtual(x);
    const demais = await lancar(x, { kg: 50, data: '2027-06-12', anterior: a, comDeposito: false, sobra: { sobra_medida_kg: 400, sobra_devolvida_estoque_kg: 400, sobra_kg: 0 } });
    assert.deepEqual([demais.r.statusCode, demais.r.json().details?.reason ?? demais.r.json().reason], [400, 'sobra_maior_que_o_cocho'], demais.r.body);
    assert.equal(await estoqueAtual(x), antes);
    ok((await lancar(x, { kg: 50, data: '2027-06-12', anterior: a, comDeposito: false, sobra: { sobra_medida_kg: 100, sobra_devolvida_estoque_kg: 100, sobra_kg: 0 } })).r, 201);
    assert.equal(await estoqueAtual(x), antes + 100);
  });

  test('T6-06 os campos da perda e da devolução são do servidor: o corpo que os traz é recusado, nada é gravado', async () => {
    const x = await cenario();
    for (const campo of ['perda_valor', 'devolucao_movimentacao_id', 'devolucao_situacao']) {
      const { r } = await lancar(x, { kg: 100, data: '2027-06-01', comDeposito: false, extra: { [campo]: campo === 'perda_valor' ? 1 : 'x' } });
      assert.equal(r.statusCode, 400, r.body);
      assert.equal(r.json().code, 'CAMPO_RESERVADO_CANCELAMENTO');
    }
    assert.equal(await prisma().suplementacaoEvento.count({ where: { cliente_id: x.c } }), 0);
  });
});
