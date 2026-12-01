/**
 * Rebanho por pasto × categoria, etapa 4 — o COMANDO DO IDENTIFICADOR (`POST /rebanho/comandos/identificador`).
 *
 * Pôr, trocar ou tirar o identificador é um movimento entre dois grupos do mesmo pasto e categoria. Quem está no
 * campo nunca escolhe a origem (decisão de 2026-12-01): as cabeças saem de cada origem pela regra proporcional.
 * Cada prova confere o BANCO: grupos, partidas com origem, `identificador_desde`, peso, evento marcado, ponte de
 * histórico na forma da mudança de categoria, cancelamento, idempotência, recusas e a volta do modelo.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { env } from '../src/config/env.js';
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
const recusado = async (r, status, codigo) => {
  const x = await r;
  assert.equal(x.statusCode, status, x.body);
  assert.equal(x.json().code, codigo, x.body);
  return x.json();
};
const BOI = 'Boi 25 a 36 meses';

/** Empresa no ledger (modo entradas); `modeloNovo` = já no modelo pasto × categoria (sem migração). */
const cenario = async ({ modeloNovo = true } = {}) => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await p.empresa.create({ data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const A = await p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: '1', nome: 'PASTO A', tamanho_hectares: 10 } });
  const c = { cliente: adm.cliente, tok, empresa, setor, A };
  await ok(req('POST', '/rebanho/ativacao', tok, { operation_id: opId(), empresa_id: empresa.id, modo: 'entradas' }));
  if (modeloNovo) {
    await p.rebanhoLedgerAtivacao.update({
      where: { cliente_id_empresa_id: { cliente_id: adm.cliente.id, empresa_id: empresa.id } },
      data: { modelo: 'pasto_categoria', modelo_ativado_em: new Date() },
    });
  }
  return c;
};
const entrada = (c, { qtd, data, peso = 300 }) => ok(req('POST', '/lotes', c.tok, {
  empresa_id: c.empresa.id, quantidade_cabecas: qtd, categoria: BOI, sexo: 'Macho', setor_id: c.setor.id, area_entrada_id: c.A.id, area_atual_id: c.A.id,
  data_entrada: data, motivo_entrada: 'Compra', status: 'Ativo', peso_medio_kg: peso,
}));
/** 10 cabeças de duas origens no mesmo grupo: L1 = 6 (300 kg, mais antiga), L2 = 4 (360 kg). */
const duasOrigens = async (c) => {
  const L1 = await entrada(c, { qtd: 6, data: '2026-10-01', peso: 300 });
  const L2 = await entrada(c, { qtd: 4, data: '2026-10-02', peso: 360 });
  return { L1, L2, g: await grupo(c, null) };
};

const identificador = (c, posicaoId, quantidade, ident, data = '2026-11-01', extra = {}) =>
  req('POST', '/rebanho/comandos/identificador', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, posicao_id: posicaoId, quantidade, data_movimentacao: data, identificador: ident, ...extra });
const cancelar = (c, movId) => req('POST', `/movimentacoes-mapa/${movId}/cancelamento`, c.tok, { operation_id: opId(), motivo: 'teste do identificador' });

/** Grupo do pasto A (categoria Boi) pelo identificador normalizado. */
const grupo = async (c, ident) => {
  const ps = await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id, area_id: c.A.id } });
  return ps.find((p) => p.chave_identidade.startsWith('["pc",') && (JSON.parse(p.chave_identidade)[4] ?? null) === ident) ?? null;
};
const releia = (c, id) => prisma().posicaoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id } } });
const porOrigem = async (c, posicaoId) => {
  const ps = await prisma().partidaRebanho.findMany({ where: { cliente_id: c.cliente.id, posicao_id: posicaoId, ativa: true } });
  const m = {};
  for (const p of ps) m[p.origem_id] = (m[p.origem_id] ?? 0) + p.delta;
  return Object.fromEntries(Object.entries(m).filter(([, v]) => v !== 0));
};
const dia = (d) => (d ? d.toISOString().slice(0, 10) : null);

/** Invariantes do modelo novo: toda partida com origem, Σ por origem = saldo, nada negativo, verificação íntegra. */
const conferir = async (c) => {
  const partidas = await prisma().partidaRebanho.findMany({ where: { cliente_id: c.cliente.id } });
  assert.deepEqual(partidas.filter((x) => !x.origem_id).map((x) => x.id), [], 'toda partida tem origem_id');
  const ativas = partidas.filter((x) => x.ativa);
  for (const pos of await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id } })) {
    const daPos = ativas.filter((x) => x.posicao_id === pos.id);
    assert.equal(pos.quantidade_cabecas, daPos.reduce((t, x) => t + x.delta, 0), `projeção de ${pos.id}`);
    const origens = {};
    for (const x of daPos) origens[x.origem_id] = (origens[x.origem_id] ?? 0) + x.delta;
    for (const [o, v] of Object.entries(origens)) assert.ok(v >= 0, `origem ${o} ≥ 0 em ${pos.id}`);
  }
  const v = await ok(req('GET', `/rebanho/verificacao?empresa_id=${c.empresa.id}`, c.tok), 200);
  assert.equal(v.modelo, 'pasto_categoria');
  assert.equal(v.integro, true, JSON.stringify(v));
};

describe('Modelo novo — comando do identificador', () => {
  test('ID1: pôr a sigla "Q" em 4 de 10 cabeças de duas origens → proporcional, identificador_desde, peso, evento e ponte', async () => {
    const c = await cenario();
    const { L1, L2, g } = await duasOrigens(c);
    const r = await ok(identificador(c, g.id, 4, { sigla: 'q', nome: 'Quarentena', cor: '#ff0000' }));
    const gQ = await grupo(c, 'Q');
    assert.ok(gQ, 'grupo com o identificador criado no mesmo pasto e categoria');
    assert.equal(gQ.categoria, g.categoria);
    assert.equal(gQ.identificador_sigla, 'Q');
    assert.equal(gQ.identificador_cor, '#ff0000');
    assert.equal(dia(gQ.identificador_desde), '2026-11-01');
    const esperado = Object.fromEntries(repartirProporcional([
      { origem_id: L1.id, saldo: 6, data_entrada: '2026-10-01', numero_entrada: null },
      { origem_id: L2.id, saldo: 4, data_entrada: '2026-10-02', numero_entrada: null },
    ], 4).filter((p) => p.quantidade > 0).map((p) => [p.origem_id, p.quantidade]));
    assert.deepEqual(await porOrigem(c, gQ.id), esperado);
    assert.deepEqual(await porOrigem(c, g.id), { [L1.id]: 6 - (esperado[L1.id] ?? 0), [L2.id]: 4 - (esperado[L2.id] ?? 0) });
    assert.equal((await releia(c, g.id)).quantidade_cabecas, 6);
    assert.equal((await releia(c, gQ.id)).quantidade_cabecas, 4);
    // Peso acompanha a fonte: (6×300 + 4×360) / 10 = 324.
    assert.equal(Number((await releia(c, gQ.id)).peso_medio_kg), 324);
    // Evento: MUDANCA_CATEGORIA marcado como comando do identificador.
    const ev = await prisma().eventoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: r.evento.id } } });
    assert.equal(ev.tipo, 'MUDANCA_CATEGORIA');
    assert.equal(ev.dados.modelo, 'pasto_categoria');
    assert.equal(ev.dados.comando, 'identificador');
    assert.equal(ev.dados.origens.reduce((t, o) => t + o.delta, 0), 0);
    assert.equal(ev.dados.origens.filter((o) => o.posicao_id === gQ.id).reduce((t, o) => t + o.delta, 0), 4);
    // Ponte: tipo "Identificador", partes na forma da mudança de categoria.
    assert.equal(r.movimentacao.tipo, 'Identificador');
    assert.equal(r.movimentacao.linhas.length, 1);
    const [parte] = r.movimentacao.linhas[0].partes;
    assert.deepEqual([parte.de_posicao_id, parte.para_posicao_id, parte.quantidade, parte.modo], [g.id, gQ.id, 4, 'parcial']);
    assert.deepEqual(Object.fromEntries(parte.origens.map((o) => [o.origem_id, o.quantidade])), esperado);
    // Resposta: as duas posições, com modelo e identificador_desde em cada item.
    const rq = r.posicoes.find((p) => p.id === gQ.id);
    assert.deepEqual([rq.modelo, rq.identificador_desde, rq.quantidade_cabecas, rq.origens.reduce((t, o) => t + o.cabecas, 0)], ['pasto_categoria', '2026-11-01', 4, 4]);
    assert.equal(r.posicoes.find((p) => p.id === g.id).modelo, 'pasto_categoria');
    // A leitura também leva modelo e identificador_desde.
    const lista = await ok(req('GET', `/rebanho/posicoes?empresa_id=${c.empresa.id}`, c.tok), 200);
    const lq = lista.itens.find((i) => i.id === gQ.id);
    assert.deepEqual([lq.modelo, lq.identificador_desde], ['pasto_categoria', '2026-11-01']);
    await conferir(c);
  });

  test('ID2: tirar a sigla junta de volta; entrar num grupo com cabeças mantém a data; grupo esvaziado e reusado ganha a data nova', async () => {
    const c = await cenario();
    const { L1, L2, g } = await duasOrigens(c);
    await ok(identificador(c, g.id, 4, { sigla: 'Q' }, '2026-11-01'));
    const gQ = await grupo(c, 'Q');
    // Mais 2 para o grupo Q que já tem cabeças: a data fica.
    await ok(identificador(c, g.id, 2, { sigla: 'Q' }, '2026-11-03'));
    assert.equal((await releia(c, gQ.id)).quantidade_cabecas, 6);
    assert.equal(dia((await releia(c, gQ.id)).identificador_desde), '2026-11-01', 'grupo com cabeças mantém a data');
    // Tirar o identificador de todas: volta ao grupo sem identificador (identificador null).
    const r = await ok(identificador(c, gQ.id, 6, null, '2026-11-04'));
    assert.equal(r.movimentacao.linhas[0].partes[0].modo, 'total');
    assert.equal((await releia(c, gQ.id)).quantidade_cabecas, 0);
    assert.equal((await releia(c, g.id)).quantidade_cabecas, 10);
    assert.deepEqual(await porOrigem(c, g.id), { [L1.id]: 6, [L2.id]: 4 }, 'as origens voltam inteiras ao grupo sem identificador');
    // Reusar o grupo Q esvaziado: a data passa a ser a deste fato.
    await ok(identificador(c, g.id, 3, { sigla: 'Q' }, '2026-11-06'));
    assert.equal((await releia(c, gQ.id)).quantidade_cabecas, 3);
    assert.equal(dia((await releia(c, gQ.id)).identificador_desde), '2026-11-06', 'grupo vazio reusado ganha a data nova');
    assert.equal(await prisma().posicaoRebanho.count({ where: { cliente_id: c.cliente.id } }), 2, 'o mesmo grupo Q é reusado');
    await conferir(c);
  });

  test('ID3: cancelar pela rota única de cancelamento desfaz o movimento', async () => {
    const c = await cenario();
    const { L1, L2, g } = await duasOrigens(c);
    const r = await ok(identificador(c, g.id, 4, { sigla: 'Q' }));
    const gQ = await grupo(c, 'Q');
    const x = await ok(cancelar(c, r.movimentacao.id), 200);
    assert.equal(x.movimentacao.situacao, 'cancelado');
    assert.equal((await releia(c, gQ.id)).quantidade_cabecas, 0);
    assert.equal((await releia(c, g.id)).quantidade_cabecas, 10);
    assert.deepEqual(await porOrigem(c, g.id), { [L1.id]: 6, [L2.id]: 4 });
    const ev = await prisma().eventoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id: r.evento.id } } });
    assert.equal(ev.situacao, 'cancelado');
    await conferir(c);
  });

  test('ID4: mesmo operation_id = replay (nada novo); payload diferente = conflito', async () => {
    const c = await cenario();
    const { g } = await duasOrigens(c);
    const corpo = { operation_id: opId(), empresa_id: c.empresa.id, posicao_id: g.id, quantidade: 4, data_movimentacao: '2026-11-01', identificador: { sigla: 'Q' } };
    const r1 = await ok(req('POST', '/rebanho/comandos/identificador', c.tok, corpo));
    const r2 = await ok(req('POST', '/rebanho/comandos/identificador', c.tok, corpo));
    assert.equal(r1.replay, false);
    assert.equal(r2.replay, true);
    assert.equal(r2.evento.id, r1.evento.id);
    assert.equal(await prisma().eventoRebanho.count({ where: { cliente_id: c.cliente.id, tipo: 'MUDANCA_CATEGORIA' } }), 1);
    assert.equal((await releia(c, g.id)).quantidade_cabecas, 6);
    await recusado(req('POST', '/rebanho/comandos/identificador', c.tok, { ...corpo, quantidade: 3 }), 409, 'IDEMPOTENCY_CONFLICT');
    await conferir(c);
  });

  test('ID5: recusas — cabeças insuficientes, mesmo identificador, fazenda fora do modelo novo, corpo inválido', async () => {
    const c = await cenario();
    const { g } = await duasOrigens(c);
    await recusado(identificador(c, g.id, 11, { sigla: 'Q' }), 409, 'MANEJO_SALDO_INSUFICIENTE');
    // Antes da segunda entrada só havia 6.
    await recusado(identificador(c, g.id, 7, { sigla: 'Q' }, '2026-10-01'), 409, 'MANEJO_SALDO_INSUFICIENTE');
    await recusado(identificador(c, g.id, 1, null), 409, 'REBANHO_IDENTIFICADOR_IGUAL');
    await recusado(identificador(c, g.id, 1, { nome: '  ', sigla: '' }), 409, 'REBANHO_IDENTIFICADOR_IGUAL');
    await ok(identificador(c, g.id, 4, { sigla: 'Q' }));
    const gQ = await grupo(c, 'Q');
    await recusado(identificador(c, gQ.id, 1, { sigla: ' q ', cor: '#00ff00' }), 409, 'REBANHO_IDENTIFICADOR_IGUAL');
    // Corpo estrito: origem não é campo do comando.
    await recusado(identificador(c, g.id, 1, { sigla: 'Z' }, '2026-11-01', { origem_id: 'x' }), 400, 'REQUEST_VALIDATION_FAILED');
    assert.equal(await prisma().eventoRebanho.count({ where: { cliente_id: c.cliente.id, tipo: 'MUDANCA_CATEGORIA' } }), 1, 'só o movimento aceito');
    await conferir(c);

    // Fazenda no modelo de hoje (por origem): 409, nada gravado.
    const antiga = await cenario({ modeloNovo: false });
    await entrada(antiga, { qtd: 5, data: '2026-10-01' });
    const pos = await prisma().posicaoRebanho.findFirst({ where: { cliente_id: antiga.cliente.id } });
    await recusado(identificador(antiga, pos.id, 1, { sigla: 'Q' }), 409, 'REBANHO_MODELO_NOVO_INATIVO');
    assert.equal(await prisma().eventoRebanho.count({ where: { cliente_id: antiga.cliente.id, tipo: 'MUDANCA_CATEGORIA' } }), 0);
  });

  test('ID6: migração → identificador no modelo novo → volta → nova simulação sem diferenças', async () => {
    const c = await cenario({ modeloNovo: false });
    const L1 = await entrada(c, { qtd: 6, data: '2026-10-01', peso: 300 });
    const L2 = await entrada(c, { qtd: 4, data: '2026-10-02', peso: 360 });
    const sim = await ok(req('POST', '/rebanho/modelo-novo/simulacao', c.tok, { empresa_id: c.empresa.id }), 200);
    assert.deepEqual(sim.diferencas, [], JSON.stringify(sim.diferencas));
    await ok(req('POST', '/rebanho/modelo-novo/ativacao', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, assinatura_simulacao: sim.assinatura }));
    const g = await grupo(c, null);
    assert.deepEqual(await porOrigem(c, g.id), { [L1.id]: 6, [L2.id]: 4 });
    await ok(identificador(c, g.id, 4, { sigla: 'Q' }, '2026-12-01'));
    const gQ = await grupo(c, 'Q');
    await ok(identificador(c, gQ.id, 2, null, '2026-12-02'));
    assert.equal((await releia(c, g.id)).quantidade_cabecas, 8);
    await conferir(c);

    const vo = await ok(req('POST', '/rebanho/modelo-novo/volta', c.tok, { operation_id: opId(), empresa_id: c.empresa.id, motivo: 'teste do identificador' }), 200);
    assert.deepEqual(vo.conferencia.diferencas, []);
    const total = (await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id } })).reduce((t, p) => t + p.quantidade_cabecas, 0);
    assert.equal(total, 10, 'o rebanho continua com 10 cabeças');
    const v = await ok(req('GET', `/rebanho/verificacao?empresa_id=${c.empresa.id}`, c.tok), 200);
    assert.equal(v.integro, true, JSON.stringify(v));

    const sim2 = await ok(req('POST', '/rebanho/modelo-novo/simulacao', c.tok, { empresa_id: c.empresa.id }), 200);
    assert.deepEqual(sim2.diferencas, [], JSON.stringify(sim2.diferencas));
    assert.equal(sim2.pode_ativar, true);
  });
});
