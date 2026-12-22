/**
 * D-PROD-392 (Fatia 2) — vários responsáveis, prazo com hora e tarefa atrasada.
 *
 * RP-01 criar com responsaveis_ids [a, b]: lista na ordem, e responsavel_id/responsavel = o primeiro
 * RP-02 app antigo com só responsavel_id: vira uma linha de responsável
 * RP-03 editar tirando b e pondo c: histórico "Responsável removido" e "Responsável incluído"; o primeiro muda junto
 * RP-04 mais de 10 responsáveis: 400, nada gravado
 * RP-05 usuário de outra fazenda: recusado, nada gravado
 * RP-06 prazo com data e hora; mudar grava "Prazo alterado" (de X para Y); outra edição não grava
 * RP-07 hora inválida: 400
 * RP-08 atrasada: prazo passado e tarefa aberta; não atrasa concluída, cancelada, sem prazo ou com prazo futuro
 * RP-09 atrasada olha a hora no fuso da fazenda (sem hora = fim do dia)
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarFazendaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { comRelogioDeTeste } from '../src/modules/rebanhoLedger/rebanhoLedgerTempo.js';

/** @type {import('fastify').FastifyInstance} */
let app;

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

const prisma = () => getPrismaClient();

const req = (method, url, token, payload) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

/** Fazenda nova com a conta de acesso total (quem gerencia as tarefas). */
const fazenda = async () => {
  const t = await criarTenant();
  await criarFazendaDeTeste(prisma(), t.cliente.id, 'emp-1');
  const { corpo } = await autenticarNoApp(app, t.credenciais);
  assert.ok(corpo.token, 'login');
  return { clienteId: t.cliente.id, token: corpo.token, usuario: t.usuario };
};

/** Pessoa da fazenda (só o cadastro; não precisa entrar). */
const pessoa = async (clienteId, nome) => {
  const u = await prisma().usuario.create({
    data: { cliente_id: clienteId, nome, login: `p-${randomUUID().slice(0, 8)}`, senha_hash: 'x', papel_tenant: 'usuario' },
  });
  return { id: u.id, nome };
};

const criar = (token, extra = {}) => req('POST', '/lancamentos-tarefa', token, { empresa_id: 'emp-1', titulo: 'VACINAR BEZERROS', ...extra });

const criarOk = async (token, extra = {}) => {
  const r = await criar(token, extra);
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};

const editar = (token, id, corpo) => req('PATCH', `/lancamentos-tarefa/${id}`, token, corpo);

const acaoOk = async (token, id, acao, extra = {}) => {
  const r = await req('POST', `/lancamentos-tarefa/${id}/acoes`, token, { operation_id: randomUUID(), acao, ...extra });
  assert.equal(r.statusCode, 200, `${acao}: ${r.body}`);
  return r.json();
};

const daLista = async (token, id) => {
  const r = await req('GET', '/lancamentos-tarefa', token);
  assert.equal(r.statusCode, 200, r.body);
  const t = r.json().find((x) => x.id === id);
  assert.ok(t, 'a tarefa está na lista');
  return t;
};

const historico = (clienteId, tarefaId) =>
  prisma().historicoLancamentoTarefa.findMany({
    where: { cliente_id: clienteId, tarefa_id: tarefaId },
    orderBy: [{ data_evento: 'asc' }, { createdAt: 'asc' }],
  });

const linhasDeResponsavel = (clienteId, tarefaId) =>
  prisma().tarefaResponsavel.findMany({ where: { cliente_id: clienteId, tarefa_id: tarefaId }, orderBy: { createdAt: 'asc' } });

const resp = (p) => ({ usuario_id: p.id, nome: p.nome });

describe('D-PROD-392 — responsáveis', () => {
  test('RP-01 criar com dois responsáveis: lista na ordem e o primeiro no campo antigo', async () => {
    const f = await fazenda();
    const ana = await pessoa(f.clienteId, 'ANA');
    const beto = await pessoa(f.clienteId, 'BETO');
    const t = await criarOk(f.token, { responsaveis_ids: [ana.id, beto.id] });
    assert.deepEqual(t.responsaveis, [resp(ana), resp(beto)]);
    assert.equal(t.responsavel_id, ana.id);
    assert.equal(t.responsavel, 'ANA');
    const linhas = await linhasDeResponsavel(f.clienteId, t.id);
    assert.deepEqual(linhas.map((l) => l.usuario_id).sort(), [ana.id, beto.id].sort());
    assert.deepEqual((await daLista(f.token, t.id)).responsaveis, [resp(ana), resp(beto)], 'a lista também traz os responsáveis');
  });

  test('RP-02 app antigo com só responsavel_id vira uma linha de responsável', async () => {
    const f = await fazenda();
    const ana = await pessoa(f.clienteId, 'ANA');
    const t = await criarOk(f.token, { responsavel_id: ana.id });
    assert.deepEqual(t.responsaveis, [resp(ana)]);
    assert.equal(t.responsavel_id, ana.id);
    assert.equal(t.responsavel, 'ANA', 'o nome vem do cadastro');
    assert.equal((await linhasDeResponsavel(f.clienteId, t.id)).length, 1);

    const semNinguem = await criarOk(f.token, { titulo: 'SEM RESPONSÁVEL' });
    assert.deepEqual(semNinguem.responsaveis, []);
  });

  test('RP-03 editar tirando um e pondo outro grava o histórico; o primeiro muda junto', async () => {
    const f = await fazenda();
    const ana = await pessoa(f.clienteId, 'ANA');
    const beto = await pessoa(f.clienteId, 'BETO');
    const caio = await pessoa(f.clienteId, 'CAIO');
    const t = await criarOk(f.token, { responsaveis_ids: [ana.id, beto.id] });

    const r1 = await editar(f.token, t.id, { responsaveis_ids: [ana.id, caio.id] });
    assert.equal(r1.statusCode, 200, r1.body);
    assert.deepEqual(r1.json().responsaveis, [resp(ana), resp(caio)]);
    const h = await historico(f.clienteId, t.id);
    const removido = h.filter((x) => x.evento === 'Responsável removido');
    const incluido = h.filter((x) => x.evento === 'Responsável incluído' && x.descricao === 'CAIO');
    assert.deepEqual(removido.map((x) => x.descricao), ['BETO']);
    assert.equal(incluido.length, 1);
    assert.equal(removido[0].autor_id, f.usuario.id);
    assert.equal(incluido[0].autor_nome, 'Operador de Teste');

    const r2 = await editar(f.token, t.id, { responsaveis_ids: [caio.id] });
    assert.equal(r2.statusCode, 200, r2.body);
    assert.deepEqual(r2.json().responsaveis, [resp(caio)]);
    assert.equal(r2.json().responsavel_id, caio.id, 'o campo antigo acompanha o primeiro');
    assert.equal(r2.json().responsavel, 'CAIO');

    const r3 = await editar(f.token, t.id, { responsaveis_ids: [] });
    assert.equal(r3.statusCode, 200, r3.body);
    assert.deepEqual(r3.json().responsaveis, []);
    assert.equal(r3.json().responsavel_id, null);
    assert.equal((await linhasDeResponsavel(f.clienteId, t.id)).length, 0);

    // Mesma lista de novo: nada muda e nenhum histórico de responsável é gravado.
    const antes = (await historico(f.clienteId, t.id)).length;
    const r4 = await editar(f.token, t.id, { responsaveis_ids: [] });
    assert.equal(r4.statusCode, 200, r4.body);
    assert.equal((await historico(f.clienteId, t.id)).length, antes);
  });

  test('RP-04 mais de 10 responsáveis: 400, nada gravado', async () => {
    const f = await fazenda();
    const onze = [];
    for (let i = 0; i < 11; i += 1) onze.push(await pessoa(f.clienteId, `PESSOA ${i + 1}`));
    const r = await criar(f.token, { responsaveis_ids: onze.map((p) => p.id) });
    assert.equal(r.statusCode, 400, r.body);
    assert.equal(await prisma().lancamentoTarefa.count({ where: { cliente_id: f.clienteId } }), 0);

    const dez = await criarOk(f.token, { responsaveis_ids: onze.slice(0, 10).map((p) => p.id) });
    assert.equal(dez.responsaveis.length, 10, 'dez pode');
    const e = await editar(f.token, dez.id, { responsaveis_ids: onze.map((p) => p.id) });
    assert.equal(e.statusCode, 400, e.body);
    assert.equal((await linhasDeResponsavel(f.clienteId, dez.id)).length, 10);
  });

  test('RP-05 usuário de outra fazenda: recusado, nada gravado', async () => {
    const f = await fazenda();
    const outra = await fazenda();
    const ana = await pessoa(f.clienteId, 'ANA');
    const deFora = await pessoa(outra.clienteId, 'DE FORA');

    const r = await criar(f.token, { responsaveis_ids: [ana.id, deFora.id] });
    assert.ok(r.statusCode >= 400 && r.statusCode < 500, `recusado (${r.statusCode}): ${r.body}`);
    assert.equal(await prisma().lancamentoTarefa.count({ where: { cliente_id: f.clienteId } }), 0);

    const legado = await criar(f.token, { responsavel_id: deFora.id });
    assert.ok(legado.statusCode >= 400 && legado.statusCode < 500, `recusado pelo campo antigo (${legado.statusCode}): ${legado.body}`);

    const t = await criarOk(f.token, { responsaveis_ids: [ana.id] });
    const e = await editar(f.token, t.id, { responsaveis_ids: [deFora.id] });
    assert.ok(e.statusCode >= 400 && e.statusCode < 500, `recusado na edição (${e.statusCode}): ${e.body}`);
    assert.deepEqual((await daLista(f.token, t.id)).responsaveis, [resp(ana)]);
    assert.equal(await prisma().tarefaResponsavel.count({ where: { usuario_id: deFora.id } }), 0);
  });
});

describe('D-PROD-392 — prazo', () => {
  test('RP-06 prazo com data e hora; mudar grava "Prazo alterado"; outra edição não', async () => {
    const f = await fazenda();
    const t = await criarOk(f.token, { data_prevista: '2099-12-10', hora_prevista: '08:30' });
    assert.equal(t.data_prevista, '2099-12-10');
    assert.equal(t.hora_prevista, '08:30');

    const r1 = await editar(f.token, t.id, { hora_prevista: '17:00' });
    assert.equal(r1.statusCode, 200, r1.body);
    assert.equal(r1.json().hora_prevista, '17:00');
    const r2 = await editar(f.token, t.id, { data_prevista: '2099-12-11' });
    assert.equal(r2.statusCode, 200, r2.body);
    assert.equal(r2.json().data_prevista, '2099-12-11');

    const prazos = (await historico(f.clienteId, t.id)).filter((x) => x.evento === 'Prazo alterado');
    assert.equal(prazos.length, 2);
    for (const p of prazos) {
      assert.match(String(p.descricao), /^de .+ para .+$/i, `descrição "de X para Y": ${p.descricao}`);
      assert.equal(p.autor_id, f.usuario.id);
    }
    assert.match(String(prazos[0].descricao), /08:30/);
    assert.match(String(prazos[0].descricao), /17:00/);

    const r3 = await editar(f.token, t.id, { titulo: 'VACINAR OS BEZERROS' });
    assert.equal(r3.statusCode, 200, r3.body);
    const r4 = await editar(f.token, t.id, { data_prevista: '2099-12-11', hora_prevista: '17:00' });
    assert.equal(r4.statusCode, 200, r4.body);
    assert.equal((await historico(f.clienteId, t.id)).filter((x) => x.evento === 'Prazo alterado').length, 2, 'só muda quando o prazo muda');

    const r5 = await editar(f.token, t.id, { hora_prevista: null });
    assert.equal(r5.statusCode, 200, r5.body);
    assert.equal(r5.json().hora_prevista, null, 'dá para tirar a hora');
  });

  test('RP-07 hora inválida: 400', async () => {
    const f = await fazenda();
    for (const hora of ['25:00', '12:60', '7:30', 'meio-dia']) {
      const r = await criar(f.token, { data_prevista: '2099-12-10', hora_prevista: hora });
      assert.equal(r.statusCode, 400, `${hora}: ${r.body}`);
    }
    assert.equal(await prisma().lancamentoTarefa.count({ where: { cliente_id: f.clienteId } }), 0);
    const t = await criarOk(f.token, { data_prevista: '2099-12-10', hora_prevista: '23:59' });
    const e = await editar(f.token, t.id, { hora_prevista: '25:00' });
    assert.equal(e.statusCode, 400, e.body);
    assert.equal((await daLista(f.token, t.id)).hora_prevista, '23:59');
    const zero = await criarOk(f.token, { data_prevista: '2099-12-10', hora_prevista: '00:00' });
    assert.equal(zero.hora_prevista, '00:00');
  });
});

describe('D-PROD-392 — atrasada', () => {
  test('RP-08 prazo passado e tarefa aberta atrasa; concluída, cancelada, sem prazo ou prazo futuro não', async () => {
    const f = await fazenda();
    const passada = await criarOk(f.token, { titulo: 'PASSADA', data_prevista: '2026-01-10' });
    assert.equal(passada.atrasada, true, 'pendente com prazo passado');
    const passadaComHora = await criarOk(f.token, { titulo: 'PASSADA COM HORA', data_prevista: '2026-01-10', hora_prevista: '23:59' });
    assert.equal(passadaComHora.atrasada, true);
    const futura = await criarOk(f.token, { titulo: 'FUTURA', data_prevista: '2099-12-31', hora_prevista: '08:00' });
    assert.equal(futura.atrasada, false);
    const semPrazo = await criarOk(f.token, { titulo: 'SEM PRAZO' });
    assert.equal(semPrazo.atrasada, false);

    const andando = await acaoOk(f.token, passada.id, 'iniciar', { data_evento: '2026-11-02T12:00:00.000Z' });
    assert.equal(andando.atrasada, true, 'em andamento com prazo passado');
    const pausada = await acaoOk(f.token, passada.id, 'pausar', { data_evento: '2026-11-02T12:10:00.000Z' });
    assert.equal(pausada.atrasada, true, 'pausada com prazo passado');
    const concluida = await acaoOk(f.token, passada.id, 'concluir', { data_evento: '2026-11-02T12:20:00.000Z', observacao: 'Pronto' });
    assert.equal(concluida.atrasada, false, 'concluída não atrasa');

    const cancelada = await acaoOk(f.token, passadaComHora.id, 'cancelar', { data_evento: '2026-11-02T12:00:00.000Z', motivo: 'Não precisa' });
    assert.equal(cancelada.atrasada, false, 'cancelada não atrasa');

    const lista = (await req('GET', '/lancamentos-tarefa', f.token)).json();
    const porId = Object.fromEntries(lista.map((x) => [x.id, x.atrasada]));
    assert.deepEqual(porId, { [passada.id]: false, [passadaComHora.id]: false, [futura.id]: false, [semPrazo.id]: false });
    const outra = await criarOk(f.token, { titulo: 'OUTRA PASSADA', data_prevista: '2026-02-01' });
    assert.equal((await daLista(f.token, outra.id)).atrasada, true, 'na lista também');
  });

  test('RP-09 a hora conta no fuso da fazenda; sem hora, o prazo é o fim do dia', async () => {
    // Relógio de teste: 15:00 em UTC = 12:00 em São Paulo (só vale com NODE_ENV=test, como o runner define).
    await comRelogioDeTeste('2027-06-15T15:00:00.000Z', async () => {
      const f = await fazenda();
      const onze = await criarOk(f.token, { titulo: 'ATÉ 11H', data_prevista: '2027-06-15', hora_prevista: '11:00' });
      assert.equal(onze.atrasada, true, 'prazo 11:00 já passou às 12:00 de São Paulo');
      const treze = await criarOk(f.token, { titulo: 'ATÉ 13H', data_prevista: '2027-06-15', hora_prevista: '13:00' });
      assert.equal(treze.atrasada, false, 'prazo 13:00 ainda não chegou (seria atrasada se a hora fosse lida em UTC)');
      const semHora = await criarOk(f.token, { titulo: 'HOJE', data_prevista: '2027-06-15' });
      assert.equal(semHora.atrasada, false, 'sem hora = fim do dia');
      const ontem = await criarOk(f.token, { titulo: 'ONTEM', data_prevista: '2027-06-14' });
      assert.equal(ontem.atrasada, true);
    });
  });
});
