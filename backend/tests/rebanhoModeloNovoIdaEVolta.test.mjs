/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — IDA E VOLTA COMPLETA, ponta a ponta, só pelas rotas HTTP.
 *
 *  1. histórico real no modelo ANTIGO (duas entradas no mesmo pasto e categoria, junção, transferência, morte, mudança
 *     de categoria, nascimento, pesagens e um evento cancelado) → retrato por dia (empresa, pasto, categoria,
 *     pasto × categoria) e peso por grupo;
 *  2. simulação → `pode_ativar` e zero diferenças;
 *  3. ativação com a assinatura → 201; `GET /rebanho/posicoes` com grupos `pc` e `origens[]` que somam a quantidade;
 *     mesmos totais por dia; cabeças por origem conforme a regra proporcional (maiores restos);
 *  4. comandos do modelo NOVO pelas mesmas rotas (transferência proporcional — também do pasto A, que tem uma junção
 *     antiga por trás, para o pasto B —, morte, pesagem, entrada num grupo que já existe, nascimento; num caso à parte,
 *     mudança de categoria e junção no modelo novo);
 *  5. volta → 200; totais por dia iguais aos de logo antes da volta; partidas e pesos antigos de volta às posições
 *     antigas; nenhuma partida ativa com origem; `GET /rebanho/posicoes` no formato antigo;
 *  6. nova simulação e nova ativação → zero diferenças de novo;
 *  7. `GET /rebanho/verificacao` íntegro em cada fase.
 *
 * A prova é independente do cálculo da migração: os totais e pesos são recalculados aqui a partir do banco.
 * PostgreSQL real, HTTP autenticado, dados sintéticos.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { env } from '../src/config/env.js';
import { normal } from '../src/modules/rebanhoLedger/rebanhoLedgerNucleo.js';
import { repartirProporcional } from '../src/modules/rebanhoLedger/proporcional.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const NODE_ENV_ORIGINAL = process.env.NODE_ENV;
const TRAVA_ORIGINAL = env.rebanhoModeloNovoAtivacao;
before(async () => {
  process.env.NODE_ENV = 'test';
  app = await criarApp();
  await app.ready();
});
after(async () => {
  env.rebanhoModeloNovoAtivacao = TRAVA_ORIGINAL;
  process.env.NODE_ENV = NODE_ENV_ORIGINAL;
  await limparBanco(); // não deixa rastreio da migração para os próximos arquivos
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  env.rebanhoModeloNovoAtivacao = true;
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const opId = () => `op-${randomUUID()}`;
const ok = async (r, status = 201) => {
  const x = await r;
  assert.equal(x.statusCode, status, x.body);
  return x.json();
};
const BOI = 'Boi 25 a 36 meses';
const GARROTE = 'Garrote 13 a 24 meses';
const VACA = 'Vaca + 36 meses';

// ─── Cenário e comandos (as rotas são as mesmas nos dois modelos) ──────────

const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await p.empresa.create({ data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  let n = 0;
  const area = (nome) => {
    n += 1;
    return p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  };
  return { cliente: adm.cliente, tok, empresa, setor, A: await area('PASTO A'), B: await area('PASTO B'), C: await area('PASTO C'), D: await area('PASTO D'), E: await area('PASTO E') };
};
const entrada = (c, { nome, qtd, area, data, categoria = BOI, sexo = 'Macho', peso = 300 }) => ok(req('POST', '/lotes', c.tok, {
  empresa_id: c.empresa.id, nome, quantidade_cabecas: qtd, categoria, sexo, setor_id: c.setor.id, area_entrada_id: area.id, area_atual_id: area.id,
  data_entrada: data, motivo_entrada: 'Compra', status: 'Ativo', peso_medio_kg: peso,
}));
const posicoes = async (c) => ok(req('GET', `/rebanho/posicoes?empresa_id=${c.empresa.id}&incluir_vazias=true`, c.tok), 200);
const posDe = async (c, lote, area) => (await posicoes(c)).itens.find((p) => p.lote_entrada_id === lote.id && p.area_atual_id === area.id);
const baixa = (c, area, dia, linhas, tipo = 'Morte') =>
  req('POST', '/movimentacoes-mapa/comandos/baixa-rebanho', c.tok, { operation_id: opId(), tipo, empresa_id: c.empresa.id, area_id: area.id, data_movimentacao: dia, linhas });
const rebanho = (c, area, dia, tipo, linhas) =>
  req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, { operation_id: opId(), tipo, empresa_id: c.empresa.id, area_id: area.id, data_movimentacao: dia, linhas });
const juntar = (c, area, dia, principal, origens) =>
  req('POST', '/movimentacoes-mapa/comandos/juncao-lotes', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_id: area.id, lote_principal_id: principal.id, lote_origem_ids: origens.map((o) => o.id), data_movimentacao: dia });
const transferir = (c, itens, destino, dia) =>
  req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_destino_id: destino.id, data_movimentacao: dia, itens });
const cancelar = (c, movId) => req('POST', `/movimentacoes-mapa/${movId}/cancelamento`, c.tok, { operation_id: opId(), motivo: 'teste da ida e volta' });
const simular = (c) => ok(req('POST', '/rebanho/modelo-novo/simulacao', c.tok, { empresa_id: c.empresa.id }), 200);
const ativar = (c, assinatura) => ok(req('POST', '/rebanho/modelo-novo/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, assinatura_simulacao: assinatura }));
const voltar = (c) => ok(req('POST', '/rebanho/modelo-novo/volta', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, motivo: 'ida e volta de ponta a ponta' }), 200);
const verificar = async (c, modelo) => {
  const v = await ok(req('GET', `/rebanho/verificacao?empresa_id=${c.empresa.id}`, c.tok), 200);
  assert.equal(v.integro, true, JSON.stringify(v));
  assert.equal(v.modelo, modelo);
  if (modelo) assert.equal(v.partidas_sem_origem, 0);
  return v;
};

// ─── Retrato independente do banco ────────────────────────────────────────

const dia = (d) => d.toISOString().slice(0, 10);
const num = (v) => (v === null || v === undefined ? null : Number(v));
const retrato = async (c) => {
  const p = prisma();
  const w = { cliente_id: c.cliente.id, empresa_id: c.empresa.id };
  const [pos, partidas, pesos, eventos] = await Promise.all([
    p.posicaoRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
    p.partidaRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
    p.pesoRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
    p.eventoRebanho.findMany({ where: w, orderBy: { id: 'asc' } }),
  ]);
  return { posicoes: pos, partidas, pesos, eventos };
};
const ident = (p) => (p.identificador_sigla ?? '').trim().toUpperCase() || (p.identificador_nome ?? '').trim().toUpperCase();
const catDe = (p) => [normal(p.categoria), normal(p.sexo), p.categoria_manejo_id ?? ''].join('|');
const grupoDe = (p) => [p.area_id, catDe(p), ident(p)].join('|');

/** Totais no fim do dia `d` por empresa, pasto, categoria e pasto × categoria. */
const totaisNoDia = (r, d) => {
  const pos = new Map(r.posicoes.map((p) => [p.id, p]));
  const t = { empresa: 0, area: {}, categoria: {}, area_categoria: {} };
  const s = (o, k, v) => {
    o[k] = (o[k] ?? 0) + v;
    if (!o[k]) delete o[k];
  };
  for (const x of r.partidas) {
    if (!x.ativa || dia(x.data_operacional) > d) continue;
    const p = pos.get(x.posicao_id);
    t.empresa += x.delta;
    s(t.area, p.area_id, x.delta);
    s(t.categoria, catDe(p), x.delta);
    s(t.area_categoria, `${p.area_id}|${catDe(p)}`, x.delta);
  }
  return t;
};
/** Peso do grupo no fim do dia `d`: média ponderada (saldo × último peso ativo) das posições do grupo com saldo. */
const pesoDoGrupo = (r, chave, d) => {
  const ev = new Map(r.eventos.map((e) => [e.id, e]));
  const pares = [];
  for (const p of r.posicoes.filter((x) => grupoDe(x) === chave)) {
    const saldo = r.partidas.filter((x) => x.ativa && x.posicao_id === p.id && dia(x.data_operacional) <= d).reduce((t, x) => t + x.delta, 0);
    if (saldo <= 0) continue;
    const obs = r.pesos.filter((w) => w.ativa && w.posicao_id === p.id && dia(w.data_operacional) <= d)
      .sort((a, b) => dia(a.data_operacional).localeCompare(dia(b.data_operacional)) || ev.get(a.evento_id).registrado_em - ev.get(b.evento_id).registrado_em || a.evento_id.localeCompare(b.evento_id) || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    pares.push([saldo, obs.length ? num(obs[obs.length - 1].peso_medio_kg) : null]);
  }
  const total = pares.reduce((t, [q]) => t + q, 0);
  if (!total) return { total, peso: null };
  if (pares.some(([, w]) => w === null)) return { total, peso: null };
  return { total, peso: Number((pares.reduce((t, [q, w]) => t + q * w, 0) / total).toFixed(4)) };
};
const diasDe = (...rs) => [...new Set(rs.flatMap((r) => [...r.partidas.map((x) => dia(x.data_operacional)), ...r.pesos.map((w) => dia(w.data_operacional))]))].sort();

/** Em todo dia: totais iguais por todos os cortes e, por grupo, cabeças e peso iguais (tolerância 0,0001). */
const exigirMesmoRebanho = (antes, depois, fase) => {
  const dias = diasDe(antes, depois);
  assert.ok(dias.length > 0);
  const grupos = [...new Set([...antes.posicoes, ...depois.posicoes].map(grupoDe))];
  for (const d of dias) {
    assert.deepEqual(totaisNoDia(depois, d), totaisNoDia(antes, d), `${fase}: totais do dia ${d}`);
    for (const g of grupos) {
      const a = pesoDoGrupo(antes, g, d);
      const b = pesoDoGrupo(depois, g, d);
      assert.equal(b.total, a.total, `${fase}: cabeças do grupo ${g} no dia ${d}`);
      if (a.total <= 0) continue;
      if (a.peso === null || b.peso === null) assert.equal(b.peso, a.peso, `${fase}: peso do grupo ${g} no dia ${d}`);
      else assert.ok(Math.abs(a.peso - b.peso) <= 0.0001, `${fase}: peso do grupo ${g} no dia ${d}: ${a.peso} × ${b.peso}`);
    }
  }
};
/** Saldo atual por origem de uma posição (sem zeros). */
const porOrigem = (r, posicaoId) => {
  const m = {};
  for (const x of r.partidas) if (x.ativa && x.posicao_id === posicaoId) m[x.origem_id] = (m[x.origem_id] ?? 0) + x.delta;
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 0));
};
/** Nenhuma origem negativa no fim de dia nenhum, por (posição, origem); toda partida ativa com origem. */
const exigirOrigensSemNegativo = (r) => {
  const porDia = new Map();
  for (const x of r.partidas) {
    if (!x.ativa) continue;
    assert.ok(x.origem_id, `partida ${x.id} sem origem`);
    const k = `${x.posicao_id}|${x.origem_id}`;
    if (!porDia.has(k)) porDia.set(k, new Map());
    porDia.get(k).set(dia(x.data_operacional), (porDia.get(k).get(dia(x.data_operacional)) ?? 0) + x.delta);
  }
  for (const [k, dias] of porDia) {
    let s = 0;
    for (const d of [...dias.keys()].sort()) {
      s += dias.get(d);
      assert.ok(s >= 0, `origem negativa ${k} em ${d}: ${s}`);
    }
  }
};
/** `GET /rebanho/posicoes` do modelo novo: só grupos `pc`, `origens[]` somando a quantidade. Devolve os itens por grupo. */
const exigirLeituraNova = async (c) => {
  const r = await posicoes(c);
  assert.equal(r.modelo, 'pasto_categoria');
  assert.ok(r.itens.length > 0);
  for (const p of r.itens) {
    assert.equal(p.lote_entrada_id, null);
    assert.ok(Array.isArray(p.origens), `origens[] em ${p.id}`);
    assert.equal(p.origens.reduce((t, o) => t + o.cabecas, 0), p.quantidade_cabecas, `Σ origens = quantidade em ${p.nome}`);
  }
  const db = await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id, id: { in: r.itens.map((p) => p.id) } } });
  assert.ok(db.every((p) => p.chave_identidade.startsWith('["pc",')), 'só grupos pasto × categoria');
  return r.itens;
};
const itemDe = (itens, area, categoria) => itens.find((p) => p.area_atual_id === area.id && p.categoria === categoria && p.quantidade_cabecas > 0);
const cabecasPorOrigem = (item) => Object.fromEntries(item.origens.map((o) => [o.origem_id, o.cabecas]));

// ─── O teste ─────────────────────────────────────────────────────────────

/** Saídas pela regra proporcional (a mesma do servidor), a partir de saldos {origem: cabeças} e datas de entrada. */
const reparte = (saldos, q, datas) => Object.fromEntries(
  repartirProporcional(Object.entries(saldos).filter(([, s]) => s > 0).map(([origem_id, saldo]) => ({ origem_id, saldo, data_entrada: datas[origem_id] ?? null })), q)
    .filter((x) => x.quantidade > 0).map((x) => [x.origem_id, x.quantidade]),
);
/** Soma (ou subtrai, `sinal = -1`) cabeças por origem, sem zeros. */
const somaOrigens = (a, b, sinal = 1) => {
  const r = { ...a };
  for (const [o, q] of Object.entries(b)) r[o] = (r[o] ?? 0) + sinal * q;
  return Object.fromEntries(Object.entries(r).filter(([, q]) => q !== 0));
};

/**
 * O fluxo inteiro. `comTransferencia`: no passo 4, transferência proporcional D → E e morte em E (sem ela: morte em D)
 * e transferência A → B (a posição antiga de A tem a junção L2 → L1 por trás) com morte em B.
 * `reativar`: faz o passo 6 (nova simulação e ativação).
 */
const fluxo = async ({ comTransferencia, reativar }) => {
  const c = await cenario();
  const { A, B, C, D, E } = c;

  // ── 1. Histórico no modelo ANTIGO ──────────────────────────────────
  const L1 = await entrada(c, { nome: 'L1', qtd: 30, area: A, data: '2026-10-01', peso: 300 });
  const L2 = await entrada(c, { nome: 'L2', qtd: 20, area: A, data: '2026-10-05', peso: 400 });
  const L3 = await entrada(c, { nome: 'L3', qtd: 20, area: A, data: '2026-10-06', categoria: GARROTE, peso: 280 });
  const L4 = await entrada(c, { nome: 'L4', qtd: 10, area: C, data: '2026-10-07', categoria: VACA, sexo: 'Fêmea', peso: 450 });
  // D: duas entradas no mesmo pasto e categoria SEM junção (duas posições antigas → um grupo de duas origens).
  const L5 = await entrada(c, { nome: 'L5', qtd: 30, area: D, data: '2026-10-08', peso: 300 });
  const L6 = await entrada(c, { nome: 'L6', qtd: 20, area: D, data: '2026-10-09', peso: 400 });
  await ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, modo: 'entradas' }));
  assert.equal((await posicoes(c)).modelo, undefined);
  await verificar(c, undefined);

  // Junção L2 → L1 (as duas entradas do mesmo pasto e categoria viram uma posição antiga com linhagem).
  await ok(juntar(c, A, '2026-11-02', await posDe(c, L1, A), [await posDe(c, L2, A)]));
  // Transferência de 7 para B (da posição juntada: 30 L1 + 20 L2).
  await ok(transferir(c, [{ posicao_id: (await posDe(c, L1, A)).id, quantidade: 7 }], B, '2026-11-03'));
  // Morte de 5 no pasto A (BOI).
  await ok(baixa(c, A, '2026-11-04', [{ categoria: BOI, quantidade: 5, causa_morte: 'Doença' }]));
  // Mudança de categoria: 8 garrotes viram bois no pasto A.
  await ok(rebanho(c, A, '2026-11-05', 'Mudança de Categoria', [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 8 }]));
  // Nascimento no pasto C.
  await ok(rebanho(c, C, '2026-11-02', 'Nascimento', [{ sexo: 'Macho', categoria_mae: VACA, quantidade: 3, peso_medio_kg: 35 }]));
  // Pesagens.
  await ok(rebanho(c, A, '2026-11-06', 'Pesagem', [{ lote_id: (await posDe(c, L1, A)).id, peso_medio_kg: 420 }]));
  await ok(rebanho(c, B, '2026-11-06', 'Pesagem', [{ lote_id: (await posDe(c, L1, B)).id, peso_medio_kg: 410 }]));
  await ok(rebanho(c, D, '2026-11-06', 'Pesagem', [{ lote_id: (await posDe(c, L5, D)).id, peso_medio_kg: 320 }]));
  // Um evento cancelado: morte em B.
  const cancelada = await ok(baixa(c, B, '2026-11-07', [{ categoria: BOI, quantidade: 2, causa_morte: 'Doença' }]));
  await ok(cancelar(c, cancelada.movimentacao.id), 200);
  await verificar(c, undefined);
  const r1 = await retrato(c);

  // ── 2. Simulação ───────────────────────────────────────────────────
  const sim = await simular(c);
  assert.deepEqual(sim.diferencas, [], JSON.stringify(sim.diferencas));
  assert.equal(sim.pode_ativar, true);
  assert.deepEqual(await retrato(c), r1, 'a simulação não grava');

  // ── 3. Ativação ────────────────────────────────────────────────────
  const at = await ativar(c, sim.assinatura);
  assert.equal(at.modelo, 'pasto_categoria');
  assert.equal(at.conferencia.diferencas, 0);
  const r3 = await retrato(c);
  exigirMesmoRebanho(r1, r3, 'ativação');
  exigirOrigensSemNegativo(r3);
  await verificar(c, 'pasto_categoria');
  let itens = await exigirLeituraNova(c);

  // Cabeças por origem pela regra proporcional (maiores restos; desempate pela entrada mais antiga).
  //  junção: A/BOI = 30 L1 + 20 L2; transferência de 7 → 4,2 / 2,8 → 4 / 3; fica 26 / 17;
  //  morte de 5 de 43 → 3,02 / 1,98 → 3 / 2; fica 23 / 15; a mudança põe 8 de L3.
  assert.deepEqual(repartirProporcional([{ origem_id: 'L1', saldo: 30, data_entrada: '2026-10-01' }, { origem_id: 'L2', saldo: 20, data_entrada: '2026-10-05' }], 7).map((x) => x.quantidade), [4, 3]);
  assert.deepEqual(repartirProporcional([{ origem_id: 'L1', saldo: 26, data_entrada: '2026-10-01' }, { origem_id: 'L2', saldo: 17, data_entrada: '2026-10-05' }], 5).map((x) => x.quantidade), [3, 2]);
  const gA = itemDe(itens, A, BOI);
  assert.deepEqual(cabecasPorOrigem(gA), { [L1.id]: 23, [L2.id]: 15, [L3.id]: 8 });
  assert.deepEqual(cabecasPorOrigem(itemDe(itens, B, BOI)), { [L1.id]: 4, [L2.id]: 3 });
  assert.deepEqual(cabecasPorOrigem(itemDe(itens, A, GARROTE)), { [L3.id]: 12 });
  assert.deepEqual(cabecasPorOrigem(itemDe(itens, C, VACA)), { [L4.id]: 10 });
  const gD = itemDe(itens, D, BOI);
  assert.deepEqual(cabecasPorOrigem(gD), { [L5.id]: 30, [L6.id]: 20 });
  assert.equal(gD.peso_medio_kg, Number(((30 * 320 + 20 * 400) / 50).toFixed(4)), 'peso do grupo = média das posições antigas');
  const bezerros = itens.find((p) => p.area_atual_id === C.id && p.sexo === 'Macho');
  assert.equal(bezerros.quantidade_cabecas, 3);
  assert.equal(bezerros.origens.length, 1);
  assert.equal(bezerros.origens[0].tipo ?? 'NASCIMENTO', 'NASCIMENTO');

  // ── 4. Comandos do modelo NOVO, pelas mesmas rotas ─────────────────
  const datas = { [L1.id]: '2026-10-01', [L2.id]: '2026-10-05', [L3.id]: '2026-10-06' };
  let esperadoA = { [L1.id]: 23, [L2.id]: 15, [L3.id]: 8 };
  let esperadoB = { [L1.id]: 4, [L2.id]: 3 };
  let restoD;
  if (comTransferencia) {
    // Transferência de 7 do grupo D (30/20) → 4,2 / 2,8 → 4 / 3 (o resto vai para a maior fração, L6).
    const tr = await ok(transferir(c, [{ posicao_id: gD.id, quantidade: 7 }], E, '2026-12-01'));
    assert.equal((await prisma().eventoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: tr.evento.id } } })).dados.modelo, 'pasto_categoria');
    itens = await exigirLeituraNova(c);
    assert.deepEqual(cabecasPorOrigem(itemDe(itens, D, BOI)), { [L5.id]: 26, [L6.id]: 17 });
    assert.deepEqual(cabecasPorOrigem(itemDe(itens, E, BOI)), { [L5.id]: 4, [L6.id]: 3 });
    assert.equal(itemDe(itens, E, BOI).peso_medio_kg, itemDe(itens, D, BOI).peso_medio_kg, 'o destino herda o peso do grupo');
    // Morte de 2 em E (4/3) → 1,14 / 0,86 → 1 / 0, o resto vai para L6 (maior fração) → 1 / 1.
    await ok(baixa(c, E, '2026-12-02', [{ categoria: BOI, quantidade: 2, causa_morte: 'Doença' }]));
    itens = await exigirLeituraNova(c);
    assert.deepEqual(cabecasPorOrigem(itemDe(itens, E, BOI)), { [L5.id]: 3, [L6.id]: 2 });
    restoD = { [L5.id]: 26, [L6.id]: 17 };
    // A/BOI (L1 e L2 juntadas no modelo antigo, mais L3 da mudança) → B: 6 cabeças pelo proporcional.
    const paraB = reparte(esperadoA, 6, datas);
    assert.equal(Object.values(paraB).reduce((t, q) => t + q, 0), 6);
    await ok(transferir(c, [{ posicao_id: gA.id, quantidade: 6 }], B, '2026-12-01'));
    esperadoA = somaOrigens(esperadoA, paraB, -1);
    esperadoB = somaOrigens(esperadoB, paraB);
    itens = await exigirLeituraNova(c);
    assert.deepEqual(cabecasPorOrigem(itemDe(itens, A, BOI)), esperadoA);
    assert.deepEqual(cabecasPorOrigem(itemDe(itens, B, BOI)), esperadoB);
    // Morte de 3 em B (origens L1, L2 e L3).
    const mortasB = reparte(esperadoB, 3, datas);
    await ok(baixa(c, B, '2026-12-02', [{ categoria: BOI, quantidade: 3, causa_morte: 'Doença' }]));
    esperadoB = somaOrigens(esperadoB, mortasB, -1);
    itens = await exigirLeituraNova(c);
    assert.deepEqual(cabecasPorOrigem(itemDe(itens, B, BOI)), esperadoB);
  } else {
    // Morte de 3 em D (30/20) → 1,8 / 1,2 → 1 / 1, o resto vai para L5 (maior fração) → 2 / 1.
    await ok(baixa(c, D, '2026-12-02', [{ categoria: BOI, quantidade: 3, causa_morte: 'Doença' }]));
    itens = await exigirLeituraNova(c);
    restoD = { [L5.id]: 28, [L6.id]: 19 };
    assert.deepEqual(cabecasPorOrigem(itemDe(itens, D, BOI)), restoD);
  }
  const nD = restoD[L5.id] + restoD[L6.id];
  // Pesagem do grupo D.
  await ok(rebanho(c, D, '2026-12-03', 'Pesagem', [{ lote_id: gD.id, peso_medio_kg: 430 }]));
  // Entrada nova no grupo que já existe (D/BOI).
  const L7 = await entrada(c, { nome: 'L7', qtd: 10, area: D, data: '2026-12-04', peso: 450 });
  itens = await exigirLeituraNova(c);
  const gD2 = itemDe(itens, D, BOI);
  assert.equal(gD2.id, gD.id, 'a entrada entra no grupo que já existe');
  assert.deepEqual(cabecasPorOrigem(gD2), { ...restoD, [L7.id]: 10 });
  assert.equal(gD2.peso_medio_kg, Number(((nD * 430 + 10 * 450) / (nD + 10)).toFixed(4)));
  // Nascimento no pasto C (fêmeas).
  const nasc = await ok(rebanho(c, C, '2026-12-05', 'Nascimento', [{ sexo: 'Fêmea', categoria_mae: VACA, quantidade: 2, peso_medio_kg: 30 }]));
  itens = await exigirLeituraNova(c);
  const bezerras = itens.find((p) => p.area_atual_id === C.id && p.sexo === 'Fêmea' && p.categoria !== VACA);
  assert.equal(bezerras.quantidade_cabecas, 2);
  assert.equal(bezerras.origens[0].origem_id, (await prisma().lote.findFirst({ where: { cliente_id: c.cliente.id, nascimento_evento_id: nasc.evento.id } })).id);
  const r4 = await retrato(c);
  exigirOrigensSemNegativo(r4);
  await verificar(c, 'pasto_categoria');

  // ── 5. Volta ───────────────────────────────────────────────────────
  const vo = await voltar(c);
  assert.equal(vo.modelo, 'por_origem');
  assert.deepEqual(vo.conferencia.diferencas, []);
  assert.ok(vo.resumo.partidas_posteriores_movidas > 0);
  const r5 = await retrato(c);
  exigirMesmoRebanho(r4, r5, 'volta');
  assert.deepEqual(r5.partidas.filter((x) => x.ativa && x.origem_id).map((x) => x.id), [], 'nenhuma partida ativa com origem');
  assert.deepEqual(r5.partidas.filter((x) => x.origem_id).map((x) => x.id), [], 'nenhuma partida com origem');
  // As partidas e pesos do histórico antigo voltam exatamente às posições antigas.
  const partidasDe = (r, ids) => r.partidas.filter((x) => ids.has(x.id)).map((x) => [x.id, x.evento_id, x.posicao_id, dia(x.data_operacional), x.delta, x.ativa, x.origem_id]);
  const idsP1 = new Set(r1.partidas.map((x) => x.id));
  assert.deepEqual(partidasDe(r5, idsP1), partidasDe(r1, idsP1));
  const pesosDe = (r, ids) => r.pesos.filter((w) => ids.has(w.id)).map((w) => [w.id, w.evento_id, w.posicao_id, dia(w.data_operacional), num(w.peso_medio_kg), w.ativa]);
  const idsW1 = new Set(r1.pesos.map((w) => w.id));
  assert.deepEqual(pesosDe(r5, idsW1), pesosDe(r1, idsW1));
  const antigas = new Set(r1.posicoes.map((p) => p.id));
  const grupos = new Set(r3.posicoes.filter((p) => p.chave_identidade.startsWith('["pc",')).map((p) => p.id));
  assert.ok(r5.partidas.every((x) => !grupos.has(x.posicao_id)), 'nenhuma partida fica num grupo');
  // A entrada L7 (e, com a transferência, as chegadas em E) ganham posições antigas próprias (não havia mapeamento);
  // o nascimento novo (fêmeas) também.
  const novasAntigas = r5.posicoes.filter((p) => !antigas.has(p.id) && !grupos.has(p.id));
  assert.deepEqual(
    novasAntigas.filter((p) => p.lote_entrada_id).map((p) => [p.area_id, p.lote_entrada_id, p.quantidade_cabecas]).sort(),
    [[D.id, L7.id, 10], ...(comTransferencia ? [[E.id, L5.id, 3], [E.id, L6.id, 2], [B.id, L3.id, esperadoB[L3.id] ?? 0]] : [])].sort(),
  );
  // As saídas de L2 (juntada em L1 no modelo antigo) saíram da posição do PRINCIPAL; a posição antiga de L2 segue zerada.
  assert.equal((await posDe(c, L2, A)).quantidade_cabecas, 0);
  assert.equal((await posDe(c, L1, A)).quantidade_cabecas, esperadoA[L1.id] + esperadoA[L2.id]);
  assert.ok(r5.posicoes.every((p) => p.quantidade_cabecas >= 0));
  assert.ok(novasAntigas.some((p) => !p.lote_entrada_id && p.area_id === C.id && p.sexo === 'Fêmea' && p.quantidade_cabecas === 2), 'bezerras do nascimento novo');
  assert.equal((await posDe(c, L5, D)).quantidade_cabecas, restoD[L5.id]);
  assert.equal((await posDe(c, L6, D)).quantidade_cabecas, restoD[L6.id]);
  // Leitura no formato antigo.
  const lido = await posicoes(c);
  assert.equal(lido.modelo, undefined);
  const vivos = lido.itens.filter((p) => p.quantidade_cabecas > 0);
  assert.ok(vivos.length > 0);
  assert.ok(vivos.every((p) => p.lote_entrada_id !== null || p.origem === 'nascimento'), JSON.stringify(vivos.map((p) => [p.nome, p.lote_entrada_id, p.origem])));
  assert.ok(vivos.every((p) => p.origens === undefined));
  await verificar(c, undefined);
  if (!reativar) return;

  // ── 6. Nova simulação e nova ativação ──────────────────────────────
  const sim2 = await simular(c);
  assert.deepEqual(sim2.diferencas, [], JSON.stringify(sim2.diferencas));
  assert.equal(sim2.pode_ativar, true);
  const at2 = await ativar(c, sim2.assinatura);
  assert.equal(at2.conferencia.diferencas, 0);
  assert.notEqual(at2.migracao_id, at.migracao_id);
  const r6 = await retrato(c);
  exigirMesmoRebanho(r5, r6, 'reativação');
  exigirMesmoRebanho(r4, r6, 'reativação × antes da volta');
  exigirOrigensSemNegativo(r6);
  await verificar(c, 'pasto_categoria');
  itens = await exigirLeituraNova(c);
  // As cabeças por origem voltam às do estado antes da volta (a reconstrução é a mesma regra).
  assert.deepEqual(cabecasPorOrigem(itemDe(itens, A, BOI)), esperadoA);
  assert.deepEqual(cabecasPorOrigem(itemDe(itens, B, BOI)), esperadoB);
  assert.deepEqual(cabecasPorOrigem(itemDe(itens, D, BOI)), { ...restoD, [L7.id]: 10 });
  if (comTransferencia) assert.deepEqual(cabecasPorOrigem(itemDe(itens, E, BOI)), { [L5.id]: 3, [L6.id]: 2 });
  const sit = await ok(req('GET', `/rebanho/modelo-novo/situacao?empresa_id=${c.empresa.id}`, c.tok), 200);
  assert.equal(sit.modelo, 'pasto_categoria');
  assert.equal(sit.migracoes.length, 2);
  assert.equal(sit.migracoes.filter((m) => m.desfeita_em).length, 1);
  // Saldos por posição do retrato (pós-ativação) batem com porOrigem do banco.
  const gD3 = itemDe(itens, D, BOI);
  assert.deepEqual(porOrigem(r6, gD3.id), cabecasPorOrigem(gD3));
};

describe('ida e volta completa do modelo pasto × categoria — só HTTP, banco real', () => {
  test('histórico antigo → simulação → ativação → morte, pesagem, entrada e nascimento novos → volta → nova simulação e ativação', async () => {
    await fluxo({ comTransferencia: false, reativar: true });
  });

  test('idem com transferências proporcionais (D → E e A → B, sobre a junção antiga) e mortes no modelo novo: o ciclo inteiro', async () => {
    await fluxo({ comTransferencia: true, reativar: true });
  });


  // Regressão: a volta mandava a partida posterior do modelo novo (grupo P, origem o) para a posição antiga
  // `RebanhoPosicaoMigrada(P, marcador(o))`. Depois de uma JUNÇÃO antiga, as cabeças da origem juntada (L2) estão na
  // posição do PRINCIPAL (marcador L1); a posição com marcador L2 está zerada → saldo −n → CHECK
  // `PosicaoRebanho_quantidade_nao_negativa` → 500. Agora a saída vai para onde o saldo da origem está.
  test('volta depois de junção antiga + saída no modelo novo: a origem juntada sai da posição do principal (antes: 500, saldo negativo)', async () => {
    const c = await cenario();
    const L1 = await entrada(c, { nome: 'L1', qtd: 10, area: c.A, data: '2026-10-01' });
    const L2 = await entrada(c, { nome: 'L2', qtd: 10, area: c.A, data: '2026-10-02' });
    await ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, modo: 'entradas' }));
    await ok(juntar(c, c.A, '2026-11-02', await posDe(c, L1, c.A), [await posDe(c, L2, c.A)]));
    const sim = await simular(c);
    await ativar(c, sim.assinatura);
    const gA = itemDe((await posicoes(c)).itens, c.A, BOI);
    assert.deepEqual(cabecasPorOrigem(gA), { [L1.id]: 10, [L2.id]: 10 });
    await ok(transferir(c, [{ posicao_id: gA.id, quantidade: 4 }], c.B, '2026-12-01')); // 2 de L1 + 2 de L2
    const antes = await retrato(c);
    const r = await req('POST', '/rebanho/modelo-novo/volta', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, motivo: 'reprodução' });
    assert.equal(r.statusCode, 200, r.body);
    const depois = await retrato(c);
    exigirMesmoRebanho(antes, depois, 'volta após junção');
    assert.ok(depois.posicoes.every((p) => p.quantidade_cabecas >= 0));
    assert.equal((await posDe(c, L1, c.A)).quantidade_cabecas, 16, '20 − 4 (2 de L1 + 2 de L2) saem da posição do principal');
    await verificar(c, undefined);
  });

  // Regressão: depois da volta, a NOVA simulação acusava `MIGRACAO_PAREAMENTO` em toda TRANSFERÊNCIA do modelo novo (o
  // JSON guarda ids de GRUPO; as partidas estão em posições antigas). Agora o fato do modelo novo é pareado pela origem
  // de cada partida, gravada pela volta (`partida_posterior_movida`).
  test('nova simulação depois da volta com transferência feita no modelo novo: zero diferenças (antes: MIGRACAO_PAREAMENTO)', async () => {
    const c = await cenario();
    await entrada(c, { nome: 'L1', qtd: 10, area: c.A, data: '2026-10-01' });
    await ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, modo: 'entradas' }));
    await ativar(c, (await simular(c)).assinatura);
    const gA = itemDe((await posicoes(c)).itens, c.A, BOI);
    await ok(transferir(c, [{ posicao_id: gA.id, quantidade: 4 }], c.B, '2026-12-01'));
    await voltar(c);
    const sim = await simular(c);
    assert.deepEqual(sim.diferencas, [], JSON.stringify(sim.diferencas));
    assert.equal(sim.pode_ativar, true);
  });

  // Junção ANTIGA (L2 → L1 em A) e, no modelo NOVO: transferência A → B, mudança de categoria (garrotes → bois em A) e
  // junção entre identificadores (o grupo "P" de L4 entra no grupo sem identificador de A). Volta → nova simulação sem
  // diferença → reativação → as cabeças por origem em cada pasto × categoria voltam às de antes da volta → segunda volta.
  // LIMITE documentado (desenho, seção 3, item 7): o identificador posto/retirado no modelo novo volta ao da entrada,
  // então a comparação por grupo aqui é por pasto × categoria (sem o identificador).
  test('mudança de categoria e junção no modelo novo, sobre uma junção antiga: volta, nova simulação, reativação e segunda volta', async () => {
    const c = await cenario();
    const { A, B } = c;
    const L1 = await entrada(c, { nome: 'L1', qtd: 10, area: A, data: '2026-10-01', peso: 300 });
    const L2 = await entrada(c, { nome: 'L2', qtd: 10, area: A, data: '2026-10-02', peso: 340 });
    const L3 = await entrada(c, { nome: 'L3', qtd: 12, area: A, data: '2026-10-03', categoria: GARROTE, peso: 250 });
    const L4 = await ok(req('POST', '/lotes', c.tok, {
      empresa_id: c.empresa.id, nome: 'L4', quantidade_cabecas: 6, categoria: BOI, sexo: 'Macho', setor_id: c.setor.id, area_entrada_id: A.id, area_atual_id: A.id,
      data_entrada: '2026-10-04', motivo_entrada: 'Compra', status: 'Ativo', peso_medio_kg: 380, identificador_sigla: 'P',
    }));
    await ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, modo: 'entradas' }));
    await ok(juntar(c, A, '2026-11-02', await posDe(c, L1, A), [await posDe(c, L2, A)]));
    const sim = await simular(c);
    assert.deepEqual(sim.diferencas, [], JSON.stringify(sim.diferencas));
    const at = await ativar(c, sim.assinatura);
    let itens = await exigirLeituraNova(c);
    const datas = { [L1.id]: '2026-10-01', [L2.id]: '2026-10-02', [L3.id]: '2026-10-03', [L4.id]: '2026-10-04' };
    const gA = itens.find((p) => p.area_atual_id === A.id && p.categoria === BOI && !p.identificador_sigla);
    const gP = itens.find((p) => p.area_atual_id === A.id && p.categoria === BOI && p.identificador_sigla === 'P');
    assert.deepEqual(cabecasPorOrigem(gA), { [L1.id]: 10, [L2.id]: 10 });
    assert.deepEqual(cabecasPorOrigem(gP), { [L4.id]: 6 });

    // Modelo novo: transferência A → B (sobre a junção antiga), mudança de categoria e junção entre identificadores.
    const paraB = reparte({ [L1.id]: 10, [L2.id]: 10 }, 5, datas);
    await ok(transferir(c, [{ posicao_id: gA.id, quantidade: 5 }], B, '2026-12-01'));
    await ok(rebanho(c, A, '2026-12-02', 'Mudança de Categoria', [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 4 }]));
    await ok(req('POST', '/movimentacoes-mapa/comandos/juncao-lotes', c.tok, {
      operation_id: opId(), empresa_id: c.empresa.id, area_id: A.id, lote_principal_id: gA.id, lote_origem_ids: [gP.id], data_movimentacao: '2026-12-03',
    }));
    // Morte em A depois de tudo (sai de L1/L2 da junção antiga, de L3 da mudança e de L4 da junção nova).
    await ok(baixa(c, A, '2026-12-04', [{ categoria: BOI, quantidade: 3, causa_morte: 'Doença' }]));
    itens = await exigirLeituraNova(c);
    const esperadoB = paraB;
    assert.deepEqual(cabecasPorOrigem(itemDe(itens, B, BOI)), esperadoB);
    assert.equal(cabecasPorOrigem(itemDe(itens, A, GARROTE))[L3.id], 8);
    const esperadoA = cabecasPorOrigem(itens.find((p) => p.area_atual_id === A.id && p.categoria === BOI && !p.identificador_sigla));
    assert.equal(esperadoA[L3.id] + esperadoA[L4.id] + esperadoA[L1.id] + esperadoA[L2.id], 20 - 5 + 4 + 6 - 3);
    const r4 = await retrato(c);
    exigirOrigensSemNegativo(r4);
    await verificar(c, 'pasto_categoria');

    // Volta.
    const vo = await voltar(c);
    assert.deepEqual(vo.conferencia.diferencas, []);
    const r5 = await retrato(c);
    for (const d of diasDe(r4, r5)) assert.deepEqual(totaisNoDia(r5, d), totaisNoDia(r4, d), `volta: totais do dia ${d}`);
    assert.ok(r5.posicoes.every((p) => p.quantidade_cabecas >= 0));
    assert.equal((await posDe(c, L2, A)).quantidade_cabecas, 0, 'a posição antiga da origem juntada segue zerada');
    await verificar(c, undefined);

    // Nova simulação (sem diferença), reativação e as mesmas cabeças por origem em cada pasto × categoria.
    const sim2 = await simular(c);
    assert.deepEqual(sim2.diferencas, [], JSON.stringify(sim2.diferencas));
    assert.equal(sim2.pode_ativar, true);
    const at2 = await ativar(c, sim2.assinatura);
    assert.notEqual(at2.migracao_id, at.migracao_id);
    const r6 = await retrato(c);
    for (const d of diasDe(r4, r6)) assert.deepEqual(totaisNoDia(r6, d), totaisNoDia(r4, d), `reativação: totais do dia ${d}`);
    exigirOrigensSemNegativo(r6);
    await verificar(c, 'pasto_categoria');
    itens = await exigirLeituraNova(c);
    const porPastoCategoria = (lista, area, categoria) => lista.filter((p) => p.area_atual_id === area.id && p.categoria === categoria)
      .reduce((m, p) => somaOrigens(m, cabecasPorOrigem(p)), {});
    assert.deepEqual(porPastoCategoria(itens, A, BOI), esperadoA);
    assert.deepEqual(porPastoCategoria(itens, B, BOI), esperadoB);
    assert.deepEqual(porPastoCategoria(itens, A, GARROTE), { [L3.id]: 8 });

    // Segunda volta: o rastreio da primeira (partes divididas, itens posteriores) não atrapalha.
    const vo2 = await voltar(c);
    assert.deepEqual(vo2.conferencia.diferencas, []);
    const r7 = await retrato(c);
    for (const d of diasDe(r4, r7)) assert.deepEqual(totaisNoDia(r7, d), totaisNoDia(r4, d), `segunda volta: totais do dia ${d}`);
    await verificar(c, undefined);
    assert.equal((await simular(c)).pode_ativar, true);
  });

  // A origem com saldo em DUAS posições antigas do mesmo grupo (4 de L2 vão para C, as 6 restantes se juntam a L1 em
  // A, e as 4 voltam de C para a posição antiga de L2 em A): a saída do modelo novo que não cabe na de maior saldo se
  // DIVIDE entre as duas; a nova simulação segue sem diferença, a reativação devolve as mesmas cabeças por origem e
  // uma segunda volta desfaz tudo de novo.
  test('saída do modelo novo dividida entre duas posições antigas da mesma origem', async () => {
    const c = await cenario();
    const { A, B } = c;
    const L1 = await entrada(c, { nome: 'L1', qtd: 10, area: A, data: '2026-10-01' });
    const L2 = await entrada(c, { nome: 'L2', qtd: 10, area: A, data: '2026-10-02' });
    await ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, modo: 'entradas' }));
    await ok(transferir(c, [{ posicao_id: (await posDe(c, L2, A)).id, quantidade: 4 }], c.C, '2026-11-01'));
    await ok(juntar(c, A, '2026-11-02', await posDe(c, L1, A), [await posDe(c, L2, A)]));
    await ok(transferir(c, [{ posicao_id: (await posDe(c, L2, c.C)).id, quantidade: 4 }], A, '2026-11-03'));
    assert.equal((await posDe(c, L2, A)).quantidade_cabecas, 4);
    await ativar(c, (await simular(c)).assinatura);
    const gA = itemDe((await posicoes(c)).itens, A, BOI);
    assert.deepEqual(cabecasPorOrigem(gA), { [L1.id]: 10, [L2.id]: 10 });
    await ok(transferir(c, [{ posicao_id: gA.id, quantidade: 20 }], B, '2026-12-01'));
    const r4 = await retrato(c);
    const vo = await voltar(c);
    assert.equal(vo.resumo.partidas_posteriores_divididas, 1, 'a saída de L2 (10) se divide: 6 da posição de L1 + 4 da de L2');
    const r5 = await retrato(c);
    for (const d of diasDe(r4, r5)) assert.deepEqual(totaisNoDia(r5, d), totaisNoDia(r4, d), `volta: totais do dia ${d}`);
    assert.ok(r5.posicoes.every((p) => p.quantidade_cabecas >= 0));
    assert.equal((await posDe(c, L1, A)).quantidade_cabecas, 0);
    assert.equal((await posDe(c, L2, A)).quantidade_cabecas, 0);
    const itensPost = await prisma().rebanhoMigracaoItem.findMany({ where: { cliente_id: c.cliente.id, tipo: 'partida_posterior_movida' } });
    assert.equal(itensPost.length, 5, '2 saídas (uma dividida em 2) + 2 chegadas');
    assert.ok(itensPost.every((i) => i.origem_id && i.registro_original_id && i.posicao_antiga_id));
    await verificar(c, undefined);
    const sim2 = await simular(c);
    assert.deepEqual(sim2.diferencas, [], JSON.stringify(sim2.diferencas));
    await ativar(c, sim2.assinatura);
    assert.deepEqual(cabecasPorOrigem(itemDe((await posicoes(c)).itens, B, BOI)), { [L1.id]: 10, [L2.id]: 10 });
    const vo2 = await voltar(c);
    assert.deepEqual(vo2.conferencia.diferencas, []);
    const r7 = await retrato(c);
    for (const d of diasDe(r4, r7)) assert.deepEqual(totaisNoDia(r7, d), totaisNoDia(r4, d), `segunda volta: totais do dia ${d}`);
    await verificar(c, undefined);
  });

  // Origem sem saldo no grupo (rastreio adulterado de propósito): a volta recusa com 409 REBANHO_VOLTA_DIVERGENTE e não
  // grava nada — nunca 500 nem saldo negativo.
  test('volta sem saldo da origem para uma saída do modelo novo → 409 REBANHO_VOLTA_DIVERGENTE, nada gravado', async () => {
    const c = await cenario();
    await entrada(c, { nome: 'L1', qtd: 10, area: c.A, data: '2026-10-01' });
    const L9 = await entrada(c, { nome: 'L9', qtd: 3, area: c.C, data: '2026-10-02' });
    await ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, modo: 'entradas' }));
    await ativar(c, (await simular(c)).assinatura);
    const gA = itemDe((await posicoes(c)).itens, c.A, BOI);
    const tr = await ok(transferir(c, [{ posicao_id: gA.id, quantidade: 4 }], c.B, '2026-12-01'));
    // Adultera a origem da saída: L9 nunca esteve no grupo de A.
    await prisma().partidaRebanho.updateMany({ where: { cliente_id: c.cliente.id, evento_id: tr.evento.id, delta: { lt: 0 } }, data: { origem_id: L9.id } });
    const antes = await retrato(c);
    const r = await req('POST', '/rebanho/modelo-novo/volta', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, motivo: 'saldo adulterado' });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'REBANHO_VOLTA_DIVERGENTE');
    assert.equal(r.json().details.diferencas[0].tipo, 'saldo_da_origem_insuficiente');
    assert.deepEqual(await retrato(c), antes, 'nada foi gravado');
  });
});

