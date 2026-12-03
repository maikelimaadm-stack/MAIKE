/**
 * D-PROD-428 — sem internet, a tela acha a mesma lista guardada com outro tamanho de página.
 *
 * A baixa dos dados guarda as listas com `limit=100`; no celular as telas de cadastro e o Estoque pedem `limit=200`.
 * Cadeia real `nativeHttpClient → respostasOffline (IndexedDB em memória)`, com `fetch` substituído.
 */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const API = 'https://backend.exemplo.invalido';
const ctx = { operation: 'teste', resource: 'Teste' };
let online = true;

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.sessionStorage.clear();
  window.localStorage.clear();
  online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  indexedDB.deleteDatabase('maike_respostas_offline');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const carregar = async () => {
  const storage = await import('@/lib/auth/nativeTokenStorage');
  const tenantMod = await import('@/lib/offline/offlineTenant');
  const http = await import('@/apis/_core/nativeHttpClient');
  const respostas = await import('@/lib/offline/respostasOffline');
  storage.setNativeToken('jwt.sintetico', { lembrar: true });
  tenantMod.setOfflineTenant('cli_1');
  return { ...http, ...respostas };
};

const PAGINA_100 = { items: [{ id: 'p1' }], next_cursor: null, has_more: false, limit: 100 };

describe('D-PROD-428 — lista guardada com outro tamanho de página', () => {
  it('LG1 sem internet: a tela pede 200 e recebe a lista guardada com 100 (sem ir à rede)', async () => {
    const { nativeRequest, guardarResposta } = await carregar();
    await guardarResposta('cli_1', '/produtos/page?empresa_id=e1&limit=100', PAGINA_100);
    online = false;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await nativeRequest('/produtos/page?empresa_id=e1&limit=200', { autenticado: true }, ctx)).toEqual(PAGINA_100);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('LG2 a rede falha (sinal fraco) e não há a cópia exata: usa a mesma lista com outro tamanho', async () => {
    const { nativeRequest, guardarResposta } = await carregar();
    await guardarResposta('cli_1', '/estoque/saldo?empresa_id=e1&limit=100', PAGINA_100);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await nativeRequest('/estoque/saldo?limit=200&empresa_id=e1', { autenticado: true }, ctx)).toEqual(PAGINA_100);
  });

  it('LG3 outra empresa, outro filtro ou outra página não servem', async () => {
    const { nativeRequest, guardarResposta } = await carregar();
    await guardarResposta('cli_1', '/produtos/page?empresa_id=e1&limit=100', PAGINA_100);
    online = false;
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    for (const caminho of [
      '/produtos/page?empresa_id=e2&limit=200',
      '/produtos/page?empresa_id=e1&limit=200&q=sal',
      '/produtos/page?empresa_id=e1&limit=200&cursor=abc',
      '/produtos?empresa_id=e1&limit=200',
    ]) {
      await expect(nativeRequest(caminho, { autenticado: true }, ctx)).rejects.toMatchObject({ code: 'API_PROVIDER_UNAVAILABLE' });
    }
  });

  it('LG4 entre várias, a de maior tamanho; com internet, a tela vai ao servidor e guarda a exata', async () => {
    const { nativeRequest, guardarResposta, lerResposta } = await carregar();
    await guardarResposta('cli_1', '/marcas?limit=50&empresa_id=e1', { items: [], limit: 50 });
    await guardarResposta('cli_1', '/marcas?limit=100&empresa_id=e1', PAGINA_100);
    online = false;
    vi.stubGlobal('fetch', vi.fn());
    expect(await nativeRequest('/marcas?limit=200&empresa_id=e1', { autenticado: true }, ctx)).toEqual(PAGINA_100);

    online = true;
    const NOVA = { items: [{ id: 'p1' }, { id: 'p2' }], next_cursor: null, has_more: false, limit: 200 };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify(NOVA) }));
    expect(await nativeRequest('/marcas?limit=200&empresa_id=e1', { autenticado: true }, ctx)).toEqual(NOVA);
    await new Promise((r) => setTimeout(r, 50));
    expect((await lerResposta('cli_1', '/marcas?limit=200&empresa_id=e1'))?.corpo).toEqual(NOVA);
  });

  it('LG5 a regra: só o tamanho muda; a ordem dos parâmetros não importa', async () => {
    const { mesmaListaComOutroTamanho } = await carregar();
    expect(mesmaListaComOutroTamanho('/a?x=1&limit=200', '/a?limit=100&x=1')).toBe(true);
    expect(mesmaListaComOutroTamanho('/a?x=1&limit=100', '/a?limit=100&x=1')).toBe(false); // é a mesma: lê direto
    expect(mesmaListaComOutroTamanho('/a?x=1', '/a?limit=100&x=1')).toBe(false);
    expect(mesmaListaComOutroTamanho('/a?x=1&limit=200&offset=200', '/a?limit=100&x=1')).toBe(false);
    expect(mesmaListaComOutroTamanho('/a/b?limit=200', '/a?limit=100')).toBe(false);
  });
});
