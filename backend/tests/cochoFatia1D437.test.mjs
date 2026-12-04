/**
 * D-PROD-437 — cocho, fatia 1 (dados): campos novos da sobra no lançamento, gravação única do
 * lançamento com o fechamento do período anterior, datas do lançamento e campos novos da leitura
 * de cocho. PostgreSQL real + HTTP autenticado.
 *
 * Relógio de teste: MAIKE_TESTE_AGORA = 2027-06-15T15:00:00Z (12:00 em São Paulo) — o runner o
 * define; rodando este arquivo sozinho, o próprio arquivo fixa o mesmo instante.
 *
 * T1-01..T1-08  campos novos do lançamento (sobra medida, descarte, devolução, cocho vazio…)
 * T1-09..T1-16  gravação única: lançamento + fechamento do anterior na mesma transação
 * T1-17..T1-21  datas do lançamento (futura, anterior ao último abastecimento, atrasado, outro tenant)
 * T1-22..T1-26  leitura de cocho: campos novos, recusas, leitura antiga, colunas novas no banco (T1-27 fica para a fatia 4)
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
/** field/reason ficam no topo do erro quando os dois vêm; o resto em `details`. */
const campo = (r) => r.json().field ?? r.json().details?.field ?? null;
const motivo = (r) => r.json().reason ?? r.json().details?.reason ?? null;
const recusa400 = (r, reason, field) => {
  assert.equal(r.statusCode, 400, r.body);
  assert.equal(r.json().code, 'REQUEST_VALIDATION_FAILED', r.body);
  assert.equal(motivo(r), reason, r.body);
  if (field !== undefined) assert.equal(campo(r), field, r.body);
};
const naoGravou = (r) => assert.ok(r.statusCode >= 400 && r.statusCode < 500, `esperava recusa 4xx, veio ${r.statusCode}: ${r.body}`);

let seq = 0;
/** Tenant administrador com uma fazenda (fuso São Paulo) e um cocho. */
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  seq += 1;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const cocho = await prisma().pontoSuplementacao.create({
    data: { cliente_id: c, empresa_id: e.id, numero_ponto: `F1-${seq}-${randomUUID().slice(0, 6)}`, nome_ponto: `COCHO ${seq}`, categoria_ponto: 'COCHO' },
  });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { adm, c, e, cocho, token: corpo.token, ponto: cocho.id };
};

/** Evento como o formulário manda (sem estoque: o comando não exige a baixa). */
const eventoBase = (x, { data = '2027-06-10', kg = 50, ponto = x.ponto, ...extra } = {}) => ({
  empresa_id: x.e.id, ponto_suplementacao_id: ponto, ponto_nome: 'Cocho 1', area_id: 'area-1', area_ids: ['area-1'], data_lancamento: data,
  produto: 'Sal mineral', quantidade_total_kg: kg, dias_periodo: null, consumo_diario_grupo_kg: null, total_cabecas_afetadas: 10, ...extra,
});
const loteBase = (x, data) => ({
  empresa_id: x.e.id, lote_id: 'lote-a', lote_nome: 'A', data_lancamento: data, percentual_consumo_lote: 1, dias_periodo: null, dias_ativos_periodo: null,
  animal_dias_periodo: null, consumo_unitario_dia: null, consumo_por_cabeca_dia_kg: null, consumo_total_lote_periodo_kg: null,
});

/**
 * Corpo do comando.
 * @param {any} x
 * @param {{ evento?: Record<string, unknown>, data?: string, ponto?: string, chave?: string, anterior?: string|null, fechamento?: any, semLotes?: boolean }} o
 */
const corpoComando = (x, { evento = {}, data = '2027-06-10', ponto = x.ponto, chave = op('lanc'), anterior, fechamento, semLotes = false } = {}) => ({
  operation_id: chave,
  evento: eventoBase(x, { data, ponto, ...evento }),
  lotes: semLotes ? [] : [loteBase(x, data)],
  ...(anterior !== undefined ? { evento_anterior_id: anterior } : {}),
  ...(fechamento !== undefined ? { fechamento_anterior: fechamento } : {}),
});
const lancar = (x, o) => chamar('POST', COMANDO, x.token, corpoComando(x, o));

const eventosDo = (x) => prisma().suplementacaoEvento.findMany({ where: { cliente_id: x.c }, orderBy: { createdAt: 'asc' } });
const eventoDb = (id) => prisma().suplementacaoEvento.findUnique({ where: { id } });
const lotesDoEvento = async (x, eventoId) =>
  (await prisma().suplementacaoLote.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' } })).filter((l) => l.dados?.suplementacao_evento_id === eventoId);
const recibo = (x, chave) => prisma().operacaoIdempotente.findFirst({ where: { cliente_id: x.c, operation_key: chave } });

/** Conjunto válido dos campos novos: medida 10 = 2 descartados + 3 devolvidos + 5 que ficam. */
const CAMPOS_VALIDOS = Object.freeze({
  sobra_medida_kg: 10,
  sobra_descartada_kg: 2,
  sobra_motivo_descarte: 'MOFADO',
  sobra_devolvida_estoque_kg: 3,
  sobra_kg: 5,
  cocho_precisa: 'LIMPAR',
  dias_ate_voltar: 3,
  quantidade_sugerida_kg: 40,
});

describe('D-PROD-437 — campos novos do lançamento', () => {
  test('T1-01 aceita o conjunto válido e grava todos os campos no evento', async () => {
    const x = await cenario();
    const corpo = ok(await lancar(x, { evento: { ...CAMPOS_VALIDOS } }));
    for (const [k, v] of Object.entries(CAMPOS_VALIDOS)) assert.equal(corpo.evento[k], v, `resposta: ${k}`);
    const banco = await eventoDb(corpo.evento.id);
    for (const [k, v] of Object.entries(CAMPOS_VALIDOS)) assert.equal(banco.dados[k], v, `banco: ${k}`);
  });

  test('T1-02 cocho vazio: medida 0 + vazio_dias é aceito (sobra_kg 0); dias_ate_voltar e cocho_precisa sozinhos também', async () => {
    const x = await cenario();
    const vazio = ok(await lancar(x, { evento: { sobra_medida_kg: 0, vazio_dias: 2, cocho_precisa: 'CONSERTAR' } }));
    assert.equal(vazio.evento.vazio_dias, 2);
    assert.equal(Number(vazio.evento.sobra_kg), 0);
    assert.equal(Number((await eventoDb(vazio.evento.id)).dados.sobra_kg), 0);
    const y = await cenario();
    const sozinhos = ok(await lancar(y, { evento: { sobra_kg: 0, cocho_precisa: 'NADA', dias_ate_voltar: 366, quantidade_sugerida_kg: 0 } }));
    assert.equal(sozinhos.evento.dias_ate_voltar, 366);
  });

  test('T1-03 sem sobra_kg, o servidor grava sobra_kg = medida − descartada − devolvida', async () => {
    const x = await cenario();
    const semSobra = { ...CAMPOS_VALIDOS };
    delete semSobra.sobra_kg;
    const corpo = ok(await lancar(x, { evento: { ...semSobra, sobra_medida_kg: 12.5, sobra_descartada_kg: 2.25, sobra_devolvida_estoque_kg: 0.25 } }));
    assert.ok(Math.abs(Number(corpo.evento.sobra_kg) - 10) < 1e-6, `sobra_kg na resposta: ${corpo.evento.sobra_kg}`);
    const banco = await eventoDb(corpo.evento.id);
    assert.ok(Math.abs(Number(banco.dados.sobra_kg) - 10) < 1e-6, `sobra_kg no banco: ${banco.dados.sobra_kg}`);
  });

  test('T1-04 recusas de regra: excede_sobra_medida, sobra_inconsistente, motivo obrigatório, requer_sobra_medida, vazio_com_sobra — nada gravado', async () => {
    const x = await cenario();
    const casos = [
      [{ sobra_medida_kg: 5, sobra_descartada_kg: 3, sobra_motivo_descarte: 'MOLHADO', sobra_devolvida_estoque_kg: 3 }, 'excede_sobra_medida'],
      [{ sobra_medida_kg: 10, sobra_descartada_kg: 2, sobra_motivo_descarte: 'SUJO', sobra_kg: 9 }, 'sobra_inconsistente'],
      [{ sobra_medida_kg: 10, sobra_descartada_kg: 2, sobra_kg: 8 }, 'required', 'sobra_motivo_descarte'],
      [{ sobra_descartada_kg: 2, sobra_motivo_descarte: 'EMPEDRADO', sobra_kg: 0 }, 'requer_sobra_medida'],
      [{ sobra_devolvida_estoque_kg: 1, sobra_kg: 0 }, 'requer_sobra_medida'],
      [{ sobra_motivo_descarte: 'SUJO', sobra_kg: 0 }, 'requer_sobra_medida'],
      [{ vazio_dias: 2, sobra_kg: 0 }, 'requer_sobra_medida'],
      [{ sobra_medida_kg: 4, vazio_dias: 1, sobra_kg: 4 }, 'vazio_com_sobra'],
    ];
    for (const [extra, reason, field] of casos) {
      const r = await lancar(x, { evento: extra });
      recusa400(r, reason, field);
    }
    assert.equal((await eventosDo(x)).length, 0);
    assert.equal(await prisma().operacaoIdempotente.count({ where: { cliente_id: x.c } }), 0);
  });

  test('T1-05 recusas de enum, tipo e faixa', async () => {
    const x = await cenario();
    const casos = [
      [{ sobra_medida_kg: 10, sobra_descartada_kg: 2, sobra_motivo_descarte: 'CHUVA', sobra_kg: 8 }, 'enum', 'sobra_motivo_descarte'],
      [{ cocho_precisa: 'PINTAR' }, 'enum', 'cocho_precisa'],
      [{ sobra_medida_kg: '10', sobra_kg: 10 }, 'type', 'sobra_medida_kg'],
      [{ quantidade_sugerida_kg: 'muito' }, 'type', 'quantidade_sugerida_kg'],
      [{ sobra_medida_kg: -1 }, 'range', 'sobra_medida_kg'],
      [{ dias_ate_voltar: 0 }, 'range', 'dias_ate_voltar'],
      [{ dias_ate_voltar: 367 }, 'range', 'dias_ate_voltar'],
      [{ sobra_medida_kg: 0, vazio_dias: 400, sobra_kg: 0 }, 'range', 'vazio_dias'],
    ];
    for (const [extra, reason, field] of casos) recusa400(await lancar(x, { evento: extra }), reason, field);
    assert.equal((await eventosDo(x)).length, 0);
  });

  test('T1-06 registro sem os campos novos continua passando (como antes)', async () => {
    const x = await cenario();
    const corpo = ok(await lancar(x, { evento: { sobra_kg: 3 } }));
    assert.equal(Number(corpo.evento.sobra_kg), 3);
    const banco = await eventoDb(corpo.evento.id);
    for (const k of ['sobra_medida_kg', 'sobra_descartada_kg', 'sobra_motivo_descarte', 'sobra_devolvida_estoque_kg', 'vazio_dias']) {
      assert.ok(banco.dados[k] === undefined || banco.dados[k] === null, `${k} não devia aparecer: ${banco.dados[k]}`);
    }
    // Campos novos com null explícito = registro antigo.
    ok(await lancar(x, { data: '2027-06-11', evento: { sobra_kg: 0, sobra_medida_kg: null, sobra_descartada_kg: null, vazio_dias: null, cocho_precisa: null } }));
  });

  test('T1-07 POST genérico também normaliza (sobra_kg preenchido) e recusa (excede_sobra_medida)', async () => {
    const x = await cenario();
    const r = await chamar('POST', '/suplementacao-eventos', x.token, eventoBase(x, { sobra_medida_kg: 8, sobra_descartada_kg: 2, sobra_motivo_descarte: 'SUJO' }));
    const criado = ok(r);
    assert.ok(Math.abs(Number(criado.sobra_kg) - 6) < 1e-6, `sobra_kg: ${criado.sobra_kg}`);
    const recusa = await chamar('POST', '/suplementacao-eventos', x.token, eventoBase(x, { data: '2027-06-11', sobra_medida_kg: 1, sobra_descartada_kg: 2, sobra_motivo_descarte: 'SUJO' }));
    recusa400(recusa, 'excede_sobra_medida');
    assert.equal((await eventosDo(x)).length, 1);
  });

  test('T1-08 recusa no comando desfaz a reserva da chave: o reenvio com a MESMA chave e campos corrigidos é aceito', async () => {
    const x = await cenario();
    const chave = op('lanc');
    recusa400(await lancar(x, { chave, evento: { sobra_medida_kg: 10, sobra_descartada_kg: 2, sobra_kg: 8 } }), 'required', 'sobra_motivo_descarte');
    assert.equal(await recibo(x, chave), null);
    const corpo = ok(await lancar(x, { chave, evento: { sobra_medida_kg: 10, sobra_descartada_kg: 2, sobra_motivo_descarte: 'SUJO', sobra_kg: 8 } }));
    assert.equal(corpo.replay, false);
  });
});

/** Anterior A (06-01, aberto, 1 lote) no cocho. */
const anteriorAberto = async (x, { data = '2027-06-01', ponto = x.ponto } = {}) => {
  const a = ok(await lancar(x, { data, ponto, evento: { sobra_kg: 0 } }));
  const lotes = await lotesDoEvento(x, a.evento.id);
  assert.equal(lotes.length, 1);
  return { evento: a.evento, lote: lotes[0] };
};
const PATCH_LOTE = Object.freeze({
  dias_periodo: 4, consumo_unitario_dia: 1, consumo_por_cabeca_dia_kg: 0.1, consumo_total_lote_periodo_kg: 20, percentual_consumo_lote: 0.9, animal_dias_periodo: 40, dias_ativos_periodo: 4,
});
const patchEvento = (sobra, extra = {}) => ({
  sobra_kg: sobra, dias_periodo: 4, consumo_diario_grupo_kg: 6, custo_unitario_kg: 2.5, custo_total_periodo: 50,
  sobra_herdada_kg: 0, sobra_final_camadas: [{ kg: sobra, custo_kg: 2.5 }], farol_consumo: 'dentro', ...extra,
});
const fechamento = (a, { patch = patchEvento(10), lotes } = {}) => ({
  evento_id: a.evento.id,
  patch_evento: patch,
  patches_lote: lotes ?? [{ id: a.lote.id, patch: { ...PATCH_LOTE } }],
});
/** Novo B (06-05): medida 10 − 2 descartados − 3 devolvidos = 5 que ficam. D-PROD-439: o anterior fecha com a MEDIDA (10). */
const NOVO = Object.freeze({ ...CAMPOS_VALIDOS });

describe('D-PROD-437 — gravação única do lançamento com o fechamento do anterior', () => {
  test('T1-09 com fechamento_anterior: anterior fechado por este lançamento e os lotes dele recebem o patch, numa resposta só', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    const r = ok(await lancar(x, { data: '2027-06-05', anterior: a.evento.id, evento: { ...NOVO }, fechamento: fechamento(a) }));
    assert.equal(r.fechamento, 'feito');
    assert.equal(r.replay, false);
    const novoId = r.evento.id;
    const ant = await eventoDb(a.evento.id);
    assert.equal(ant.dados.dias_periodo, 4);
    assert.equal(Number(ant.dados.sobra_kg), 10);
    // D-PROD-440: o consumo do ciclo é do servidor (rateio pelas passagens): base 50 − sobra medida 10 = 40 kg em 4 dias.
    assert.equal(ant.dados.consumo_diario_grupo_kg, 10);
    assert.equal(ant.dados.farol_consumo, 'dentro', 'sem esperado nas passagens: o farol fica o do app');
    assert.equal(ant.dados.fechado_por_tipo, 'lancamento');
    assert.equal(ant.dados.fechado_por_evento_id, novoId);
    const [lote] = await lotesDoEvento(x, a.evento.id);
    // D-PROD-440: a linha recebe o patch, com o rateio pelas passagens por cima (uma passagem só: os 40 kg do ciclo).
    const esperadoLote = { ...PATCH_LOTE, consumo_total_lote_periodo_kg: 40, percentual_consumo_lote: 1 };
    for (const [k, v] of Object.entries(esperadoLote)) {
      if (k === 'consumo_por_cabeca_dia_kg' || k === 'animal_dias_periodo') continue;
      assert.equal(lote.dados[k], v, `lote: ${k}`);
    }
    // Auditoria de update do anterior e do lote, como os PATCHs fazem.
    const updates = await prisma().auditLog.findMany({ where: { cliente_id: x.c, acao: 'update' } });
    assert.ok(updates.some((u) => u.entidade === 'SuplementacaoEvento' && u.entidade_id === a.evento.id), 'audit do evento anterior');
    assert.ok(updates.some((u) => u.entidade === 'SuplementacaoLote' && u.entidade_id === a.lote.id), 'audit do lote anterior');
  });

  test('T1-10 o servidor força a origem do fechamento (fechado_por_tipo/evento_id que vierem são ignorados)', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    const patch = patchEvento(10, { fechado_por_tipo: 'movimentacao_gado', fechado_por_evento_id: 'outro-evento-qualquer' });
    const r = ok(await lancar(x, { data: '2027-06-05', anterior: a.evento.id, evento: { ...NOVO }, fechamento: fechamento(a, { patch }) }));
    assert.equal(r.fechamento, 'feito');
    const ant = await eventoDb(a.evento.id);
    assert.equal(ant.dados.fechado_por_tipo, 'lancamento');
    assert.equal(ant.dados.fechado_por_evento_id, r.evento.id);
  });

  test('T1-11 patch inválido desfaz TUDO (nem o evento novo, nem a baixa da chave); o reenvio com a mesma chave e o patch certo é aceito', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    // Outro evento (outro cocho) com lote: o lote dele não pode ser fechado por este lançamento.
    const outroCocho = `ponto-${randomUUID().slice(0, 8)}`;
    const outro = await anteriorAberto(x, { ponto: outroCocho });
    const antesA = (await eventoDb(a.evento.id)).dados;
    const antesLote = (await lotesDoEvento(x, a.evento.id))[0].dados;
    const antesOutroLote = outro.lote.dados;
    const totalAntes = (await eventosDo(x)).length;

    const invalidos = [
      ['campo fora da lista no evento', fechamento(a, { patch: patchEvento(10, { quantidade_total_kg: 99 }) })],
      ['sobra_kg divergente da sobra do novo', fechamento(a, { patch: patchEvento(7) })],
      // D-PROD-439: o ciclo fecha com a sobra MEDIDA (10), nunca com a que fica (5).
      ['sobra que fica no lugar da medida', fechamento(a, { patch: patchEvento(5) })],
      ['sem dias_periodo', fechamento(a, { patch: patchEvento(10, { dias_periodo: null }) })],
      ['dias_periodo zero', fechamento(a, { patch: patchEvento(10, { dias_periodo: 0 }) })],
      ['lote de outro evento', fechamento(a, { lotes: [{ id: outro.lote.id, patch: { ...PATCH_LOTE } }] })],
      ['campo fora da lista no lote', fechamento(a, { lotes: [{ id: a.lote.id, patch: { ...PATCH_LOTE, lote_id: 'lote-b' } }] })],
      ['tipo errado no lote', fechamento(a, { lotes: [{ id: a.lote.id, patch: { ...PATCH_LOTE, dias_periodo: '4' } }] })],
    ];
    const chave = op('lanc');
    for (const [nome, fech] of invalidos) {
      const r = await lancar(x, { chave, data: '2027-06-05', anterior: a.evento.id, evento: { ...NOVO }, fechamento: fech });
      naoGravou(r);
      assert.equal((await eventosDo(x)).length, totalAntes, `${nome}: evento novo não pode ficar gravado`);
      assert.equal(await recibo(x, chave), null, `${nome}: a chave não pode ficar baixada`);
      assert.deepEqual((await eventoDb(a.evento.id)).dados, antesA, `${nome}: anterior intacto`);
      assert.deepEqual((await lotesDoEvento(x, a.evento.id))[0].dados, antesLote, `${nome}: lote do anterior intacto`);
      assert.deepEqual((await lotesDoEvento(x, outro.evento.id))[0].dados, antesOutroLote, `${nome}: lote do outro evento intacto`);
    }

    const certo = ok(await lancar(x, { chave, data: '2027-06-05', anterior: a.evento.id, evento: { ...NOVO }, fechamento: fechamento(a) }));
    assert.equal(certo.replay, false);
    assert.equal(certo.fechamento, 'feito');
    assert.equal((await eventoDb(a.evento.id)).dados.fechado_por_evento_id, certo.evento.id);
  });

  test('T1-12 fechamento_anterior sem evento_anterior_id (ou com outro id) → 400 fechamento_sem_anterior, nada gravado', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    recusa400(await lancar(x, { data: '2027-06-05', evento: { ...NOVO }, fechamento: fechamento(a) }), 'fechamento_sem_anterior');
    const fech = { ...fechamento(a), evento_id: 'evento-que-nao-e-o-anterior' };
    recusa400(await lancar(x, { data: '2027-06-05', anterior: a.evento.id, evento: { ...NOVO }, fechamento: fech }), 'fechamento_sem_anterior');
    assert.equal((await eventosDo(x)).length, 1);
    assert.equal((await eventoDb(a.evento.id)).dados.dias_periodo, null);
  });

  test("T1-13 anterior já fechado → 'ja_fechado' e o anterior (e os lotes) não mudam", async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    // D-PROD-440: o PATCH de fechamento pela movimentação do gado vem de app antigo → 409 "Atualize o app", nada gravado.
    const antigo = await chamar('PATCH', `/suplementacao-eventos/${a.evento.id}`, x.token, { ...patchEvento(1), fechado_por_tipo: 'movimentacao_gado' });
    assert.equal(antigo.statusCode, 409, antigo.body);
    assert.equal(antigo.json().details?.reason ?? antigo.json().reason, 'app_desatualizado');
    assert.match(antigo.json().message, /Atualize o app/);
    // A, fechado pela movimentação ANTES da fatia 4 (como ficou no banco).
    const ev = await eventoDb(a.evento.id);
    await prisma().suplementacaoEvento.update({ where: { id: ev.id }, data: { dados: { ...ev.dados, ...patchEvento(1), fechado_por_tipo: 'movimentacao_gado' } } });
    const antes = (await eventoDb(a.evento.id)).dados;
    const antesLote = (await lotesDoEvento(x, a.evento.id))[0].dados;
    const r = ok(await lancar(x, { data: '2027-06-05', anterior: a.evento.id, evento: { ...NOVO }, fechamento: fechamento(a) }));
    assert.equal(r.fechamento, 'ja_fechado');
    assert.deepEqual((await eventoDb(a.evento.id)).dados, antes);
    assert.equal(antes.fechado_por_tipo, 'movimentacao_gado');
    assert.deepEqual((await lotesDoEvento(x, a.evento.id))[0].dados, antesLote);
  });

  test('T1-14 replay com a mesma chave → replay true, mesmo evento, nada regravado', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    const corpo = corpoComando(x, { data: '2027-06-05', anterior: a.evento.id, evento: { ...NOVO }, fechamento: fechamento(a) });
    const primeiro = ok(await chamar('POST', COMANDO, x.token, corpo));
    assert.equal(primeiro.fechamento, 'feito');
    const retrato = async () => ({
      eventos: (await eventosDo(x)).map((e) => [e.id, e.dados, e.updatedAt.toISOString()]),
      lotes: (await prisma().suplementacaoLote.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' } })).map((l) => [l.id, l.dados, l.updatedAt.toISOString()]),
      auditoria: await prisma().auditLog.count({ where: { cliente_id: x.c } }),
      recibos: await prisma().operacaoIdempotente.count({ where: { cliente_id: x.c } }),
    });
    const antes = await retrato();
    const segundo = ok(await chamar('POST', COMANDO, x.token, corpo), 200);
    assert.equal(segundo.replay, true);
    assert.equal(segundo.evento.id, primeiro.evento.id);
    assert.deepEqual(await retrato(), antes);
  });

  test("T1-15 sem fechamento_anterior o comando funciona como hoje → fechamento 'nenhum', anterior continua aberto", async () => {
    const x = await cenario();
    const a = await anteriorAberto(x);
    const r = ok(await lancar(x, { data: '2027-06-05', anterior: a.evento.id, evento: { sobra_kg: 2 } }));
    assert.equal(r.fechamento, 'nenhum');
    assert.equal((await eventoDb(a.evento.id)).dados.dias_periodo, null);
    // O PATCH separado continua fechando como antes.
    ok(await chamar('PATCH', `/suplementacao-eventos/${a.evento.id}`, x.token, { ...patchEvento(2), fechado_por_tipo: 'lancamento', fechado_por_evento_id: r.evento.id }), 200);
  });

  test('T1-16 erro de data também desfaz o fechamento: nada do anterior muda', async () => {
    const x = await cenario();
    const a = await anteriorAberto(x, { data: '2027-06-10' });
    const antes = (await eventoDb(a.evento.id)).dados;
    const r = await lancar(x, { data: '2027-06-05', anterior: a.evento.id, evento: { ...NOVO }, fechamento: fechamento(a) });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO');
    assert.deepEqual((await eventoDb(a.evento.id)).dados, antes);
    assert.equal((await eventosDo(x)).length, 1);
  });
});

describe('D-PROD-437 — datas do lançamento', () => {
  test('T1-17 data depois de hoje na fazenda → 400 data_futura (também com ISO e hora); hoje passa', async () => {
    const x = await cenario();
    recusa400(await lancar(x, { data: '2027-06-16' }), 'data_futura', 'data_lancamento');
    recusa400(await lancar(x, { data: '2027-06-20T10:00:00.000Z' }), 'data_futura', 'data_lancamento');
    // Sem cocho a data futura também é recusada.
    recusa400(await chamar('POST', COMANDO, x.token, { operation_id: op(), evento: { empresa_id: x.e.id, data_lancamento: '2027-07-01', quantidade_total_kg: 10, sobra_kg: 0 }, lotes: [] }), 'data_futura', 'data_lancamento');
    assert.equal((await eventosDo(x)).length, 0);
    ok(await lancar(x, { data: '2027-06-15' }));
  });

  test('T1-18 data anterior ao último lançamento ativo do cocho → 409 com a mensagem exata, nada gravado', async () => {
    const x = await cenario();
    const a = ok(await lancar(x, { data: '2027-06-10', evento: { sobra_kg: 0 } }));
    const chave = op('lanc');
    const r = await lancar(x, { chave, data: '2027-06-08', evento: { sobra_kg: 0 } });
    assert.equal(r.statusCode, 409, r.body);
    const j = r.json();
    assert.equal(j.code, 'DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO');
    assert.equal(j.message, 'Já existe abastecimento em 10/06/2027. Para corrigir, edite aquele lançamento.');
    assert.equal(j.details?.ultimo_evento_id, a.evento.id);
    assert.equal(String(j.details?.ultima_data ?? '').slice(0, 10), '2027-06-10');
    assert.equal((await eventosDo(x)).length, 1);
    assert.equal(await recibo(x, chave), null);
    // Também com o evento_anterior_id certo (a tela viu o último) e com ISO + hora.
    const r2 = await lancar(x, { data: '2027-06-09T12:00:00.000Z', anterior: a.evento.id, evento: { sobra_kg: 0 } });
    assert.equal(r2.statusCode, 409, r2.body);
    assert.equal(r2.json().code, 'DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO');
    // details.field = 'data_lancamento' tem de chegar ao app (no topo ou em details).
    assert.equal(campo(r), 'data_lancamento', r.body);
  });

  test('T1-19 mesma data do último e data passada posterior (lançamento atrasado) → aceitas', async () => {
    const x = await cenario();
    ok(await lancar(x, { data: '2027-06-10', evento: { sobra_kg: 0 } }));
    ok(await lancar(x, { data: '2027-06-10', evento: { sobra_kg: 0 } }));
    ok(await lancar(x, { data: '2027-06-12', evento: { sobra_kg: 0 } }));
    assert.equal((await eventosDo(x)).length, 3);
  });

  test('T1-20 só o último ATIVO conta: cancelado não barra; outro cocho não interfere', async () => {
    const x = await cenario();
    const a = ok(await lancar(x, { data: '2027-06-10', evento: { sobra_kg: 0 } }));
    const outroCocho = `ponto-${randomUUID().slice(0, 8)}`;
    ok(await lancar(x, { ponto: outroCocho, data: '2027-06-01', evento: { sobra_kg: 0 } }));
    const banco = await eventoDb(a.evento.id);
    await prisma().suplementacaoEvento.update({ where: { id: a.evento.id }, data: { dados: { ...banco.dados, situacao: 'cancelado' } } });
    ok(await lancar(x, { data: '2027-06-05', evento: { sobra_kg: 0 } }));
  });

  test('T1-21 lançamento de outro cliente (mesmo id de cocho, data maior) não interfere', async () => {
    const x = await cenario();
    const y = await cenario();
    const pontoComum = `ponto-comum-${randomUUID().slice(0, 8)}`;
    ok(await lancar(y, { ponto: pontoComum, data: '2027-06-14', evento: { sobra_kg: 0 } }));
    ok(await lancar(x, { ponto: pontoComum, data: '2027-06-02', evento: { sobra_kg: 0 } }));
    // E o do outro cliente segue barrando só o próprio cocho.
    const r = await lancar(y, { ponto: pontoComum, data: '2027-06-03', evento: { sobra_kg: 0 } });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO');
  });
});

const colunasDaLeitura = async () => {
  const colunas = await prisma().$queryRaw`SELECT column_name, is_nullable, data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'LEITURACOCHO'`;
  return Object.fromEntries(colunas.map((c) => [c.column_name, c]));
};
const leitura = (x, extra = {}) => ({ empresa_id: x.e.id, ponto_suplementacao_id: x.cocho.id, data_leitura: '2027-06-15', escore: 'ADEQUADO', ...extra });
const NOVOS_LEITURA = Object.freeze({ sobra_estimada_kg: 12.5, sobra_esperada_kg: 10, desvio_percentual: -25.5, motivo_desvio: 'PASTO_FRACO', cocho_precisa: 'LIMPAR' });

describe('D-PROD-437 — leitura de cocho', () => {
  test('T1-22 aceita e devolve os 5 campos novos (desvio pode ser negativo); grava no banco', async () => {
    const x = await cenario();
    const l = ok(await chamar('POST', '/leituras-cocho', x.token, leitura(x, { ...NOVOS_LEITURA })));
    for (const [k, v] of Object.entries(NOVOS_LEITURA)) assert.equal(l[k], v, `resposta: ${k}`);
    const banco = await prisma().leituraCocho.findUnique({ where: { id: l.id } });
    assert.equal(Number(banco.sobra_estimada_kg), 12.5);
    assert.equal(Number(banco.sobra_esperada_kg), 10);
    assert.equal(Number(banco.desvio_percentual), -25.5);
    assert.equal(banco.motivo_desvio, 'PASTO_FRACO');
    assert.equal(banco.cocho_precisa, 'LIMPAR');
    const lista = ok(await chamar('GET', `/leituras-cocho?ponto_suplementacao_id=${x.cocho.id}`, x.token), 200);
    for (const [k, v] of Object.entries(NOVOS_LEITURA)) assert.equal(lista[0][k], v, `lista: ${k}`);
    // Todos os motivos e o que o cocho precisa da lista fechada.
    for (const m of ['MAIS_ANIMAIS', 'PERDA', 'AGUA_LONGE', 'PASTO_BOM', 'COCHO_RUIM', 'GADO_SAIU', 'OUTRO']) {
      ok(await chamar('POST', '/leituras-cocho', x.token, leitura(x, { motivo_desvio: m })));
    }
    for (const c of ['NADA', 'CONSERTAR']) ok(await chamar('POST', '/leituras-cocho', x.token, leitura(x, { cocho_precisa: c })));
  });

  test('T1-23 enums e números inválidos recusados (400), nada gravado', async () => {
    const x = await cenario();
    const casos = [
      { motivo_desvio: 'CHUVA' },
      { cocho_precisa: 'PINTAR' },
      { sobra_estimada_kg: -1 },
      { sobra_esperada_kg: -0.5 },
      { sobra_estimada_kg: 'muito' },
      { desvio_percentual: 'alto' },
    ];
    for (const extra of casos) {
      const r = await chamar('POST', '/leituras-cocho', x.token, leitura(x, extra));
      assert.equal(r.statusCode, 400, `${JSON.stringify(extra)} → ${r.body}`);
    }
    assert.equal(await prisma().leituraCocho.count({ where: { cliente_id: x.c } }), 0);
  });

  test('T1-24 leitura antiga (só escore) continua: os campos novos voltam null; escore ainda obrigatório nesta fatia', async () => {
    const x = await cenario();
    const l = ok(await chamar('POST', '/leituras-cocho', x.token, { empresa_id: x.e.id, ponto_suplementacao_id: x.cocho.id, data_leitura: '2027-06-15', escore: 'VAZIO' }));
    assert.deepEqual([l.escore, l.estrutura], ['VAZIO', 'BOA']);
    assert.equal(Object.hasOwn(l, 'acesso'), false, 'fatia 5b: o acesso saiu da leitura');
    for (const k of Object.keys(NOVOS_LEITURA)) assert.equal(l[k], null, `${k} deve ser null`);
    const semEscore = await chamar('POST', '/leituras-cocho', x.token, leitura(x, { escore: undefined, ...NOVOS_LEITURA }));
    assert.equal(semEscore.statusCode, 400, semEscore.body);
    assert.equal(semEscore.json().code, 'REQUEST_VALIDATION_FAILED', semEscore.body);
    assert.ok(['required', 'obrigatorio'].includes(motivo(semEscore)), semEscore.body);
  });

  test('T1-25 idempotência da leitura: reenvio antigo e reenvio com campos novos dão o mesmo registro', async () => {
    const x = await cenario();
    const chaveAntiga = op('leit');
    const a1 = ok(await chamar('POST', '/leituras-cocho', x.token, leitura(x, { operation_id: chaveAntiga })));
    const a2 = await chamar('POST', '/leituras-cocho', x.token, leitura(x, { operation_id: chaveAntiga }));
    assert.ok(a2.statusCode === 200 || a2.statusCode === 201, a2.body);
    assert.equal(a2.json().id, a1.id);
    const chaveNova = op('leit');
    const n1 = ok(await chamar('POST', '/leituras-cocho', x.token, leitura(x, { operation_id: chaveNova, ...NOVOS_LEITURA })));
    const n2 = await chamar('POST', '/leituras-cocho', x.token, leitura(x, { operation_id: chaveNova, ...NOVOS_LEITURA }));
    assert.ok(n2.statusCode === 200 || n2.statusCode === 201, n2.body);
    assert.equal(n2.json().id, n1.id);
    // Mesma chave com outro conteúdo dos campos novos não é replay.
    const conflito = await chamar('POST', '/leituras-cocho', x.token, leitura(x, { operation_id: chaveNova, ...NOVOS_LEITURA, cocho_precisa: 'NADA' }));
    assert.equal(conflito.statusCode, 409, conflito.body);
    assert.equal(await prisma().leituraCocho.count({ where: { cliente_id: x.c } }), 2);
  });

  test('T1-26 migração: as 5 colunas novas existem e são nullable', async () => {
    const por = await colunasDaLeitura();
    for (const c of ['sobra_estimada_kg', 'sobra_esperada_kg', 'desvio_percentual', 'motivo_desvio', 'cocho_precisa']) {
      assert.ok(por[c], `coluna ${c} existe`);
      assert.equal(por[c].is_nullable, 'YES', `coluna ${c} nullable`);
    }
    for (const c of ['sobra_estimada_kg', 'sobra_esperada_kg', 'desvio_percentual']) assert.equal(por[c].data_type, 'numeric', `${c} numérica`);
  });

  // T1-27 (escore/acesso/estrutura anuláveis no banco) fica para a fatia 4: é ALTER COLUMN em tabela antiga (CONTRACT).
  // Fatia 5b: o acesso saiu de vez (DROP COLUMN na CONTRACT `20261208100000_leitura_cocho_acesso_contract`).
});
