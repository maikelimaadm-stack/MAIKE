/**
 * D-PROD-528 — os lançamentos que já existiam ganham o ID Global. PostgreSQL real.
 *
 * Prova:
 *  - NA-01  numera por organização, na ordem de criação do evento de auditoria; só criação de lançamento numera;
 *           o rastro (usuário, request_id, data) vem do evento; o contador aponta para o próximo número livre;
 *  - NA-02  idempotente: rodar de novo não numera nada nem mexe no contador;
 *  - NA-03  continua depois do que já tem número, e o lançamento novo pela rota sai com o número seguinte;
 *  - NA-04  o SQL do SQL Editor é uma transação só, com as mesmas três etapas.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarFazendaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { numerarLancamentosAntigos, sqlCompleto } from '../../scripts/ops/idGlobalNumerarAntigosLib.mjs';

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

/** Um evento de auditoria antigo, gravado direto (como antes do ID Global). */
const eventoAntigo = (/** @type {Record<string, any>} */ e) =>
  prisma().auditLog.create({
    data: {
      cliente_id: e.cliente_id,
      usuario_id: e.usuario_id ?? null,
      acao: e.acao ?? 'create',
      entidade: e.entidade,
      entidade_id: e.entidade_id ?? randomUUID(),
      request_id: e.request_id ?? `req-${randomUUID().slice(0, 8)}`,
      createdAt: e.createdAt,
    },
  });

const numerosDo = async (/** @type {string} */ clienteId) =>
  /** @type {any[]} */ (await prisma().registroGlobal.findMany({ where: { cliente_id: clienteId }, orderBy: { id_global: 'asc' } }));

const contadorDo = async (/** @type {string} */ clienteId) =>
  (await prisma().entidadeCodigoSequencia.findFirst({ where: { cliente_id: clienteId, entidade: 'IdGlobal' } }))?.proximo_valor;

describe('D-PROD-528 — numerar os lançamentos antigos', () => {
  test('NA-01 por organização, na ordem de criação, só lançamentos, com o rastro do evento', async () => {
    const a = await criarTenant();
    const b = await criarTenant();
    const terceiro = await eventoAntigo({ cliente_id: a.cliente.id, entidade: 'Lote', createdAt: new Date('2026-11-07T10:00:00Z') });
    const primeiro = await eventoAntigo({
      cliente_id: a.cliente.id, usuario_id: a.usuario.id, entidade: 'MovimentacaoMapa', request_id: 'req-antigo-1',
      createdAt: new Date('2026-11-05T10:00:00Z'),
    });
    const segundo = await eventoAntigo({
      cliente_id: a.cliente.id, entidade: 'EntradaEstoque', acao: 'entrada_estoque.confirmar', createdAt: new Date('2026-11-06T10:00:00Z'),
    });
    // Não numeram: cadastro, ação que não é criação, entrada ainda não confirmada.
    await eventoAntigo({ cliente_id: a.cliente.id, entidade: 'TipoTarefa', createdAt: new Date('2026-11-05T09:00:00Z') });
    await eventoAntigo({ cliente_id: a.cliente.id, entidade: 'Lote', acao: 'update', entidade_id: terceiro.entidade_id, createdAt: new Date('2026-11-08T10:00:00Z') });
    await eventoAntigo({ cliente_id: a.cliente.id, entidade: 'EntradaEstoque', createdAt: new Date('2026-11-06T09:00:00Z') });
    // A outra organização começa do 1.
    const deB = await eventoAntigo({ cliente_id: b.cliente.id, entidade: 'LeituraCocho', createdAt: new Date('2026-11-09T10:00:00Z') });

    assert.equal(await numerarLancamentosAntigos(prisma()), 4);

    const numA = await numerosDo(a.cliente.id);
    assert.deepEqual(numA.map((r) => [r.id_global, r.registro_id]), [
      [1, primeiro.entidade_id],
      [2, segundo.entidade_id],
      [3, terceiro.entidade_id],
    ]);
    assert.equal(numA[0].entidade, 'MovimentacaoMapa');
    assert.equal(numA[0].usuario_id, a.usuario.id);
    assert.equal(numA[0].request_id, 'req-antigo-1');
    assert.equal(numA[0].aparelho_id, null);
    assert.equal(numA[0].createdAt.toISOString(), '2026-11-05T10:00:00.000Z');
    assert.equal(await contadorDo(a.cliente.id), 4);

    const numB = await numerosDo(b.cliente.id);
    assert.deepEqual(numB.map((r) => [r.id_global, r.registro_id]), [[1, deB.entidade_id]]);
    assert.equal(await contadorDo(b.cliente.id), 2);
  });

  test('NA-02 rodar de novo não numera nada nem mexe no contador', async () => {
    const a = await criarTenant();
    await eventoAntigo({ cliente_id: a.cliente.id, entidade: 'EventoRebanho', createdAt: new Date('2026-11-05T10:00:00Z') });
    await eventoAntigo({ cliente_id: a.cliente.id, entidade: 'EventoRebanho', createdAt: new Date('2026-11-06T10:00:00Z') });
    assert.equal(await numerarLancamentosAntigos(prisma()), 2);
    assert.equal(await numerarLancamentosAntigos(prisma()), 0);
    assert.deepEqual((await numerosDo(a.cliente.id)).map((r) => r.id_global), [1, 2]);
    assert.equal(await contadorDo(a.cliente.id), 3);
  });

  test('NA-03 continua depois do que já tem número; o lançamento novo pega o seguinte', async () => {
    const { cliente, credenciais } = await criarTenant();
    await criarFazendaDeTeste(prisma(), cliente.id, 'emp-1');
    const { corpo } = await autenticarNoApp(app, credenciais);
    const criar = () =>
      app.inject({
        method: 'POST',
        url: '/lancamentos-tarefa',
        headers: { authorization: `Bearer ${corpo.token}` },
        payload: { empresa_id: 'emp-1', titulo: 'Tarefa numerada', data_pedido: '2026-10-27' },
      });

    assert.equal((await criar()).statusCode, 201);
    const antigo = await eventoAntigo({ cliente_id: cliente.id, entidade: 'MedicaoForragem', createdAt: new Date('2026-11-01T10:00:00Z') });
    assert.equal(await numerarLancamentosAntigos(prisma()), 1);

    const depois = await numerosDo(cliente.id);
    assert.equal(depois.find((r) => r.registro_id === antigo.entidade_id)?.id_global, 2);

    assert.equal((await criar()).statusCode, 201);
    assert.deepEqual((await numerosDo(cliente.id)).map((r) => r.id_global), [1, 2, 3]);
  });

  test('NA-04 o SQL do SQL Editor é uma transação só, com as três etapas', () => {
    const sql = sqlCompleto();
    assert.ok(sql.startsWith('BEGIN;'));
    assert.ok(sql.trimEnd().endsWith('COMMIT;'));
    assert.match(sql, /FOR UPDATE/);
    assert.match(sql, /INSERT INTO "registro_global"/);
    assert.match(sql, /ON CONFLICT/);
    assert.doesNotMatch(sql, /\b(DELETE|DROP|TRUNCATE|ALTER)\b/);
  });
});
