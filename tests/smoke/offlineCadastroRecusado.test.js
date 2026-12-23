/** Cadastro feito sem internet e recusado pelo servidor (ex.: nome repetido): continua na lista para ser corrigido, a edição o corrige e a exclusão o tira da fila. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('@/apis/_core/nativeHttpClient.js', () => ({ nativeRequest: vi.fn(async () => []) }));

const memoria = () => {
  const cache = new Map();
  const fila = new Map();
  let proximo = 1;
  return {
    cache,
    fila,
    lerCache: async (k) => [...(cache.get(k) || [])],
    gravarCache: async (k, r) => void cache.set(k, r.items),
    listarFila: async () => [...fila.values()].map((i) => structuredClone(i)),
    adicionarNaFila: async (i) => { const id = proximo++; fila.set(id, { ...structuredClone(i), id }); return id; },
    atualizarNaFila: async (id, c) => { const a = fila.get(id); if (a) fila.set(id, { ...a, ...structuredClone(c), id }); },
    removerDaFila: async (id) => void fila.delete(id),
    removerCache: async (k) => void cache.delete(k),
  };
};
let storage;
let rt;
let ApiError;
let CODES;
const online = (v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });
const erro = (code, status) => new ApiError(CODES.OPERATION_FAILED, { operation: 'x', resource: 'X', cause: { code, status } });

beforeEach(async () => {
  vi.resetModules();
  localStorage.setItem('empresa_selecionada_id', 'emp-1');
  storage = memoria();
  rt = await import('@/lib/offline/offlineEntityRuntime');
  ({ ApiError, API_ERROR_CODES: CODES } = await import('@/apis/_core/ApiError'));
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_A');
  rt.resetOfflineEntityRuntime();
  online(true);
});

/** Cria sem internet um setor de nome repetido e sincroniza: o servidor recusa. */
const recusado = async (extra = {}) => {
  const noServidor = [];
  const ops = {
    list: vi.fn(async () => noServidor),
    create: vi.fn(async (d) => {
      if (d.nome === 'REPETIDO') throw erro('SETOR_NOME_DUPLICADO', 409);
      noServidor.push(d);
      return { ...d, updated_date: '2026-12-02T00:00:00.000Z' };
    }),
    update: vi.fn(async () => { throw erro('SETOR_NAO_ENCONTRADO', 404); }),
    delete: vi.fn(async () => { throw erro('SETOR_NAO_ENCONTRADO', 404); }),
  };
  const porta = rt.createOfflineEntityAdapter({ entityName: 'SetorTeste', operations: ops, storage, tenantScoped: true, idDoAparelho: true, ...extra });
  online(false);
  const novo = await porta.create({ nome: 'REPETIDO', cor: 'azul' });
  online(true);
  await rt.syncOfflineEntityQueue();
  expect([...storage.fila.values()][0].quarentena?.codigo).toBe('RECUSADO_PELO_SERVIDOR');
  return { ops, porta, novo };
};

describe('cadastro recusado pelo servidor', () => {
  it('continua na lista, com ou sem internet, para a pessoa abrir e corrigir', async () => {
    const { porta } = await recusado();
    online(false);
    expect((await porta.list()).map((x) => x.nome)).toEqual(['REPETIDO']);
    online(true);
    expect((await porta.list()).map((x) => x.nome)).toEqual(['REPETIDO']);
  });

  it('editar corrige o cadastro e ele sobe de novo, sem pedir edição ao servidor', async () => {
    const { ops, porta, novo } = await recusado();
    const r = await porta.update(novo.id, { nome: 'OUTRO NOME' });
    expect(r).toMatchObject({ id: novo.id, nome: 'OUTRO NOME', cor: 'azul' });
    await rt.syncOfflineEntityQueue();
    await vi.waitFor(() => expect(storage.fila.size).toBe(0));
    expect(ops.update).not.toHaveBeenCalled();
    expect(ops.create.mock.lastCall[0]).toMatchObject({ id: novo.id, nome: 'OUTRO NOME', cor: 'azul' });
    expect((await porta.list()).map((x) => x.nome)).toEqual(['OUTRO NOME']);
  });

  it.each([{}, { exclusao: 'somente_online' }])('excluir tira da fila, sem pedir exclusão ao servidor (%o)', async (extra) => {
    const { ops, porta, novo } = await recusado(extra);
    await porta.delete(novo.id);
    expect(storage.fila.size).toBe(0);
    expect(ops.delete).not.toHaveBeenCalled();
    online(false);
    expect(await porta.list()).toEqual([]);
  });
});
