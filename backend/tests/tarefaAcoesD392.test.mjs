/**
 * D-PROD-392 (Fatia 2) — ações da tarefa: iniciar, pausar, retomar, concluir, reabrir e cancelar.
 *
 * AC-01 cada ação válida leva ao estado certo
 * AC-02 cada ação fora de hora: 409 TAREFA_TRANSICAO_INVALIDA (com o estado atual e a ação)
 * AC-03 concluir sem observação, reabrir e cancelar sem motivo: 400 com o código certo
 * AC-04 pausar sem motivo pode
 * AC-05 o dia a dia completo: tempo trabalhado, data de início só no primeiro iniciar, data de conclusão, histórico com autor
 * AC-06 reabrir limpa a data de conclusão; cancelar soma o trecho aberto
 * AC-07 data de conclusão é o dia no fuso da fazenda (São Paulo quando não há fuso)
 * AC-08 trecho com fim antes do início soma 0
 * AC-09 data do evento no futuro: 400; operation_id ou ação inválidos: 400
 * AC-10 mesma operação repetida: mesma resposta, uma linha no histórico, sem tempo em dobro
 * AC-11 mesma operação com corpo diferente: 409 IDEMPOTENCY_CONFLICT
 * AC-12 versao_esperada velha: 409 REGISTRO_VERSAO_CONFLITO; sem ela, não confere
 * AC-13 tempoTrabalhadoDosEventos refaz o tempo a partir do histórico
 * AC-14 app antigo: PATCH com status vira a ação equivalente; sem transição, o status é ignorado
 * AC-15 PATCH não muda mais data de início e data de conclusão
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarFazendaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { tempoTrabalhadoDosEventos } from '../src/modules/lancamentosTarefa/tempoTrabalhadoTarefa.js';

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

const criarTarefa = async (token, extra = {}) => {
  const r = await req('POST', '/lancamentos-tarefa', token, { empresa_id: 'emp-1', titulo: 'ARRUMAR CERCA', ...extra });
  assert.equal(r.statusCode, 201, r.body);
  return r.json();
};

const acao = (token, id, nome, extra = {}) =>
  req('POST', `/lancamentos-tarefa/${id}/acoes`, token, { operation_id: randomUUID(), acao: nome, ...extra });

const acaoOk = async (token, id, nome, extra = {}) => {
  const r = await acao(token, id, nome, extra);
  assert.equal(r.statusCode, 200, `${nome}: ${r.body}`);
  return r.json();
};

const tarefaAtual = async (token, id) => {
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

const eventos = async (clienteId, tarefaId) => (await historico(clienteId, tarefaId)).map((h) => h.evento);

/** Começo do expediente (no passado para qualquer relógio de teste). */
const T0 = '2026-11-02T12:00:00.000Z';
const mais = (minutos) => new Date(Date.parse(T0) + minutos * 60_000).toISOString();
const iso = (v) => (v === null || v === undefined ? null : new Date(v).toISOString());

/** O que cada ação exige no corpo para não cair na falta de motivo/observação. */
const EXIGE = Object.freeze({
  iniciar: {},
  pausar: {},
  retomar: {},
  concluir: { observacao: 'Serviço feito' },
  reabrir: { motivo: 'Ficou mal feito' },
  cancelar: { motivo: 'Não precisa mais' },
});

/** De onde cada ação pode sair, e para onde vai. */
const VALIDAS = Object.freeze({
  iniciar: { de: ['Pendente'], para: 'Em Andamento' },
  pausar: { de: ['Em Andamento'], para: 'Pausada' },
  retomar: { de: ['Pausada'], para: 'Em Andamento' },
  concluir: { de: ['Em Andamento', 'Pausada'], para: 'Concluída' },
  reabrir: { de: ['Concluída'], para: 'Em Andamento' },
  cancelar: { de: ['Pendente', 'Em Andamento', 'Pausada'], para: 'Cancelada' },
});

const ESTADOS = ['Pendente', 'Em Andamento', 'Pausada', 'Concluída', 'Cancelada'];

/** Leva a tarefa ao estado pedido pelas próprias ações. */
const levarA = async (token, id, estado) => {
  if (estado === 'Pendente') return;
  if (estado === 'Cancelada') {
    await acaoOk(token, id, 'cancelar', { data_evento: mais(1), motivo: 'Chuva' });
    return;
  }
  await acaoOk(token, id, 'iniciar', { data_evento: mais(0) });
  if (estado === 'Pausada') await acaoOk(token, id, 'pausar', { data_evento: mais(2) });
  if (estado === 'Concluída') await acaoOk(token, id, 'concluir', { data_evento: mais(2), observacao: 'Pronto' });
};

describe('D-PROD-392 — ações da tarefa (estados)', () => {
  test('AC-01 cada ação válida leva ao estado certo', async () => {
    const f = await fazenda();
    for (const [nome, { de, para }] of Object.entries(VALIDAS)) {
      for (const origem of de) {
        const t = await criarTarefa(f.token, { titulo: `${nome} de ${origem}` });
        await levarA(f.token, t.id, origem);
        const r = await acao(f.token, t.id, nome, { data_evento: mais(10), ...EXIGE[nome] });
        assert.equal(r.statusCode, 200, `${nome} de ${origem}: ${r.body}`);
        assert.equal(r.json().status, para, `${nome} de ${origem}`);
        assert.equal(r.json().id, t.id);
      }
    }
  });

  test('AC-02 cada ação fora de hora: 409 TAREFA_TRANSICAO_INVALIDA, nada muda', async () => {
    const f = await fazenda();
    for (const estado of ESTADOS) {
      const t = await criarTarefa(f.token, { titulo: `em ${estado}` });
      await levarA(f.token, t.id, estado);
      const antes = await eventos(f.clienteId, t.id);
      for (const [nome, { de }] of Object.entries(VALIDAS)) {
        if (de.includes(estado)) continue;
        const r = await acao(f.token, t.id, nome, { data_evento: mais(10), ...EXIGE[nome] });
        assert.equal(r.statusCode, 409, `${nome} em ${estado}: ${r.body}`);
        assert.equal(r.json().code, 'TAREFA_TRANSICAO_INVALIDA', `${nome} em ${estado}`);
        assert.equal(r.json().details?.estado_atual, estado, `details.estado_atual de ${nome} em ${estado}`);
        assert.equal(r.json().details?.acao, nome, `details.acao de ${nome} em ${estado}`);
      }
      assert.equal((await tarefaAtual(f.token, t.id)).status, estado, `continua ${estado}`);
      assert.deepEqual(await eventos(f.clienteId, t.id), antes, `nenhum histórico novo em ${estado}`);
    }
  });

  test('AC-03 concluir sem observação, reabrir e cancelar sem motivo: 400 com o código certo', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    await acaoOk(f.token, t.id, 'iniciar', { data_evento: mais(0) });

    const semObs = await acao(f.token, t.id, 'concluir', { data_evento: mais(5) });
    assert.equal(semObs.statusCode, 400, semObs.body);
    assert.equal(semObs.json().code, 'TAREFA_OBSERVACAO_OBRIGATORIA');
    const obsEmBranco = await acao(f.token, t.id, 'concluir', { data_evento: mais(5), observacao: '   ' });
    assert.equal(obsEmBranco.statusCode, 400, obsEmBranco.body);

    const semMotivoCancelar = await acao(f.token, t.id, 'cancelar', { data_evento: mais(5) });
    assert.equal(semMotivoCancelar.statusCode, 400, semMotivoCancelar.body);
    assert.equal(semMotivoCancelar.json().code, 'TAREFA_MOTIVO_OBRIGATORIO');
    const motivoEmBranco = await acao(f.token, t.id, 'cancelar', { data_evento: mais(5), motivo: '  ' });
    assert.equal(motivoEmBranco.statusCode, 400, motivoEmBranco.body);

    await acaoOk(f.token, t.id, 'concluir', { data_evento: mais(6), observacao: 'Pronto' });
    const semMotivoReabrir = await acao(f.token, t.id, 'reabrir', { data_evento: mais(7) });
    assert.equal(semMotivoReabrir.statusCode, 400, semMotivoReabrir.body);
    assert.equal(semMotivoReabrir.json().code, 'TAREFA_MOTIVO_OBRIGATORIO');

    assert.equal((await tarefaAtual(f.token, t.id)).status, 'Concluída');
    assert.deepEqual(await eventos(f.clienteId, t.id), ['Início', 'Conclusão']);
  });

  test('AC-04 pausar sem motivo pode; com motivo, o motivo vai para o histórico', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    await acaoOk(f.token, t.id, 'iniciar', { data_evento: mais(0) });
    const p1 = await acaoOk(f.token, t.id, 'pausar', { data_evento: mais(1) });
    assert.equal(p1.status, 'Pausada');
    await acaoOk(f.token, t.id, 'retomar', { data_evento: mais(2) });
    await acaoOk(f.token, t.id, 'pausar', { data_evento: mais(3), motivo: 'Almoço' });
    const pausas = (await historico(f.clienteId, t.id)).filter((h) => h.evento === 'Pausa');
    assert.equal(pausas.length, 2);
    assert.equal(pausas[0].descricao ?? null, null);
    assert.equal(pausas[1].descricao, 'Almoço');
  });
});

describe('D-PROD-392 — tempo, datas e histórico', () => {
  test('AC-05 dia completo: 10 min, pausa de 20, mais 15 → 25 min trabalhados; histórico com autor', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token, { fotos: ['https://f/antes.jpg'] });
    assert.equal(t.trabalhado_segundos, 0, 'tarefa nova: 0 segundos');
    assert.equal(t.em_andamento_desde, null);

    const ini = await acaoOk(f.token, t.id, 'iniciar', { data_evento: T0 });
    assert.equal(ini.status, 'Em Andamento');
    assert.equal(iso(ini.data_inicio), T0, 'data de início = data do evento');
    assert.equal(iso(ini.em_andamento_desde), T0);
    assert.equal(ini.trabalhado_segundos, 0);

    const pau = await acaoOk(f.token, t.id, 'pausar', { data_evento: mais(10), motivo: 'Faltou arame' });
    assert.equal(pau.status, 'Pausada');
    assert.equal(pau.trabalhado_segundos, 10 * 60);
    assert.equal(pau.em_andamento_desde, null);

    const ret = await acaoOk(f.token, t.id, 'retomar', { data_evento: mais(30) });
    assert.equal(ret.status, 'Em Andamento');
    assert.equal(iso(ret.em_andamento_desde), mais(30));
    assert.equal(iso(ret.data_inicio), T0, 'retomar não mexe na data de início');
    assert.equal(ret.trabalhado_segundos, 10 * 60);

    const con = await acaoOk(f.token, t.id, 'concluir', {
      data_evento: mais(45),
      observacao: 'Cerca arrumada',
      fotos_adicionar: ['https://f/depois.jpg'],
    });
    assert.equal(con.status, 'Concluída');
    assert.equal(con.trabalhado_segundos, 25 * 60);
    assert.equal(con.em_andamento_desde, null);
    assert.equal(con.data_conclusao, '2026-11-02');
    assert.equal(con.observacoes_conclusao, 'Cerca arrumada');
    assert.deepEqual(con.fotos, ['https://f/antes.jpg', 'https://f/depois.jpg'], 'fotos_adicionar soma às fotos');
    assert.equal(iso(con.data_inicio), T0);
    assert.equal(con.atrasada, false, 'sem prazo não atrasa');

    const banco = await prisma().lancamentoTarefa.findFirst({ where: { cliente_id: f.clienteId, id: t.id } });
    assert.equal(banco.trabalhado_segundos, 25 * 60);
    assert.equal(banco.em_andamento_desde, null);

    const h = await historico(f.clienteId, t.id);
    const execucao = h.filter((x) => ['Início', 'Pausa', 'Retomada', 'Conclusão'].includes(x.evento));
    assert.deepEqual(
      execucao.map((x) => [x.evento, x.status, x.descricao ?? null, iso(x.data_evento)]),
      [
        ['Início', 'Em Andamento', null, T0],
        ['Pausa', 'Pausada', 'Faltou arame', mais(10)],
        ['Retomada', 'Em Andamento', null, mais(30)],
        ['Conclusão', 'Concluída', 'Cerca arrumada', mais(45)],
      ]
    );
    for (const x of execucao) {
      assert.equal(x.autor_id, f.usuario.id, `autor_id em ${x.evento}`);
      assert.equal(x.autor_nome, 'Operador de Teste', `autor_nome em ${x.evento}`);
    }
  });

  test('AC-06 reabrir limpa a data de conclusão e volta a contar; cancelar soma o trecho aberto', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    await acaoOk(f.token, t.id, 'iniciar', { data_evento: T0 });
    await acaoOk(f.token, t.id, 'concluir', { data_evento: mais(20), observacao: 'Pronto' });

    const re = await acaoOk(f.token, t.id, 'reabrir', { data_evento: mais(60), motivo: 'Ficou torta' });
    assert.equal(re.status, 'Em Andamento');
    assert.equal(re.data_conclusao, null, 'reabrir limpa a data de conclusão');
    assert.equal(iso(re.em_andamento_desde), mais(60));
    assert.equal(re.trabalhado_segundos, 20 * 60);
    assert.equal(iso(re.data_inicio), T0, 'reabrir não mexe na data de início');

    const ca = await acaoOk(f.token, t.id, 'cancelar', { data_evento: mais(70), motivo: 'Vamos trocar a cerca toda' });
    assert.equal(ca.status, 'Cancelada');
    assert.equal(ca.trabalhado_segundos, 30 * 60, '20 min + 10 min do trecho aberto');
    assert.equal(ca.em_andamento_desde, null);

    const h = await historico(f.clienteId, t.id);
    const reab = h.find((x) => x.evento === 'Reabertura');
    assert.equal(reab?.descricao, 'Ficou torta');
    assert.equal(reab?.status, 'Em Andamento');
    const canc = h.find((x) => x.evento === 'Cancelamento');
    assert.equal(canc?.descricao, 'Vamos trocar a cerca toda');
    assert.equal(canc?.status, 'Cancelada');
    assert.equal(canc?.autor_id, f.usuario.id);
  });

  test('AC-07 data de conclusão é o dia no fuso da fazenda (sem fuso: São Paulo)', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    await acaoOk(f.token, t.id, 'iniciar', { data_evento: '2026-11-02T20:00:00.000Z' });
    // 01:30 em UTC do dia 3 = 22:30 do dia 2 em São Paulo.
    const con = await acaoOk(f.token, t.id, 'concluir', { data_evento: '2026-11-03T01:30:00.000Z', observacao: 'Pronto' });
    assert.equal(con.data_conclusao, '2026-11-02');
    assert.equal(con.trabalhado_segundos, 5.5 * 3600);
  });

  test('AC-08 trecho com fim antes do início soma 0', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    await acaoOk(f.token, t.id, 'iniciar', { data_evento: mais(30) });
    const p = await acaoOk(f.token, t.id, 'pausar', { data_evento: mais(10) });
    assert.equal(p.trabalhado_segundos, 0);
  });

  test('AC-09 data do evento no futuro: 400; operation_id ou ação inválidos: 400', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    const futuro = await acao(f.token, t.id, 'iniciar', { data_evento: '2099-01-01T00:00:00.000Z' });
    assert.equal(futuro.statusCode, 400, futuro.body);
    const semOp = await req('POST', `/lancamentos-tarefa/${t.id}/acoes`, f.token, { acao: 'iniciar' });
    assert.equal(semOp.statusCode, 400, semOp.body);
    const opRuim = await req('POST', `/lancamentos-tarefa/${t.id}/acoes`, f.token, { operation_id: 'nao-e-uuid', acao: 'iniciar' });
    assert.equal(opRuim.statusCode, 400, opRuim.body);
    const acaoRuim = await acao(f.token, t.id, 'voar');
    assert.equal(acaoRuim.statusCode, 400, acaoRuim.body);
    assert.equal((await tarefaAtual(f.token, t.id)).status, 'Pendente');
    assert.deepEqual(await eventos(f.clienteId, t.id), []);
  });

  test('AC-09b a rota também atende com o prefixo /api/native e sem data (agora)', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    const r = await req('POST', `/api/native/lancamentos-tarefa/${t.id}/acoes`, f.token, { operation_id: randomUUID(), acao: 'iniciar' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().status, 'Em Andamento');
    assert.ok(r.json().data_inicio, 'sem data_evento, a data é agora');
    assert.ok(r.json().em_andamento_desde);
  });
});

describe('D-PROD-392 — repetição e versão', () => {
  test('AC-10 mesma operação repetida: mesma resposta, uma linha no histórico, sem tempo em dobro', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    const opIni = randomUUID();
    const ini1 = await req('POST', `/lancamentos-tarefa/${t.id}/acoes`, f.token, { operation_id: opIni, acao: 'iniciar', data_evento: T0 });
    assert.equal(ini1.statusCode, 200, ini1.body);

    const opPausa = randomUUID();
    const corpoPausa = { operation_id: opPausa, acao: 'pausar', data_evento: mais(10), motivo: 'Chuva' };
    const p1 = await req('POST', `/lancamentos-tarefa/${t.id}/acoes`, f.token, corpoPausa);
    assert.equal(p1.statusCode, 200, p1.body);
    const p2 = await req('POST', `/lancamentos-tarefa/${t.id}/acoes`, f.token, corpoPausa);
    assert.equal(p2.statusCode, 200, p2.body);
    assert.deepEqual(p2.json(), p1.json(), 'a repetição devolve a mesma resposta');

    // A versão esperada fica fora da conferência do corpo: repetir com ela ainda é a mesma operação.
    const p3 = await req('POST', `/lancamentos-tarefa/${t.id}/acoes`, f.token, { ...corpoPausa, versao_esperada: t.updated_date });
    assert.equal(p3.statusCode, 200, p3.body);
    assert.deepEqual(p3.json(), p1.json());

    // Repetir o iniciar depois de a tarefa ter andado: devolve a resposta guardada, não 409 de transição.
    const ini2 = await req('POST', `/lancamentos-tarefa/${t.id}/acoes`, f.token, { operation_id: opIni, acao: 'iniciar', data_evento: T0 });
    assert.equal(ini2.statusCode, 200, ini2.body);
    assert.deepEqual(ini2.json(), ini1.json());

    const atual = await tarefaAtual(f.token, t.id);
    assert.equal(atual.status, 'Pausada');
    assert.equal(atual.trabalhado_segundos, 10 * 60, 'sem tempo em dobro');
    assert.deepEqual(await eventos(f.clienteId, t.id), ['Início', 'Pausa']);
  });

  test('AC-11 mesma operação com corpo diferente: 409 IDEMPOTENCY_CONFLICT', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    await acaoOk(f.token, t.id, 'iniciar', { data_evento: T0 });
    const op = randomUUID();
    const a = await req('POST', `/lancamentos-tarefa/${t.id}/acoes`, f.token, { operation_id: op, acao: 'pausar', data_evento: mais(10), motivo: 'Chuva' });
    assert.equal(a.statusCode, 200, a.body);
    const b = await req('POST', `/lancamentos-tarefa/${t.id}/acoes`, f.token, { operation_id: op, acao: 'pausar', data_evento: mais(10), motivo: 'Sol' });
    assert.equal(b.statusCode, 409, b.body);
    assert.equal(b.json().code, 'IDEMPOTENCY_CONFLICT');
    assert.deepEqual(await eventos(f.clienteId, t.id), ['Início', 'Pausa']);
  });

  test('AC-12 versao_esperada velha: 409 REGISTRO_VERSAO_CONFLITO; atual ou ausente: grava', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    const velha = t.updated_date;
    const editada = await req('PATCH', `/lancamentos-tarefa/${t.id}`, f.token, { titulo: 'ARRUMAR CERCA DO CURRAL' });
    assert.equal(editada.statusCode, 200, editada.body);
    assert.notEqual(editada.json().updated_date, velha);

    const conflito = await acao(f.token, t.id, 'iniciar', { data_evento: T0, versao_esperada: velha });
    assert.equal(conflito.statusCode, 409, conflito.body);
    assert.equal(conflito.json().code, 'REGISTRO_VERSAO_CONFLITO');
    assert.equal((await tarefaAtual(f.token, t.id)).status, 'Pendente');
    assert.deepEqual(await eventos(f.clienteId, t.id), []);

    const certa = await acao(f.token, t.id, 'iniciar', { data_evento: T0, versao_esperada: editada.json().updated_date });
    assert.equal(certa.statusCode, 200, certa.body);

    // Sem versão: não confere (a versão mudou com o iniciar, e a pausa passa).
    const semVersao = await acao(f.token, t.id, 'pausar', { data_evento: mais(5) });
    assert.equal(semVersao.statusCode, 200, semVersao.body);
  });
});

describe('D-PROD-392 — tempo refeito pelo histórico', () => {
  test('AC-13 tempoTrabalhadoDosEventos dá o mesmo tempo que a tarefa guarda', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    await acaoOk(f.token, t.id, 'iniciar', { data_evento: T0 });
    await acaoOk(f.token, t.id, 'pausar', { data_evento: mais(10) });
    await acaoOk(f.token, t.id, 'retomar', { data_evento: mais(30) });
    const con = await acaoOk(f.token, t.id, 'concluir', { data_evento: mais(45), observacao: 'Pronto' });
    assert.equal(con.trabalhado_segundos, 25 * 60);

    const h = await historico(f.clienteId, t.id);
    const agora = new Date(mais(600));
    assert.equal(tempoTrabalhadoDosEventos(h, agora), 25 * 60, 'pelas linhas do banco');
    const publicos = h.map((x) => ({ evento: x.evento, data_evento: x.data_evento.toISOString() }));
    assert.equal(tempoTrabalhadoDosEventos(publicos, agora), 25 * 60, 'pelas linhas públicas (data em texto)');

    // Trecho ainda aberto conta até "agora".
    const aberto = [
      { evento: 'Início', data_evento: T0 },
      { evento: 'Pausa', data_evento: mais(10) },
      { evento: 'Retomada', data_evento: mais(30) },
    ];
    assert.equal(tempoTrabalhadoDosEventos(aberto, new Date(mais(35))), 15 * 60);
    // Reabertura volta a contar; cancelamento fecha.
    const comReabertura = [
      { evento: 'Início', data_evento: T0 },
      { evento: 'Conclusão', data_evento: mais(20) },
      { evento: 'Reabertura', data_evento: mais(60) },
      { evento: 'Cancelamento', data_evento: mais(70) },
    ];
    assert.equal(tempoTrabalhadoDosEventos(comReabertura, new Date(mais(500))), 30 * 60);
    assert.equal(tempoTrabalhadoDosEventos([], new Date(mais(500))), 0);
  });
});

describe('D-PROD-392 — compatibilidade com o app antigo (PATCH com status)', () => {
  test('AC-14a Pendente → "Em Andamento" pelo PATCH vira iniciar', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    const r = await req('PATCH', `/lancamentos-tarefa/${t.id}`, f.token, { status: 'Em Andamento' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().status, 'Em Andamento');
    assert.ok(r.json().data_inicio, 'data de início preenchida');
    assert.ok(r.json().em_andamento_desde, 'em andamento desde preenchido');
    const h = await historico(f.clienteId, t.id);
    assert.equal(h.filter((x) => x.evento === 'Início').length, 1);
    assert.equal(h.find((x) => x.evento === 'Início').autor_id, f.usuario.id);
  });

  test('AC-14b Em Andamento → "Concluída" pelo PATCH vira concluir (com a observação ou "Concluída")', async () => {
    const f = await fazenda();
    const a = await criarTarefa(f.token, { titulo: 'COM OBS' });
    await acaoOk(f.token, a.id, 'iniciar', { data_evento: T0 });
    const ra = await req('PATCH', `/lancamentos-tarefa/${a.id}`, f.token, { status: 'Concluída', observacoes_conclusao: 'Feito pelo app antigo' });
    assert.equal(ra.statusCode, 200, ra.body);
    assert.equal(ra.json().status, 'Concluída');
    assert.ok(ra.json().data_conclusao, 'data de conclusão preenchida');
    assert.equal(ra.json().em_andamento_desde, null);
    assert.ok(ra.json().trabalhado_segundos > 0, 'o trecho aberto foi somado');
    const ha = (await historico(f.clienteId, a.id)).filter((x) => x.evento === 'Conclusão');
    assert.equal(ha.length, 1);
    assert.equal(ha[0].descricao, 'Feito pelo app antigo');

    const b = await criarTarefa(f.token, { titulo: 'SEM OBS' });
    await acaoOk(f.token, b.id, 'iniciar', { data_evento: T0 });
    const rb = await req('PATCH', `/lancamentos-tarefa/${b.id}`, f.token, { status: 'Concluída' });
    assert.equal(rb.statusCode, 200, rb.body);
    assert.equal(rb.json().status, 'Concluída');
    const hb = (await historico(f.clienteId, b.id)).filter((x) => x.evento === 'Conclusão');
    assert.equal(hb.length, 1);
    assert.equal(hb[0].descricao, 'Concluída');
  });

  test('AC-14c "Cancelada" pelo PATCH vira cancelar com o motivo do app antigo', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    const r = await req('PATCH', `/lancamentos-tarefa/${t.id}`, f.token, { status: 'Cancelada' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().status, 'Cancelada');
    const h = (await historico(f.clienteId, t.id)).filter((x) => x.evento === 'Cancelamento');
    assert.equal(h.length, 1);
    assert.equal(h[0].descricao, 'Cancelada pelo app antigo');
  });

  test('AC-14d status sem transição válida é ignorado; o resto da edição vale', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    // Pendente → Concluída não existe (precisa iniciar antes).
    const r1 = await req('PATCH', `/lancamentos-tarefa/${t.id}`, f.token, { status: 'Concluída', titulo: 'NOVO TÍTULO' });
    assert.equal(r1.statusCode, 200, r1.body);
    assert.equal(r1.json().status, 'Pendente');
    assert.equal(r1.json().titulo, 'NOVO TÍTULO');
    assert.equal(r1.json().data_conclusao, null);

    const c = await criarTarefa(f.token, { titulo: 'CONCLUÍDA' });
    await levarA(f.token, c.id, 'Concluída');
    const r2 = await req('PATCH', `/lancamentos-tarefa/${c.id}`, f.token, { status: 'Pendente' });
    assert.equal(r2.statusCode, 200, r2.body);
    assert.equal(r2.json().status, 'Concluída');

    const x = await criarTarefa(f.token, { titulo: 'CANCELADA' });
    await levarA(f.token, x.id, 'Cancelada');
    const r3 = await req('PATCH', `/lancamentos-tarefa/${x.id}`, f.token, { status: 'Em Andamento' });
    assert.equal(r3.statusCode, 200, r3.body);
    assert.equal(r3.json().status, 'Cancelada');

    assert.deepEqual(await eventos(f.clienteId, t.id), [], 'nenhum evento de execução na primeira');
  });

  test('AC-15 PATCH não muda mais data de início nem data de conclusão', async () => {
    const f = await fazenda();
    const t = await criarTarefa(f.token);
    const r = await req('PATCH', `/lancamentos-tarefa/${t.id}`, f.token, { data_inicio: '2026-10-01T10:00:00.000Z', data_conclusao: '2026-10-02' });
    assert.ok([200, 400].includes(r.statusCode), r.body);
    const atual = await tarefaAtual(f.token, t.id);
    assert.equal(atual.data_inicio, null);
    assert.equal(atual.data_conclusao, null);
    assert.equal(atual.status, 'Pendente');
  });
});
