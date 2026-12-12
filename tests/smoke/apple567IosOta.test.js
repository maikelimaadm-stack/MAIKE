/**
 * D-PROD-567 (item 1 da auditoria Apple) — no iPhone/iPad a atualização pelo ar fica desligada: o app da loja roda
 * só o pacote do build enviado. Só o `notifyAppReady` continua. No Android tudo segue igual.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const plugin = {
  download: vi.fn(async ({ version }) => ({ id: `id-${version}` })),
  next: vi.fn(async () => ({})),
  notifyAppReady: vi.fn(async () => ({})),
  set: vi.fn(async () => ({})),
};
const app = { getInfo: vi.fn(async () => ({ build: '20' })), addListener: vi.fn(async () => ({})) };
const plataforma = { ios: true };
vi.mock('@capgo/capacitor-updater', () => ({ CapacitorUpdater: plugin }));
vi.mock('@capacitor/app', () => ({ App: app }));
vi.mock('@/lib/nativo/escolhaNativaIos', () => ({ ehIos: () => plataforma.ios }));

const ORIGEM = 'https://servidor.exemplo.invalido';
const ULTIMA = { versao: 'v2', url: '/app-atualizacao/v2.zip', checksum: 'abc', nativoMinimo: 1 };
const respostas = () =>
  vi.fn(async (url) => {
    if (url === '/app-versao.json') return { ok: true, json: async () => ({ versao: 'v1' }) };
    if (url === `${ORIGEM}/app-atualizacao/ultima.json`) return { ok: true, json: async () => ULTIMA };
    return { ok: false };
  });

const carregar = async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', ORIGEM);
  /** @type {any} */ (window).Capacitor = { isNativePlatform: () => true };
  return import('@/lib/app/atualizacaoAutomatica');
};

beforeEach(() => {
  vi.clearAllMocks();
  plataforma.ios = true;
  window.localStorage.clear();
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  vi.stubGlobal('fetch', respostas());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  /** @type {any} */ (window).Capacitor = undefined;
});

describe('D-PROD-567 — iPhone sem atualização pelo ar', () => {
  it('IOS-OTA-01 ao abrir: só avisa que o pacote abriu; não confere, não baixa, não escuta a volta', async () => {
    vi.useFakeTimers();
    const m = await carregar();
    m.iniciarAtualizacaoAutomatica();
    await vi.advanceTimersByTimeAsync(10000);
    expect(plugin.notifyAppReady).toHaveBeenCalledTimes(1);
    expect(plugin.download).not.toHaveBeenCalled();
    expect(plugin.next).not.toHaveBeenCalled();
    expect(app.addListener).not.toHaveBeenCalled();
    expect(globalThis.fetch).not.toHaveBeenCalledWith(`${ORIGEM}/app-atualizacao/ultima.json`, expect.anything());
  });

  it('IOS-OTA-02 nenhuma tela dispara por outro caminho: conferir devolve "atual" e aplicar devolve false', async () => {
    window.localStorage.setItem('maike_app_versao_baixada', JSON.stringify({ versao: 'v2', id: 'id-v2' }));
    const m = await carregar();
    expect(await m.conferirAtualizacao()).toBe('atual');
    expect(m.versaoBaixadaEsperando()).toBeNull();
    expect(await m.aplicarVersaoBaixada()).toBe(false);
    expect(plugin.download).not.toHaveBeenCalled();
    expect(plugin.next).not.toHaveBeenCalled();
    expect(plugin.set).not.toHaveBeenCalled();
  });

  it('IOS-OTA-03 Android segue igual: baixa e deixa para a próxima abertura', async () => {
    plataforma.ios = false;
    const m = await carregar();
    expect(await m.conferirAtualizacao()).toBe('baixada');
    expect(plugin.download).toHaveBeenCalledTimes(1);
    expect(plugin.next).toHaveBeenCalledWith({ id: 'id-v2' });
  });
});
