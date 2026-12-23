/** A edição que já subiu deixa de estar "aguardando" na cópia do aparelho, e a próxima leva a versão do servidor. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createOfflineEntityAdapter, resetOfflineEntityRuntime, syncOfflineEntityQueue } from '@/lib/offline/offlineEntityRuntime';
import { setOfflineTenant } from '@/lib/offline/offlineTenant';
import { versaoVista } from '@/lib/offline/versaoVista';

const V1 = '2026-12-01T00:00:00.000Z';
const V2 = '2026-12-02T00:00:00.000Z';
const memoria = () => {
  const cache = new Map(); const fila = new Map(); let n = 0;
  return { fila,
    lerCache: async (k) => [...(cache.get(k) ?? [])], gravarCache: async (k, r) => void cache.set(k, r.items), removerCache: async (k) => void cache.delete(k),
    listarFila: async () => [...fila.values()].map((i) => structuredClone(i)),
    adicionarNaFila: async (i) => { n += 1; fila.set(n, { ...structuredClone(i), id: n }); return n; },
    atualizarNaFila: async (id, c) => void (fila.has(id) && fila.set(id, { ...fila.get(id), ...structuredClone(c), id })), removerDaFila: async (id) => void fila.delete(id) };
};
const rede = (v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });
let storage;
const montar = (update) => createOfflineEntityAdapter({
  entityName: 'LoteTeste', storage, tenantScoped: true, idDoAparelho: true,
  operations: { list: vi.fn(async () => [{ id: 'l1', nome: 'A', updated_date: V1 }]), update },
});
const naCopia = async (porta) => { rede(false); return (await porta.list())[0]; };
beforeEach(() => { resetOfflineEntityRuntime(); storage = memoria(); setOfflineTenant('cli_A'); rede(true); });

describe('edição confirmada pelo servidor', () => {
  it('enviada pela fila: sai a marca e a próxima edição leva a versão nova', async () => {
    const porta = montar(vi.fn(async (id, d) => ({ id, ...d, updated_date: V2 })));
    await porta.list();
    rede(false);
    await porta.update('l1', { nome: 'B' });
    expect((await porta.list())[0]._isOffline).toBe(true); // enquanto espera, a marca fica
    rede(true);
    await syncOfflineEntityQueue();
    const l = await naCopia(porta);
    expect([l.nome, l._isOffline, versaoVista(l)]).toEqual(['B', undefined, { versao_esperada: V2 }]);
  });

  it('com outra edição do registro ainda na fila, a marca e o valor dela continuam', async () => {
    const porta = montar(vi.fn(async (id, d) => {
      if (d.nome === 'B') { rede(true); await porta.update('l1', { nome: 'C' }); rede(false); } // edita durante o envio; a rede cai em seguida
      return { id, ...d, updated_date: V2 };
    }));
    await porta.list();
    rede(false);
    await porta.update('l1', { nome: 'B' });
    rede(true);
    await syncOfflineEntityQueue();
    const l = await naCopia(porta);
    expect([l.nome, l._isOffline, versaoVista(l)]).toEqual(['C', true, {}]);
  });

  it('feita com internet sobre uma cópia que ainda tinha a marca: a marca sai', async () => {
    const porta = montar(vi.fn(async (id, d) => ({ id, ...d, updated_date: V2 })));
    await porta.list();
    rede(false);
    await porta.update('l1', { nome: 'B' });
    storage.fila.clear(); // cópia de versão anterior: já enviada, com a marca sobrando
    rede(true);
    await porta.update('l1', { nome: 'D' });
    const l = await naCopia(porta);
    expect([l.nome, l._isOffline, versaoVista(l)]).toEqual(['D', undefined, { versao_esperada: V2 }]);
  });

  it('resposta sem a versão: a hora do celular não vira versão do servidor', async () => {
    const porta = montar(vi.fn(async (id, d) => ({ id, ...d })));
    await porta.list();
    rede(false);
    await porta.update('l1', { nome: 'B' });
    rede(true);
    await syncOfflineEntityQueue();
    expect(versaoVista(await naCopia(porta))).toEqual({});
  });
});
