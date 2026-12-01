/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — os COMANDOS no modelo `pasto_categoria`.
 *
 * Empresa nova colocada DIRETO no modelo novo (`RebanhoLedgerAtivacao.modelo = 'pasto_categoria'`, sem migração).
 * Cada prova confere o BANCO: grupos (posição = pasto × categoria × identificador), partidas com origem, saldo por
 * origem, pesos, evento marcado (`dados.modelo`, `dados.origens`), ponte de histórico e a verificação do ledger.
 * Ao fim de cada caso: toda partida tem `origem_id` e, em todo dia, Σ por origem = saldo da posição, nada negativo.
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
  await limparBanco(); // não deixa rastreio da migração para os próximos arquivos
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
const GARROTE = 'Garrote 13 a 24 meses';
const VACA = 'Vaca + 36 meses';

/** Empresa nova no ledger (modo entradas, sem histórico) e já no modelo pasto × categoria. */
const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await p.empresa.create({ data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const area = (n, nome) => p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: String(n), nome, tamanho_hectares: 10 } });
  const c = { cliente: adm.cliente, tok, empresa, setor, A: await area(1, 'PASTO A'), B: await area(2, 'PASTO B') };
  await ok(req('POST', '/rebanho/ativacao', tok, { operation_id: opId(), empresa_id: empresa.id, modo: 'entradas' }));
  await p.rebanhoLedgerAtivacao.update({
    where: { cliente_id_empresa_id: { cliente_id: adm.cliente.id, empresa_id: empresa.id } },
    data: { modelo: 'pasto_categoria', modelo_ativado_em: new Date() },
  });
  return c;
};

const entrada = async (c, { qtd = 10, area = c.A, data = '2026-10-01', categoria = BOI, sexo = 'Macho', peso = 300, extra = {} } = {}) => ok(req('POST', '/lotes', c.tok, {
  empresa_id: c.empresa.id, quantidade_cabecas: qtd, categoria, sexo, setor_id: c.setor.id, area_entrada_id: area.id, area_atual_id: area.id,
  data_entrada: data, motivo_entrada: 'Compra', status: 'Ativo', ...(peso !== null ? { peso_medio_kg: peso } : {}), ...extra,
}));

/** Grupo (posição do modelo novo) da área pela categoria e identificador normalizado. */
const grupo = async (c, area, categoria, ident = null) => {
  const ps = await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id, area_id: area.id } });
  const achado = ps.find((p) => {
    if (!p.chave_identidade.startsWith('["pc",')) return false;
    const [, cat, , , id] = JSON.parse(p.chave_identidade);
    return cat === categoria.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase() && (id ?? null) === ident;
  });
  return achado ?? null;
};
/** Saldo ATUAL por origem de uma posição: { [origem_id]: cabeças } (sem zeros). */
const porOrigem = async (c, posicaoId) => {
  const ps = await prisma().partidaRebanho.findMany({ where: { cliente_id: c.cliente.id, posicao_id: posicaoId, ativa: true } });
  const m = {};
  for (const p of ps) m[p.origem_id] = (m[p.origem_id] ?? 0) + p.delta;
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 0));
};
const qtd = async (c, posicaoId) => (await prisma().posicaoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: posicaoId } } })).quantidade_cabecas;
const peso = async (c, posicaoId) => {
  const p = await prisma().posicaoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: posicaoId } } });
  return p.peso_medio_kg === null ? null : Number(p.peso_medio_kg);
};

/**
 * Invariantes do modelo novo: toda partida tem origem; em todo dia com partida, por posição, Σ por origem = saldo da
 * posição, nenhum saldo (posição ou origem) negativo; projeção = Σ partidas ativas; verificação do ledger íntegra.
 */
const conferir = async (c) => {
  const p = prisma();
  const partidas = await p.partidaRebanho.findMany({ where: { cliente_id: c.cliente.id }, orderBy: [{ data_operacional: 'asc' }, { id: 'asc' }] });
  assert.ok(partidas.length > 0);
  assert.deepEqual(partidas.filter((x) => !x.origem_id).map((x) => x.id), [], 'toda partida tem origem_id');
  const ativas = partidas.filter((x) => x.ativa);
  const dias = [...new Set(ativas.map((x) => x.data_operacional.toISOString().slice(0, 10)))].sort();
  const posicoes = [...new Set(ativas.map((x) => x.posicao_id))];
  for (const dia of dias) {
    for (const pos of posicoes) {
      const ate = ativas.filter((x) => x.posicao_id === pos && x.data_operacional.toISOString().slice(0, 10) <= dia);
      const total = ate.reduce((t, x) => t + x.delta, 0);
      const origens = {};
      for (const x of ate) origens[x.origem_id] = (origens[x.origem_id] ?? 0) + x.delta;
      assert.equal(Object.values(origens).reduce((t, v) => t + v, 0), total, `Σ por origem = saldo (${pos} em ${dia})`);
      assert.ok(total >= 0, `saldo da posição ≥ 0 (${pos} em ${dia})`);
      for (const [o, v] of Object.entries(origens)) assert.ok(v >= 0, `saldo da origem ${o} ≥ 0 (${pos} em ${dia}): ${v}`);
    }
  }
  for (const pos of await p.posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id } })) {
    assert.equal(pos.quantidade_cabecas, ativas.filter((x) => x.posicao_id === pos.id).reduce((t, x) => t + x.delta, 0), `projeção de ${pos.id}`);
  }
  const v = await ok(req('GET', `/rebanho/verificacao?empresa_id=${c.empresa.id}`, c.tok), 200);
  assert.equal(v.modelo, 'pasto_categoria');
  assert.equal(v.integro, true, JSON.stringify(v));
  return v;
};

const transferir = (c, itens, destino, data = '2026-11-01') =>
  req('POST', '/rebanho/comandos/transferencia', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_destino_id: destino.id, data_movimentacao: data, itens });
const baixa = (c, tipo, linhas, extra = {}) =>
  req('POST', '/movimentacoes-mapa/comandos/baixa-rebanho', c.tok, { operation_id: opId(), tipo, empresa_id: c.empresa.id, area_id: c.A.id, data_movimentacao: '2026-11-02', linhas, ...extra });
const rebanho = (c, tipo, linhas, extra = {}) =>
  req('POST', '/movimentacoes-mapa/comandos/manejo-rebanho', c.tok, { operation_id: opId(), tipo, empresa_id: c.empresa.id, area_id: c.A.id, data_movimentacao: '2026-11-02', linhas, ...extra });
const juntar = (c, principal, origens, extra = {}) =>
  req('POST', '/movimentacoes-mapa/comandos/juncao-lotes', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, area_id: c.A.id, lote_principal_id: principal.id, lote_origem_ids: origens.map((o) => o.id), data_movimentacao: '2026-11-02', ...extra });
const cancelar = (c, movId) => req('POST', `/movimentacoes-mapa/${movId}/cancelamento`, c.tok, { operation_id: opId(), motivo: 'teste do modelo novo' });
const eventoDe = async (c, id) => prisma().eventoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id } } });

// ═══ Entrada ═══════════════════════════════════════════════════════════════

describe('Modelo novo — entrada', () => {
  test('E1: duas entradas da mesma categoria = o MESMO grupo; peso ponderado; origem em cada partida; sem peso contamina', async () => {
    const c = await cenario();
    const e1 = await entrada(c, { qtd: 10, peso: 200, data: '2026-10-01' });
    const e2 = await entrada(c, { qtd: 10, peso: 400, data: '2026-10-05' });
    const g = await grupo(c, c.A, BOI);
    assert.ok(g, 'grupo pasto × categoria criado');
    assert.equal(g.lote_entrada_id, null);
    assert.deepEqual(g.linhagem, []);
    assert.equal(g.nome, `PASTO A · ${BOI}`);
    assert.equal(await prisma().posicaoRebanho.count({ where: { cliente_id: c.cliente.id } }), 1, 'uma posição só');
    assert.equal(await qtd(c, g.id), 20);
    assert.equal(await peso(c, g.id), 300, '(10×200 + 10×400) / 20');
    assert.deepEqual(await porOrigem(c, g.id), { [e1.id]: 10, [e2.id]: 10 });
    const ev = await prisma().eventoRebanho.findFirst({ where: { cliente_id: c.cliente.id, tipo: 'ENTRADA', operation_id: `entrada-${e2.id}` } });
    assert.equal(ev.dados.modelo, 'pasto_categoria');
    assert.equal(ev.dados.lote_id, e2.id);
    assert.deepEqual(ev.dados.origens, [{ posicao_id: g.id, origem_id: e2.id, delta: 10 }]);
    // Entrada sem peso no grupo que tem peso: o peso fica desconhecido (não inventa média).
    await entrada(c, { qtd: 5, peso: null, data: '2026-10-06' });
    assert.equal(await qtd(c, g.id), 25);
    assert.equal(await peso(c, g.id), null, 'peso desconhecido contamina');
    // Com identificador: outro grupo no mesmo pasto.
    const e4 = await entrada(c, { qtd: 7, data: '2026-10-07', extra: { identificador_sigla: 'az', identificador_nome: 'Azul' } });
    const gAz = await grupo(c, c.A, BOI, 'AZ');
    assert.ok(gAz);
    assert.equal(gAz.nome, `PASTO A · ${BOI} · AZ`);
    assert.equal(gAz.identificador_desde.toISOString().slice(0, 10), '2026-10-07');
    assert.deepEqual(await porOrigem(c, gAz.id), { [e4.id]: 7 });
    assert.equal((await prisma().lote.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: e1.id } } })).quantidade_cabecas, 10, 'Lote não é escrito pelo motor');
    await conferir(c);
  });

  test('E2: entrada com várias categorias → um grupo por linha, no MESMO evento, com a mesma origem', async () => {
    const c = await cenario();
    const r = await ok(req('POST', '/lotes', c.tok, {
      empresa_id: c.empresa.id, setor_id: c.setor.id, area_entrada_id: c.A.id, area_atual_id: c.A.id, data_entrada: '2026-10-10', motivo_entrada: 'Compra', status: 'Ativo',
      linhas: [{ categoria: GARROTE, sexo: 'Macho', cabecas: 40, peso_medio_kg: 300 }, { categoria: 'Novilha 13 a 24 meses', sexo: 'Fêmea', cabecas: 10, peso_medio_kg: 280 }],
    }));
    const gG = await grupo(c, c.A, GARROTE);
    const gN = await grupo(c, c.A, 'Novilha 13 a 24 meses');
    assert.deepEqual([await qtd(c, gG.id), await peso(c, gG.id)], [40, 300]);
    assert.deepEqual([await qtd(c, gN.id), await peso(c, gN.id)], [10, 280]);
    const ev = await prisma().eventoRebanho.findFirst({ where: { cliente_id: c.cliente.id, tipo: 'ENTRADA', operation_id: `entrada-${r.id}` } });
    assert.equal(ev.dados.modelo, 'pasto_categoria');
    assert.equal(ev.dados.origens.length, 2);
    const partidas = await prisma().partidaRebanho.findMany({ where: { cliente_id: c.cliente.id, evento_id: ev.id } });
    assert.deepEqual(partidas.map((x) => x.origem_id), [r.id, r.id]);
    await conferir(c);
  });
});

// ═══ Transferência, baixa, retroativo ══════════════════════════════════════

/** Grupo com 100 (A, a mais antiga) / 50 (B) / 1 (C) cabeças por origem. */
const tresOrigens = async (c) => {
  const a = await entrada(c, { qtd: 100, data: '2026-10-01', peso: 300 });
  const b = await entrada(c, { qtd: 50, data: '2026-10-02', peso: 300 });
  const x = await entrada(c, { qtd: 1, data: '2026-10-03', peso: 300 });
  return { a, b, x, g: await grupo(c, c.A, BOI) };
};

describe('Modelo novo — transferência e baixa pelo proporcional', () => {
  test('T1: 100/50/1 tirar 10 → 7/3/0 por origem; o destino recebe as MESMAS origens; cancelar devolve', async () => {
    const c = await cenario();
    const { a, b, x, g } = await tresOrigens(c);
    const r = await ok(transferir(c, [{ posicao_id: g.id, quantidade: 10 }], c.B));
    const gB = await grupo(c, c.B, BOI);
    assert.deepEqual(await porOrigem(c, g.id), { [a.id]: 93, [b.id]: 47, [x.id]: 1 });
    assert.deepEqual(await porOrigem(c, gB.id), { [a.id]: 7, [b.id]: 3 });
    assert.equal(await peso(c, gB.id), 300, 'peso derivado da fonte');
    const ev = await eventoDe(c, r.evento.id);
    assert.equal(ev.dados.modelo, 'pasto_categoria');
    assert.equal(ev.dados.origens.length, 4);
    assert.deepEqual(ev.dados.itens[0].origens, [{ origem_id: a.id, quantidade: 7 }, { origem_id: b.id, quantidade: 3 }]);
    assert.ok(r.movimentacao.lote_ids.includes(a.id) && r.movimentacao.lote_ids.includes(g.id) && r.movimentacao.lote_ids.includes(gB.id), 'ponte: posições + origens');
    const pubB = r.posicoes.find((p) => p.id === gB.id);
    assert.deepEqual(pubB.origens.map((o) => [o.origem_id, o.cabecas]), [[a.id, 7], [b.id, 3]]);
    assert.equal(pubB.lote_entrada_id, null);
    await conferir(c);
    await ok(cancelar(c, r.movimentacao.id), 200);
    assert.deepEqual(await porOrigem(c, g.id), { [a.id]: 100, [b.id]: 50, [x.id]: 1 });
    assert.deepEqual(await porOrigem(c, gB.id), {});
    await conferir(c);
  });

  test('B1: morte de 5 depois da transferência → 93/47/1 vira 90/45/1 (maiores restos); conservação', async () => {
    const c = await cenario();
    const { a, b, x, g } = await tresOrigens(c);
    await ok(transferir(c, [{ posicao_id: g.id, quantidade: 10 }], c.B));
    const r = await ok(baixa(c, 'Morte', [{ categoria: BOI, quantidade: 5, causa_morte: 'Doença' }]));
    // cotas 5×93/141 = 3,30 / 5×47/141 = 1,67 / 0,04 → 3/1/0, resto 1 vai para a maior fração (B).
    assert.deepEqual(await porOrigem(c, g.id), { [a.id]: 90, [b.id]: 45, [x.id]: 1 });
    assert.equal(r.movimentacao.baixa.lotes[0].origens.length, 2);
    assert.equal((await eventoDe(c, r.evento.id)).dados.modelo, 'pasto_categoria');
    const v = await conferir(c);
    assert.deepEqual([v.conservacao.entradas, v.conservacao.saidas, v.conservacao.saldo], [151, -5, 146]);
    // Nada depois (D-PROD-311): a transferência não sai enquanto a morte posterior no grupo de origem existir.
    const transf = await prisma().movimentacaoMapa.findFirst({ where: { cliente_id: c.cliente.id, dados: { path: ['tipo'], equals: 'Transferência de Área' } } });
    const x409 = await cancelar(c, transf.id);
    assert.equal(x409.statusCode, 409, x409.body);
    assert.equal(x409.json().code, 'REBANHO_EXCLUSAO_REGISTRO_POSTERIOR');
    await ok(cancelar(c, r.movimentacao.id), 200);
    await ok(cancelar(c, transf.id), 200);
    assert.deepEqual(await porOrigem(c, g.id), { [a.id]: 100, [b.id]: 50, [x.id]: 1 });
    await conferir(c);
  });

  test('R1: fato retroativo que deixa uma origem negativa → 409 REBANHO_SALDO_ORIGEM_NEGATIVO, nada gravado', async () => {
    const c = await cenario();
    const x = await entrada(c, { qtd: 10, data: '2026-10-01' });
    const y = await entrada(c, { qtd: 10, data: '2026-10-05' });
    const g = await grupo(c, c.A, BOI);
    // 15 de 20 no dia 10: 7,5 / 7,5 → 7 / 7, resto 1 para a mais antiga (X) → 8 / 7.
    await ok(transferir(c, [{ posicao_id: g.id, quantidade: 15 }], c.B, '2026-10-10'));
    assert.deepEqual(await porOrigem(c, g.id), { [x.id]: 2, [y.id]: 3 });
    const antes = { partidas: await prisma().partidaRebanho.count({ where: { cliente_id: c.cliente.id } }), eventos: await prisma().eventoRebanho.count({ where: { cliente_id: c.cliente.id } }) };
    // Morte de 5 no dia 3 (só X tinha cabeças): a posição fecha em 0 no dia 10, mas X ficaria em −3.
    const r = await baixa(c, 'Morte', [{ categoria: BOI, quantidade: 5, causa_morte: 'Doença' }], { data_movimentacao: '2026-10-03' });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'REBANHO_SALDO_ORIGEM_NEGATIVO');
    assert.equal(r.json().details.origem_id, x.id);
    assert.equal(r.json().details.data, '2026-10-10');
    assert.deepEqual({ partidas: await prisma().partidaRebanho.count({ where: { cliente_id: c.cliente.id } }), eventos: await prisma().eventoRebanho.count({ where: { cliente_id: c.cliente.id } }) }, antes);
    await conferir(c);
  });
});

// ═══ Mudança de categoria, junção, nascimento, pesagem ═════════════════════

describe('Modelo novo — manejos do comando do rebanho e junção', () => {
  test('MC1: mudança de categoria → grupo novo com o MESMO identificador e as mesmas origens', async () => {
    const c = await cenario();
    const a = await entrada(c, { qtd: 12, categoria: GARROTE, data: '2026-10-01', peso: 350, extra: { identificador_sigla: 'X' } });
    const b = await entrada(c, { qtd: 8, categoria: GARROTE, data: '2026-10-02', peso: 350, extra: { identificador_sigla: 'X' } });
    const g = await grupo(c, c.A, GARROTE, 'X');
    const r = await ok(rebanho(c, 'Mudança de Categoria', [{ categoria_atual: GARROTE, categoria_nova: BOI, quantidade: 10 }]));
    const d = await grupo(c, c.A, BOI, 'X');
    assert.ok(d, 'destino com o mesmo identificador');
    assert.equal(d.identificador_sigla, 'X');
    assert.deepEqual(await porOrigem(c, g.id), { [a.id]: 6, [b.id]: 4 });
    assert.deepEqual(await porOrigem(c, d.id), { [a.id]: 6, [b.id]: 4 });
    assert.equal(await peso(c, d.id), 350);
    const parte = r.movimentacao.linhas[0].partes[0];
    assert.deepEqual([parte.de_posicao_id, parte.para_posicao_id, parte.origens.length], [g.id, d.id, 2]);
    await conferir(c);
  });

  test('J1: junção entre identificadores diferentes = movimento TOTAL por origem para o principal', async () => {
    const c = await cenario();
    const a = await entrada(c, { qtd: 10, data: '2026-10-01', peso: 300, extra: { identificador_sigla: 'P' } });
    const b = await entrada(c, { qtd: 6, data: '2026-10-02', peso: 400, extra: { identificador_sigla: 'Q' } });
    const gP = await grupo(c, c.A, BOI, 'P');
    const gQ = await grupo(c, c.A, BOI, 'Q');
    const r = await ok(juntar(c, gP, [gQ]));
    assert.deepEqual(await porOrigem(c, gP.id), { [a.id]: 10, [b.id]: 6 });
    assert.deepEqual(await porOrigem(c, gQ.id), {});
    assert.equal(await peso(c, gP.id), 337.5, '(10×300 + 6×400) / 16');
    assert.deepEqual((await prisma().posicaoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: gP.id } } })).linhagem, [], 'sem linhagem');
    const ev = await eventoDe(c, r.evento.id);
    assert.equal(ev.tipo, 'JUNCAO');
    assert.equal(ev.dados.modelo, 'pasto_categoria');
    assert.deepEqual(r.movimentacao.linhas[0].origens, [{ origem_id: b.id, quantidade: 6 }]);
    await conferir(c);
  });

  test('N1: nascimento cria a origem NASCIMENTO (escondida de GET /lotes) e põe os filhotes no grupo com ela', async () => {
    const c = await cenario();
    const m = await entrada(c, { qtd: 20, categoria: VACA, sexo: 'Fêmea', peso: 450 });
    const r = await ok(rebanho(c, 'Nascimento', [{ sexo: 'Macho', categoria_mae: VACA, quantidade: 3, peso_medio_kg: 30 }, { sexo: 'Fêmea', categoria_mae: VACA, quantidade: 2 }]));
    const origens = await prisma().lote.findMany({ where: { cliente_id: c.cliente.id, motivo_entrada: 'NASCIMENTO' } });
    assert.equal(origens.length, 1, 'uma origem por evento');
    const o = origens[0];
    assert.equal(o.nascimento_evento_id, r.evento.id);
    assert.equal(o.quantidade_entrada, 5);
    assert.equal(o.data_entrada.toISOString().slice(0, 10), '2026-11-02');
    assert.match(o.nome, /^Nascimento · Nº \d+ · 02\/11\/2026$/);
    const lista = await ok(req('GET', '/lotes', c.tok), 200);
    const ids = (Array.isArray(lista) ? lista : lista.itens ?? lista.data ?? []).map((l) => l.id);
    assert.ok(ids.includes(m.id));
    assert.ok(!ids.includes(o.id), 'origem NASCIMENTO não aparece na lista de entradas');
    const bz = await grupo(c, c.A, 'Bezerro 0 a 12 meses');
    const ba = await grupo(c, c.A, 'Bezerra 0 a 12 meses');
    assert.deepEqual(await porOrigem(c, bz.id), { [o.id]: 3 });
    assert.deepEqual(await porOrigem(c, ba.id), { [o.id]: 2 });
    assert.equal(await peso(c, bz.id), 30);
    const ev = await eventoDe(c, r.evento.id);
    assert.equal(ev.dados.origem_nascimento_id, o.id);
    const vacas = await grupo(c, c.A, VACA);
    assert.deepEqual(r.movimentacao.linhas[0].maes_posicao_ids, [vacas.id]);
    assert.deepEqual(r.movimentacao.linhas[0].maes_lote_ids, [m.id]);
    assert.ok(r.movimentacao.lote_ids.includes(o.id));
    const v = await conferir(c);
    assert.equal(v.conservacao.nascimentos, 5);
    // Cancelar o nascimento: os filhotes saem; a origem fica (sem cabeças).
    await ok(cancelar(c, r.movimentacao.id), 200);
    assert.equal(await qtd(c, bz.id), 0);
    assert.equal(await prisma().lote.count({ where: { cliente_id: c.cliente.id, motivo_entrada: 'NASCIMENTO' } }), 1);
    await conferir(c);
  });

  test('P1: pesagem por grupo; ponte com a posição; peso novo do grupo', async () => {
    const c = await cenario();
    await entrada(c, { qtd: 10, peso: 300 });
    await entrada(c, { qtd: 10, peso: 320, data: '2026-10-02' });
    const g = await grupo(c, c.A, BOI);
    const r = await ok(rebanho(c, 'Pesagem', [{ lote_id: g.id, peso_medio_kg: 355 }]));
    assert.equal(await peso(c, g.id), 355);
    assert.deepEqual([r.movimentacao.linhas[0].posicao_id, r.movimentacao.linhas[0].peso_anterior_kg, r.movimentacao.linhas[0].quantidade_cabecas], [g.id, 310, 20]);
    const ev = await eventoDe(c, r.evento.id);
    assert.deepEqual([ev.dados.modelo, ev.dados.origens], ['pasto_categoria', []]);
    await conferir(c);
    await ok(cancelar(c, r.movimentacao.id), 200);
    assert.equal(await peso(c, g.id), 310);
  });
});

// ═══ Posição antiga, identificador, exclusão e correção de entrada ═════════

/** Posição ANTIGA (chave por origem) já migrada para o grupo `g`, gravada à mão. */
const posicaoMigrada = async (c, g, lote) => {
  const p = prisma();
  const antiga = await p.posicaoRebanho.create({
    data: {
      cliente_id: c.cliente.id, empresa_id: c.empresa.id, area_id: c.A.id, chave_identidade: JSON.stringify([lote.id, 'BOI 25 A 36 MESES', 'MACHO', null]),
      lote_entrada_id: lote.id, linhagem: [], nome: 'LOTE ANTIGO', numero_lote: lote.numero_lote, categoria: BOI, sexo: 'Macho', quantidade_cabecas: 0,
    },
  });
  const mig = await p.rebanhoMigracaoModelo.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, operation_id: opId(), assinatura: 'x'.repeat(64), ativada_em: new Date() } });
  await p.rebanhoPosicaoMigrada.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, migracao_id: mig.id, posicao_antiga_id: antiga.id, posicao_nova_id: g.id, origem_antiga: lote.id, origem_id: lote.id } });
  return antiga;
};

describe('Modelo novo — guardas do modelo', () => {
  test('G1: id de posição antiga (migrada) → 409 REBANHO_POSICAO_MIGRADA com o grupo novo', async () => {
    const c = await cenario();
    const l = await entrada(c, { qtd: 10 });
    const g = await grupo(c, c.A, BOI);
    const antiga = await posicaoMigrada(c, g, l);
    const r = await transferir(c, [{ posicao_id: antiga.id, quantidade: 1 }], c.B);
    assert.equal(r.statusCode, 409, r.body);
    assert.deepEqual([r.json().code, r.json().details.posicao_id, r.json().details.posicao_nova_id], ['REBANHO_POSICAO_MIGRADA', antiga.id, g.id]);
    const p = await rebanho(c, 'Pesagem', [{ lote_id: antiga.id, peso_medio_kg: 400 }]);
    assert.equal(p.statusCode, 409, p.body);
    assert.equal(p.json().code, 'REBANHO_POSICAO_MIGRADA');
    const j = await juntar(c, g, [antiga]);
    assert.equal(j.statusCode, 409, j.body);
    assert.equal(j.json().code, 'REBANHO_POSICAO_MIGRADA');
    const ed = await req('PATCH', `/rebanho/posicoes/${antiga.id}/informacoes`, c.tok, { empresa_id: c.empresa.id, nome: 'X' });
    assert.equal(ed.statusCode, 409, ed.body);
    assert.equal(ed.json().code, 'REBANHO_POSICAO_MIGRADA');
    assert.equal(await prisma().eventoRebanho.count({ where: { cliente_id: c.cliente.id, NOT: { tipo: 'ENTRADA' } } }), 0);
  });

  test('I1: editar informação muda nome e cor; mudar o identificador normalizado → 409 REBANHO_IDENTIFICADOR_POR_COMANDO', async () => {
    const c = await cenario();
    await entrada(c, { qtd: 10, extra: { identificador_sigla: 'AZ', identificador_cor: '#0000ff' } });
    const g = await grupo(c, c.A, BOI, 'AZ');
    const r = await ok(req('PATCH', `/rebanho/posicoes/${g.id}/informacoes`, c.tok, { empresa_id: c.empresa.id, nome: 'Bois do fundo', identificador_cor: '#ff0000', identificador_sigla: ' az ' }), 200);
    assert.deepEqual(r.alterados.sort(), ['identificador_cor', 'nome']);
    assert.equal(r.posicao.nome, 'Bois do fundo');
    assert.equal(r.posicao.origens.length, 1);
    const x = await req('PATCH', `/rebanho/posicoes/${g.id}/informacoes`, c.tok, { empresa_id: c.empresa.id, identificador_sigla: 'VD' });
    assert.equal(x.statusCode, 409, x.body);
    assert.equal(x.json().code, 'REBANHO_IDENTIFICADOR_POR_COMANDO');
    const y = await req('PATCH', `/rebanho/posicoes/${g.id}/informacoes`, c.tok, { empresa_id: c.empresa.id, identificador_sigla: null });
    assert.equal(y.json().code, 'REBANHO_IDENTIFICADOR_POR_COMANDO');
    const atual = await prisma().posicaoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: g.id } } });
    assert.deepEqual([atual.identificador_sigla, atual.identificador_cor, atual.nome], ['AZ', '#ff0000', 'Bois do fundo']);
  });

  test('X1: exclusão da entrada sem fato posterior sai pela origem; com fato posterior no grupo → 409', async () => {
    const c = await cenario();
    const a = await entrada(c, { qtd: 10, peso: 200, data: '2026-10-01' });
    const b = await entrada(c, { qtd: 10, peso: 400, data: '2026-10-05' });
    const g = await grupo(c, c.A, BOI);
    assert.equal(await peso(c, g.id), 300);
    // A entrada mais recente (nada depois dela no grupo) sai; o peso volta ao do grupo antes dela.
    const del = await req('DELETE', `/lotes/${b.id}`, c.tok);
    assert.equal(del.statusCode, 204, del.body);
    assert.deepEqual(await porOrigem(c, g.id), { [a.id]: 10 });
    assert.equal(await peso(c, g.id), 200);
    assert.equal((await prisma().eventoRebanho.findFirst({ where: { cliente_id: c.cliente.id, operation_id: `entrada-${b.id}` } })).situacao, 'cancelado');
    // Com um fato posterior (pesagem) no grupo, a entrada anterior não sai.
    await ok(rebanho(c, 'Pesagem', [{ lote_id: g.id, peso_medio_kg: 210 }]));
    const r = await req('DELETE', `/lotes/${a.id}`, c.tok);
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'LOTE_DELETE_BLOCKED');
    assert.deepEqual(await porOrigem(c, g.id), { [a.id]: 10 });
    await conferir(c);
  });

  test('C1: correção da entrada move a partida para o grupo certo com a mesma origem; com movimento → origem_com_movimento', async () => {
    const c = await cenario();
    const outra = await entrada(c, { qtd: 5, peso: 300, data: '2026-10-01', area: c.B });
    const l = await entrada(c, { qtd: 10, peso: 300, data: '2026-10-02' });
    const elegivel = await ok(req('GET', `/lotes/${l.id}/elegibilidade-correcao-entrada`, c.tok), 200);
    assert.equal(elegivel.elegivel, true, JSON.stringify(elegivel));
    const atual = (await ok(req('GET', `/lotes/${l.id}`, c.tok), 200)).updated_date;
    const r = await ok(req('POST', `/lotes/${l.id}/correcao-entrada`, c.tok, {
      operation_id: opId(), motivo: 'pasto errado', estado_esperado: { updated_date: atual }, campos: { quantidade: 12, peso_entrada_kg: 400, area_entrada_id: c.B.id },
    }), 200);
    const gA = await grupo(c, c.A, BOI);
    const gB = await grupo(c, c.B, BOI);
    assert.equal(r.posicao_id, gB.id);
    assert.deepEqual(await porOrigem(c, gA.id), {});
    assert.deepEqual(await porOrigem(c, gB.id), { [outra.id]: 5, [l.id]: 12 });
    assert.equal(await peso(c, gB.id), Number(((5 * 300 + 12 * 400) / 17).toFixed(4)), 'peso ponderado no grupo de destino');
    const ev = await eventoDe(c, r.evento_id);
    assert.deepEqual(ev.dados.origens, [{ posicao_id: gB.id, origem_id: l.id, delta: 12 }]);
    await conferir(c);
    // Um movimento posterior no grupo bloqueia a correção (o grupo é compartilhado).
    await ok(transferir(c, [{ posicao_id: gB.id, quantidade: 2 }], c.A, '2026-11-01'));
    const bloqueada = await ok(req('GET', `/lotes/${outra.id}/elegibilidade-correcao-entrada`, c.tok), 200);
    assert.equal(bloqueada.elegivel, false);
    assert.ok(['origem_com_movimento', 'movimentacao_ativa'].includes(bloqueada.motivo), bloqueada.motivo);
    const depois = await prisma().partidaRebanho.findMany({ where: { cliente_id: c.cliente.id, origem_id: l.id } });
    assert.ok(depois.length >= 2);
    await conferir(c);
  });
});
