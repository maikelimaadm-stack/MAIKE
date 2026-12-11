/**
 * D-PROD-534 — senha e segurança da conta.
 *
 *  - `POST /usuarios/:id/redefinir-senha`: só o administrador ATIVO redefine a
 *    senha de OUTRA conta da MESMA organização; a senha nova vem duas vezes;
 *    as sessões daquela conta caem; AuditLog; nada de senha na resposta;
 *  - `POST /auth/alterar-senha`: a própria senha, com a senha atual; as outras
 *    sessões caem e este aparelho segue com um token novo;
 *  - `POST /auth/sair-outros-aparelhos`: encerra as outras sessões e mantém a atual.
 *
 * PostgreSQL real; administrador só pela fixture de banco (`papelTenant`).
 */

import { describe, test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { getPrismaClient } from '../src/database/prismaClient.js';
import { sairDosOutrosAparelhos } from '../src/modules/auth/senhaContaService.js';
import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';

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

const auth = (t) => ({ authorization: `Bearer ${t}` });
const req = (method, url, token, payload) => app.inject({ method, url, headers: auth(token), payload });
const login = (credenciais, extra = {}) => app.inject({ method: 'POST', url: '/auth/login', payload: { ...credenciais, ...extra } });
const contexto = (token) => req('GET', '/auth/contexto', token);
const payloadDe = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
const hashDe = async (id) => (await prisma().usuario.findUnique({ where: { id } })).senha_hash;
const redefinir = (token, id, payload) => req('POST', `/usuarios/${id}/redefinir-senha`, token, payload);
const SENHA_NOVA = 'senha-redefinida-9';

/** Organização com um administrador e um usuário comum criado por ele. */
const organizacao = async () => {
  const adm = await criarTenant({ semPermissao: true, papelTenant: 'administrador' });
  const tokAdm = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const comumCred = { login: `comum-${adm.cliente.codigo}`, senha: 'senha-do-comum-1' };
  const criado = await req('POST', '/usuarios', tokAdm, { nome: 'Peão', ...comumCred });
  assert.equal(criado.statusCode, 201, criado.body);
  const tokComum = (await autenticarNoApp(app, comumCred)).corpo.token;
  return { adm, tokAdm, comum: { id: criado.json().id, credenciais: comumCred }, tokComum };
};

describe('D-PROD-534 o administrador redefine a senha em Usuários', () => {
  test('RS-01 redefine: 200 sem senha na resposta, sessões do usuário caem, entra só com a senha nova, AuditLog', async () => {
    const o = await organizacao();
    const r = await redefinir(o.tokAdm, o.comum.id, { nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.deepEqual(r.json(), { senha_redefinida: true, sessoes_encerradas: true });
    assert.equal(r.body.includes(SENHA_NOVA), false);
    assert.equal(r.body.includes('$2'), false, 'nenhum hash na resposta');

    assert.equal((await contexto(o.tokComum)).statusCode, 401, 'a sessão antiga do usuário caiu');
    assert.equal((await contexto(o.tokAdm)).statusCode, 200, 'a sessão do administrador continua');
    assert.equal((await login(o.comum.credenciais)).statusCode, 401, 'a senha antiga não entra');
    assert.equal((await login({ login: o.comum.credenciais.login, senha: SENHA_NOVA })).statusCode, 200);

    const eventos = await prisma().auditLog.findMany({ where: { cliente_id: o.adm.cliente.id, entidade: 'Usuario', entidade_id: o.comum.id, acao: 'update' } });
    assert.equal(eventos.length, 1);
    assert.equal(eventos[0].usuario_id, o.adm.usuario.id, 'o ator é o administrador, do token');
    assert.deepEqual(eventos[0].dados_novos, { senha_redefinida: true, sessoes_revogadas: true, origem: 'redefinicao_pelo_administrador' });
    assert.equal(JSON.stringify(eventos).includes(SENHA_NOVA), false);
  });

  test('RS-02 usuário comum não redefine: 403 antes de olhar o id, hash intacto', async () => {
    const o = await organizacao();
    const antes = await hashDe(o.adm.usuario.id);
    for (const id of [o.adm.usuario.id, 'nao-existe']) {
      const r = await redefinir(o.tokComum, id, { nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA });
      assert.equal(r.statusCode, 403);
      assert.equal(r.json().code, 'TENANT_ADMIN_REQUIRED');
    }
    assert.equal(await hashDe(o.adm.usuario.id), antes);
    assert.equal((await contexto(o.tokAdm)).statusCode, 200);
  });

  test('RS-03 conta de outra organização: 404 e nada muda lá', async () => {
    const o = await organizacao();
    const outra = await criarTenant();
    const antes = await hashDe(outra.usuario.id);
    const tokOutra = (await autenticarNoApp(app, outra.credenciais)).corpo.token;
    const r = await redefinir(o.tokAdm, outra.usuario.id, { nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA });
    assert.equal(r.statusCode, 404);
    assert.equal(r.json().code, 'USUARIO_NOT_FOUND');
    assert.equal(await hashDe(outra.usuario.id), antes);
    assert.equal((await contexto(tokOutra)).statusCode, 200, 'a sessão da outra organização segue');
    assert.equal(await prisma().auditLog.count({ where: { entidade_id: outra.usuario.id } }), 0);
  });

  test('RS-04 confirmação diferente, senha curta, campo extra e a própria conta: 400 e nada muda', async () => {
    const o = await organizacao();
    const antes = await hashDe(o.comum.id);
    const casos = [
      { nova_senha: SENHA_NOVA, confirmacao_senha: `${SENHA_NOVA}x` },
      { nova_senha: 'curta1', confirmacao_senha: 'curta1' },
      { nova_senha: SENHA_NOVA },
      { nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA, cliente_id: 'outro' },
    ];
    for (const payload of casos) {
      const r = await redefinir(o.tokAdm, o.comum.id, payload);
      assert.equal(r.statusCode, 400, JSON.stringify(payload));
    }
    assert.equal(await hashDe(o.comum.id), antes);
    assert.equal((await contexto(o.tokComum)).statusCode, 200);

    const propria = await redefinir(o.tokAdm, o.adm.usuario.id, { nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA });
    assert.equal(propria.statusCode, 400);
    assert.equal(propria.json().reason, 'propria_conta');
    assert.equal((await contexto(o.tokAdm)).statusCode, 200);
  });

  test('RS-05 conta excluída não é redefinida (404)', async () => {
    const o = await organizacao();
    await prisma().usuario.update({ where: { id: o.comum.id }, data: { excluido_em: new Date(), ativo: false } });
    const r = await redefinir(o.tokAdm, o.comum.id, { nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA });
    assert.equal(r.statusCode, 404);
  });
});

describe('D-PROD-534 Minha conta: Alterar senha', () => {
  const alterar = (token, payload) => req('POST', '/auth/alterar-senha', token, payload);

  test('MA-01 troca: este aparelho segue com token novo; os outros e o token antigo caem; entra só com a nova', async () => {
    const t = await criarTenant();
    const tokA = (await login(t.credenciais, { lembrar: true })).json().token;
    await new Promise((r) => setTimeout(r, 1100));
    const tokB = (await login(t.credenciais)).json().token;
    const r = await alterar(tokA, { senha_atual: t.credenciais.senha, nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA, lembrar: true });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.deepEqual(Object.keys(r.json()).sort(), ['outras_sessoes_encerradas', 'senha_alterada', 'token']);
    assert.equal(r.body.includes(SENHA_NOVA), false);
    const novo = r.json().token;
    assert.equal((await contexto(novo)).statusCode, 200);
    assert.equal((await contexto(tokA)).statusCode, 401);
    assert.equal((await contexto(tokB)).statusCode, 401);
    const p = payloadDe(novo);
    assert.equal(p.usuario_id, t.usuario.id);
    assert.equal(p.cliente_id, t.cliente.id);
    assert.equal(p.exp - p.iat, 30 * 24 * 3600, 'lembrar segue o mesmo TTL do login');
    assert.equal((await login(t.credenciais)).statusCode, 401);
    assert.equal((await login({ login: t.credenciais.login, senha: SENHA_NOVA })).statusCode, 200);

    const [ev] = await prisma().auditLog.findMany({ where: { cliente_id: t.cliente.id, entidade_id: t.usuario.id } });
    assert.deepEqual(ev.dados_novos, { senha_alterada: true, outras_sessoes_revogadas: true, origem: 'minha_conta_alterar_senha' });
  });

  test('MA-02 senha atual errada (403), confirmação diferente e nova igual à atual (400): nada muda', async () => {
    const t = await criarTenant();
    const tok = (await login(t.credenciais)).json().token;
    const antes = await hashDe(t.usuario.id);
    const errada = await alterar(tok, { senha_atual: 'nao-e-esta-1', nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA });
    assert.equal(errada.statusCode, 403);
    assert.equal(errada.json().code, 'USUARIO_SENHA_ATUAL_INVALIDA');
    const diferente = await alterar(tok, { senha_atual: t.credenciais.senha, nova_senha: SENHA_NOVA, confirmacao_senha: 'outra-coisa-1' });
    assert.equal(diferente.statusCode, 400);
    const igual = await alterar(tok, { senha_atual: t.credenciais.senha, nova_senha: t.credenciais.senha, confirmacao_senha: t.credenciais.senha });
    assert.equal(igual.statusCode, 400);
    assert.equal(await hashDe(t.usuario.id), antes);
    assert.equal((await contexto(tok)).statusCode, 200, 'nenhuma recusa derruba a sessão');
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: t.cliente.id } }), 0);
  });

  test('MA-03 sem sessão 401; o corpo não escolhe conta nem tenant (400)', async () => {
    const t = await criarTenant();
    const outro = await criarTenant();
    const tok = (await login(t.credenciais)).json().token;
    const base = { senha_atual: t.credenciais.senha, nova_senha: SENHA_NOVA, confirmacao_senha: SENHA_NOVA };
    assert.equal((await app.inject({ method: 'POST', url: '/auth/alterar-senha', payload: base })).statusCode, 401);
    for (const extra of [{ usuario_id: outro.usuario.id }, { cliente_id: outro.cliente.id }]) {
      assert.equal((await alterar(tok, { ...base, ...extra })).statusCode, 400);
    }
    assert.equal((await login(t.credenciais)).statusCode, 200);
  });
});

describe('D-PROD-534 Minha conta: Sair dos outros aparelhos', () => {
  const sair = (token, payload = {}) => req('POST', '/auth/sair-outros-aparelhos', token, payload);

  test('SO-01 encerra as outras sessões e mantém este aparelho com token novo; a senha não muda', async () => {
    const t = await criarTenant();
    const tokA = (await login(t.credenciais)).json().token;
    await new Promise((r) => setTimeout(r, 1100));
    const tokB = (await login(t.credenciais, { lembrar: true })).json().token;
    const hashAntes = await hashDe(t.usuario.id);
    const r = await sair(tokA);
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(Object.keys(r.json()).sort(), ['outras_sessoes_encerradas', 'token']);
    const novo = r.json().token;
    assert.equal((await contexto(novo)).statusCode, 200);
    assert.equal((await contexto(tokA)).statusCode, 401);
    assert.equal((await contexto(tokB)).statusCode, 401);
    const p = payloadDe(novo);
    assert.equal(p.usuario_sessao_epoca, payloadDe(tokA).usuario_sessao_epoca + 1);
    assert.equal(p.cliente_sessao_epoca, payloadDe(tokA).cliente_sessao_epoca);
    assert.equal(p.exp - p.iat, 8 * 3600, 'sem lembrar, o TTL comum');
    assert.equal(await hashDe(t.usuario.id), hashAntes);
    assert.equal((await login(t.credenciais)).statusCode, 200);
    const [ev] = await prisma().auditLog.findMany({ where: { cliente_id: t.cliente.id, entidade_id: t.usuario.id } });
    assert.deepEqual(ev.dados_novos, { outras_sessoes_revogadas: true, origem: 'minha_conta_sair_outros_aparelhos' });
  });

  test('SO-02 corrida: se outra revogação passou na frente, nenhum token novo nasce (CAS na época)', async () => {
    const t = await criarTenant();
    await prisma().usuario.update({ where: { id: t.usuario.id }, data: { sessao_epoca: 4 } });
    const ctx = { requestId: 'teste-so-02', auth: { clienteId: t.cliente.id, usuarioId: t.usuario.id, login: t.credenciais.login } };
    await assert.rejects(sairDosOutrosAparelhos(ctx, { cliente: 0, usuario: 3 }), (e) => e.code === 'TENANT_CONTEXT_REQUIRED');
    assert.equal((await prisma().usuario.findUnique({ where: { id: t.usuario.id } })).sessao_epoca, 4, 'a época não andou');
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: t.cliente.id } }), 0);
    // Conta desativada também não avança.
    await prisma().usuario.update({ where: { id: t.usuario.id }, data: { ativo: false } });
    await assert.rejects(sairDosOutrosAparelhos(ctx, { cliente: 0, usuario: 4 }), (e) => e.code === 'TENANT_CONTEXT_REQUIRED');
  });

  test('SO-03 sem sessão 401; campo de identidade no corpo 400', async () => {
    const t = await criarTenant();
    const tok = (await login(t.credenciais)).json().token;
    assert.equal((await app.inject({ method: 'POST', url: '/auth/sair-outros-aparelhos', payload: {} })).statusCode, 401);
    assert.equal((await sair(tok, { usuario_id: 'x' })).statusCode, 400);
    assert.equal((await contexto(tok)).statusCode, 200);
  });
});
