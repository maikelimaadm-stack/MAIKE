/**
 * Lançamento sem duplicar — os cadastros e lançamentos que ainda criavam com id `offline_` passam a nascer com o id
 * definitivo do aparelho (UUID, D-PROD-308), com ou sem internet. Repetir a criação (resposta perdida) não grava em
 * dobro; o que ficou na fila de uma versão anterior, com id `offline_`, sobe como antes (sem id: o servidor dá o dele).
 *
 *  LI-01 as portas pedem o id do aparelho
 *  LI-02 a criação manda o id do aparelho; id que não é do aparelho não vai
 *  LI-03 criado sem internet e com a resposta perdida no envio: a repetição leva o MESMO id e o servidor tem um só
 *  LI-04 com internet, a resposta perdida: vai para a fila com o mesmo id e a repetição não duplica
 *  LI-05 item antigo (`offline_`) na fila depois da atualização do app: sobe sem id, e a edição atrás dele vai ao id
 *        que o servidor deu
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';

/** "Servidor": grava pelo id que chega (repetir devolve o mesmo); `perderRespostas` descarta a volta das próximas. */
const servidor = { gravados: new Map(), perderRespostas: 0, erroDeRede: /** @type {() => Error} */ (() => new Error('rede')) };
const nativeRequest = vi.fn(async (/** @type {string} */ caminho, /** @type {any} */ o) => {
  if (o?.method === 'POST') {
    const id = o.body?.id ?? `srv_${servidor.gravados.size + 1}`;
    if (!servidor.gravados.has(id)) servidor.gravados.set(id, { ...o.body, id });
    const gravado = servidor.gravados.get(id);
    if (servidor.perderRespostas > 0) {
      servidor.perderRespostas -= 1;
      throw servidor.erroDeRede();
    }
    return gravado;
  }
  if (o?.method === 'PATCH') {
    const id = decodeURIComponent(caminho.split('/').pop() ?? '');
    const atual = { ...servidor.gravados.get(id), ...o.body, id };
    servidor.gravados.set(id, atual);
    return atual;
  }
  if (o?.method === 'DELETE') return null;
  return [...servidor.gravados.values()];
});
vi.mock('@/apis/_core/nativeHttpClient.js', async (original) => ({
  .../** @type {any} */ (await original()),
  nativeRequest: (/** @type {any[]} */ ...a) => nativeRequest(...a),
}));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ID_FIXO = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

/** Porta em memória com o mesmo contrato do armazenamento IndexedDB. */
const memoria = () => {
  const cache = new Map();
  const fila = new Map();
  let proximo = 1;
  return {
    cache,
    fila,
    lerCache: async (/** @type {string} */ k) => [...(cache.get(k) || [])],
    gravarCache: async (/** @type {string} */ k, /** @type {any} */ r) => {
      cache.set(k, r.items);
    },
    listarFila: async () => [...fila.values()].map((i) => structuredClone(i)),
    adicionarNaFila: async (/** @type {any} */ i) => {
      const id = proximo++;
      fila.set(id, { ...structuredClone(i), id });
      return id;
    },
    atualizarNaFila: async (/** @type {number} */ id, /** @type {any} */ c) => {
      const a = fila.get(id);
      if (a) fila.set(id, { ...a, ...structuredClone(c), id });
    },
    removerDaFila: async (/** @type {number} */ id) => {
      fila.delete(id);
    },
    removerCache: async (/** @type {string} */ k) => {
      cache.delete(k);
    },
  };
};

const online = (/** @type {boolean} */ v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });

/** @type {any} */ let rt;
/** @type {any} */ let marca;

beforeEach(async () => {
  vi.resetModules();
  nativeRequest.mockClear();
  servidor.gravados = new Map();
  servidor.perderRespostas = 0;
  const erros = await import('@/apis/_core/ApiError');
  servidor.erroDeRede = () => new erros.ApiError(erros.API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: 'x', resource: 'y' });
  rt = await import('@/lib/offline/offlineEntityRuntime');
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_A');
  rt.resetOfflineEntityRuntime();
  marca = await import('@/apis/marcas/marcaNativePort');
  online(true);
});

afterEach(() => {
  online(true);
});

/** A porta de Marca como no app: as operações reais, com ou sem o id do aparelho (antes/depois da atualização). */
const portaDaMarca = (/** @type {any} */ storage, idDoAparelho = true) =>
  rt.createOfflineEntityAdapter({ entityName: 'Marca', operations: marca.operacoesNativas, storage, tenantScoped: true, idDoAparelho });

const posts = () => nativeRequest.mock.calls.filter((c) => c[1]?.method === 'POST');

describe('Lançamento sem duplicar — id do aparelho nos cadastros e lançamentos', () => {
  it('LI-01 as portas pedem o id do aparelho', () => {
    const contar = (/** @type {string} */ arquivo) => (readFileSync(arquivo, 'utf8').match(/idDoAparelho: true/g) ?? []).length;
    for (const arquivo of [
      'src/apis/manejos-tecnico-rebanho/manejoTecnicoRebanhoNativePort.js',
      'src/apis/eventos-sanitarios/eventoSanitarioNativePort.js',
      'src/apis/aplicacoes-medicamento/aplicacaoMedicamentoNativePort.js',
      'src/apis/bebedouros/bebedouroNativePort.js',
      'src/apis/fornecedores/fornecedorNativePort.js',
      'src/apis/marcas/marcaNativePort.js',
      'src/apis/produtos/produtoNativePort.js',
      'src/apis/unidades-medida/unidadeMedidaNativePort.js',
      'src/apis/categorias/categoriaNativePort.js',
      'src/apis/locais-estoque/localEstoqueNativePort.js',
      'src/apis/suplementacao-lotes/suplementacaoLoteNativePort.js',
      'src/apis/tarefas/historicoLancamentoTarefaNativePort.js',
      'src/apis/tarefas/tipoTarefaNativePort.js',
      'src/apis/tarefas/grupoAtividadeNativePort.js',
    ]) {
      expect(contar(arquivo), arquivo).toBe(1);
    }
  });

  it('LI-02 a criação manda o id do aparelho; id que não é do aparelho não vai', async () => {
    const portas = await Promise.all([
      import('@/apis/marcas/marcaNativePort'),
      import('@/apis/produtos/produtoNativePort'),
      import('@/apis/unidades-medida/unidadeMedidaNativePort'),
      import('@/apis/categorias/categoriaNativePort'),
      import('@/apis/locais-estoque/localEstoqueNativePort'),
      import('@/apis/tarefas/historicoLancamentoTarefaNativePort'),
      import('@/apis/tarefas/tipoTarefaNativePort'),
      import('@/apis/tarefas/grupoAtividadeNativePort'),
    ]);
    for (const p of portas) await p.operacoesNativas.create({ id: ID_FIXO, empresa_id: 'e1', nome: 'X' });
    expect(posts().map((c) => c[1].body.id)).toEqual(portas.map(() => ID_FIXO));
    nativeRequest.mockClear();
    for (const p of portas) await p.operacoesNativas.create({ id: 'offline_Marca_1_abc', empresa_id: 'e1', nome: 'X' });
    expect(posts().map((c) => c[1].body.id)).toEqual(portas.map(() => undefined));
  });

  it('LI-03 sem internet, e a resposta do envio perdida: a repetição leva o MESMO id e o servidor tem um só', async () => {
    const storage = memoria();
    const porta = portaDaMarca(storage);
    online(false);
    const criado = await porta.create({ empresa_id: 'e1', nome: 'MARCA DO CAMPO' });
    expect(criado.id).toMatch(UUID);
    online(true);
    servidor.perderRespostas = 1;
    await rt.syncOfflineEntityQueue();
    expect(storage.fila.size).toBe(1);
    await rt.syncOfflineEntityQueue();
    expect(posts().map((c) => c[1].body.id)).toEqual([criado.id, criado.id]);
    expect([...servidor.gravados.keys()]).toEqual([criado.id]);
    expect(storage.fila.size).toBe(0);
  });

  it('LI-04 com internet, a resposta perdida: fila com o mesmo id; a repetição não duplica', async () => {
    const storage = memoria();
    const porta = portaDaMarca(storage);
    servidor.perderRespostas = 1;
    const r = await porta.create({ empresa_id: 'e1', nome: 'MARCA' });
    expect(r.id).toMatch(UUID);
    expect([...storage.fila.values()][0].record_id).toBe(r.id);
    await rt.syncOfflineEntityQueue();
    expect(posts().map((c) => c[1].body.id)).toEqual([r.id, r.id]);
    expect(servidor.gravados.size).toBe(1);
    expect(storage.fila.size).toBe(0);
  });

  it('LI-05 item antigo (`offline_`) na fila depois da atualização: sobe sem id; a edição atrás dele vai ao id do servidor', async () => {
    const storage = memoria();
    // Versão anterior do app: cria sem internet com id `offline_` e edita.
    const antiga = portaDaMarca(storage, false);
    online(false);
    const velho = await antiga.create({ empresa_id: 'e1', nome: 'MARCA ANTIGA' });
    expect(velho.id).toMatch(/^offline_Marca_/);
    // O app atualiza com a fila ainda no aparelho: a porta passa a pedir o id do aparelho.
    rt.resetOfflineEntityRuntime();
    const nova = portaDaMarca(storage, true);
    await nova.update(velho.id, { descricao: 'EDITADA DEPOIS' });
    // Uma edição que a versão anterior deixou como item próprio (atrás da criação).
    await storage.adicionarNaFila({
      entity_name: 'Marca',
      empresa_id: 'e1',
      cliente_id: 'cli_A',
      operation: 'update',
      record_id: velho.id,
      data: { ativo: false },
      created_at: new Date().toISOString(),
    });
    online(true);
    await rt.syncOfflineEntityQueue();
    const [post] = posts();
    expect(post[1].body.id).toBeUndefined();
    expect(post[1].body).toMatchObject({ nome: 'MARCA ANTIGA', descricao: 'EDITADA DEPOIS' });
    expect([...servidor.gravados.keys()]).toEqual(['srv_1']);
    const patch = nativeRequest.mock.calls.find((c) => c[1]?.method === 'PATCH');
    expect(patch?.[0]).toBe('/marcas/srv_1');
    expect(servidor.gravados.get('srv_1')).toMatchObject({ ativo: false });
    expect(storage.fila.size).toBe(0);
    expect(nativeRequest.mock.calls.some((c) => String(c[0]).includes('offline_'))).toBe(false);
  });
});
