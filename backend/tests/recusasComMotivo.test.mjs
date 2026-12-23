/** A recusa diz o que está errado: login já em uso ao reativar a conta, e o campo que falta no bebedouro (E-13). */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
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
beforeEach(limparBanco);

const conta = async () => {
  const c = await criarTenant({ papelTenant: 'administrador' });
  const { token } = (await autenticarNoApp(app, c.credenciais)).corpo;
  return { ...c, req: (method, url, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, payload }) };
};

test('reativar conta cujo login já está em uso em outra organização diz que é o login', async () => {
  const [a, b] = [await conta(), await conta()];
  const { senha_hash } = await prisma().usuario.findUnique({ where: { id: a.usuario.id } });
  const criar = (c, ativo) => prisma().usuario.create({ data: { cliente_id: c.cliente.id, nome: 'PEDRO', login: 'pedro', senha_hash, papel_tenant: 'usuario', ativo } });
  const pedro = await criar(a, false);
  await criar(b, true);
  const r = await a.req('PATCH', `/usuarios/${pedro.id}`, { ativo: true });
  assert.deepEqual([r.statusCode, r.json().code], [409, 'USUARIO_LOGIN_DUPLICADO'], r.body);
  assert.doesNotMatch(r.body, new RegExp(b.cliente.id));
  assert.equal((await prisma().usuario.findUnique({ where: { id: pedro.id } })).ativo, false);
});

test('bebedouro sem tipo ou sem nome: 400 com o campo, e nada é gravado', async () => {
  const c = await conta();
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  for (const [falta, corpo] of [['tipo', { nome: 'B1' }], ['nome', { tipo: 'Cocho' }], ['tipo', { nome: 'B1', tipo: null }]]) {
    const r = await c.req('POST', '/bebedouros', { empresa_id: e.id, ...corpo });
    assert.equal(r.statusCode, 400, r.body);
    assert.match(r.body, new RegExp(`"${falta}"`));
  }
  assert.equal(await prisma().bebedouro.count(), 0);
  assert.equal((await c.req('POST', '/bebedouros', { empresa_id: e.id, nome: 'B1', tipo: 'Cocho' })).statusCode, 201);
});
