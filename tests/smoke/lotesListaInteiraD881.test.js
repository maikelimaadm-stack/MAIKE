/** D-PROD-881: publicar um campo ou mudar quem o vê não muda lote nenhum; o aparelho baixa a lista inteira uma vez, e só uma. */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';

/** @type {any} */ let backend;
beforeEach(async () => {
  vi.resetModules();
  for (const { name } of await indexedDB.databases()) await new Promise((ok) => { const p = indexedDB.deleteDatabase(/** @type {string} */ (name)); p.onsuccess = p.onerror = p.onblocked = ok; });
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli-1');
  let versao = 0;
  backend = instalarBackendFake((req) => {
    if (req.path === '/lotes/mudancas/conferir') return { status: 200, body: { ausentes: [] } };
    if (req.path !== '/lotes/mudancas') return undefined;
    versao += 1;
    const itens = req.query.get('desde') ? [] : [{ id: 'l1', created_date: '2026-10-01T00:00:00.000Z', leitura: versao }];
    return { status: 200, body: { agora: '2026-12-25T00:00:00.000Z', itens, excluidos: [], proximo: null } };
  });
});
afterEach(() => { vi.unstubAllEnvs(); Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true }); });
const pedidos = () => backend.chamadas.filter((/** @type {any} */ c) => c.path === '/lotes/mudancas').map((/** @type {any} */ c) => (c.query.desde ? 'mudou' : 'inteira'));

describe('a lista de lotes guardada no aparelho e os campos criados', () => {
  it('campos novos, lista inteira uma vez; depois, só o que mudou', async () => {
    const { listarLotes } = await import('@/services/loteCadastroService');
    await listarLotes();
    await listarLotes();
    expect(pedidos()).toEqual(['inteira', 'mudou']);
    await listarLotes({ campos: '1|null' });
    await listarLotes({ campos: '1|null' });
    expect(pedidos()).toEqual(['inteira', 'mudou', 'inteira', 'mudou']);
    const lidos = await listarLotes({ campos: '1|{"g1":"ver"}' });
    expect(pedidos().at(-1)).toBe('inteira');
    expect(lidos).toHaveLength(1);
  });

  it('sem internet, vale a cópia, e a lista inteira fica para quando o sinal voltar', async () => {
    const { listarLotes } = await import('@/services/loteCadastroService');
    await listarLotes({ campos: '1|null' });
    Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
    expect(await listarLotes({ campos: '2|null' })).toHaveLength(1);
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    await listarLotes({ campos: '2|null' });
    expect(pedidos()).toEqual(['inteira', 'inteira']);
  });
});
