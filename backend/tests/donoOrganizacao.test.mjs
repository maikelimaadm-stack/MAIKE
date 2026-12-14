/**
 * MAIKE-DONO-ORGANIZACAO — o dono da organização. PostgreSQL real descartável, HTTP autenticado, dados sintéticos.
 *
 *  DO-1  três administradores: só o dono exclui a organização; os outros dois recebem 403 e a organização fica intacta.
 *  DO-2  transferir propriedade: promove não-admin, rejeita destino inativo/excluído/o próprio dono, não revela outro
 *        tenant, não-dono não transfere, nome errado 422, antigo dono continua administrador, auditoria gravada.
 *  DO-3  autoexclusão: o dono não exclui a própria conta (409); admin não-dono exclui; regra do último administrador.
 *  DO-4  backfill/auto-cura: dono nulo ou inativo cai no primeiro administrador ativo por criação e é gravado.
 *  DO-5  o MAIKE Admin cria o cliente já com o primeiro administrador como dono.
 *  DO-6  lançamentos pecuários continuam intactos após a anonimização do autor (reaproveita o teste EC-3 de excluirConta).
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarAdminComSessao } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { gerarSenhaHash } from '../src/modules/auth/authService.js';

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

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const TRANSFERIR = '/conta/organizacao/transferir-propriedade';
const ler = (c, id) => prisma().usuario.findUnique({ where: { cliente_id_id: { cliente_id: c, id } } });
/** Pedido recusado desfaz a transação inteira, inclusive a auto-cura: o gravado é NULL (nunca outra pessoa). */
const donoGravadoIntacto = async (c, esperado) => {
  const gravado = (await clienteDe(c)).dono_usuario_id;
  assert.ok(gravado === null || gravado === esperado, `dono gravado ${gravado}`);
};
const clienteDe = (c) => prisma().cliente.findUnique({ where: { id: c } });

/** Cria uma conta na mesma fazenda, direto no banco, com `createdAt` crescente. */
let contador = 0;
const criarConta = async (c, rotulo, { papel = 'usuario', ativo = true } = {}) => {
  contador += 1;
  const credenciais = { login: `${rotulo}-${c.slice(-6)}-${contador}`, senha: 'senha-de-teste-2' };
  const u = await prisma().usuario.create({
    data: {
      cliente_id: c,
      nome: `Conta ${rotulo}`,
      login: credenciais.login,
      senha_hash: await gerarSenhaHash(credenciais.senha),
      papel_tenant: papel,
      ativo,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, contador)),
    },
  });
  return { u, credenciais };
};
const entrar = async (credenciais) => (await autenticarNoApp(app, credenciais)).corpo.token;

/** Fazenda com três administradores (a: o mais antigo), um usuário comum e um usuário inativo. */
const fazenda = async () => {
  const t = await criarTenant({ papelTenant: 'administrador' });
  const c = t.cliente.id;
  await prisma().usuario.update({ where: { cliente_id_id: { cliente_id: c, id: t.usuario.id } }, data: { createdAt: new Date(Date.UTC(2025, 0, 1)) } });
  const b = await criarConta(c, 'b', { papel: 'administrador' });
  const d = await criarConta(c, 'd', { papel: 'administrador' });
  const comum = await criarConta(c, 'comum');
  const inativo = await criarConta(c, 'inativo', { ativo: false });
  return { c, nome: t.cliente.nome, a: { u: t.usuario, credenciais: t.credenciais }, b, d, comum, inativo, tokA: await entrar(t.credenciais) };
};

describe('DO-1 — só o dono exclui a organização', () => {
  test('3 administradores: o dono exclui; os outros dois recebem 403 e a organização fica intacta', async () => {
    const f = await fazenda();
    await prisma().cliente.update({ where: { id: f.c }, data: { dono_usuario_id: f.a.u.id } });
    const tokB = await entrar(f.b.credenciais);
    const tokD = await entrar(f.d.credenciais);

    for (const tok of [tokB, tokD]) {
      const r = await req('POST', '/conta/organizacao/excluir', tok, { nome_organizacao: f.nome });
      assert.equal(r.statusCode, 403, r.body);
      assert.equal(r.json().code, 'CONTA_APENAS_DONO');
      assert.equal(r.json().message, 'Só o dono da organização pode excluí-la.');
    }
    const intacto = await clienteDe(f.c);
    assert.equal(intacto.ativo, true);
    assert.equal(intacto.excluido_em, null);
    assert.equal(await prisma().usuario.count({ where: { cliente_id: f.c, excluido_em: { not: null } } }), 0);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: f.c, acao: 'excluir_organizacao' } }), 0);

    // confirmação forte continua: nome errado → 422
    const errado = await req('POST', '/conta/organizacao/excluir', f.tokA, { nome_organizacao: 'Outra Fazenda' });
    assert.equal(errado.statusCode, 422, errado.body);

    const ok = await req('POST', '/conta/organizacao/excluir', f.tokA, { nome_organizacao: f.nome });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().organizacao_excluida, true);
    assert.ok((await clienteDe(f.c)).excluido_em);
  });

  test('a tela vê quem é o dono: só o dono recebe o nome a digitar e os candidatos', async () => {
    const f = await fazenda();
    const tokB = await entrar(f.b.credenciais);
    const dono = await req('GET', '/conta/exclusao', f.tokA);
    assert.equal(dono.statusCode, 200, dono.body);
    assert.equal(dono.json().eh_dono, true);
    assert.deepEqual(dono.json().dono, { id: f.a.u.id, nome: 'Operador de Teste' });
    assert.equal(dono.json().organizacao_nome, f.nome);
    const ids = dono.json().usuarios_candidatos.map((x) => x.id).sort();
    assert.deepEqual(ids, [f.b.u.id, f.d.u.id, f.comum.u.id].sort(), 'ativos da organização, sem o dono e sem o inativo');

    const outro = await req('GET', '/conta/exclusao', tokB);
    assert.equal(outro.json().eh_dono, false);
    assert.equal(outro.json().administrador_fazenda, true);
    assert.equal(outro.json().organizacao_nome, null);
    assert.deepEqual(outro.json().usuarios_candidatos, []);
    assert.equal(outro.json().dono.id, f.a.u.id);
  });
});

describe('DO-2 — transferir a propriedade', () => {
  test('promove o não-administrador, grava o dono, o antigo dono continua administrador e a auditoria é gravada', async () => {
    const f = await fazenda();
    const r = await req('POST', TRANSFERIR, f.tokA, { usuario_destino_id: f.comum.u.id, nome_organizacao: ` ${f.nome.toUpperCase()} ` });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { transferida: true, dono: { id: f.comum.u.id, nome: 'Conta comum' }, destino_promovido_a_administrador: true });

    assert.equal((await clienteDe(f.c)).dono_usuario_id, f.comum.u.id);
    assert.equal((await ler(f.c, f.comum.u.id)).papel_tenant, 'administrador');
    assert.equal((await ler(f.c, f.a.u.id)).papel_tenant, 'administrador', 'o antigo dono continua administrador');
    assert.equal((await ler(f.c, f.a.u.id)).ativo, true);

    const [ev, ...resto] = await prisma().auditLog.findMany({ where: { cliente_id: f.c, acao: 'transferir_propriedade' } });
    assert.equal(resto.length, 0);
    assert.equal(ev.entidade, 'Cliente');
    assert.equal(ev.entidade_id, f.c);
    assert.equal(ev.usuario_id, f.a.u.id);
    assert.equal(ev.dados_anteriores.dono_usuario_id, f.a.u.id);
    assert.equal(ev.dados_novos.dono_usuario_id, f.comum.u.id);
    assert.equal(ev.dados_novos.destino_promovido_a_administrador, true);

    // o antigo dono agora é um administrador comum: não exclui a organização e pode excluir a própria conta
    const exc = await req('POST', '/conta/organizacao/excluir', f.tokA, { nome_organizacao: f.nome });
    assert.equal(exc.statusCode, 403, exc.body);
    assert.equal(exc.json().code, 'CONTA_APENAS_DONO');
    const proprio = await req('POST', '/conta/excluir', f.tokA, { confirmar: 'EXCLUIR' });
    assert.equal(proprio.statusCode, 200, proprio.body);
  });

  test('destino que já é administrador não é "promovido"', async () => {
    const f = await fazenda();
    const r = await req('POST', TRANSFERIR, f.tokA, { usuario_destino_id: f.b.u.id, nome_organizacao: f.nome });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().destino_promovido_a_administrador, false);
    assert.equal((await clienteDe(f.c)).dono_usuario_id, f.b.u.id);
  });

  test('não-dono (administrador ou não) → 403 e nada muda', async () => {
    const f = await fazenda();
    const tokB = await entrar(f.b.credenciais);
    const tokComum = await entrar(f.comum.credenciais);
    for (const tok of [tokB, tokComum]) {
      const r = await req('POST', TRANSFERIR, tok, { usuario_destino_id: f.d.u.id, nome_organizacao: f.nome });
      assert.equal(r.statusCode, 403, r.body);
      assert.equal(r.json().code, 'CONTA_APENAS_DONO');
    }
    await donoGravadoIntacto(f.c, f.a.u.id);
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: f.c, acao: 'transferir_propriedade' } }), 0);
    assert.equal((await req('POST', TRANSFERIR, null, { usuario_destino_id: f.d.u.id, nome_organizacao: f.nome })).statusCode, 401);
  });

  test('nome errado → 422; corpo incompleto ou com campo extra → 400; nada muda', async () => {
    const f = await fazenda();
    const nome = await req('POST', TRANSFERIR, f.tokA, { usuario_destino_id: f.b.u.id, nome_organizacao: 'Outra Fazenda' });
    assert.equal(nome.statusCode, 422, nome.body);
    assert.equal(nome.json().code, 'CONTA_ORGANIZACAO_NOME_INVALIDO');
    for (const payload of [{ usuario_destino_id: f.b.u.id }, { nome_organizacao: f.nome }, { usuario_destino_id: f.b.u.id, nome_organizacao: f.nome, cliente_id: 'x' }]) {
      assert.equal((await req('POST', TRANSFERIR, f.tokA, payload)).statusCode, 400);
    }
    await donoGravadoIntacto(f.c, f.a.u.id);
  });

  test('destino inativo, excluído ou o próprio dono → 400 (inexistente → 404); o dono continua o mesmo', async () => {
    const f = await fazenda();
    const alvo = (id) => req('POST', TRANSFERIR, f.tokA, { usuario_destino_id: id, nome_organizacao: f.nome });
    const inativo = await alvo(f.inativo.u.id);
    assert.equal(inativo.statusCode, 400, inativo.body);
    assert.equal(inativo.json().code, 'CONTA_DESTINO_INVALIDO');
    assert.equal((await alvo(f.a.u.id)).statusCode, 400, 'o próprio dono');

    await prisma().usuario.update({ where: { cliente_id_id: { cliente_id: f.c, id: f.comum.u.id } }, data: { excluido_em: new Date(), ativo: false } });
    assert.equal((await alvo(f.comum.u.id)).statusCode, 404, 'conta excluída é como inexistente');
    assert.equal((await alvo('nao-existe')).statusCode, 404);

    await donoGravadoIntacto(f.c, f.a.u.id);
    assert.equal((await ler(f.c, f.inativo.u.id)).papel_tenant, 'usuario', 'nada foi promovido');
    assert.equal(await prisma().auditLog.count({ where: { cliente_id: f.c, acao: 'transferir_propriedade' } }), 0);
  });

  test('usuário de OUTRO tenant: a resposta é a mesma de um id inexistente', async () => {
    const f = await fazenda();
    const outra = await criarTenant({ papelTenant: 'administrador' });
    const alvo = (id) => req('POST', TRANSFERIR, f.tokA, { usuario_destino_id: id, nome_organizacao: f.nome });
    const alheio = await alvo(outra.usuario.id);
    const inexistente = await alvo('nao-existe');
    assert.equal(alheio.statusCode, 404, alheio.body);
    assert.deepEqual({ ...alheio.json(), request_id: 0 }, { ...inexistente.json(), request_id: 0 });
    await donoGravadoIntacto(f.c, f.a.u.id);
    assert.equal((await ler(outra.cliente.id, outra.usuario.id)).papel_tenant, 'administrador');
    assert.equal((await clienteDe(outra.cliente.id)).dono_usuario_id, null, 'a outra organização não foi tocada');
  });

  test('destino desativado não deixa rastro: nem promoção nem troca de dono', async () => {
    const f = await fazenda();
    await prisma().usuario.update({ where: { cliente_id_id: { cliente_id: f.c, id: f.comum.u.id } }, data: { ativo: false } });
    const r = await req('POST', TRANSFERIR, f.tokA, { usuario_destino_id: f.comum.u.id, nome_organizacao: f.nome });
    assert.equal(r.statusCode, 400);
    assert.equal((await ler(f.c, f.comum.u.id)).papel_tenant, 'usuario');
    await donoGravadoIntacto(f.c, f.a.u.id);
  });
});

describe('DO-3 — autoexclusão e o dono', () => {
  test('o dono não exclui a própria conta (409 com a mensagem pedida); nada muda', async () => {
    const f = await fazenda();
    const r = await req('POST', '/conta/excluir', f.tokA, { confirmar: 'EXCLUIR' });
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(r.json().code, 'CONTA_DONO_NAO_EXCLUI');
    assert.equal(
      r.json().message,
      'Você é o dono da organização. Transfira a propriedade para outro usuário ou exclua a organização antes de excluir sua conta.'
    );
    assert.equal((await ler(f.c, f.a.u.id)).excluido_em, null);
    assert.equal((await entrar(f.a.credenciais)).length > 10, true, 'continua entrando');
  });

  test('admin não-dono exclui a própria conta; o dono não muda; depois de transferir o antigo dono também exclui', async () => {
    const f = await fazenda();
    const tokB = await entrar(f.b.credenciais);
    const r = await req('POST', '/conta/excluir', tokB, { confirmar: 'EXCLUIR' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await ler(f.c, f.b.u.id)).nome, 'Usuário removido');
    assert.equal((await clienteDe(f.c)).dono_usuario_id, f.a.u.id);

    const tokComum = await entrar(f.comum.credenciais);
    assert.equal((await req('POST', '/conta/excluir', tokComum, { confirmar: 'EXCLUIR' })).statusCode, 200);
  });

  test('regra do último administrador: o dono que é o único admin recebe o aviso do dono; sem dono, o do último admin', async () => {
    const t = await criarTenant({ papelTenant: 'administrador' });
    const tok = await entrar(t.credenciais);
    const comum = await criarConta(t.cliente.id, 'comum');
    // dono único: vale a mensagem do dono (mais útil), e a conta fica
    assert.equal((await req('POST', '/conta/excluir', tok, { confirmar: 'EXCLUIR' })).json().code, 'CONTA_DONO_NAO_EXCLUI');
    // transfere para o comum (vira admin); o antigo dono passa a ser um de dois administradores e exclui
    const tr = await req('POST', TRANSFERIR, tok, { usuario_destino_id: comum.u.id, nome_organizacao: t.cliente.nome });
    assert.equal(tr.statusCode, 200, tr.body);
    assert.equal((await req('POST', '/conta/excluir', tok, { confirmar: 'EXCLUIR' })).statusCode, 200);
    // o novo dono é o único administrador ativo que sobrou: não se exclui
    const tokNovo = await entrar(comum.credenciais);
    assert.equal((await req('POST', '/conta/excluir', tokNovo, { confirmar: 'EXCLUIR' })).statusCode, 409);
    assert.ok((await prisma().usuario.count({ where: { cliente_id: t.cliente.id, papel_tenant: 'administrador', ativo: true, excluido_em: null } })) >= 1);
  });

  test('dono desativado: o próximo administrador ativo é curado como dono e, sendo o único, não exclui a conta', async () => {
    const f = await fazenda();
    await prisma().usuario.updateMany({ where: { cliente_id: f.c, id: { in: [f.a.u.id, f.d.u.id] } }, data: { ativo: false } });
    // a (dono gravado nulo) está inativo: o dono efetivo vira b, o único admin ativo → b não exclui a conta
    const tokB = await entrar(f.b.credenciais);
    const r = await req('POST', '/conta/excluir', tokB, { confirmar: 'EXCLUIR' });
    assert.equal(r.statusCode, 409, r.body);
    await donoGravadoIntacto(f.c, f.b.u.id); // pedido recusado desfaz a cura
    assert.equal((await req('GET', '/conta/exclusao', tokB)).json().eh_dono, true);
    assert.equal((await clienteDe(f.c)).dono_usuario_id, f.b.u.id, 'a leitura grava a cura');
  });
});

describe('DO-4 — backfill e auto-cura do dono', () => {
  test('dono nulo: o primeiro administrador ativo por criação é o dono e fica gravado', async () => {
    const f = await fazenda();
    assert.equal((await clienteDe(f.c)).dono_usuario_id, null);
    const r = await req('GET', '/conta/exclusao', f.tokA);
    assert.equal(r.json().eh_dono, true);
    assert.equal((await clienteDe(f.c)).dono_usuario_id, f.a.u.id);
  });

  test('desempate por id quando o createdAt é igual', async () => {
    const t = await criarTenant({ papelTenant: 'administrador' });
    const c = t.cliente.id;
    const mesmaData = new Date(Date.UTC(2026, 0, 1));
    await prisma().usuario.update({ where: { cliente_id_id: { cliente_id: c, id: t.usuario.id } }, data: { createdAt: mesmaData } });
    const b = await criarConta(c, 'b', { papel: 'administrador' });
    await prisma().usuario.update({ where: { cliente_id_id: { cliente_id: c, id: b.u.id } }, data: { createdAt: mesmaData } });
    const esperado = [t.usuario.id, b.u.id].sort()[0];
    const tok = await entrar(esperado === t.usuario.id ? t.credenciais : b.credenciais);
    const r = await req('GET', '/conta/exclusao', tok);
    assert.equal(r.json().dono.id, esperado);
  });

  test('dono gravado que foi desativado: cura para o próximo administrador ativo e grava', async () => {
    const f = await fazenda();
    await prisma().cliente.update({ where: { id: f.c }, data: { dono_usuario_id: f.a.u.id } });
    await prisma().usuario.update({ where: { cliente_id_id: { cliente_id: f.c, id: f.a.u.id } }, data: { ativo: false } });
    const tokB = await entrar(f.b.credenciais);
    const r = await req('GET', '/conta/exclusao', tokB);
    assert.equal(r.json().dono.id, f.b.u.id, 'b é o admin ativo mais antigo');
    assert.equal(r.json().eh_dono, true);
    assert.equal((await clienteDe(f.c)).dono_usuario_id, f.b.u.id);
  });

  test('dono gravado que é de outro cliente (dado corrompido) é ignorado e curado', async () => {
    const f = await fazenda();
    const outra = await criarTenant({ papelTenant: 'administrador' });
    await prisma().cliente.update({ where: { id: f.c }, data: { dono_usuario_id: outra.usuario.id } });
    const r = await req('GET', '/conta/exclusao', f.tokA);
    assert.equal(r.json().dono.id, f.a.u.id);
    assert.equal((await clienteDe(f.c)).dono_usuario_id, f.a.u.id);
  });

  test('a auto-cura é idempotente: repetir não muda o dono', async () => {
    const f = await fazenda();
    for (let i = 0; i < 3; i += 1) await req('GET', '/conta/exclusao', f.tokA);
    assert.equal((await clienteDe(f.c)).dono_usuario_id, f.a.u.id);
  });
});

describe('DO-5 — criação da organização pelo MAIKE Admin', () => {
  test('o primeiro administrador criado é gravado como dono', async () => {
    const { headers } = await criarAdminComSessao(app);
    const r = await app.inject({
      method: 'POST',
      url: '/admin-maike/clientes',
      headers,
      payload: { nome: 'Fazenda Nova', codigo: `nova-${Date.now()}`, administrador: { nome: 'Dona Nova', login: `dona-${Date.now()}` } },
    });
    assert.equal(r.statusCode, 201, r.body);
    const cli = await prisma().cliente.findUnique({ where: { id: r.json().cliente.id } });
    assert.equal(cli.dono_usuario_id, r.json().administrador.id);
  });
});
