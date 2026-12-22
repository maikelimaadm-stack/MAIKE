/**
 * MAIKE-ID-GLOBAL — o número sequencial de cada lançamento, por organização. PostgreSQL real.
 *
 * Prova:
 *  - IG-01  20 criações em paralelo → 20 números distintos e consecutivos (1..20), um por lançamento;
 *  - IG-02  duas organizações numeram de forma independente, cada uma a partir de 1;
 *  - IG-03  a repetição da mesma criação (id do aparelho) não gera número novo nem buraco;
 *  - IG-04  transação desfeita não deixa número gravado nem consome a sequência;
 *  - IG-05  rastro: usuário da sessão, aparelho do cabeçalho `X-Maike-Aparelho` (UUID; outro valor vira null)
 *           e request_id do `x-request-id`;
 *  - IG-06  as rotas de leitura (pelo número e pelo lançamento), 404 por tenant, sem vazar de outra organização;
 *  - IG-07  cadastro (não lançamento) não ganha número; o lote de auditoria numera consecutivo; sem `tx`, a
 *           numeração usa transação própria;
 *  - IG-08  o mesmo (paralelo + repetição) com o papel de PRODUÇÃO (não dono, RLS ligado: D-PROD-253).
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarFazendaDeTeste } from './helpers.mjs';
import { comPapelNaoDono } from './papelNaoDono.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { registrarEvento, registrarEventosEmLote } from '../src/modules/auditoria/auditService.js';
import { ENTIDADES_LANCAMENTO, ehCriacaoDeLancamento } from '../src/modules/idGlobal/entidadesLancamento.js';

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

const prisma = () => /** @type {any} */ (getPrismaClient());

/** Fazenda (de verdade) da conta de cada token: dois clientes no mesmo teste não dividem o id. @type {Map<string, string>} */
const fazendaDe = new Map();

const tenantAutenticado = async () => {
  const { cliente, usuario, credenciais } = await criarTenant();
  const { corpo } = await autenticarNoApp(app, credenciais);
  fazendaDe.set(corpo.token, await criarFazendaDeTeste(prisma(), cliente.id, 'emp-1'));
  return { token: corpo.token, clienteId: cliente.id, usuarioId: usuario.id };
};

const auth = (/** @type {string} */ token, extras = {}) => ({ authorization: `Bearer ${token}`, ...extras });

/** Cria um lançamento de tarefa (lançamento numerado) pela rota de sempre. */
const criarTarefa = async (/** @type {string} */ token, { id, headers = {} } = /** @type {{id?: string, headers?: Record<string,string>}} */ ({})) =>
  app.inject({
    method: 'POST',
    url: '/lancamentos-tarefa',
    headers: auth(token, headers),
    payload: { empresa_id: fazendaDe.get(token), titulo: 'Tarefa numerada', data_pedido: '2026-10-27', ...(id ? { id } : {}) },
  });

const numerosDo = async (/** @type {string} */ clienteId) =>
  /** @type {any[]} */ (await prisma().registroGlobal.findMany({ where: { cliente_id: clienteId }, orderBy: { id_global: 'asc' } }));

const contextoDe = (/** @type {string} */ clienteId, /** @type {string} */ usuarioId, extras = {}) => ({
  requestId: `req-${randomUUID().slice(0, 8)}`,
  aparelhoId: null,
  auth: { clienteId, usuarioId, login: 'teste' },
  ...extras,
});

describe('MAIKE-ID-GLOBAL — a lista de lançamentos', () => {
  test('lista congelada; só as ações de criação numeram', () => {
    assert.ok(Object.isFrozen(ENTIDADES_LANCAMENTO));
    assert.ok(ENTIDADES_LANCAMENTO.includes('LancamentoTarefa'));
    assert.equal(ehCriacaoDeLancamento('LancamentoTarefa', 'create'), true);
    assert.equal(ehCriacaoDeLancamento('LancamentoTarefa', 'update'), false);
    assert.equal(ehCriacaoDeLancamento('TipoTarefa', 'create'), false, 'cadastro não é lançamento');
    assert.equal(ehCriacaoDeLancamento('EntradaEstoque', 'entrada_estoque.confirmar'), true);
  });
});

describe('MAIKE-ID-GLOBAL — numeração', () => {
  test('IG-01: 20 criações em paralelo → 1..20, distintos, um por lançamento', async () => {
    const { token, clienteId } = await tenantAutenticado();
    const respostas = await Promise.all(Array.from({ length: 20 }, () => criarTarefa(token)));
    for (const r of respostas) assert.equal(r.statusCode, 201, r.body);
    const ids = respostas.map((r) => r.json().id);
    const linhas = await numerosDo(clienteId);
    assert.deepEqual(linhas.map((l) => l.id_global), Array.from({ length: 20 }, (_, i) => i + 1));
    assert.deepEqual(new Set(linhas.map((l) => l.registro_id)), new Set(ids));
    assert.ok(linhas.every((l) => l.entidade === 'LancamentoTarefa'));
  });

  test('IG-02: duas organizações numeram cada uma a partir de 1', async () => {
    const a = await tenantAutenticado();
    const b = await tenantAutenticado();
    await Promise.all([criarTarefa(a.token), criarTarefa(b.token), criarTarefa(a.token), criarTarefa(b.token), criarTarefa(a.token)]);
    assert.deepEqual((await numerosDo(a.clienteId)).map((l) => l.id_global), [1, 2, 3]);
    assert.deepEqual((await numerosDo(b.clienteId)).map((l) => l.id_global), [1, 2]);
  });

  test('IG-03: repetir a mesma criação (id do aparelho) não gera número novo nem buraco', async () => {
    const { token, clienteId } = await tenantAutenticado();
    const id = randomUUID();
    const r1 = await criarTarefa(token, { id });
    assert.equal(r1.statusCode, 201, r1.body);
    const repeticoes = await Promise.all([criarTarefa(token, { id }), criarTarefa(token, { id }), criarTarefa(token, { id })]);
    for (const r of repeticoes) assert.ok([200, 201].includes(r.statusCode), r.body);
    for (const r of repeticoes) assert.equal(r.json().id, id);
    const outra = await criarTarefa(token);
    assert.equal(outra.statusCode, 201);
    const linhas = await numerosDo(clienteId);
    assert.deepEqual(linhas.map((l) => [l.id_global, l.registro_id]), [[1, id], [2, outra.json().id]]);
  });

  test('IG-04: transação desfeita não deixa número nem consome a sequência', async () => {
    const { clienteId, usuarioId } = await tenantAutenticado();
    const contexto = contextoDe(clienteId, usuarioId);
    const falso = randomUUID();
    await assert.rejects(
      prisma().$transaction(async (/** @type {any} */ tx) => {
        await registrarEvento(contexto, { acao: 'create', entidade: 'LancamentoTarefa', entidadeId: falso, dadosNovos: { id: falso } }, tx);
        assert.equal(await tx.registroGlobal.count({ where: { cliente_id: clienteId } }), 1, 'dentro da transação o número existe');
        throw new Error('desfaz');
      }),
      /desfaz/
    );
    assert.equal(await prisma().registroGlobal.count({ where: { cliente_id: clienteId } }), 0);
    // A próxima criação recebe o 1: a reserva desfeita não deixou buraco.
    const certo = randomUUID();
    await prisma().$transaction((/** @type {any} */ tx) =>
      registrarEvento(contexto, { acao: 'create', entidade: 'LancamentoTarefa', entidadeId: certo, dadosNovos: { id: certo } }, tx));
    assert.deepEqual((await numerosDo(clienteId)).map((l) => [l.id_global, l.registro_id]), [[1, certo]]);
  });

  test('IG-05: rastro — usuário da sessão, aparelho do cabeçalho e request_id', async () => {
    const { token, clienteId, usuarioId } = await tenantAutenticado();
    const aparelho = randomUUID();
    const r1 = await criarTarefa(token, { headers: { 'x-maike-aparelho': aparelho.toUpperCase(), 'x-request-id': 'req-ig05-a' } });
    const r2 = await criarTarefa(token, { headers: { 'x-maike-aparelho': 'nao-e-uuid', 'x-request-id': 'req-ig05-b' } });
    const r3 = await criarTarefa(token);
    for (const r of [r1, r2, r3]) assert.equal(r.statusCode, 201, r.body);
    const porRegistro = new Map((await numerosDo(clienteId)).map((l) => [l.registro_id, l]));
    const l1 = porRegistro.get(r1.json().id);
    assert.equal(l1.usuario_id, usuarioId);
    assert.equal(l1.aparelho_id, aparelho, 'UUID normalizado em minúsculas');
    assert.equal(l1.request_id, 'req-ig05-a');
    assert.equal(porRegistro.get(r2.json().id).aparelho_id, null, 'cabeçalho que não é UUID vira null, sem erro');
    assert.equal(porRegistro.get(r2.json().id).request_id, 'req-ig05-b');
    assert.equal(porRegistro.get(r3.json().id).aparelho_id, null);
  });

  test('IG-07: cadastro não numera; lote numera consecutivo; sem tx usa transação própria', async () => {
    const { token, clienteId, usuarioId } = await tenantAutenticado();
    const grupo = await app.inject({ method: 'POST', url: '/grupos-atividade', headers: auth(token), payload: { nome_grupo: 'GRUPO IG', ativo: true } });
    assert.equal(grupo.statusCode, 201);
    assert.equal(await prisma().registroGlobal.count({ where: { cliente_id: clienteId } }), 0, 'GrupoAtividade é cadastro');

    const contexto = contextoDe(clienteId, usuarioId);
    const [x, y, z] = [randomUUID(), randomUUID(), randomUUID()];
    await prisma().$transaction((/** @type {any} */ tx) =>
      registrarEventosEmLote(contexto, [
        { acao: 'create', entidade: 'LancamentoTarefa', entidadeId: x },
        { acao: 'create', entidade: 'TipoTarefa', entidadeId: randomUUID() },
        { acao: 'create', entidade: 'HistoricoLancamentoTarefa', entidadeId: y },
        { acao: 'update', entidade: 'LancamentoTarefa', entidadeId: x },
        { acao: 'create', entidade: 'LancamentoTarefa', entidadeId: x },
      ], tx));
    await registrarEvento(contexto, { acao: 'create', entidade: 'LancamentoTarefa', entidadeId: z });
    assert.deepEqual((await numerosDo(clienteId)).map((l) => [l.id_global, l.entidade, l.registro_id]), [
      [1, 'LancamentoTarefa', x], [2, 'HistoricoLancamentoTarefa', y], [3, 'LancamentoTarefa', z],
    ]);
    const auditados = await prisma().auditLog.count({ where: { cliente_id: clienteId, entidade_id: { in: [x, y, z] } } });
    assert.equal(auditados, 5, 'a auditoria segue gravando tudo, inclusive a repetição');
  });
});

describe('MAIKE-ID-GLOBAL — rotas de leitura', () => {
  test('IG-06: pelo número e pelo lançamento; 404 por tenant; sem token 401', async () => {
    const a = await tenantAutenticado();
    const b = await tenantAutenticado();
    const aparelho = randomUUID();
    const criada = await criarTarefa(a.token, { headers: { 'x-maike-aparelho': aparelho } });
    assert.equal(criada.statusCode, 201);
    const tarefaId = criada.json().id;

    const porNumero = await app.inject({ method: 'GET', url: '/registros-globais/numero/1', headers: auth(a.token) });
    assert.equal(porNumero.statusCode, 200, porNumero.body);
    const corpo = porNumero.json();
    assert.deepEqual(Object.keys(corpo).sort(), ['aparelho_id', 'createdAt', 'entidade', 'id_global', 'registro_id', 'usuario_id']);
    assert.equal(corpo.id_global, 1);
    assert.equal(corpo.entidade, 'LancamentoTarefa');
    assert.equal(corpo.registro_id, tarefaId);
    assert.equal(corpo.usuario_id, a.usuarioId);
    assert.equal(corpo.aparelho_id, aparelho);
    assert.ok(!Number.isNaN(Date.parse(corpo.createdAt)));

    const porRegistro = await app.inject({ method: 'GET', url: `/registros-globais/LancamentoTarefa/${tarefaId}`, headers: auth(a.token) });
    assert.equal(porRegistro.statusCode, 200);
    assert.deepEqual(porRegistro.json(), corpo);

    // A outra organização não vê o número nem o lançamento (a dela ainda não tem o 1).
    for (const url of ['/registros-globais/numero/1', `/registros-globais/LancamentoTarefa/${tarefaId}`]) {
      const r = await app.inject({ method: 'GET', url, headers: auth(b.token) });
      assert.equal(r.statusCode, 404, url);
      assert.equal(r.json().code, 'REGISTRO_GLOBAL_NOT_FOUND');
      assert.doesNotMatch(r.body, new RegExp(tarefaId));
    }
    const doB = await criarTarefa(b.token);
    const umDoB = await app.inject({ method: 'GET', url: '/registros-globais/numero/1', headers: auth(b.token) });
    assert.equal(umDoB.json().registro_id, doB.json().id, 'o 1 de cada organização é o dela');

    const inexistente = await app.inject({ method: 'GET', url: '/registros-globais/numero/999', headers: auth(a.token) });
    assert.equal(inexistente.statusCode, 404);
    assert.equal(inexistente.json().code, 'REGISTRO_GLOBAL_NOT_FOUND');
    for (const ruim of ['0', '-1', 'abc', '01', '99999999999']) {
      const r = await app.inject({ method: 'GET', url: `/registros-globais/numero/${ruim}`, headers: auth(a.token) });
      assert.equal(r.statusCode, 400, ruim);
    }
    const semToken = await app.inject({ method: 'GET', url: '/registros-globais/numero/1' });
    assert.equal(semToken.statusCode, 401);
  });
});

describe('MAIKE-ID-GLOBAL — papel de produção (não dono, RLS)', () => {
  test('IG-08: paralelo e repetição com o papel da aplicação', async () => {
    const { token, clienteId } = await tenantAutenticado();
    const id = randomUUID();
    await comPapelNaoDono(async () => {
      const respostas = await Promise.all([
        ...Array.from({ length: 10 }, () => criarTarefa(token)),
        criarTarefa(token, { id }), criarTarefa(token, { id }), criarTarefa(token, { id }),
      ]);
      for (const r of respostas) assert.ok([200, 201].includes(r.statusCode), r.body);
    }, { exigirRls: ['registro_global'] });
    const linhas = await numerosDo(clienteId);
    assert.deepEqual(linhas.map((l) => l.id_global), Array.from({ length: 11 }, (_, i) => i + 1));
    assert.equal(linhas.filter((l) => l.registro_id === id).length, 1);
  });
});
