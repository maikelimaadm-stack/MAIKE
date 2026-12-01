/**
 * Rebanho, etapa 3B-1 (D-PROD-410) — um modelo só: pasto × categoria.
 *
 * Confere no BANCO, por HTTP autenticado e PostgreSQL real:
 *  - empresa nova (`POST /empresas`) nasce com a ativação do ledger em `modelo = 'pasto_categoria'`;
 *  - a ativação pela API (`POST /rebanho/ativacao`) de uma empresa que já tem entradas monta GRUPOS (pasto ×
 *    categoria × identificador), com `origem_id` em toda partida — modo `entradas` (uma ENTRADA por lote, a mesma do
 *    cadastro) e modo `saldo_abertura` (uma ABERTURA no corte, peso do grupo ponderado);
 *  - ativação antiga (`modelo` NULL) sem partida ativa passa ao modelo novo no primeiro comando; com partida ativa,
 *    409 REBANHO_MODELO_ANTIGO e nada gravado;
 *  - as rotas da troca de modelo e da junção não existem mais (404).
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const NODE_ENV_ORIGINAL = process.env.NODE_ENV;
before(async () => {
  process.env.NODE_ENV = 'test';
  app = await criarApp();
  await app.ready();
});
after(async () => {
  process.env.NODE_ENV = NODE_ENV_ORIGINAL;
  await limparBanco();
  await app.close();
  await encerrar();
});
beforeEach(async () => {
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

/** Empresa SEM ledger (criada no banco), com fuso, setor e duas áreas. */
const base = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await p.empresa.create({ data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n, nome) => p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  return { cliente: adm.cliente, tok, empresa, setor, A: await area(1, 'PASTO A'), B: await area(2, 'PASTO B') };
};
const entrada = (c, { qtd, data, peso = 300, area = c.A, extra = {} }) => ok(req('POST', '/lotes', c.tok, {
  empresa_id: c.empresa.id, quantidade_cabecas: qtd, categoria: BOI, sexo: 'Macho', setor_id: c.setor.id, area_entrada_id: area.id, area_atual_id: area.id,
  data_entrada: data, motivo_entrada: 'Compra', status: 'Ativo', peso_medio_kg: peso, ...extra,
}));
const ativacaoDe = (c) => prisma().rebanhoLedgerAtivacao.findFirst({ where: { cliente_id: c.cliente.id, empresa_id: c.empresa.id } });
const grupos = (c) => prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id, empresa_id: c.empresa.id }, orderBy: { id: 'asc' } });
/** Σ partidas ativas por origem de uma posição. */
const porOrigem = async (c, posicaoId) => {
  const ps = await prisma().partidaRebanho.findMany({ where: { cliente_id: c.cliente.id, posicao_id: posicaoId, ativa: true } });
  const m = {};
  for (const x of ps) m[x.origem_id] = (m[x.origem_id] ?? 0) + x.delta;
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 0));
};
/** Invariantes: nenhuma partida sem origem; a verificação do ledger íntegra; toda posição é um grupo. */
const conferir = async (c) => {
  assert.equal(await prisma().partidaRebanho.count({ where: { cliente_id: c.cliente.id, origem_id: null } }), 0, 'toda partida tem origem');
  for (const g of await grupos(c)) assert.ok(g.chave_identidade.startsWith('["pc",'), `posição ${g.id} é um grupo`);
  const v = await ok(req('GET', `/rebanho/verificacao?empresa_id=${c.empresa.id}`, c.tok), 200);
  assert.equal(v.modelo, 'pasto_categoria');
  assert.equal(v.partidas_sem_origem, 0);
  assert.equal(v.integro, true, JSON.stringify(v));
};

describe('etapa 3B-1 — a ativação do ledger já nasce no modelo pasto × categoria', () => {
  test('A1: empresa nova pela API nasce com modelo pasto_categoria', async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
    const empresa = await ok(req('POST', '/empresas', tok, { apelido: 'NOVA', nome: 'FAZENDA NOVA', tipo_pessoa: 'Jurídica' }));
    const ativ = await prisma().rebanhoLedgerAtivacao.findFirst({ where: { cliente_id: adm.cliente.id, empresa_id: empresa.id } });
    assert.equal(ativ.modo, 'entradas');
    assert.equal(ativ.modelo, 'pasto_categoria');
    assert.ok(ativ.modelo_ativado_em instanceof Date);
  });

  test('A2: modo entradas com lotes já cadastrados → grupos, uma ENTRADA por lote, origem em toda partida', async () => {
    const c = await base();
    const l1 = await entrada(c, { qtd: 6, data: '2026-10-01', peso: 300 });
    const l2 = await entrada(c, { qtd: 4, data: '2026-10-02', peso: 360 });
    const l3 = await entrada(c, { qtd: 5, data: '2026-10-03', area: c.B, extra: { identificador_sigla: 'q' } });
    assert.equal(await prisma().partidaRebanho.count({ where: { cliente_id: c.cliente.id } }), 0, 'sem ledger, nenhuma partida');
    const r = await ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, modo: 'entradas' }));
    assert.deepEqual([r.modelo, r.modo, r.data_corte, r.total_cabecas, r.posicoes, r.eventos.length, r.entradas], ['pasto_categoria', 'entradas', '2026-10-01', 15, 2, 3, 3]);
    assert.equal((await ativacaoDe(c)).modelo, 'pasto_categoria');
    const gs = await grupos(c);
    const gA = gs.find((g) => g.area_id === c.A.id);
    const gB = gs.find((g) => g.area_id === c.B.id);
    assert.deepEqual(await porOrigem(c, gA.id), { [l1.id]: 6, [l2.id]: 4 }, 'as duas entradas no MESMO grupo do pasto A');
    assert.equal(gA.quantidade_cabecas, 10);
    assert.equal(Number(gA.peso_medio_kg), 324, '(6×300 + 4×360) / 10');
    assert.deepEqual(await porOrigem(c, gB.id), { [l3.id]: 5 });
    assert.equal(gB.identificador_sigla, 'Q', 'o identificador da entrada vira o do grupo');
    const eventos = await prisma().eventoRebanho.findMany({ where: { cliente_id: c.cliente.id }, orderBy: { data_operacional: 'asc' } });
    assert.deepEqual(eventos.map((e) => [e.tipo, e.dados.lote_id, e.dados.modelo]), [['ENTRADA', l1.id, 'pasto_categoria'], ['ENTRADA', l2.id, 'pasto_categoria'], ['ENTRADA', l3.id, 'pasto_categoria']]);
    const lista = await ok(req('GET', `/rebanho/posicoes?empresa_id=${c.empresa.id}`, c.tok), 200);
    assert.equal(lista.modelo, 'pasto_categoria');
    assert.deepEqual(lista.itens.map((i) => i.quantidade_cabecas).sort(), [10, 5]);
    await conferir(c);
    // Um manejo depois da ativação reparte pelas origens.
    const t = await ok(req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_destino_id: c.B.id, data_movimentacao: '2026-10-10T12:00:00.000Z', itens: [{ posicao_id: gA.id, quantidade: 5 }] }));
    assert.equal(t.posicoes.length, 2);
    assert.deepEqual(await porOrigem(c, gA.id), { [l1.id]: 3, [l2.id]: 2 }, 'proporcional: 6/4 tirar 5 → 3/2');
    await conferir(c);
  });

  test('A3: modo saldo_abertura → uma ABERTURA no corte, grupos com a origem de cada lote, peso ponderado', async () => {
    const c = await base();
    const l1 = await entrada(c, { qtd: 6, data: '2026-09-01', peso: 300 });
    const l2 = await entrada(c, { qtd: 4, data: '2026-09-02', peso: 360 });
    const l3 = await entrada(c, { qtd: 2, data: '2026-09-03', peso: null, area: c.B });
    const r = await ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, data_corte: '2026-10-01' }));
    assert.deepEqual([r.modelo, r.modo, r.data_corte, r.total_cabecas, r.posicoes, r.eventos.length, r.entradas], ['pasto_categoria', 'saldo_abertura', '2026-10-01', 12, 2, 1, 3]);
    const [ev] = await prisma().eventoRebanho.findMany({ where: { cliente_id: c.cliente.id } });
    assert.equal(ev.tipo, 'SALDO_ABERTURA');
    assert.equal(ev.dados.modelo, 'pasto_categoria');
    assert.equal(ev.dados.origens.length, 3);
    const gs = await grupos(c);
    const gA = gs.find((g) => g.area_id === c.A.id);
    const gB = gs.find((g) => g.area_id === c.B.id);
    assert.deepEqual(await porOrigem(c, gA.id), { [l1.id]: 6, [l2.id]: 4 });
    assert.equal(Number(gA.peso_medio_kg), 324);
    assert.deepEqual(await porOrigem(c, gB.id), { [l3.id]: 2 });
    assert.equal(gB.peso_medio_kg, null, 'sem peso, sem peso (nunca zero)');
    await conferir(c);
    // Fato antes do corte continua recusado no saldo de abertura.
    const antes = await req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_destino_id: c.B.id, data_movimentacao: '2026-09-20T12:00:00.000Z', itens: [{ posicao_id: gA.id, quantidade: 1 }] });
    assert.equal(antes.statusCode, 409, antes.body);
    assert.equal(antes.json().code, 'REBANHO_ANTES_DO_CORTE');

    // Revisão da PR #498: excluir SÓ uma entrada que dividiu a abertura (e o peso médio) com outra no mesmo grupo
    // deixaria as cabeças restantes com o peso errado (6 × 300 + 4 × 360 = 324; sem as 4, ficaria 324 e não 300).
    const del = await req('DELETE', `/lotes/${l2.id}`, c.tok);
    assert.equal(del.statusCode, 409, del.body);
    assert.equal(del.json().code, 'REBANHO_ENTRADA_ABERTURA_COMPARTILHADA');
    const gA2 = (await grupos(c)).find((g) => g.area_id === c.A.id);
    assert.deepEqual([gA2.quantidade_cabecas, Number(gA2.peso_medio_kg)], [10, 324], 'grupo intacto');
    assert.deepEqual(await porOrigem(c, gA2.id), { [l1.id]: 6, [l2.id]: 4 });
    assert.equal((await prisma().entradaAnimais.findUnique({ where: { id: l2.id } })).excluido_em, null);
    // A entrada que está SOZINHA no grupo dela (pasto B) sai: não há peso de outra origem a separar.
    const delSo = await req('DELETE', `/lotes/${l3.id}`, c.tok);
    assert.equal(delSo.statusCode, 204, delSo.body);
    assert.deepEqual(await porOrigem(c, gB.id), {});
    await conferir(c);
  });
});

describe('etapa 3B-1 — ativação antiga (modelo NULL)', () => {
  test('M1: sem partida ativa, o primeiro comando a passa ao modelo novo', async () => {
    const c = await base();
    await prisma().rebanhoLedgerAtivacao.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, data_corte: new Date('2026-09-01T00:00:00Z'), modo: 'entradas' } });
    assert.equal((await ativacaoDe(c)).modelo, null);
    const l = await entrada(c, { qtd: 7, data: '2026-10-01' });
    const ativ = await ativacaoDe(c);
    assert.equal(ativ.modelo, 'pasto_categoria');
    assert.ok(ativ.modelo_ativado_em instanceof Date);
    const [g] = await grupos(c);
    assert.deepEqual(await porOrigem(c, g.id), { [l.id]: 7 });
    await conferir(c);
  });

  test('M2: com partida ativa → 409 REBANHO_MODELO_ANTIGO nos comandos e nas leituras, nada gravado', async () => {
    const c = await base();
    const p = prisma();
    const lote = await p.entradaAnimais.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, numero_lote: '900', nome: 'L1', motivo_entrada: 'Compra', quantidade_cabecas: 5, quantidade_entrada: 5, status: 'Ativo', data_entrada: new Date('2026-09-01T00:00:00Z') } });
    await p.rebanhoLedgerAtivacao.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, data_corte: new Date('2026-09-01T00:00:00Z'), modo: 'entradas' } });
    const pos = await p.posicaoRebanho.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, area_id: c.A.id, chave_identidade: JSON.stringify([lote.id, 'BOI', 'MACHO', null]), lote_entrada_id: lote.id, linhagem: [], nome: 'L1', quantidade_cabecas: 5, categoria: BOI, sexo: 'Macho' } });
    const ev = await p.eventoRebanho.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, tipo: 'ENTRADA', data_operacional: new Date('2026-09-01T00:00:00Z'), registrado_em: new Date(), operation_id: opId(), dados: { lote_id: lote.id } } });
    await p.partidaRebanho.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, evento_id: ev.id, posicao_id: pos.id, data_operacional: new Date('2026-09-01T00:00:00Z'), delta: 5 } });
    const lotesAntes = await p.entradaAnimais.count({ where: { cliente_id: c.cliente.id } });
    const nova = await req('POST', '/lotes', c.tok, {
      empresa_id: c.empresa.id, quantidade_cabecas: 3, categoria: BOI, sexo: 'Macho', setor_id: c.setor.id, area_entrada_id: c.A.id, area_atual_id: c.A.id,
      data_entrada: '2026-10-01', motivo_entrada: 'Compra', status: 'Ativo', peso_medio_kg: 300,
    });
    assert.equal(nova.statusCode, 409, nova.body);
    assert.equal(nova.json().code, 'REBANHO_MODELO_ANTIGO');
    const t = await req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_destino_id: c.B.id, data_movimentacao: '2026-10-10T12:00:00.000Z', itens: [{ posicao_id: pos.id, quantidade: 1 }] });
    assert.equal(t.statusCode, 409, t.body);
    assert.equal(t.json().code, 'REBANHO_MODELO_ANTIGO');
    const leitura = await req('GET', `/rebanho/posicoes?empresa_id=${c.empresa.id}`, c.tok);
    assert.equal(leitura.statusCode, 409, leitura.body);
    assert.equal(leitura.json().code, 'REBANHO_MODELO_ANTIGO');
    assert.equal(await p.entradaAnimais.count({ where: { cliente_id: c.cliente.id } }), lotesAntes, 'nada gravado');
    assert.equal(await p.partidaRebanho.count({ where: { cliente_id: c.cliente.id } }), 1);
    assert.equal((await ativacaoDe(c)).modelo, null, 'o modelo não muda com saldo antigo');
  });
});

describe('etapa 3B-1 — rotas que saíram', () => {
  test('R1: troca de modelo, volta e junção → 404', async () => {
    const c = await base();
    await ok(req('POST', '/rebanho/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, modo: 'entradas' }));
    for (const [metodo, url, corpo] of [
      ['POST', '/rebanho/modelo-novo/simulacao', { empresa_id: c.empresa.id }],
      ['POST', '/rebanho/modelo-novo/ativacao', { operation_id: opId(), empresa_id: c.empresa.id, assinatura_simulacao: 'a'.repeat(64) }],
      ['POST', '/rebanho/modelo-novo/volta', { operation_id: opId(), empresa_id: c.empresa.id, motivo: 'x' }],
      ['GET', `/rebanho/modelo-novo/situacao?empresa_id=${c.empresa.id}`, undefined],
      ['POST', '/movimentacoes-mapa/comandos/juncao-lotes', { operation_id: opId(), empresa_id: c.empresa.id, area_id: c.A.id, lote_principal_id: 'x', lote_origem_ids: ['y'], data_movimentacao: '2026-10-01' }],
    ]) {
      const r = await req(metodo, url, c.tok, corpo);
      assert.equal(r.statusCode, 404, `${metodo} ${url}: ${r.body}`);
    }
    assert.equal((await ativacaoDe(c)).modelo, 'pasto_categoria');
  });
});
