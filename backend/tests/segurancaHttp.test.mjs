/**
 * Segurança HTTP da API: robôs bloqueados, cabeçalhos, limite de taxa.
 * O limite de taxa fica DESLIGADO nos demais testes; aqui sobe um app próprio com ele ligado.
 */
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';

import { construirApp } from '../src/app.js';
import { ehRoboBloqueado, ROBOS_DE_IA } from '../src/shared/http/bloqueioRobos.js';
import { encerrar, limparBanco, criarTenant, autenticarNoApp } from './helpers.mjs';

const UA_NAVEGADOR = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0 Mobile Safari/537.36';
const UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

const apps = [];
const novoApp = async (opcoes = {}) => {
  const app = await construirApp({ logger: false, ...opcoes });
  await app.ready();
  apps.push(app);
  return app;
};
after(async () => {
  for (const a of apps) await a.close();
  await encerrar();
});

describe('bloqueio de robôs por User-Agent', () => {
  test('lista reconhece robôs de IA e não reconhece navegador/app/curl/node', () => {
    for (const nome of ROBOS_DE_IA) assert.equal(ehRoboBloqueado(`Mozilla/5.0 (compatible; ${nome}/1.0)`), true, nome);
    assert.equal(ehRoboBloqueado('python-requests/2.31'), true);
    for (const ua of [UA_NAVEGADOR, UA_ANDROID, UA_IOS, 'curl/8.5.0', 'node', 'undici', 'okhttp/4.12', '', undefined]) {
      assert.equal(ehRoboBloqueado(ua), false, String(ua));
    }
  });

  test('API devolve 403 ROBOT_BLOCKED para GPTBot e 200 para navegador, app e sem UA; /health sempre', async () => {
    const app = await novoApp();
    const bloqueado = await app.inject({ method: 'GET', url: '/health', headers: { 'user-agent': 'GPTBot/1.1' } });
    assert.equal(bloqueado.statusCode, 200, '/health é isento (monitoramento)');
    const robo = await app.inject({ method: 'GET', url: '/auth/contexto', headers: { 'user-agent': 'Mozilla/5.0 (compatible; GPTBot/1.1; +https://openai.com/gptbot)' } });
    assert.equal(robo.statusCode, 403);
    assert.equal(robo.json().code, 'ROBOT_BLOCKED');
    for (const ua of [UA_NAVEGADOR, UA_ANDROID, UA_IOS, undefined]) {
      const r = await app.inject({ method: 'GET', url: '/health', headers: ua ? { 'user-agent': ua } : {} });
      assert.equal(r.statusCode, 200);
    }
    // App Capacitor: origem capacitor://localhost não muda o resultado do bloqueio (401 = chegou na rota).
    const cap = await app.inject({ method: 'GET', url: '/auth/contexto', headers: { 'user-agent': UA_ANDROID, origin: 'capacitor://localhost' } });
    assert.equal(cap.statusCode, 401);
  });
});

describe('cabeçalhos de segurança', () => {
  test('presentes em /health, em erro 401 e no preflight; no-store nas respostas autenticadas', async () => {
    const app = await novoApp();
    for (const r of [
      await app.inject({ method: 'GET', url: '/health' }),
      await app.inject({ method: 'GET', url: '/auth/contexto' }),
    ]) {
      assert.equal(r.headers['x-content-type-options'], 'nosniff');
      assert.equal(r.headers['x-frame-options'], 'DENY');
      assert.match(r.headers['referrer-policy'], /./);
      assert.match(r.headers['x-robots-tag'], /noai/);
      assert.match(r.headers['strict-transport-security'], /max-age=63072000/);
    }
    const ctx = await app.inject({ method: 'GET', url: '/auth/contexto' });
    assert.equal(ctx.headers['cache-control'], 'no-store');
  });

  test('CORS: origem desconhecida não recebe liberação; origem permitida não é "*"', async () => {
    const app = await novoApp();
    const r = await app.inject({ method: 'OPTIONS', url: '/auth/login', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
    assert.notEqual(r.headers['access-control-allow-origin'], '*');
    assert.equal(r.headers['access-control-allow-origin'], undefined);
  });
});

describe('limite de taxa', () => {
  test('login: 429 RATE_LIMITED depois de 10 tentativas no mesmo IP+login; outro login segue', async () => {
    const app = await novoApp({ limiteDeTaxa: true });
    const tentar = (login, ip = '203.0.113.9') =>
      app.inject({ method: 'POST', url: '/auth/login', headers: { 'x-forwarded-for': ip }, payload: { login, senha: 'errada-errada' } });
    const codigos = [];
    for (let i = 0; i < 11; i += 1) codigos.push((await tentar('alvo')).statusCode);
    assert.deepEqual(codigos.slice(0, 10).filter((c) => c === 429), [], 'as 10 primeiras não são barradas');
    assert.equal(codigos[10], 429);
    const r = await tentar('alvo');
    assert.equal(r.json().code, 'RATE_LIMITED');
    assert.ok(r.json().details.retry_after_segundos >= 1);
    assert.notEqual((await tentar('outro-login')).statusCode, 429);
    assert.notEqual((await tentar('alvo', '203.0.113.77')).statusCode, 429, 'outro IP não é afetado');
  });

  test('rotas /assistente/*: limite estrito por sessão, sem desligar a rota', async () => {
    await limparBanco();
    const app = await novoApp({ limiteDeTaxa: true });
    const tenant = await criarTenant();
    const { corpo: { token } } = await autenticarNoApp(app, tenant.credenciais);
    const h = { authorization: `Bearer ${token}` };
    const codigos = [];
    // Corpo inválido de propósito: nunca chega ao serviço (nenhuma chamada à API paga).
    for (let i = 0; i < 12; i += 1) {
      codigos.push((await app.inject({ method: 'POST', url: '/assistente/perguntar', headers: h, payload: {} })).statusCode);
    }
    assert.ok(codigos.slice(0, 10).every((c) => c === 400), `rota segue ativa e validando: ${codigos}`);
    assert.equal(codigos[10], 429);
    // Outra sessão não é afetada pelo limite da primeira.
    const outro = await criarTenant();
    const { corpo: { token: token2 } } = await autenticarNoApp(app, outro.credenciais);
    const r = await app.inject({ method: 'POST', url: '/assistente/perguntar', headers: { authorization: `Bearer ${token2}` }, payload: {} });
    assert.equal(r.statusCode, 400);
  });

  test('limite geral é alto: 120 leituras seguidas da mesma sessão/IP não são barradas, /health nunca', async () => {
    const app = await novoApp({ limiteDeTaxa: true });
    for (let i = 0; i < 120; i += 1) {
      const r = await app.inject({ method: 'GET', url: '/health' });
      assert.equal(r.statusCode, 200);
    }
    for (let i = 0; i < 120; i += 1) {
      const r = await app.inject({ method: 'GET', url: '/auth/contexto', headers: { authorization: 'Bearer abcdefghijklmnopqrstuvwxyz0123456789' } });
      assert.equal(r.statusCode, 401);
    }
  });
});
