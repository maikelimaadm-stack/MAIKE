/** O cadastro criado, editado ou excluído sem internet continua certo na lista aberta quando a fila sobe. */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClientInstance } from '@/lib/query-client';
import { createOfflineEntityAdapter, excluirDaFilaDeEntidades, listarItensDaFilaDeEntidades, resetOfflineEntityRuntime, syncOfflineEntityQueue } from '@/lib/offline/offlineEntityRuntime';
import { setOfflineTenant } from '@/lib/offline/offlineTenant';
import { useCadastroInfiniteList } from '@/hooks/useCadastroInfiniteList';

const memoria = () => {
  const caches = new Map(); const fila = new Map(); let n = 0;
  return {
    lerCache: async (k) => caches.get(k)?.items ?? [], gravarCache: async (k, r) => void caches.set(k, r), removerCache: async (k) => void caches.delete(k),
    listarFila: async () => [...fila.values()], adicionarNaFila: async (i) => { n += 1; fila.set(n, { ...i, id: n }); return n; },
    atualizarNaFila: async (id, c) => void (fila.has(id) && fila.set(id, { ...fila.get(id), ...c })), removerDaFila: async (id) => void fila.delete(id),
  };
};
const rede = (v) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(v);
const wrapper = ({ children }) => <QueryClientProvider client={queryClientInstance}>{children}</QueryClientProvider>;

let servidor; let porta; let fetchPage; let vistos;
const abrir = async () => {
  const h = renderHook(() => {
    const l = useCadastroInfiniteList({ queryKey: ['setores'], offlineEntity: 'Setor', fetchPage });
    vistos.push(l.items.map((i) => i.nome).sort().join());
    return l;
  }, { wrapper });
  await waitFor(() => expect(h.result.current.items).toHaveLength(servidor.length));
  return { h, nomes: () => h.result.current.items.map((i) => i.nome).sort() };
};
const passar = (ms) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(() => {
  resetOfflineEntityRuntime(); setOfflineTenant('cli-1'); queryClientInstance.clear(); rede(true); vistos = [];
  servidor = [{ id: 'a', nome: 'ANTIGO' }, { id: 'b', nome: 'SAI' }];
  fetchPage = vi.fn(async () => ({ items: servidor.map((x) => ({ ...x })), next_cursor: null, has_more: false, total: servidor.length, limit: 100 }));
  porta = createOfflineEntityAdapter({ entityName: 'Setor', tenantScoped: true, idDoAparelho: true, storage: memoria(), operations: {
    list: async () => servidor.map((x) => ({ ...x })),
    create: async (d) => { const r = { ...d }; servidor.push(r); return r; },
    update: async (id, d) => { const r = servidor.find((x) => x.id === id); Object.assign(r, d); return { ...r }; },
    delete: async (id) => { servidor = servidor.filter((x) => x.id !== id); },
  } });
});

describe('lista aberta quando a fila sobe', () => {
  it('novo, editado e excluído seguem certos, sem piscar, com uma releitura só', async () => {
    const { h, nomes } = await abrir();
    rede(false);
    await act(async () => { await porta.create({ nome: 'NOVO' }); await porta.update('a', { nome: 'EDITADO' }); await porta.delete('b'); });
    await waitFor(() => expect(nomes()).toEqual(['EDITADO', 'NOVO']));
    vistos = [];
    rede(true);
    await act(async () => { await syncOfflineEntityQueue(); });
    await passar(700);
    expect(servidor.map((i) => i.nome).sort()).toEqual(['EDITADO', 'NOVO']);
    expect(nomes()).toEqual(['EDITADO', 'NOVO']);
    expect([...new Set(vistos)]).toEqual(['EDITADO,NOVO']); // nunca voltou ao valor velho no meio
    expect(h.result.current.items.some((i) => i._isOffline)).toBe(false);
    expect(h.result.current.total).toBe(2);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    await passar(700);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it('a releitura falhou (sinal fraco): o que subiu continua na tela', async () => {
    const { nomes } = await abrir();
    rede(false);
    await act(async () => { await porta.create({ nome: 'NOVO' }); });
    await waitFor(() => expect(nomes()).toContain('NOVO'));
    rede(true);
    fetchPage.mockRejectedValue(new Error('sem rede'));
    await act(async () => { await syncOfflineEntityQueue(); });
    await passar(2000);
    expect(nomes()).toEqual(['ANTIGO', 'NOVO', 'SAI']);
  });

  it('descartado pela pessoa sem internet some da lista na hora', async () => {
    const { nomes } = await abrir();
    rede(false);
    await act(async () => { await porta.create({ nome: 'NOVO' }); });
    await waitFor(() => expect(nomes()).toContain('NOVO'));
    const [item] = await listarItensDaFilaDeEntidades();
    await act(async () => { await excluirDaFilaDeEntidades(item.id); });
    await waitFor(() => expect(nomes()).toEqual(['ANTIGO', 'SAI']));
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });
});
