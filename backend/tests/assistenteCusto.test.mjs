/**
 * MAK IA etapa 2 — controle de custo do assistente (D-PROD-587). PostgreSQL real, API da Anthropic FALSA.
 *
 * Prova: o custo sai do `usage` e do preço do modelo que respondeu; cada pergunta grava UM registro de uso
 * só com números (nunca o texto); o limite de perguntas por usuário em 24 h e o teto de gasto do cliente em
 * 30 dias recusam ANTES de chamar a API (429), também no fluxo; outro tenant não é afetado; pergunta que não
 * chegou a ter resposta da API não conta; o modelo pode vir do ambiente.
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { definirFabricaClienteAssistente } from '../src/modules/assistente/assistenteService.js';
import { PRECOS_POR_MILHAO, precoDoModelo, somarUso, usoVazio, limitesEmVigor } from '../src/modules/assistente/assistenteCusto.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const VARIAVEIS = ['ASSISTENTE_PERGUNTAS_DIA_USUARIO', 'ASSISTENTE_TETO_30D_CLIENTE_USD', 'ASSISTENTE_MODELO', 'ASSISTENTE_MAX_RESULTADO_CHARS'];
/** @type {Record<string, string|undefined>} */
const guardadas = {};

before(async () => {
  for (const v of VARIAVEIS) guardadas[v] = process.env[v];
  app = await criarApp();
  await app.ready();
});
after(async () => {
  definirFabricaClienteAssistente(null);
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});
afterEach(() => {
  definirFabricaClienteAssistente(null);
  for (const v of VARIAVEIS) {
    if (guardadas[v] === undefined) delete process.env[v];
    else process.env[v] = guardadas[v];
  }
});

const req = (url, token, payload) => app.inject({ method: 'POST', url, headers: { authorization: `Bearer ${token}` }, payload });

const USO = { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 100 };
const final = (texto, extra = {}) => ({ stop_reason: 'end_turn', model: 'claude-opus-5-5', usage: USO, content: [{ type: 'text', text: texto }], ...extra });

/** Cliente falso: devolve sempre `resposta` e conta as chamadas. */
const falso = (resposta) => {
  const pedidos = [];
  const devolver = async (params) => {
    pedidos.push(structuredClone(params));
    if (resposta instanceof Error) throw resposta;
    return resposta;
  };
  definirFabricaClienteAssistente(() => ({
    beta: {
      messages: {
        create: devolver,
        stream: (params) => ({
          on() {
            return this;
          },
          finalMessage: () => devolver(params),
        }),
      },
    },
  }));
  return pedidos;
};

const eventosSse = (corpo) =>
  corpo
    .split('\n\n')
    .filter((b) => b.trim())
    .map((b) => {
      const evento = /^event: (.+)$/m.exec(b)?.[1];
      const dados = /^data: (.+)$/m.exec(b)?.[1];
      return { evento, dados: dados ? JSON.parse(dados) : null };
    });

const tenant = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', nome: `Fazenda ${c}`, fuso_horario: 'America/Cuiaba' } });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { token: corpo.token, clienteId: c, empresa: e };
};

const registrosDeUso = (clienteId) =>
  prisma().auditLog.findMany({ where: { cliente_id: clienteId, entidade: 'AssistenteUso', acao: 'assistente.uso' }, orderBy: { createdAt: 'asc' } });

describe('controle de custo do assistente (D-PROD-587)', () => {
  test('custo: usage × preço do modelo que respondeu; modelo desconhecido paga o mais caro', () => {
    const acc = somarUso(usoVazio(), { model: 'claude-opus-5-5', usage: USO });
    // (1000×4 + 500×20 + 2000×0,20 + 100×5) / 1.000.000
    assert.equal(Number(acc.custo_usd.toFixed(6)), 0.0149);
    assert.deepEqual([acc.chamadas, acc.entrada, acc.saida, acc.cache_leitura, acc.cache_escrita], [1, 1000, 500, 2000, 100]);
    somarUso(acc, { model: 'claude-sonnet-5-5', usage: { input_tokens: 1000, output_tokens: 0 } });
    assert.equal(Number(acc.custo_usd.toFixed(6)), 0.0169);
    assert.deepEqual(acc.modelos, ['claude-opus-5-5', 'claude-sonnet-5-5']);

    const maisCaro = Math.max(...Object.values(PRECOS_POR_MILHAO).map((p) => p.saida));
    assert.equal(precoDoModelo('claude-desconhecido-9').saida, maisCaro);
    assert.equal(precoDoModelo(undefined).saida, maisCaro);
    assert.equal(precoDoModelo('claude-opus-5-5-20260101').entrada, 4);
    // Resposta sem usage (cliente de teste) conta a chamada e custo zero.
    const vazio = somarUso(usoVazio(), { stop_reason: 'end_turn' });
    assert.deepEqual([vazio.chamadas, vazio.custo_usd], [1, 0]);
  });

  test('limites: sem limite de perguntas por padrão (D-PROD-611), teto de gasto fica; ambiente troca, valor inválido volta ao padrão', () => {
    delete process.env.ASSISTENTE_PERGUNTAS_DIA_USUARIO;
    delete process.env.ASSISTENTE_TETO_30D_CLIENTE_USD;
    assert.deepEqual(limitesEmVigor(), { perguntas_dia_usuario: 0, teto_30d_cliente_usd: 30 });
    process.env.ASSISTENTE_PERGUNTAS_DIA_USUARIO = '5';
    process.env.ASSISTENTE_TETO_30D_CLIENTE_USD = '12.5';
    assert.deepEqual(limitesEmVigor(), { perguntas_dia_usuario: 5, teto_30d_cliente_usd: 12.5 });
    process.env.ASSISTENTE_PERGUNTAS_DIA_USUARIO = 'muito';
    process.env.ASSISTENTE_TETO_30D_CLIENTE_USD = '-1';
    assert.deepEqual(limitesEmVigor(), { perguntas_dia_usuario: 0, teto_30d_cliente_usd: 30 });
  });

  test('cada pergunta grava UM registro de uso, só com números, nunca o texto', async () => {
    const a = await tenant();
    falso(final('Resposta secreta do teste.'));
    const r = await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'Pergunta secreta do teste?' });
    assert.equal(r.statusCode, 200, r.body);
    const uso = await registrosDeUso(a.clienteId);
    assert.equal(uso.length, 1);
    const dados = /** @type {any} */ (uso[0].dados_novos);
    // D-PROD-617: o tempo de cada etapa entra como número; o tipo e o esforço são rótulos fixos, não o texto.
    const { ms_preparo, ms_ia, ms_ferramentas, ms_total, ...resto } = dados;
    assert.deepEqual(
      { ...resto },
      { empresa_id: a.empresa.id, desfecho: 'respondida', chamadas: 1, entrada: 1000, saida: 500, cache_leitura: 2000, cache_escrita: 100, custo_usd: 0.0149, modelos: ['claude-opus-5-5'], tipo: 'consulta', esforco: 'low', modelo: 'claude-sonnet-5-5' }
    );
    for (const ms of [ms_preparo, ms_ia, ms_ferramentas, ms_total]) assert.ok(Number.isInteger(ms) && ms >= 0, `tempo inválido: ${ms}`);
    assert.ok(ms_total >= ms_ia, 'o total cobre a IA');
    assert.ok(uso[0].usuario_id, 'o ator vem da sessão');
    assert.doesNotMatch(JSON.stringify(uso), /secreta/);
  });

  test('limite de perguntas em 24 h: recusa antes de chamar a API; outro usuário de outro tenant segue', async () => {
    process.env.ASSISTENTE_PERGUNTAS_DIA_USUARIO = '2';
    const a = await tenant();
    const b = await tenant();
    const pedidos = falso(final('ok'));
    for (let i = 0; i < 2; i += 1) {
      assert.equal((await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' })).statusCode, 200);
    }
    const terceira = await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
    assert.equal(terceira.statusCode, 429);
    assert.equal(terceira.json().code, 'ASSISTENTE_LIMITE_DIARIO');
    assert.equal(pedidos.length, 2, 'a terceira não chamou a API');
    assert.equal((await registrosDeUso(a.clienteId)).length, 2);

    assert.equal((await req('/assistente/perguntar', b.token, { empresa_id: b.empresa.id, pergunta: 'oi' })).statusCode, 200);
    // Registro com mais de 24 h não conta mais.
    await prisma().auditLog.updateMany({ where: { cliente_id: a.clienteId, entidade: 'AssistenteUso' }, data: { createdAt: new Date(Date.now() - 25 * 3600 * 1000) } });
    assert.equal((await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' })).statusCode, 200);
  });

  test('teto de gasto em 30 dias: recusa no JSON e no fluxo; registro com mais de 30 dias sai da conta', async () => {
    process.env.ASSISTENTE_TETO_30D_CLIENTE_USD = '0.02';
    const a = await tenant();
    const pedidos = falso(final('ok'));
    assert.equal((await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' })).statusCode, 200);
    assert.equal((await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' })).statusCode, 200);
    // 2 × 0,0149 = 0,0298 ≥ 0,02.
    const json = await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
    assert.equal(json.statusCode, 429);
    assert.equal(json.json().code, 'ASSISTENTE_TETO_MENSAL');
    const fluxo = eventosSse((await req('/assistente/perguntar/stream', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' })).body);
    assert.deepEqual(fluxo.map((e) => e.evento), ['erro']);
    assert.equal(fluxo[0].dados.code, 'ASSISTENTE_TETO_MENSAL');
    assert.equal(pedidos.length, 2);

    await prisma().auditLog.updateMany({ where: { cliente_id: a.clienteId, entidade: 'AssistenteUso' }, data: { createdAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) } });
    assert.equal((await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' })).statusCode, 200);
  });

  test('limite 0 desliga; falha da API antes de qualquer resposta não conta', async () => {
    process.env.ASSISTENTE_PERGUNTAS_DIA_USUARIO = '0';
    process.env.ASSISTENTE_TETO_30D_CLIENTE_USD = '0';
    const a = await tenant();
    falso(new Error('rede'));
    const r = await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
    assert.equal(r.statusCode, 503);
    assert.equal((await registrosDeUso(a.clienteId)).length, 0);
  });

  test('recusa da IA também conta (foi cobrada) e o fluxo grava o uso', async () => {
    const a = await tenant();
    falso({ stop_reason: 'refusal', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 0 }, content: [] });
    assert.equal((await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' })).json().recusada, true);
    falso(final('ok'));
    const ev = eventosSse((await req('/assistente/perguntar/stream', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' })).body);
    assert.equal(ev.at(-1).evento, 'fim');
    const uso = await registrosDeUso(a.clienteId);
    assert.deepEqual(uso.map((u) => /** @type {any} */ (u.dados_novos).desfecho), ['recusada', 'respondida']);
  });

  test('modelo pelo ambiente (ASSISTENTE_MODELO); valor fora do formato é ignorado', async () => {
    const a = await tenant();
    let pedidos = falso(final('ok'));
    process.env.ASSISTENTE_MODELO = 'claude-sonnet-5-5';
    await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
    assert.equal(pedidos[0].model, 'claude-sonnet-5-5');
    pedidos = falso(final('ok'));
    process.env.ASSISTENTE_MODELO = 'gpt; drop table';
    await req('/assistente/perguntar', a.token, { empresa_id: a.empresa.id, pergunta: 'oi' });
    // D-PROD-618: sem modelo fixo, conversa vai no menor, sem troca automática.
    assert.equal(pedidos[0].model, 'claude-haiku-5-5');
    assert.equal(pedidos[0].fallbacks, undefined);
  });
});
