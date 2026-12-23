/**
 * O g/cab/dia, o %PV e o custo por cabeça/dia do cocho dividem pelo ANIMAL-DIA das passagens: quem saiu no meio conta só
 * os dias em que esteve no pasto. O servidor grava a conta certa mesmo quando o app antigo manda a divisão pelas cabeças
 * do lançamento, e refaz os três quando uma movimentação atrasada muda o período fechado. PostgreSQL real + HTTP.
 *
 * Período: 120 cabeças a 100 g/dia; 90 saem no dia seguinte e 30 ficam os 10 dias = 9 + 30 = 39 kg a R$ 10.
 * Animal-dia = 90 × 1 + 30 × 10 = 390 → 100 g e R$ 1,00 por cabeça/dia.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, posicaoDaEntrada } from './helpers.mjs';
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

const BOI = 'Boi 25 a 36 meses';
/** Dia do abastecimento, o seguinte, o do meio e o do abastecimento novo (10 dias). */
const D = { 0: '2027-06-01', 1: '2027-06-02', 5: '2027-06-06', 10: '2027-06-11' };

let seq = 0;
/** Tenant administrador, fazenda (São Paulo, no ledger), pastos A (do cocho), B e D (sem cocho) e um cocho. */
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  seq += 1;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', fuso_horario: 'America/Sao_Paulo', nome: `Fazenda ${c}` } });
  const setor = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e.id, numero_setor: 'ST-1', nome: 'SETOR' } });
  const area = (numero, nome) => prisma().areaPastagem.create({
    data: { cliente_id: c, empresa_id: e.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: numero, nome, tamanho_hectares: 10 },
  });
  const A = await area('PT-A', 'PASTO A');
  const B = await area('PT-B', 'PASTO B');
  const Dp = await area('PT-D', 'PASTO D');
  const cocho = await prisma().pontoSuplementacao.create({
    data: { cliente_id: c, empresa_id: e.id, numero_ponto: `F4-${seq}-${randomUUID().slice(0, 6)}`, nome_ponto: `COCHO ${seq}`, categoria_ponto: 'COCHO' },
  });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { adm, c, e, setor, A, B, D: Dp, ponto: cocho.id, token: corpo.token };
};

/** Entrada de gado pelo cadastro (cria a partida na linha do tempo); devolve a posição (pasto × categoria). */
const entrada = async (x, { area, cabecas, categoria = BOI, peso = 330, nome = 'LOTE' }) => {
  const r = await chamar('POST', '/lotes', x.token, {
    empresa_id: x.e.id, nome, quantidade_cabecas: cabecas, categoria, sexo: 'Macho', setor_id: x.setor.id, area_destino_id: area.id, area_atual_id: area.id,
    data_entrada: '2027-05-01', tipo: 'Compra', status: 'Ativo', peso_medio_kg: peso,
  });
  assert.equal(r.statusCode, 201, r.body);
  const lote = r.json();
  const posicao = await posicaoDaEntrada(x.c, lote.id, area.id);
  assert.ok(posicao, 'posição da entrada');
  return { lote, posicao };
};

/** Transferência do rebanho (o comando do mapa); devolve a movimentação e o id do fato (EventoRebanho). */
const transferir = async (x, { posicao, cabecas, destino, dia, chave = op('transf'), status = 201 }) => {
  const r = await chamar('POST', '/rebanho/comandos/transferencia', x.token, {
    operation_id: chave, empresa_id: x.e.id, area_destino_id: destino.id, data_movimentacao: dia, itens: [{ posicao_id: posicao.id, quantidade: cabecas }],
  });
  const corpo = ok(r, status);
  const mov = await prisma().movimentacaoMapa.findUnique({ where: { id: corpo.movimentacao.id } });
  return { corpo, mov: corpo.movimentacao, fato: mov.dados.efeito_servidor.evento_id };
};

/** Lançamento do cocho no pasto A (meta de quem entra: 300 g/cab/dia). */
const lancar = (x, { data, kg, grupos, evento = {}, anterior, fechamento, chave = op('lanc') }) => chamar('POST', COMANDO, x.token, {
  operation_id: chave,
  evento: {
    empresa_id: x.e.id, ponto_suplementacao_id: x.ponto, ponto_nome: 'Cocho 1', area_id: x.A.id, area_ids: [x.A.id], data_lancamento: data,
    produto: 'Proteinado', quantidade_total_kg: kg, dias_periodo: null, consumo_diario_grupo_kg: null,
    total_cabecas_afetadas: grupos.reduce((t, g) => t + g.cabecas, 0),
    base_consumo: 'G_CAB_DIA', consumo_esperado_g_cab_dia: 300, ...evento,
  },
  lotes: grupos.map((g) => ({
    empresa_id: x.e.id, posicao_id: g.posicao.id, lote_id: null, lote_nome: g.posicao.nome, data_lancamento: data,
    percentual_consumo_lote: 1 / grupos.length, fator_consumo: 1, cabecas_na_area: g.cabecas, consumo_esperado_pv_lote_kg: g.esperadoKgDia,
    dias_periodo: null, dias_ativos_periodo: null, animal_dias_periodo: null, consumo_unitario_dia: null, consumo_por_cabeca_dia_kg: null,
    consumo_total_lote_periodo_kg: null,
  })),
  ...(anterior !== undefined ? { evento_anterior_id: anterior } : {}),
  ...(fechamento !== undefined ? { fechamento_anterior: fechamento } : {}),
});

const eventoDb = async (id) => (await prisma().suplementacaoEvento.findUnique({ where: { id } })).dados;
/** Linhas (passagens) do evento, com o id, em ordem de início e de cabeças. */
const linhasDoEvento = async (x, eventoId, { canceladas = false } = {}) =>
  (await prisma().suplementacaoLote.findMany({ where: { cliente_id: x.c }, orderBy: { id: 'asc' } }))
    .filter((l) => l.dados?.suplementacao_evento_id === eventoId && (canceladas || l.dados?.situacao !== 'cancelado'))
    .map((l) => ({ id: l.id, ...l.dados }))
    .sort((a, b) => String(a.passagem_de).localeCompare(String(b.passagem_de)) || Number(b.passagem_cabecas) - Number(a.passagem_cabecas));
/** O fechamento do período como o app manda. `antigo`: dividindo pelas 120 cabeças × 10 dias (o app de antes). */
const fechamentoDoApp = (anteriorId, extra = {}) => ({
  evento_id: anteriorId,
  patch_evento: {
    sobra_kg: 0, dias_periodo: 10, dias_consumo: 10, consumo_diario_grupo_kg: 3.9, faixa_tolerancia_aplicada: 15, base_consumo_aplicada: 'G_CAB_DIA',
    consumo_relacao_esperado: 1, farol_consumo: 'dentro', peso_medio_periodo_kg: 330, custo_unitario_kg: 10, custo_total_periodo: 390,
    sobra_herdada_kg: 0, sobra_final_camadas: [], consumo_g_cab_dia: 32.5, consumo_real_pv_percentual: 0.0098, custo_cab_dia: 0.325, ...extra,
  },
  patches_lote: [],
});

/** 120 cabeças no lançamento do dia 0; 90 saem no dia 1; o dia 10 fecha. */
const montar = async (x, extra) => {
  const a = await entrada(x, { area: x.A, cabecas: 120, nome: 'BOIS' });
  const meta = { consumo_esperado_g_cab_dia: 100, custo_unitario_kg: 10 };
  const l = ok(await lancar(x, { data: D[0], kg: 39, evento: { sobra_kg: 0, ...meta }, grupos: [{ posicao: a.posicao, cabecas: 120, esperadoKgDia: 12 }] }));
  await transferir(x, { posicao: a.posicao, cabecas: 90, destino: x.B, dia: D[1] });
  const novo = ok(await lancar(x, {
    data: D[10], kg: 30, evento: { sobra_medida_kg: 0, sobra_kg: 0, ...meta }, grupos: [{ posicao: a.posicao, cabecas: 30, esperadoKgDia: 3 }],
    anterior: l.evento.id, fechamento: fechamentoDoApp(l.evento.id, extra),
  }));
  assert.equal(novo.fechamento, 'feito');
  return { posicao: a.posicao, evento: l.evento, novo: novo.evento };
};
const metricas = (ev) => [ev.consumo_g_cab_dia, ev.consumo_real_pv_percentual, ev.custo_cab_dia, ev.animal_dias_periodo];

describe('cocho — por cabeça/dia pelo animal-dia das passagens', () => {
  test('app antigo (dividiu pelas cabeças do lançamento): o servidor grava 100 g, %PV e R$ 1,00, sem mexer no custo total', async () => {
    const x = await cenario();
    const m = await montar(x);
    const ev = await eventoDb(m.evento.id);
    assert.deepEqual(metricas(ev), [100, 0.0303, 1, 390]);
    assert.equal(ev.consumo_relacao_esperado, 1, 'a relação e o por cabeça/dia dizem a mesma coisa');
    assert.equal(ev.custo_total_periodo, 390);
    const linhas = await linhasDoEvento(x, m.evento.id);
    assert.equal(linhas.reduce((t, l) => t + l.animal_dias_periodo, 0), 390);
  });

  test('app novo (já manda pelo animal-dia): o servidor chega nos mesmos números', async () => {
    const x = await cenario();
    const m = await montar(x, { consumo_g_cab_dia: 100, consumo_real_pv_percentual: 0.0303, custo_cab_dia: 1, animal_dias_periodo: 390 });
    assert.deepEqual(metricas(await eventoDb(m.evento.id)), [100, 0.0303, 1, 390]);
  });

  test('período em que ninguém saiu: igual às cabeças × dias', async () => {
    const x = await cenario();
    const a = await entrada(x, { area: x.A, cabecas: 120, nome: 'BOIS' });
    const grupos = [{ posicao: a.posicao, cabecas: 120, esperadoKgDia: 12 }];
    const meta = { consumo_esperado_g_cab_dia: 100, custo_unitario_kg: 10 };
    const l = ok(await lancar(x, { data: D[0], kg: 39, evento: { sobra_kg: 0, ...meta }, grupos }));
    ok(await lancar(x, { data: D[10], kg: 30, evento: { sobra_medida_kg: 0, sobra_kg: 0 }, grupos, anterior: l.evento.id, fechamento: fechamentoDoApp(l.evento.id) }));
    assert.deepEqual(metricas(await eventoDb(l.evento.id)), [32.5, 0.0098, 0.325, 1200]);
  });

  test('movimentação atrasada no período fechado refaz também o g/cab/dia, o %PV e o custo por cabeça/dia', async () => {
    const x = await cenario();
    const m = await montar(x);
    // Mais 10 tinham saído no dia 5: 90 × 1 + 10 × 5 + 20 × 10 = 340 animais-dia para os mesmos 39 kg.
    await transferir(x, { posicao: m.posicao, cabecas: 10, destino: x.B, dia: D[5] });
    const ev = await eventoDb(m.evento.id);
    assert.equal(ev.recalculado_por, 'movimentacao');
    assert.deepEqual(metricas(ev), [114.7, 0.0348, 1.1471, 340]);
    assert.equal(ev.custo_total_periodo, 390, 'o custo do período não muda');
  });
});
