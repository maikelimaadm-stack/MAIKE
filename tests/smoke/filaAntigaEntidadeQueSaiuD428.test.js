/**
 * D-PROD-428 — um item da fila antiga de uma parte que saiu do sistema (ex.: "TipoAtividade", D-PROD-383) não trava
 * mais a fila inteira: com todas as portas carregadas, ele fica de lado com o motivo e o resto segue.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const {
  createOfflineEntityAdapter,
  syncOfflineEntityQueue,
  resetOfflineEntityRuntime,
  marcarTodasAsPortasCarregadas,
  listarItensDaFilaDeEntidades,
} = await import('@/lib/offline/offlineEntityRuntime');
const { API_ERROR_CODES } = await import('@/apis/_core/ApiError');

const criarArmazenamentoEmMemoria = () => {
  const cache = new Map();
  const fila = new Map();
  let proximoId = 1;
  return {
    fila,
    lerCache: async (chave) => [...(cache.get(chave) || [])],
    gravarCache: async (chave, registro) => { cache.set(chave, registro.items); },
    listarFila: async () => [...fila.values()],
    adicionarNaFila: async (item) => { const id = proximoId++; fila.set(id, { ...item, id }); return id; },
    atualizarNaFila: async (id, campos) => { const atual = fila.get(id); if (atual) fila.set(id, { ...atual, ...campos, id }); },
    removerDaFila: async (id) => { fila.delete(id); },
    removerCache: async (chave) => { cache.delete(chave); },
  };
};

const criarOperacoes = () => ({
  list: vi.fn(async () => []),
  filter: vi.fn(async () => []),
  create: vi.fn(async (dados) => ({ ...dados })),
  update: vi.fn(async (id, dados) => ({ id, ...dados })),
  delete: vi.fn(async () => undefined),
});

const ficarOffline = () => Object.defineProperty(window.navigator, 'onLine', { value: false, configurable: true });
const ficarOnline = () => Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });

let storage;
let operacoes;
let adapter;

beforeEach(async () => {
  resetOfflineEntityRuntime();
  localStorage.setItem('empresa_selecionada_id', 'emp-1');
  storage = criarArmazenamentoEmMemoria();
  operacoes = criarOperacoes();
  adapter = createOfflineEntityAdapter({ entityName: 'Marca', operations: operacoes, storage });
  // O item antigo, de uma parte que saiu do sistema, entrou ANTES na fila.
  await storage.adicionarNaFila({
    entity_name: 'TipoAtividade', empresa_id: 'emp-1', operation: 'create',
    record_id: 'ta1', data: { id: 'ta1', nome: 'Roçada' }, created_at: new Date(Date.now() - 60_000).toISOString(),
  });
  ficarOffline();
  await adapter.create({ nome: 'Nova marca' });
  ficarOnline();
});

afterEach(() => {
  resetOfflineEntityRuntime();
  ficarOnline();
});

describe('D-PROD-428 — fila antiga com item de uma parte que saiu', () => {
  it('FE1 portas ainda não carregadas: a passada para no item (pode ser só a porta que falta) e nada se perde', async () => {
    const r = await syncOfflineEntityQueue();
    expect(r.success).toBe(false);
    expect(r.code).toBe(API_ERROR_CODES.OFFLINE_ENTITY_UNSUPPORTED);
    expect(operacoes.create).not.toHaveBeenCalled();
    expect(await storage.listarFila()).toHaveLength(2);
  });

  it('FE2 com todas as portas carregadas: o item fica de lado com o motivo e o resto da fila sobe', async () => {
    marcarTodasAsPortasCarregadas();
    const r = await syncOfflineEntityQueue();
    expect(operacoes.create).toHaveBeenCalledTimes(1);
    expect(operacoes.create.mock.calls[0][0]).toMatchObject({ nome: 'Nova marca' });
    expect(r.retidos).toBe(1);
    const restante = await storage.listarFila();
    expect(restante).toHaveLength(1);
    expect(restante[0]).toMatchObject({ entity_name: 'TipoAtividade', quarentena: { saiu_do_sistema: true } });

    const itens = await listarItensDaFilaDeEntidades();
    expect(itens).toHaveLength(1);
    expect(itens[0]).toMatchObject({ situacao: 'retido', entidade: 'TipoAtividade' });
    expect(itens[0].motivo).toMatch(/foi retirada/);
  });

  it('FE3 uma segunda passada não envia o item de lado de novo', async () => {
    marcarTodasAsPortasCarregadas();
    await syncOfflineEntityQueue();
    await syncOfflineEntityQueue();
    expect(operacoes.create).toHaveBeenCalledTimes(1);
    expect(await storage.listarFila()).toHaveLength(1);
  });
});
