/**
 * D-PROD-690 — registro dos erros do aplicativo. A limpeza é provada sem banco; a rota, no PostgreSQL real
 * (sessão exigida, corpo fechado, nada gravado).
 */
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { limparTexto, linhasDoRegistro } from '../src/modules/errosDoApp/erroDoAppRoutes.js';

describe('sem banco', () => {
  test('tira e-mail, número longo, parâmetro de endereço e quebra de linha; corta no tamanho', () => {
    assert.equal(limparTexto('erro\n{"evento":"falso"} de ana@x.com em /a?token=abc doc 123.456.789-00 linha 1042', 300),
      'erro {"evento":"falso"} de [e-mail] em /a doc [número] linha 1042');
    assert.equal(limparTexto('x'.repeat(500), 300).length, 300);
    assert.equal(limparTexto(null, 10), '');
  });

  test('uma linha por erro, com versão e instante conferidos', () => {
    const linhas = linhasDoRegistro(
      { versao: 'abc\nfalso', perfil: 'ios', erros: [{ tipo: 'tela', mensagem: 'a', em: 'ontem' }, { tipo: 'codigo', mensagem: 'b', vezes: 3, em: '2026-11-16T13:00:00.000Z' }] },
      { clienteId: 'c1', requestId: 'r1' },
    );
    assert.equal(linhas.length, 2);
    assert.deepEqual([linhas[0].versao, linhas[0].em, linhas[0].vezes], [null, null, 1]);
    assert.deepEqual([linhas[1].em, linhas[1].vezes, linhas[1].cliente_id], ['2026-11-16T13:00:00.000Z', 3, 'c1']);
    for (const l of linhas) assert.equal(JSON.stringify(l).includes('\n'), false);
  });
});

describe('PostgreSQL', () => {
  /** @type {import('fastify').FastifyInstance} */
  let app;
  before(async () => { app = await criarApp(); await app.ready(); });
  after(async () => { await app.close(); await encerrar(); });
  beforeEach(async () => { await limparBanco(); });

  const entrar = async (adm) => {
    const { corpo: sessao } = await autenticarNoApp(app, adm.credenciais);
    return { authorization: `Bearer ${sessao.token}` };
  };
  const enviar = (headers, payload) => app.inject({ method: 'POST', url: '/erros-do-app', headers, payload });
  const corpo = (extra = {}) => ({ perfil: 'web', erros: [{ tipo: 'tela', mensagem: 'x is undefined' }], ...extra });

  test('com sessão responde 204, escreve uma linha e não grava nada; sem sessão, 401', async (t) => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const headers = await entrar(adm);
    const auditoriaAntes = await getPrismaClient().auditLog.count();
    const escrito = t.mock.method(console, 'error', () => {});

    const r = await enviar(headers, corpo());
    assert.equal(r.statusCode, 204, r.body);
    const linhas = escrito.mock.calls.map((c) => JSON.parse(c.arguments[0]));
    assert.equal(linhas.length, 1);
    assert.equal(linhas[0].evento, 'erro_do_app');
    assert.equal(linhas[0].cliente_id, adm.cliente.id);
    assert.equal(JSON.stringify(linhas[0]).includes(adm.usuario.login), false);
    assert.equal(await getPrismaClient().auditLog.count(), auditoriaAntes);

    assert.equal((await enviar({}, corpo())).statusCode, 401);
  });

  test('corpo fechado: campo a mais, tenant, tipo inventado, lista vazia ou grande são recusados', async (t) => {
    const adm = await criarTenant({ papelTenant: 'administrador' });
    const headers = await entrar(adm);
    const escrito = t.mock.method(console, 'error', () => {});
    const erro = { tipo: 'tela', mensagem: 'a' };
    for (const ruim of [
      corpo({ cliente_id: 'outro' }), corpo({ login: 'ana' }), corpo({ erros: [] }), corpo({ erros: Array(11).fill(erro) }),
      corpo({ erros: [{ ...erro, tipo: 'qualquer' }] }), corpo({ erros: [{ ...erro, usuario: 'ana' }] }), corpo({ erros: [{ ...erro, mensagem: 'x'.repeat(301) }] }), {},
    ]) {
      assert.equal((await enviar(headers, ruim)).statusCode, 400, JSON.stringify(ruim).slice(0, 80));
    }
    assert.equal(escrito.mock.callCount(), 0);
  });
});
