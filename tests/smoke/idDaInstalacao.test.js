/**
 * Id da instalação — gerado uma vez por instalação (UUID), guardado no aparelho e enviado em todo pedido ao servidor
 * do MAIKE no cabeçalho `X-Maike-Aparelho`.
 *
 *  AP-01 todo pedido leva o cabeçalho, com o mesmo valor (com e sem login)
 *  AP-02 o valor sobrevive a recarregar o app (o módulo lê o que ficou guardado)
 *  AP-03 sem nada guardado (instalação nova), nasce outro id e fica guardado
 *  AP-04 sem armazenamento, o id vale enquanto o app está aberto (não lança)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const API = 'https://backend.exemplo.invalido';
const CTX = { operation: 'teste', resource: 'Teste' };
const CHAVE = 'maike_id_da_instalacao';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** fetch falso que responde `[]` e guarda os cabeçalhos de cada pedido. */
const fetchQueGuarda = () => {
  /** @type {Array<{ url: string, headers: Record<string, string> }>} */
  const pedidos = [];
  const fetch = vi.fn(async (/** @type {string} */ url, /** @type {any} */ init) => {
    pedidos.push({ url, headers: init.headers });
    return { ok: true, status: 200, text: async () => '[]', headers: { get: () => 'application/json' } };
  });
  return { fetch, pedidos };
};

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.sessionStorage.clear();
  window.localStorage.removeItem(CHAVE);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Id da instalação no cabeçalho X-Maike-Aparelho', () => {
  it('AP-01 todo pedido leva o cabeçalho, com o mesmo valor', async () => {
    const t = fetchQueGuarda();
    vi.stubGlobal('fetch', t.fetch);
    const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
    const { nativeRequest } = await import('@/apis/_core/nativeHttpClient.js');
    await nativeRequest('/sem-login', {}, CTX);
    setNativeToken('token-de-teste');
    await nativeRequest('/com-login', { autenticado: true }, CTX);
    await nativeRequest('/gravar', { method: 'POST', body: { a: 1 }, autenticado: true }, CTX);
    const valores = t.pedidos.map((p) => p.headers['X-Maike-Aparelho']);
    expect(valores).toHaveLength(3);
    expect(valores[0]).toMatch(UUID);
    expect(new Set(valores).size).toBe(1);
    expect(t.pedidos.every((p) => p.url.startsWith(API))).toBe(true);
    expect(window.localStorage.getItem(CHAVE)).toBe(valores[0]);
  });

  it('AP-02 o valor sobrevive a recarregar o app', async () => {
    const t = fetchQueGuarda();
    vi.stubGlobal('fetch', t.fetch);
    const primeiro = (await import('@/lib/app/idDaInstalacao')).idDaInstalacao();
    vi.resetModules();
    const { nativeRequest } = await import('@/apis/_core/nativeHttpClient.js');
    await nativeRequest('/depois-de-recarregar', {}, CTX);
    expect(t.pedidos[0].headers['X-Maike-Aparelho']).toBe(primeiro);
    vi.resetModules();
    expect((await import('@/lib/app/idDaInstalacao')).idDaInstalacao()).toBe(primeiro);
  });

  it('AP-03 instalação nova: outro id, guardado', async () => {
    const antes = (await import('@/lib/app/idDaInstalacao')).idDaInstalacao();
    window.localStorage.removeItem(CHAVE);
    vi.resetModules();
    const depois = (await import('@/lib/app/idDaInstalacao')).idDaInstalacao();
    expect(depois).toMatch(UUID);
    expect(depois).not.toBe(antes);
    expect(window.localStorage.getItem(CHAVE)).toBe(depois);
  });

  it('AP-04 sem armazenamento: não lança e o id fica o mesmo enquanto o app está aberto', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const { idDaInstalacao } = await import('@/lib/app/idDaInstalacao');
    const id = idDaInstalacao();
    expect(id).toMatch(UUID);
    expect(idDaInstalacao()).toBe(id);
  });
});
