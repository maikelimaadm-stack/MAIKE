/**
 * O login identifica a pessoa letra por letra: `_` e `%` não são curingas (igualSemCaixa). Contra PostgreSQL, pelas rotas.
 */
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
let app; const prisma = () => getPrismaClient();
before(async () => { app = await criarApp(); await app.ready(); });
after(async () => { await app.close(); await encerrar(); });
beforeEach(async () => { await limparBanco(); });
const req = (metodo, url, token, payload) => app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const novo = async (c, login) => { const { senha_hash } = await prisma().usuario.findUnique({ where: { id: c.usuario.id } }); return prisma().usuario.create({ data: { cliente_id: c.cliente.id, nome: login, login, senha_hash, papel_tenant: 'usuario' } }); };

test('login com _ e outro parecido: os dois entram', async () => {
  const c = await criarTenant({ papelTenant: 'administrador' });
  await novo(c, 'joao_silva'); await novo(c, 'joao.silva');
  const r = await req('POST', '/auth/login', null, { login: 'joao_silva', senha: c.credenciais.senha });
  assert.equal(r.statusCode, 200, r.body);
});
test('login com _ na organizacao A e parecido na organizacao B: A entra', async () => {
  const a = await criarTenant({ papelTenant: 'administrador' }); const b = await criarTenant({ papelTenant: 'administrador' });
  await novo(a, 'joao_silva'); await novo(b, 'joao.silva');
  const r = await req('POST', '/auth/login', null, { login: 'joao_silva', senha: a.credenciais.senha });
  assert.equal(r.statusCode, 200, r.body);
});
test('conta sem linha de permissao com _ nao herda a de outra', async () => {
  const c = await criarTenant({ papelTenant: 'administrador' });
  await novo(c, 'ana_s'); 
  await prisma().permissao.create({ data: { cliente_id: c.cliente.id, user_email: 'ana.s', user_nome: 'x', is_admin: true } });
  const { corpo } = await autenticarNoApp(app, { login: 'ana_s', senha: c.credenciais.senha });
  const emp = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const p = await req('POST', '/marcas', corpo.token, { nome: 'X', empresa_id: emp.id });
  assert.equal(p.statusCode, 403, p.body);
});
test('excluir conta com _ nao apaga permissao do outro', async () => {
  const c = await criarTenant({ papelTenant: 'administrador' });
  await novo(c, 'ana_s'); await prisma().permissao.create({ data: { cliente_id: c.cliente.id, user_email: 'ana_s' } });
  await novo(c, 'ana.s'); await prisma().permissao.create({ data: { cliente_id: c.cliente.id, user_email: 'ana.s' } });
  await prisma().usuario.updateMany({ where: { login: 'ana.s' }, data: { ativo: false } });
  const { corpo } = await autenticarNoApp(app, { login: 'ana_s', senha: c.credenciais.senha });
  const r = await req('POST', '/conta/excluir', corpo.token, { confirmar: 'EXCLUIR' });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(await prisma().permissao.count({ where: { user_email: 'ana.s' } }), 1);
});
test('reativar conta cujo login esta em uso noutra organizacao: 409 claro', async () => {
  const a = await criarTenant({ papelTenant: 'administrador' });
  const b = await criarTenant({ papelTenant: 'administrador' });
  const u = await novo(a, 'pedro'); await prisma().usuario.update({ where: { id: u.id }, data: { ativo: false } });
  await novo(b, 'pedro');
  const { corpo } = await autenticarNoApp(app, a.credenciais);
  const r = await req('PATCH', `/usuarios/${u.id}`, corpo.token, { ativo: true });
  assert.equal(r.statusCode, 409, r.body);
});
