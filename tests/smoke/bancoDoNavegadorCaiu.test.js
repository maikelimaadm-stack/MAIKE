/** O navegador do iPhone derruba a ligação com o banco do aparelho em segundo plano: a operação seguinte reabre e grava, sem precisar recarregar. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
const abertos = [];
beforeEach(async () => {
  vi.restoreAllMocks();
  vi.resetModules();
  for (const { name } of await indexedDB.databases()) await new Promise((ok) => { const p = indexedDB.deleteDatabase(name); p.onsuccess = p.onerror = p.onblocked = ok; });
  abertos.length = 0;
  const abrir = indexedDB.open.bind(indexedDB);
  vi.spyOn(indexedDB, 'open').mockImplementation((...a) => { const p = abrir(...a); p.addEventListener('success', () => abertos.push(p.result)); return p; });
});
const derrubar = () => { for (const db of abertos.splice(0)) { db.close(); /** @type {any} */ (db).onclose?.({ type: 'close', target: db }); } };
const item = (id) => ({ id, formato: 1, tipo: 't', versao: 1, cliente_id: 'c', usuario_id: 'u', empresa_id: 'e', payload: {}, recursos: [], referencias: [], rotulo: 'x', criado_em: '', estado: 'pendente', tentativas: 0, proxima_tentativa_em: 0, ultimo_erro: null });
describe('ligação com o banco do navegador que caiu', () => {
  it('fila de envio: depois da queda ainda guarda o registro', async () => {
    const fila = (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaIndexedDB();
    await fila.gravar(item('a'));
    derrubar();
    const r = await fila.gravar(item('b')).then(() => 'guardou', (e) => `erro: ${e?.name}`);
    expect(r).toBe('guardou');
    expect((await fila.listar()).map((i) => i.id)).toEqual(['a', 'b']);
  });
  it('fila antiga de cadastros: depois da queda ainda guarda', async () => {
    const m = await import('@/components/offline/IndexedDBManager');
    await m.putItem('pending_tarefas', { _offlineId: 1 });
    derrubar();
    const r = await m.putItem('pending_tarefas', { _offlineId: 2 }).then(() => 'guardou', (e) => `erro: ${e?.name}`);
    expect(r).toBe('guardou');
    expect(await m.getAllItems('pending_tarefas')).toHaveLength(2);
  });
  it('cópias das telas: depois da queda ainda abre a cópia guardada', async () => {
    const m = await import('@/lib/offline/respostasOffline');
    await m.guardarResposta('c', '/setores', [{ id: 1 }]);
    expect(await m.lerResposta('c', '/setores')).toBeTruthy();
    derrubar();
    expect(await m.lerResposta('c', '/setores')).toBeTruthy();
  });
  it('sem aviso de queda, só o erro ao usar: também se refaz', async () => {
    const m = await import('@/components/offline/IndexedDBManager');
    await m.addItem('entity_queue', { a: 1 });
    for (const db of abertos.splice(0)) db.close();
    await m.addItem('entity_queue', { a: 2 });
    expect((await m.getAllItems('entity_queue')).map((i) => i.a)).toEqual([1, 2]);
  });
  it('uma falha ao abrir não fica guardada: a próxima gravação funciona', async () => {
    const fila = (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaIndexedDB();
    vi.mocked(indexedDB.open).mockImplementationOnce(() => { throw new Error('agora não'); });
    await expect(fila.gravar(item('c'))).rejects.toThrow();
    await fila.gravar(item('c'));
    expect((await fila.ler('c'))?.id).toBe('c');
  });
});
