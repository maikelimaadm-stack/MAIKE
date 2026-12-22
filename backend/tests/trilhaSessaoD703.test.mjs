/**
 * D-PROD-703 — entrada, tentativa recusada e troca de senha na trilha; e a ação da administração do produto na trilha do
 * cliente. PostgreSQL real descartável, dados sintéticos.
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

import { criarApp, criarTenant, criarAdminComSessao, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { env } from '../src/config/env.js';
import { zerarLimitadorAdmin } from '../src/modules/adminMaike/adminSessao.js';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { ESPERA_DA_RECUSA_MS, LIMITE_POR_HORA } from '../src/modules/auth/registroDeSessao.js';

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

const APARELHO = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const entrar = (payload, headers = {}) => app.inject({ method: 'POST', url: '/auth/login', payload, headers });
const sessoes = (clienteId) => prisma().auditLog.findMany({ where: { cliente_id: clienteId, entidade: 'SessaoUsuario' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });

describe('entrada na trilha', () => {
  test('entrou: quem, qual aparelho e se pediu para continuar conectado; sem senha nem token', async () => {
    const t = await criarTenant();
    const r = await entrar({ ...t.credenciais, lembrar: true }, { 'x-request-id': 'req-entrada', 'x-maike-aparelho': APARELHO });
    assert.equal(r.statusCode, 200, r.body);
    const [l, ...resto] = await sessoes(t.cliente.id);
    assert.equal(resto.length, 0);
    assert.deepEqual([l.acao, l.usuario_id, l.entidade_id, l.request_id], ['sessao.entrada', t.usuario.id, t.usuario.id, 'req-entrada']);
    assert.deepEqual(l.dados_novos, { manter_conectado: true, aparelho_id: APARELHO });
    const texto = JSON.stringify(l);
    for (const segredo of [t.credenciais.senha, t.credenciais.login, r.json().token]) assert.ok(!texto.includes(segredo));
  });

  test('renovar a sessão não vira linha', async () => {
    const t = await criarTenant();
    const { corpo } = await autenticarNoApp(app, t.credenciais);
    for (let i = 0; i < 3; i += 1) {
      const r = await app.inject({ method: 'POST', url: '/auth/renovar', headers: { authorization: `Bearer ${corpo.token}` }, payload: { lembrar: true } });
      assert.equal(r.statusCode, 200, r.body);
    }
    assert.equal((await sessoes(t.cliente.id)).length, 1);
  });

  test('senha errada em conta que existe: linha sem ator; login que não existe: nenhuma; a resposta é a mesma', async () => {
    const t = await criarTenant();
    const errada = await entrar({ login: t.credenciais.login, senha: 'palpite-secreto-1' });
    const inexistente = await entrar({ login: 'ninguem-com-este-login', senha: 'palpite-secreto-1' });
    assert.deepEqual([errada.statusCode, inexistente.statusCode], [401, 401]);
    const semId = (r) => ({ ...r.json(), requestId: undefined, request_id: undefined });
    assert.deepEqual(semId(errada), semId(inexistente));
    const todas = await prisma().auditLog.findMany();
    assert.equal(todas.length, 1);
    assert.deepEqual([todas[0].acao, todas[0].entidade, todas[0].entidade_id, todas[0].usuario_id, todas[0].dados_novos], ['sessao.entrada_recusada', 'SessaoUsuario', t.usuario.id, null, { motivo: 'senha_incorreta' }]);
    assert.doesNotMatch(JSON.stringify(todas), /palpite|ninguem-com/);
  });

  test('o tempo da recusa não diz se a conta existe', async () => {
    const t = await criarTenant();
    const medir = async (login) => {
      const inicio = performance.now();
      await entrar({ login, senha: 'errada-errada' });
      return performance.now() - inicio;
    };
    await medir('aquecimento');
    const existe = [];
    const naoExiste = [];
    for (let i = 0; i < 6; i += 1) {
      existe.push(await medir(t.credenciais.login));
      naoExiste.push(await medir('ninguem-com-este-login'));
    }
    const mediana = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
    for (const ms of [...existe, ...naoExiste]) assert.ok(ms >= ESPERA_DA_RECUSA_MS - 2, `respondeu em ${ms} ms`);
    assert.ok(Math.abs(mediana(existe) - mediana(naoExiste)) < 60, `medianas ${mediana(existe)} e ${mediana(naoExiste)} ms`);
  });

  test('há limite por conta e hora, também com tentativas ao mesmo tempo; a última linha avisa', async () => {
    const t = await criarTenant();
    const limite = LIMITE_POR_HORA['sessao.entrada_recusada'];
    await Promise.all(Array.from({ length: limite }, () => entrar({ login: t.credenciais.login, senha: 'errada-errada' })));
    assert.ok((await sessoes(t.cliente.id)).length <= limite);
    for (let i = 0; i < limite; i += 1) await entrar({ login: t.credenciais.login, senha: 'errada-errada' });
    const linhas = await sessoes(t.cliente.id);
    assert.equal(linhas.length, limite);
    assert.deepEqual(linhas.map((l) => l.dados_novos.limite_da_hora === true), [...Array(limite - 1).fill(false), true]);
    assert.equal((await entrar(t.credenciais)).statusCode, 200, 'a pessoa continua entrando');
    assert.equal((await sessoes(t.cliente.id)).at(-1).acao, 'sessao.entrada');
  });

  test('a trilha fora do ar não impede ninguém de entrar', async () => {
    const t = await criarTenant();
    const r = await entrar(t.credenciais, { 'x-request-id': 'ok' });
    assert.equal(r.statusCode, 200);
    // um request_id maior que a coluna faria a gravação falhar; ele é cortado na porta, então a falha é forçada no banco
    await prisma().$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT teste_sem_sessao CHECK (entidade <> 'SessaoUsuario') NOT VALID`);
    try {
      assert.equal((await entrar(t.credenciais)).statusCode, 200);
      assert.equal((await entrar({ ...t.credenciais, senha: 'errada-errada' })).statusCode, 401);
    } finally {
      await prisma().$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT teste_sem_sessao');
    }
  });
});

describe('troca de senha explícita', () => {
  test('PATCH /usuarios/:id diz que a senha mudou, e quem a mudou', async () => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
    const req = (method, url, token, payload) => app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, payload });
    const cred = { login: `peao-${adm.cliente.codigo}`, senha: 'senha-do-peao-1' };
    const peao = (await req('POST', '/usuarios', tok, { nome: 'Peão', ...cred })).json();
    const tokPeao = (await autenticarNoApp(app, cred)).corpo.token;
    assert.equal((await req('PATCH', `/usuarios/${peao.id}`, tokPeao, { senha_atual: cred.senha, nova_senha: 'senha-do-peao-2' })).statusCode, 200);
    assert.equal((await req('PATCH', `/usuarios/${peao.id}`, tok, { nova_senha: 'senha-do-peao-3' })).statusCode, 200);
    assert.equal((await req('PATCH', `/usuarios/${peao.id}`, tok, { nome: 'Peão Novo' })).statusCode, 200);
    const linhas = await prisma().auditLog.findMany({ where: { entidade: 'Usuario', entidade_id: peao.id, acao: 'update' }, orderBy: { createdAt: 'asc' } });
    const oQue = linhas.map(({ dados_novos: d }) => [d.senha_alterada ?? null, d.senha_redefinida ?? null, d.sessoes_revogadas ?? null]);
    assert.deepEqual(oQue, [[true, null, true], [null, true, true], [null, null, null]]);
    assert.doesNotMatch(JSON.stringify(linhas), /senha-do-peao/);
  });
});

describe('a administração do produto aparece na trilha do cliente', () => {
  const POR = 'administração do MAIKE';
  const GATE = env.adminReemissaoSenhaHabilitada;
  after(() => {
    env.adminReemissaoSenhaHabilitada = GATE;
  });

  test('suspender, reativar, trocar o nome e reemitir a senha: evento de sistema, sem dizer quem é nem a senha', async () => {
    zerarLimitadorAdmin();
    env.adminReemissaoSenhaHabilitada = true;
    const t = await criarTenant({ papelTenant: 'administrador' });
    const vizinho = await criarTenant();
    const dono = await criarAdminComSessao(app);
    const base = `/admin-maike/clientes/${t.cliente.id}`;
    const enviar = async (method, url, payload, revisao) => {
      const r = await app.inject({ method, url, headers: { ...dono.headers, ...(revisao ? { 'if-match': revisao } : {}) }, ...(payload ? { payload } : {}) });
      assert.equal(r.statusCode, 200, r.body);
      return r;
    };
    const ficha = async () => (await enviar('GET', base)).headers.etag;
    const justificativa = 'pedido do Fulano de Tal, por telefone';
    await enviar('PATCH', base, { nome: 'Fazenda Renomeada' }, await ficha());
    await enviar('PATCH', base, { nome: 'Fazenda Renomeada' }, await ficha()); // nada mudou
    await enviar('POST', `${base}/situacao`, { ativo: false, justificativa }, await ficha());
    await enviar('POST', `${base}/situacao`, { ativo: true, justificativa }, await ficha());
    const { items } = (await enviar('GET', `${base}/usuarios`)).json();
    const reemitida = await enviar('POST', `${base}/usuarios/${t.usuario.id}/reemitir-senha`, { justificativa, senha_admin_atual: dono.senha, codigo_mfa: await dono.proximoCodigo() }, items[0].revisao);

    const linhas = await prisma().auditLog.findMany({ where: { cliente_id: t.cliente.id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    assert.deepEqual(linhas.map((l) => [l.acao, l.entidade, l.entidade_id, l.usuario_id, l.dados_anteriores, l.dados_novos]), [
      ['administracao_maike.cliente_editar', 'Cliente', t.cliente.id, null, { nome: t.cliente.nome, codigo: t.cliente.codigo }, { nome: 'Fazenda Renomeada', codigo: t.cliente.codigo, por: POR }],
      ['administracao_maike.cliente_suspender', 'Cliente', t.cliente.id, null, { ativo: true }, { ativo: false, sessoes_revogadas: true, por: POR }],
      ['administracao_maike.cliente_reativar', 'Cliente', t.cliente.id, null, { ativo: false }, { ativo: true, por: POR }],
      ['administracao_maike.usuario_senha_reemitir', 'Usuario', t.usuario.id, null, null, { senha_redefinida: true, troca_senha_pendente: true, sessoes_revogadas: true, por: POR }],
    ]);
    assert.deepEqual([...new Set(linhas.map((l) => l.origem))], ['administracao'], 'a origem diz que foi a administração, não o sistema sozinho');
    const adminId = (await prisma().adminPrincipalMaike.findFirst()).id;
    const texto = JSON.stringify(linhas);
    for (const oculto of [reemitida.json().senha_temporaria, adminId, 'Fulano', dono.senha]) assert.ok(!texto.includes(oculto), oculto);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: vizinho.cliente.id } }), 0);
    // o registro completo continua do lado do produto, com o mesmo request_id
    const evento = await prisma().eventoSegurancaAdminMaike.findFirst({ where: { acao: 'cliente_suspender' } });
    assert.equal(evento.dados.justificativa, justificativa);
    assert.equal(evento.request_id, linhas[1].request_id);
  });

  test('sem a linha na trilha do cliente, a ação não vale (mesma transação)', async () => {
    zerarLimitadorAdmin();
    const t = await criarTenant({ papelTenant: 'administrador' });
    const dono = await criarAdminComSessao(app);
    const base = `/admin-maike/clientes/${t.cliente.id}`;
    const etag = (await app.inject({ method: 'GET', url: base, headers: dono.headers })).headers.etag;
    await prisma().$executeRawUnsafe(`ALTER TABLE "AuditLog" ADD CONSTRAINT teste_sem_admin CHECK (acao NOT LIKE 'administracao_maike.%') NOT VALID`);
    try {
      const r = await app.inject({ method: 'POST', url: `${base}/situacao`, headers: { ...dono.headers, 'if-match': etag }, payload: { ativo: false, justificativa: 'teste de falha da trilha' } });
      assert.equal(r.statusCode, 500, r.body);
    } finally {
      await prisma().$executeRawUnsafe('ALTER TABLE "AuditLog" DROP CONSTRAINT teste_sem_admin');
    }
    assert.equal((await prisma().cliente.findUnique({ where: { id: t.cliente.id } })).ativo, true);
    assert.equal(await prisma().eventoSegurancaAdminMaike.count({ where: { acao: 'cliente_suspender' } }), 0);
  });
});
