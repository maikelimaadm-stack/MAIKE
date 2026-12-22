/**
 * Validadores montados no primeiro uso (`shared/http/validadoresSobDemanda.js`).
 *
 *  1. TODOS os schemas do servidor são válidos: sem a compilação na partida, é este teste que acusa um schema quebrado.
 *  2. A partida não compila nenhum, e o primeiro uso responde igual à fábrica padrão do Fastify (400, conversões,
 *     campo desconhecido, corpo nulo).
 *  3. Primeiras requisições simultâneas; schema inválido (500 só na rota dele); schema de cabeçalho recusado na partida.
 */
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';

import { construirApp } from '../src/app.js';
import { encerrar } from './helpers.mjs';
import { validadoresSobDemanda } from '../src/shared/http/validadoresSobDemanda.js';

after(async () => {
  await encerrar();
});

const AJV = { customOptions: { removeAdditional: false } };
const montar = (opcoes) => Fastify({ logger: false, ajv: AJV, ...opcoes });

/** Rotas pequenas com o que os schemas do servidor usam: params, query com conversão, corpo fechado, corpo anulável. */
const comRotas = (app) => {
  app.post('/corpo/:id', {
    schema: {
      params: { type: 'object', required: ['id'], properties: { id: { type: 'integer' } } },
      querystring: { type: 'object', additionalProperties: false, properties: { limite: { type: 'integer', default: 5, maximum: 10 }, ativo: { type: 'boolean' }, lista: { type: 'array', items: { type: 'string' } } } },
      body: { type: 'object', required: ['nome'], additionalProperties: false, properties: { nome: { type: 'string', minLength: 2 }, valor: { type: ['number', 'null'] } } },
    },
  }, async (r) => ({ params: r.params, query: r.query, body: r.body }));
  app.post('/solto', { schema: { body: { type: ['object', 'null'], properties: { a: { type: 'string' } } } } }, async (r) => ({ body: r.body ?? null }));
  app.post('/numero', { schema: { body: { type: 'integer' } } }, async (r) => ({ body: r.body, tipo: typeof r.body }));
  return app;
};

describe('validadores sob demanda', () => {
  test('todos os schemas do servidor compilam', async () => {
    const app = await construirApp({ logger: false, validadoresNaPartida: true });
    await app.ready();
    await app.close();
  });

  test('o servidor real recusa o campo desconhecido e o corpo sem o obrigatório com o mesmo 400', async () => {
    const [daHora, naPartida] = await Promise.all([construirApp({ logger: false }), construirApp({ logger: false, validadoresNaPartida: true })]);
    try {
      for (const payload of [{ login: 'x', senha: 'y', extra: 1 }, { login: 'x' }, {}, { login: 5, senha: { a: 1 } }]) {
        const [a, b] = await Promise.all([daHora, naPartida].map((app) => app.inject({ method: 'POST', url: '/auth/login', payload })));
        assert.equal(a.statusCode, 400, a.body);
        const semId = (r) => ({ ...r.json(), request_id: null });
        assert.deepEqual(semId(a), semId(b));
      }
    } finally {
      await daHora.close();
      await naPartida.close();
    }
  });

  test('mesma resposta da fábrica padrão do Fastify, no primeiro uso e nos seguintes', async () => {
    const padrao = comRotas(montar({}));
    const nosso = comRotas(montar({ schemaController: validadoresSobDemanda() }));
    const pedidos = [
      { url: '/corpo/7?limite=3&ativo=true&lista=a', payload: { nome: 'ab', valor: 1.5 } },
      { url: '/corpo/7', payload: { nome: 'ab' } },
      { url: '/corpo/x', payload: { nome: 'ab' } },
      { url: '/corpo/7?limite=99', payload: { nome: 'ab' } },
      { url: '/corpo/7?outro=1', payload: { nome: 'ab' } },
      { url: '/corpo/7', payload: { nome: 'a' } },
      { url: '/corpo/7', payload: { nome: 'ab', cliente_id: 'x' } },
      { url: '/corpo/7', payload: { valor: 'abc', nome: 'ab' } },
      { url: '/corpo/7' },
      { url: '/solto' },
      { url: '/solto', payload: { a: 5 } },
      { url: '/numero', payload: '"12"', headers: { 'content-type': 'application/json' } },
      { url: '/numero', payload: '"doze"', headers: { 'content-type': 'application/json' } },
    ];
    for (const rodada of [1, 2]) {
      for (const p of pedidos) {
        const [a, b] = await Promise.all([padrao, nosso].map((app) => app.inject({ method: 'POST', ...p })));
        assert.equal(b.statusCode, a.statusCode, `${rodada} ${p.url} ${JSON.stringify(p.payload)}: ${b.body} × ${a.body}`);
        assert.deepEqual(b.json(), a.json());
      }
    }
    await padrao.close();
    await nosso.close();
  });

  test('primeiras requisições ao mesmo tempo: cada uma recebe o seu resultado', async () => {
    const app = comRotas(montar({ schemaController: validadoresSobDemanda() }));
    const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => app.inject({ method: 'POST', url: `/corpo/${i}`, payload: i % 2 ? { nome: 'ok' } : { nome: 'x' } })));
    rs.forEach((r, i) => {
      assert.equal(r.statusCode, i % 2 ? 200 : 400);
      if (i % 2) assert.equal(r.json().params.id, i);
    });
    await app.close();
  });

  test('schema inválido: não derruba a partida nem as outras rotas (500 só nele); na conferência dos testes, acusa', async () => {
    const comDefeito = (app) => {
      app.post('/quebrada', { schema: { body: { type: 'objeto' } } }, async () => ({ ok: true }));
      app.get('/boa', { schema: { querystring: { type: 'object', properties: { a: { type: 'integer' } } } } }, async () => ({ ok: true }));
      return app;
    };
    const app = comDefeito(montar({ schemaController: validadoresSobDemanda() }));
    await app.ready();
    assert.equal((await app.inject({ url: '/boa?a=1' })).statusCode, 200);
    assert.equal((await app.inject({ method: 'POST', url: '/quebrada', payload: {} })).statusCode, 500);
    await app.close();
    await assert.rejects(async () => comDefeito(montar({ schemaController: validadoresSobDemanda({ naPartida: true }) })).ready(), /schema|type/i);
  });

  test('schema de cabeçalho é recusado na partida (com fábrica própria o Fastify não passa os nomes para minúsculas)', async () => {
    const app = montar({ schemaController: validadoresSobDemanda() });
    app.get('/com-cabecalho', { schema: { headers: { type: 'object', required: ['X-Chave'] } } }, async () => ({}));
    await assert.rejects(async () => app.ready(), /schema de cabeçalho/);
  });
});
