/**
 * D-PROD-436 — aviso de tarefa nova no celular (teste).
 *
 * AT-01 primeira conferência (sem `desde`) só marca o ponto de partida
 * AT-02 incluído como responsável depois do `desde` → aparece uma vez, com título, local e prazo
 * AT-03 quem não é responsável não vê; outra conta não vê
 * AT-04 tarefa concluída não avisa; sem sessão → 401
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarFazendaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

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

const req = (method, url, token, payload) =>
  app.inject({ method, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

const fazenda = async () => {
  const t = await criarTenant();
  const { corpo } = await autenticarNoApp(app, t.credenciais);
  await criarFazendaDeTeste(prisma(), t.cliente.id, 'emp-1');
  return { clienteId: t.cliente.id, token: corpo.token, usuario: t.usuario, senha: t.credenciais.senha };
};

const pessoa = async (f, nome) => {
  const login = `p-${randomUUID().slice(0, 8)}`;
  const hash = (await prisma().usuario.findUnique({ where: { id: f.usuario.id } })).senha_hash;
  const u = await prisma().usuario.create({ data: { cliente_id: f.clienteId, nome, login, senha_hash: hash, papel_tenant: 'usuario' } });
  const { corpo } = await autenticarNoApp(app, { login, senha: f.senha });
  return { id: u.id, token: corpo.token };
};

const avisos = (token, desde) => req('GET', `/lancamentos-tarefa/avisos${desde ? `?desde=${encodeURIComponent(desde)}` : ''}`, token);

test('AT-01..04 — aviso de tarefa nova', async () => {
  const f = await fazenda();
  const ze = await pessoa(f, 'ZÉ');
  const outro = await pessoa(f, 'OUTRO');

  // AT-01
  const r0 = await avisos(ze.token);
  assert.equal(r0.statusCode, 200, r0.body);
  assert.deepEqual(r0.json().tarefas, []);
  const desde = r0.json().agora;
  await new Promise((ok) => setTimeout(ok, 10));

  // AT-02
  const criada = await req('POST', '/lancamentos-tarefa', f.token, {
    empresa_id: 'emp-1', titulo: 'CONSERTAR CERCA', responsaveis_ids: [ze.id], data_prevista: '2026-12-05', hora_prevista: '08:30',
  });
  assert.equal(criada.statusCode, 201, criada.body);
  const r1 = await avisos(ze.token, desde);
  assert.equal(r1.statusCode, 200, r1.body);
  const { tarefas, agora } = r1.json();
  assert.equal(tarefas.length, 1);
  assert.equal(tarefas[0].id, criada.json().id);
  assert.equal(tarefas[0].titulo, 'CONSERTAR CERCA');
  assert.equal(tarefas[0].prazo, '05/12/2026 08:30');
  // Na conferência seguinte (a partir do novo `agora`) não repete.
  assert.deepEqual((await avisos(ze.token, agora)).json().tarefas, []);

  // AT-03
  assert.deepEqual((await avisos(outro.token, desde)).json().tarefas, []);
  const g = await fazenda();
  assert.deepEqual((await avisos(g.token, desde)).json().tarefas, []);

  // AT-04
  await prisma().lancamentoTarefa.update({ where: { id: criada.json().id }, data: { status: 'Concluída' } });
  assert.deepEqual((await avisos(ze.token, desde)).json().tarefas, []);
  assert.equal((await avisos(null, desde)).statusCode, 401);
});
