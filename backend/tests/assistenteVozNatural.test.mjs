/**
 * D-PROD-605 — MAK IA, voz natural: `POST /assistente/voz` com o serviço de voz FALSO (`fetch` global trocado).
 *
 * Prova: a chave vai só no cabeçalho (nunca na URL nem na resposta), a voz padrão e a do ambiente (só no formato
 * `pt-BR-…`), o cache da mesma frase, sem chave → 503 ASSISTENTE_VOZ_NAO_CONFIGURADA sem chamar o serviço, chave
 * recusada → NAO_CONFIGURADA, falha/prazo/corpo sem áudio → 503 ASSISTENTE_VOZ_INDISPONIVEL, corpo fechado
 * (chave extra, texto vazio, só espaços, longo demais → 400), sem sessão → 401 e sem a permissão do chat → 403.
 */
import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { limparCacheDeVoz, reativarGemini, sintetizarFala, ESTILO_PADRAO, MAX_TEXTO_VOZ, URL_SINTESE, VOZ_PADRAO } from '../src/modules/assistente/assistenteVozNatural.js';

const CHAVE_FALSA = 'chave-falsa-de-teste-123';
const MP3 = Buffer.from('ID3 audio de teste').toString('base64');

/** @type {import('fastify').FastifyInstance} */
let app;
const fetchOriginal = globalThis.fetch;
const ambiente = { chave: process.env.GOOGLE_TTS_API_KEY, voz: process.env.MAK_IA_VOZ };

before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  globalThis.fetch = fetchOriginal;
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
  limparCacheDeVoz();
  process.env.GOOGLE_TTS_API_KEY = CHAVE_FALSA;
  delete process.env.MAK_IA_VOZ;
  delete process.env.MAK_IA_VOZ_MODELO;
  delete process.env.MAK_IA_VOZ_ESTILO;
  reativarGemini();
});
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  delete process.env.MAK_IA_VOZ_MODELO;
  delete process.env.MAK_IA_VOZ_ESTILO;
  for (const [nome, valor] of [['GOOGLE_TTS_API_KEY', ambiente.chave], ['MAK_IA_VOZ', ambiente.voz]]) {
    if (valor === undefined) delete process.env[nome];
    else process.env[nome] = valor;
  }
});

/** Serviço de voz falso: guarda os pedidos e responde com `responder(i)`. */
const servicoFalso = (responder = () => new Response(JSON.stringify({ audioContent: MP3 }), { status: 200, headers: { 'content-type': 'application/json' } })) => {
  const pedidos = [];
  globalThis.fetch = /** @type {any} */ (
    async (url, init) => {
      pedidos.push({ url: String(url), init, corpo: JSON.parse(init.body) });
      return responder(pedidos.length - 1, init);
    }
  );
  return pedidos;
};

const falar = (token, payload) => app.inject({ method: 'POST', url: '/assistente/voz', headers: token ? { authorization: `Bearer ${token}` } : {}, payload });

const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  assert.ok(token, 'login');
  return { adm, token };
};

describe('MAK IA — voz natural (D-PROD-605)', () => {
  test('sintetiza com a voz padrão, chave só no cabeçalho, e a mesma frase sai do cache', async () => {
    const { token } = await cenario();
    const pedidos = servicoFalso();
    const r = await falar(token, { texto: '  Tem 120 cabeças no pasto Ipê.  ' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { audio: MP3, tipo: 'audio/mpeg', voz: VOZ_PADRAO });
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.equal(pedidos.length, 1);
    assert.equal(pedidos[0].url, URL_SINTESE);
    assert.ok(!pedidos[0].url.includes(CHAVE_FALSA), 'a chave nunca vai na URL');
    assert.equal(pedidos[0].init.method, 'POST');
    assert.equal(pedidos[0].init.headers['x-goog-api-key'], CHAVE_FALSA);
    assert.ok(pedidos[0].init.signal, 'o pedido tem prazo (AbortController)');
    assert.deepEqual(pedidos[0].corpo, {
      input: { text: 'Tem 120 cabeças no pasto Ipê.' },
      voice: { languageCode: 'pt-BR', name: VOZ_PADRAO },
      audioConfig: { audioEncoding: 'MP3' },
    });
    assert.ok(!r.body.includes(CHAVE_FALSA));

    const deNovo = await falar(token, { texto: 'Tem 120 cabeças no pasto Ipê.' });
    assert.equal(deNovo.statusCode, 200);
    assert.equal(deNovo.json().audio, MP3);
    assert.equal(pedidos.length, 1, 'a mesma frase com a mesma voz vem do cache');
  });

  test('MAK_IA_VOZ troca a voz; valor fora do formato pt-BR-… volta para a padrão', async () => {
    const { token } = await cenario();
    const pedidos = servicoFalso();
    process.env.MAK_IA_VOZ = 'pt-BR-Chirp3-HD-Aoede';
    assert.equal((await falar(token, { texto: 'Bom dia.' })).json().voz, 'pt-BR-Chirp3-HD-Aoede');
    assert.equal(pedidos.at(-1).corpo.voice.name, 'pt-BR-Chirp3-HD-Aoede');
    for (const ruim of ['en-US-Chirp3-HD-Charon', 'pt-BR-Charon"; drop', 'pt-BR-']) {
      process.env.MAK_IA_VOZ = ruim;
      const r = await falar(token, { texto: `Boa tarde ${ruim.length}.` });
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().voz, VOZ_PADRAO);
      assert.equal(pedidos.at(-1).corpo.voice.name, VOZ_PADRAO);
    }
  });

  test('sem chave → 503 ASSISTENTE_VOZ_NAO_CONFIGURADA, sem chamar o serviço', async () => {
    const { token } = await cenario();
    const pedidos = servicoFalso();
    delete process.env.GOOGLE_TTS_API_KEY;
    const r = await falar(token, { texto: 'Oi.' });
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().code, 'ASSISTENTE_VOZ_NAO_CONFIGURADA');
    process.env.GOOGLE_TTS_API_KEY = '   ';
    assert.equal((await falar(token, { texto: 'Oi.' })).json().code, 'ASSISTENTE_VOZ_NAO_CONFIGURADA');
    assert.equal(pedidos.length, 0);
  });

  test('chave recusada → NAO_CONFIGURADA; erro do serviço, rede ou corpo sem áudio → INDISPONIVEL', async () => {
    const { token } = await cenario();
    const casos = [
      [() => new Response('{"error":{"code":403}}', { status: 403 }), 'ASSISTENTE_VOZ_NAO_CONFIGURADA'],
      [() => new Response('{"error":{"code":401}}', { status: 401 }), 'ASSISTENTE_VOZ_NAO_CONFIGURADA'],
      [() => new Response('{"error":{"code":500}}', { status: 500 }), 'ASSISTENTE_VOZ_INDISPONIVEL'],
      [() => new Response('{"error":{"code":429}}', { status: 429 }), 'ASSISTENTE_VOZ_INDISPONIVEL'],
      [() => new Response('{"error":{"code":400}}', { status: 400 }), 'ASSISTENTE_VOZ_INDISPONIVEL'],
      [() => new Response('{}', { status: 200 }), 'ASSISTENTE_VOZ_INDISPONIVEL'],
      [() => new Response('não é json', { status: 200 }), 'ASSISTENTE_VOZ_INDISPONIVEL'],
      [() => new Response(JSON.stringify({ audioContent: 'não é base64!' }), { status: 200 }), 'ASSISTENTE_VOZ_INDISPONIVEL'],
      [() => { throw new TypeError('fetch failed'); }, 'ASSISTENTE_VOZ_INDISPONIVEL'],
      [() => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); }, 'ASSISTENTE_VOZ_INDISPONIVEL'],
    ];
    for (const [i, [responder, codigo]] of casos.entries()) {
      servicoFalso(responder);
      const r = await falar(token, { texto: `Frase ${i}.` });
      assert.equal(r.statusCode, 503, `caso ${i}: ${r.body}`);
      assert.equal(r.json().code, codigo, `caso ${i}`);
      assert.ok(!r.body.includes(CHAVE_FALSA) && !r.body.includes(`Frase ${i}`), 'nem chave nem texto no erro');
    }
  });

  test('prazo: o serviço que não responde é cancelado e vira INDISPONIVEL', async () => {
    let cancelado = false;
    const lento = /** @type {any} */ (
      (_url, init) =>
        new Promise((_ok, falhar) => {
          init.signal.addEventListener('abort', () => {
            cancelado = true;
            falhar(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        })
    );
    await assert.rejects(sintetizarFala('Demorou.', { fetch: lento, prazoMs: 30 }), (erro) => /** @type {any} */ (erro).code === 'ASSISTENTE_VOZ_INDISPONIVEL');
    assert.equal(cancelado, true);
  });

  test('corpo fechado: chave extra, texto vazio, só espaços ou longo demais → 400; sem sessão → 401', async () => {
    const { token } = await cenario();
    const pedidos = servicoFalso();
    for (const payload of [
      { texto: 'oi', voz: 'pt-BR-Chirp3-HD-Aoede' },
      { texto: 'oi', cliente_id: 'x' },
      { texto: '' },
      { texto: '   ' },
      { texto: 'a'.repeat(MAX_TEXTO_VOZ + 1) },
      { texto: { frase: 'oi' } },
      {},
    ]) {
      const r = await falar(token, payload);
      assert.equal(r.statusCode, 400, `${JSON.stringify(payload).slice(0, 60)}: ${r.body}`);
    }
    assert.equal((await falar(token, { texto: 'a'.repeat(MAX_TEXTO_VOZ) })).statusCode, 200);
    assert.equal((await falar(null, { texto: 'oi' })).statusCode, 401);
    assert.equal(pedidos.length, 1, 'só o pedido válido chega ao serviço');
  });

  test('sem a permissão do chat (mak-ia-chat) → 403 antes de chamar o serviço pago', async () => {
    const { adm } = await cenario();
    const prisma = getPrismaClient();
    const c = adm.cliente.id;
    const hash = (await prisma.usuario.findUnique({ where: { id: adm.usuario.id } })).senha_hash;
    const login = `sem-${randomUUID().slice(0, 8)}`;
    await prisma.usuario.create({ data: { cliente_id: c, nome: 'Sem chat', login, senha_hash: hash, papel_tenant: 'usuario' } });
    await prisma.permissao.create({ data: { cliente_id: c, user_email: login, user_nome: 'Sem chat', modulos_permitidos: ['suporte-mapa', 'mak-ia'], permissoes_telas: [{ tela_id: 'mak-ia-chat', visualizar: false }] } });
    const tokenSem = (await autenticarNoApp(app, { login, senha: adm.credenciais.senha })).corpo.token;
    const pedidos = servicoFalso();
    const r = await falar(tokenSem, { texto: 'oi' });
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(r.json().code, 'ACAO_NAO_PERMITIDA');
    assert.equal(pedidos.length, 0);
  });
});

describe('MAK IA — voz com estilo, Gemini-TTS (D-PROD-606)', () => {
  test('MAK_IA_VOZ_MODELO=gemini: pede ao Gemini com o estilo padrão e a voz Algieba', async () => {
    const { token } = await cenario();
    const pedidos = servicoFalso();
    process.env.MAK_IA_VOZ_MODELO = 'gemini';
    const r = await falar(token, { texto: 'Lote 12 no pasto Ipê.' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(r.json(), { audio: MP3, tipo: 'audio/mpeg', voz: 'gemini-2.5-flash-tts/Algieba' });
    assert.equal(pedidos.length, 1);
    assert.equal(pedidos[0].init.headers['x-goog-api-key'], CHAVE_FALSA);
    assert.deepEqual(pedidos[0].corpo, {
      input: { prompt: ESTILO_PADRAO, text: 'Lote 12 no pasto Ipê.' },
      voice: { languageCode: 'pt-BR', name: 'Algieba', modelName: 'gemini-2.5-flash-tts' },
      audioConfig: { audioEncoding: 'MP3' },
    });
    await falar(token, { texto: 'Lote 12 no pasto Ipê.' });
    assert.equal(pedidos.length, 1, 'a mesma fala com o mesmo estilo vem do cache');
  });

  test('MAK_IA_VOZ_ESTILO troca a instrução; modelo fora da lista fica só na Chirp', async () => {
    const { token } = await cenario();
    const pedidos = servicoFalso();
    process.env.MAK_IA_VOZ_MODELO = 'gemini-2.5-pro-tts';
    process.env.MAK_IA_VOZ_ESTILO = '  Fale  devagar. ';
    await falar(token, { texto: 'Oi.' });
    assert.equal(pedidos.at(-1).corpo.input.prompt, 'Fale devagar.');
    assert.equal(pedidos.at(-1).corpo.voice.modelName, 'gemini-2.5-pro-tts');
    process.env.MAK_IA_VOZ_MODELO = 'outro-modelo';
    const r = await falar(token, { texto: 'Tchau.' });
    assert.equal(r.json().voz, VOZ_PADRAO);
    assert.deepEqual(pedidos.at(-1).corpo.voice, { languageCode: 'pt-BR', name: VOZ_PADRAO });
  });

  test('Gemini falha ou recusa a chave → a mesma fala sai pela Chirp; recusa deixa o Gemini de lado', async () => {
    const { token } = await cenario();
    process.env.MAK_IA_VOZ_MODELO = 'gemini';
    const ok = () => new Response(JSON.stringify({ audioContent: MP3 }), { status: 200 });
    let pedidos = servicoFalso((i, init) => (JSON.parse(init.body).voice.modelName ? new Response('{}', { status: 500 }) : ok()));
    let r = await falar(token, { texto: 'Primeira.' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().voz, VOZ_PADRAO);
    assert.equal(pedidos.length, 2);
    assert.ok(pedidos[0].corpo.voice.modelName);
    assert.equal(pedidos[1].corpo.voice.name, VOZ_PADRAO);

    pedidos = servicoFalso((i, init) => (JSON.parse(init.body).voice.modelName ? new Response('{}', { status: 403 }) : ok()));
    r = await falar(token, { texto: 'Segunda.' });
    assert.equal(r.json().voz, VOZ_PADRAO);
    assert.equal(pedidos.length, 2);
    r = await falar(token, { texto: 'Terceira.' });
    assert.equal(r.statusCode, 200);
    assert.equal(pedidos.length, 3, 'depois da recusa, vai direto para a Chirp');
    assert.equal(pedidos[2].corpo.voice.modelName, undefined);
  });

  test('Gemini passa do prazo → Chirp', async () => {
    process.env.MAK_IA_VOZ_MODELO = 'gemini';
    const ok = () => new Response(JSON.stringify({ audioContent: MP3 }), { status: 200 });
    const lento = (url, init) =>
      JSON.parse(init.body).voice.modelName
        ? new Promise((_, rejeitar) => init.signal.addEventListener('abort', () => rejeitar(Object.assign(new Error('aborted'), { name: 'AbortError' }))))
        : Promise.resolve(ok());
    const r = await sintetizarFala('Demorou.', { fetch: /** @type {any} */ (lento), prazoGeminiMs: 20 });
    assert.equal(r.voz, VOZ_PADRAO);
  });
});
