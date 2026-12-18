/**
 * Motor Base1 — lista offline com as pendências da fila por cima (fatia da lista offline).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const fila = vi.hoisted(() => ({ itens: [] }));

vi.mock('@/lib/offline/offlineEntityRuntime', () => ({
  getOfflineSyncEventName: () => 'offline-entity-queue-updated',
  listarItensDaFilaDeEntidades: vi.fn(async () => fila.itens),
}));

import { listarItensDaFilaDeEntidades } from '@/lib/offline/offlineEntityRuntime';
import {
  aplicarPendenciasNaListaBase1,
  carregarPendenciasDaEntidade,
} from '@/lib/offline/pendenciasListaBase1';
import { useCadastroInfiniteList } from '@/hooks/useCadastroInfiniteList';
import { useCadastroBase1Controller } from '@/hooks/useCadastroBase1Controller';

const pend = (over) => ({
  id: over.id ?? 1,
  entidade: 'Marca',
  operacao: 'create',
  registroId: null,
  situacao: 'aguardando',
  motivo: null,
  criado_em: null,
  tentativas: 0,
  ultimaTentativaEm: null,
  dados: null,
  empresaId: null,
  ...over,
});

const servidor = () => [
  { id: '1', nome: 'Alpha' },
  { id: '2', nome: 'Beta' },
];

describe('aplicarPendenciasNaListaBase1 (função pura)', () => {
  const opts = { entidade: 'Marca' };

  it('create offline entra no topo, marcado como offline, e soma no total', () => {
    const base = servidor();
    const r = aplicarPendenciasNaListaBase1(
      base,
      [pend({ registroId: 'off-1', dados: { nome: 'Gama' } })],
      opts,
    );
    expect(r.alterado).toBe(true);
    expect(r.deltaTotal).toBe(1);
    expect(r.items.map((i) => i.id)).toEqual(['off-1', '1', '2']);
    expect(r.items[0]).toMatchObject({ nome: 'Gama', _isOffline: true });
    expect(base).toHaveLength(2);
  });

  it('delete offline tira a linha do servidor e subtrai do total', () => {
    const r = aplicarPendenciasNaListaBase1(
      servidor(),
      [pend({ operacao: 'delete', registroId: '2', dados: null })],
      opts,
    );
    expect(r.deltaTotal).toBe(-1);
    expect(r.items.map((i) => i.id)).toEqual(['1']);
  });

  it('update troca a linha no lugar, sem mexer no total', () => {
    const r = aplicarPendenciasNaListaBase1(
      servidor(),
      [pend({ operacao: 'update', registroId: '1', dados: { nome: 'Alpha 2' } })],
      opts,
    );
    expect(r.deltaTotal).toBe(0);
    expect(r.items.map((i) => i.id)).toEqual(['1', '2']);
    expect(r.items[0]).toMatchObject({ id: '1', nome: 'Alpha 2', _isOffline: true });
  });

  it('update de linha não carregada é ignorado (sem linha parcial inventada)', () => {
    const r = aplicarPendenciasNaListaBase1(
      servidor(),
      [pend({ operacao: 'update', registroId: '99', dados: { nome: 'Fantasma' } })],
      opts,
    );
    expect(r.alterado).toBe(true);
    expect(r.deltaTotal).toBe(0);
    expect(r.items.map((i) => i.id)).toEqual(['1', '2']);
  });

  it('create já presente na resposta do servidor (por id) não duplica nem muda o total', () => {
    const r = aplicarPendenciasNaListaBase1(
      servidor(),
      [pend({ registroId: '1', dados: { nome: 'Alpha' } })],
      opts,
    );
    expect(r.deltaTotal).toBe(0);
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ id: '1', _isOffline: true });
  });

  it('create já presente no servidor por tempId não duplica', () => {
    const base = [{ id: '5', tempId: 't-9', nome: 'Delta' }];
    const r = aplicarPendenciasNaListaBase1(
      base,
      [pend({ registroId: 'off-9', dados: { tempId: 't-9', nome: 'Delta' } })],
      opts,
    );
    expect(r.deltaTotal).toBe(0);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].id).toBe('5');
  });

  it('dois creates do mesmo registro na fila viram uma linha só', () => {
    const r = aplicarPendenciasNaListaBase1(
      [],
      [
        pend({ id: 1, registroId: 'off-7', dados: { nome: 'Epsilon' } }),
        pend({ id: 2, registroId: 'off-7', dados: { nome: 'Epsilon 2' } }),
      ],
      opts,
    );
    expect(r.deltaTotal).toBe(1);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ id: 'off-7', nome: 'Epsilon 2' });
  });

  it('create seguido de delete na fila não aparece e não conta', () => {
    const r = aplicarPendenciasNaListaBase1(
      servidor(),
      [
        pend({ id: 1, registroId: 'off-3', dados: { nome: 'Zeta' } }),
        pend({ id: 2, operacao: 'delete', registroId: 'off-3' }),
      ],
      opts,
    );
    expect(r.deltaTotal).toBe(0);
    expect(r.items.map((i) => i.id)).toEqual(['1', '2']);
  });

  it('ignora recusado, retido, outra entidade e outra empresa', () => {
    const r = aplicarPendenciasNaListaBase1(
      servidor(),
      [
        pend({ id: 1, situacao: 'recusado', registroId: 'a', dados: { nome: 'A' } }),
        pend({ id: 2, situacao: 'retido', registroId: 'b', dados: { nome: 'B' } }),
        pend({ id: 3, entidade: 'Produto', registroId: 'c', dados: { nome: 'C' } }),
        pend({ id: 4, empresaId: 'emp-2', registroId: 'd', dados: { nome: 'D' } }),
      ],
      { entidade: 'Marca', empresaId: 'emp-1' },
    );
    expect(r.alterado).toBe(false);
    expect(r.deltaTotal).toBe(0);
    expect(r.items.map((i) => i.id)).toEqual(['1', '2']);
  });

  it('pendência sem empresa ou de __GLOBAL__ vale para qualquer empresa escolhida', () => {
    const r = aplicarPendenciasNaListaBase1(
      [],
      [
        pend({ id: 1, registroId: 'g1', empresaId: null, dados: { nome: 'G1' } }),
        pend({ id: 2, registroId: 'g2', empresaId: '__GLOBAL__', dados: { nome: 'G2' } }),
        pend({ id: 3, registroId: 'e1', empresaId: 'emp-1', dados: { nome: 'E1' } }),
      ],
      { entidade: 'Marca', empresaId: 'emp-1' },
    );
    expect(r.deltaTotal).toBe(3);
    expect(r.items.map((i) => i.id)).toEqual(['g1', 'g2', 'e1']);
  });

  it('filterItem: create que não passa na busca não entra; update que sai da busca some', () => {
    const filterItem = (item) => String(item.nome).toLowerCase().includes('al');
    const r = aplicarPendenciasNaListaBase1(
      servidor(),
      [
        pend({ id: 1, registroId: 'n1', dados: { nome: 'Nope' } }),
        pend({ id: 2, operacao: 'update', registroId: 'n1', dados: { nome: 'Nope' } }),
        pend({ id: 3, registroId: 'ok', dados: { nome: 'Alfa' } }),
      ],
      { entidade: 'Marca', filterItem },
    );
    expect(r.deltaTotal).toBe(1);
    expect(r.items.map((i) => i.id)).toEqual(['ok', '1', '2']);
  });

  it('fila vazia: devolve os mesmos itens, sem alteração', () => {
    const base = servidor();
    const r = aplicarPendenciasNaListaBase1(base, [], opts);
    expect(r).toEqual({ items: base, deltaTotal: 0, alterado: false });
    expect(r.items).toBe(base);
  });

  it('carregarPendenciasDaEntidade devolve [] quando a leitura falha', async () => {
    listarItensDaFilaDeEntidades.mockRejectedValueOnce(new Error('sem IndexedDB'));
    await expect(carregarPendenciasDaEntidade()).resolves.toEqual([]);
  });
});

const wrapperComFila = ({ children }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

const paginaServidor = () => ({
  items: servidor(),
  next_cursor: null,
  has_more: false,
  total: 2,
  limit: 100,
});

describe('useCadastroInfiniteList com fila offline', () => {
  beforeEach(() => {
    fila.itens = [];
    listarItensDaFilaDeEntidades.mockClear();
  });

  it('aplica create, update e delete na lista e no total', async () => {
    fila.itens = [
      pend({ id: 1, registroId: 'off-1', dados: { nome: 'Gama' } }),
      pend({ id: 2, operacao: 'update', registroId: '1', dados: { nome: 'Alpha 2' } }),
      pend({ id: 3, operacao: 'delete', registroId: '2' }),
    ];
    const fetchPage = vi.fn(async () => paginaServidor());
    const { result } = renderHook(
      () =>
        useCadastroInfiniteList({
          queryKey: ['marcas'],
          fetchPage,
          offlineEntity: 'Marca',
        }),
      { wrapper: wrapperComFila },
    );
    await waitFor(() => expect(result.current.items.length).toBeGreaterThan(0));
    await waitFor(() => expect(result.current.items.map((i) => i.id)).toEqual(['off-1', '1']));
    expect(result.current.items[1].nome).toBe('Alpha 2');
    expect(result.current.total).toBe(2);
  });

  it('reage ao evento de fila atualizada sem recarregar o servidor', async () => {
    const fetchPage = vi.fn(async () => paginaServidor());
    const { result } = renderHook(
      () => useCadastroInfiniteList({ queryKey: ['marcas'], fetchPage, offlineEntity: 'Marca' }),
      { wrapper: wrapperComFila },
    );
    await waitFor(() => expect(result.current.items).toHaveLength(2));

    fila.itens = [pend({ id: 9, registroId: 'off-ev', dados: { nome: 'Novo' } })];
    act(() => {
      window.dispatchEvent(new CustomEvent('offline-entity-queue-updated'));
    });
    await waitFor(() => expect(result.current.items[0].id).toBe('off-ev'));
    expect(result.current.total).toBe(3);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it('sem offlineEntity não lê a fila nem muda nada', async () => {
    fila.itens = [pend({ id: 1, registroId: 'off-x', dados: { nome: 'X' } })];
    const fetchPage = vi.fn(async () => paginaServidor());
    const { result } = renderHook(
      () => useCadastroInfiniteList({ queryKey: ['marcas'], fetchPage }),
      { wrapper: wrapperComFila },
    );
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.items.map((i) => i.id)).toEqual(['1', '2']);
    expect(result.current.total).toBe(2);
    expect(listarItensDaFilaDeEntidades).not.toHaveBeenCalled();
  });

  it('com a lista desligada (enabled false) não aplica a fila', async () => {
    fila.itens = [pend({ id: 1, registroId: 'off-d', dados: { nome: 'D' } })];
    const { result } = renderHook(
      () =>
        useCadastroInfiniteList({
          queryKey: ['marcas'],
          enabled: false,
          fetchPage: vi.fn(async () => paginaServidor()),
          offlineEntity: 'Marca',
        }),
      { wrapper: wrapperComFila },
    );
    await act(async () => {});
    expect(result.current.items).toEqual([]);
    expect(listarItensDaFilaDeEntidades).not.toHaveBeenCalled();
  });

  it('fila vazia com offlineEntity: lista e total iguais aos do servidor', async () => {
    const { result } = renderHook(
      () =>
        useCadastroInfiniteList({
          queryKey: ['marcas'],
          fetchPage: vi.fn(async () => paginaServidor()),
          offlineEntity: 'Marca',
        }),
      { wrapper: wrapperComFila },
    );
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.items.map((i) => i.id)).toEqual(['1', '2']);
    expect(result.current.total).toBe(2);
  });
});

describe('useCadastroBase1Controller com fila offline', () => {
  const configBase = () => ({
    storageKey: 'test_cols_offline',
    columnIds: ['a'],
    queryKey: ['marcas', 'page'],
    offlineEntity: 'Marca',
    offlineEmpresaId: 'emp-1',
    fetchPage: vi.fn(async () => paginaServidor()),
    duplicateLabelField: 'nome',
    searchPlaceholder: 'Buscar…',
    exportFileName: 't.csv',
    exportColumns: [],
    getExportFieldValue: () => '',
    getRecordTitle: (item) => item?.nome || 'Novo',
    getRecordCode: () => undefined,
    getSearchHaystack: (r) => r.nome || '',
    mapSearchSuggestion: (r) => ({ id: r.id, label: r.nome }),
    matchRowId: (r, id) => r.id === id,
    getRowId: (r) => r.id,
    findRowById: (rows, id) => rows.find((r) => r.id === id),
    onSubmitRecord: vi.fn(),
    onRequestDeleteMutation: vi.fn(),
  });

  beforeEach(() => {
    fila.itens = [];
    listarItensDaFilaDeEntidades.mockClear();
  });

  it('mostra a pendência na lista e no rodapé (listados e totais)', async () => {
    fila.itens = [pend({ id: 1, registroId: 'off-c', dados: { nome: 'Offline Co' } })];
    const { result } = renderHook(() => useCadastroBase1Controller(configBase()), {
      wrapper: wrapperComFila,
    });
    await waitFor(() => expect(result.current.lista.items[0]?.id).toBe('off-c'));
    expect(result.current.chromeFooter.totais).toBe(3);
    expect(result.current.chromeFooter.listados).toBe(3);
  });

  it('a busca local filtra também as linhas criadas offline', async () => {
    fila.itens = [
      pend({ id: 1, registroId: 'off-a', dados: { nome: 'Acme offline' } }),
      pend({ id: 2, registroId: 'off-b', dados: { nome: 'Outra' } }),
    ];
    const { result } = renderHook(() => useCadastroBase1Controller(configBase()), {
      wrapper: wrapperComFila,
    });
    await waitFor(() => expect(result.current.lista.items).toHaveLength(4));

    act(() => {
      result.current.handleSearchApply('acme');
    });
    // A busca local só filtra o que ainda não foi enviado; as linhas do servidor seguem a resposta dele.
    await waitFor(() =>
      expect(result.current.lista.items.map((i) => i.id)).toEqual(['off-a', '1', '2']),
    );
  });
});
