/**
 * D-PROD-598 — pergunta falada: `por_voz` só muda o pedido de resposta curta (a nota vai na mensagem da pessoa,
 * fora do prompt do sistema); fora disso a pergunta é a mesma de uma escrita.
 */
import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, limparBanco, encerrar } from './helpers.mjs';
import { montarTenant } from './gestaoP3Cenario.mjs';
import { definirFabricaClienteAssistente, NOTA_VOZ } from '../src/modules/assistente/assistenteService.js';

/** @type {import('fastify').FastifyInstance} */
let app;
before(async () => {
  app = await criarApp();
  await app.ready();
  await limparBanco();
});
after(async () => {
  definirFabricaClienteAssistente(null);
  await app.close();
  await encerrar();
});
afterEach(() => definirFabricaClienteAssistente(null));

const capturar = () => {
  const pedidos = [];
  const resposta = (params) => {
    pedidos.push(structuredClone(params));
    return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Tem 120 cabeças.' }] };
  };
  definirFabricaClienteAssistente(() => ({ beta: { messages: { create: async (p) => resposta(p), stream: (p) => ({ on() { return this; }, finalMessage: async () => resposta(p) }) } } }));
  return pedidos;
};
const perguntar = (x, extra) => app.inject({ method: 'POST', url: '/assistente/perguntar', headers: { authorization: `Bearer ${x.token}` }, payload: { empresa_id: x.e1.id, pergunta: 'quantas cabeças?', ...extra } });
const textoDaPessoa = (pedido) => JSON.stringify(pedido.messages.at(-1).content);

describe('MAK IA — pergunta falada (D-PROD-598)', () => {
  test('por_voz põe a nota de resposta curta na mensagem da pessoa, não no sistema', async () => {
    const x = await montarTenant(app);
    let pedidos = capturar();
    const falada = await perguntar(x, { por_voz: true });
    assert.equal(falada.statusCode, 200, falada.body);
    assert.ok(textoDaPessoa(pedidos[0]).includes('A pessoa FALOU esta pergunta'));
    assert.ok(!JSON.stringify(pedidos[0].system).includes('FALOU'), 'o prompt do sistema (cacheado) não muda');
    const sistemaFalada = JSON.stringify(pedidos[0].system);

    pedidos = capturar();
    const escrita = await perguntar(x, {});
    assert.equal(escrita.statusCode, 200);
    assert.ok(!textoDaPessoa(pedidos[0]).includes(NOTA_VOZ));
    assert.equal(JSON.stringify(pedidos[0].system), sistemaFalada);

    pedidos = capturar();
    assert.ok(!textoDaPessoa((await perguntar(x, { por_voz: false }), pedidos[0])).includes(NOTA_VOZ));
  });

  test('por_voz só aceita booleano', async () => {
    const x = await montarTenant(app);
    capturar();
    assert.equal((await perguntar(x, { por_voz: 'sim' })).statusCode, 400);
  });
});
