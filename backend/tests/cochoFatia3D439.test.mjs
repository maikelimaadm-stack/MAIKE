/**
 * D-PROD-439 — cocho, fatia 3 (lançar em 2 passos): o ciclo anterior fecha com a sobra MEDIDA do
 * lançamento novo (`sobra_medida_kg`), nunca com a sobra que FICA (`sobra_kg`). Descarte e devolução
 * não são consumo. O lançamento antigo, sem a medida, fecha com `sobra_kg`, como antes.
 * PostgreSQL real + HTTP autenticado.
 *
 * Relógio de teste: MAIKE_TESTE_AGORA = 2027-06-15T15:00:00Z (12:00 em São Paulo) — o runner o
 * define; rodando este arquivo sozinho, o próprio arquivo fixa o mesmo instante.
 *
 * T3-01  E4 no comando: base 300, medida 40, descarte 30 (MOLHADO), fica 10 → o anterior fecha com
 *        40 (consumo 260); fechar com 10 (a que fica) é recusado e nada é gravado
 * T3-02  E4 no PATCH separado (fechado_por lançamento): 40 passa, 10 é recusado (`sobra_divergente`)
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

const COMANDO = '/suplementacao-eventos/comandos/lancamento-com-lotes';
const chamar = (method, url, token, payload) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const op = (p = 'op') => `${p}-${randomUUID()}`;
const ok = (r, status = 201) => {
  assert.equal(r.statusCode, status, r.body);
  return r.json();
};
const motivo = (r) => r.json().reason ?? r.json().details?.reason ?? null;

let seq = 0;
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  seq += 1;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const cocho = await prisma().pontoSuplementacao.create({
    data: { cliente_id: c, empresa_id: e.id, numero_ponto: `F3-${seq}-${randomUUID().slice(0, 6)}`, nome_ponto: `COCHO ${seq}`, categoria_ponto: 'COCHO' },
  });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { c, e, ponto: cocho.id, token: corpo.token };
};

const eventoBase = (x, { data, kg, ...extra }) => ({
  empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, ponto_nome: 'Cocho 1', area_id: 'area-1', area_ids: ['area-1'], data_lancamento: data,
  produto: 'Sal mineral', quantidade_total_kg: kg, dias_periodo: null, consumo_diario_grupo_kg: null, total_cabecas_afetadas: 10, ...extra,
});
const loteBase = (x, data) => ({
  empresa_id: x.e.id, lote_id: 'lote-a', lote_nome: 'A', data_lancamento: data, percentual_consumo_lote: 1, dias_periodo: null, dias_ativos_periodo: null,
  animal_dias_periodo: null, consumo_unitario_dia: null, consumo_por_cabeca_dia_kg: null, consumo_total_lote_periodo_kg: null,
});
const lancar = (x, { data, kg, evento = {}, anterior, fechamento, chave = op('lanc') }) =>
  chamar('POST', COMANDO, x.token, {
    operation_id: chave,
    evento: eventoBase(x, { data, kg, ...evento }),
    lotes: [loteBase(x, data)],
    ...(anterior !== undefined ? { evento_anterior_id: anterior } : {}),
    ...(fechamento !== undefined ? { fechamento_anterior: fechamento } : {}),
  });
const eventoDb = (id) => prisma().suplementacaoEvento.findUnique({ where: { id } });
const eventosDo = (x) => prisma().suplementacaoEvento.findMany({ where: { cliente_id: x.c } });

/** E4: o anterior (06-01) com base 300 (colocou 300, sem sobra herdada). */
const anteriorE4 = async (x) => {
  const a = ok(await lancar(x, { data: '2027-06-01', kg: 300, evento: { sobra_kg: 0 } }));
  const lotes = (await prisma().suplementacaoLote.findMany({ where: { cliente_id: x.c } })).filter((l) => l.dados?.suplementacao_evento_id === a.evento.id);
  assert.equal(lotes.length, 1);
  return { evento: a.evento, lote: lotes[0] };
};
/** E4: o novo (06-08) — medida 40, descartou 30 (MOLHADO), fica 10, colocou 275 (base nova 285). */
const NOVO_E4 = Object.freeze({ sobra_medida_kg: 40, sobra_descartada_kg: 30, sobra_motivo_descarte: 'MOLHADO', sobra_kg: 10 });
/** Fechamento do E4 com a sobra informada: consumo = 300 − sobra, em 7 dias. */
const patchE4 = (sobra) => {
  const consumo = 300 - sobra;
  return {
    sobra_kg: sobra, dias_periodo: 7, consumo_diario_grupo_kg: Math.round((consumo / 7) * 10000) / 10000,
    sobra_herdada_kg: 0, farol_consumo: 'dentro',
  };
};
const PATCH_LOTE = Object.freeze({
  dias_periodo: 7, consumo_unitario_dia: 1, consumo_por_cabeca_dia_kg: 0.1, consumo_total_lote_periodo_kg: 260, percentual_consumo_lote: 1, animal_dias_periodo: 70, dias_ativos_periodo: 7,
});
const fechamentoE4 = (a, sobra) => ({ evento_id: a.evento.id, patch_evento: patchE4(sobra), patches_lote: [{ id: a.lote.id, patch: { ...PATCH_LOTE } }] });

describe('D-PROD-439 — o ciclo fecha com a sobra MEDIDA do lançamento novo', () => {
  test('T3-01 E4 no comando: fecha com a medida 40 (consumo 260); com a que fica (10) é recusado e nada é gravado', async () => {
    const x = await cenario();
    const a = await anteriorE4(x);
    const total = (await eventosDo(x)).length;

    const chave = op('lanc');
    const errado = await lancar(x, { chave, data: '2027-06-08', kg: 275, evento: { ...NOVO_E4 }, anterior: a.evento.id, fechamento: fechamentoE4(a, 10) });
    assert.equal(errado.statusCode, 409, errado.body);
    assert.equal(motivo(errado), 'sobra_divergente');
    assert.equal((await eventosDo(x)).length, total, 'o lançamento novo não fica gravado');
    assert.equal((await eventoDb(a.evento.id)).dados.dias_periodo, null, 'o anterior continua aberto');

    const r = ok(await lancar(x, { chave, data: '2027-06-08', kg: 275, evento: { ...NOVO_E4 }, anterior: a.evento.id, fechamento: fechamentoE4(a, 40) }));
    assert.equal(r.fechamento, 'feito');
    const ant = (await eventoDb(a.evento.id)).dados;
    assert.equal(Number(ant.sobra_kg), 40, 'o anterior fecha com a sobra medida');
    assert.equal(ant.dias_periodo, 7);
    // Consumo do ciclo que fecha: 300 − 40 = 260 (e não 290); o novo herda os 10 que ficaram (base 285).
    assert.equal(Math.round(ant.consumo_diario_grupo_kg * 7), 260);
    const novo = (await eventoDb(r.evento.id)).dados;
    assert.equal(Number(novo.sobra_kg), 10);
    assert.equal(Number(novo.sobra_medida_kg), 40);
    assert.equal(Number(novo.sobra_kg) + Number(novo.quantidade_total_kg), 285);
  });

  test('T3-02 E4 no PATCH separado: 10 (a que fica) é recusado; 40 (a medida) fecha', async () => {
    const x = await cenario();
    const a = await anteriorE4(x);
    const r = ok(await lancar(x, { data: '2027-06-08', kg: 275, evento: { ...NOVO_E4 }, anterior: a.evento.id }));
    assert.equal(r.fechamento, 'nenhum');
    const url = `/suplementacao-eventos/${a.evento.id}`;
    const origem = { fechado_por_tipo: 'lancamento', fechado_por_evento_id: r.evento.id };
    const errado = await chamar('PATCH', url, x.token, { ...patchE4(10), ...origem });
    assert.equal(errado.statusCode, 409, errado.body);
    assert.equal(motivo(errado), 'sobra_divergente');
    assert.equal((await eventoDb(a.evento.id)).dados.dias_periodo, null);
    ok(await chamar('PATCH', url, x.token, { ...patchE4(40), ...origem }), 200);
    assert.equal(Number((await eventoDb(a.evento.id)).dados.sobra_kg), 40);
  });
});
