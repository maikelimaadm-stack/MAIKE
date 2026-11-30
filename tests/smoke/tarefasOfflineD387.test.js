/**
 * D-PROD-387 — tarefas sem internet: o que a revisão achou e corrigiu.
 *
 * TO-01 cada evento do histórico feito sem internet vai como item próprio na fila (antes, Mudança de Local e
 *       Conclusão viravam uma gravação só e o servidor gravava um evento); a edição sem evento continua somada
 * TO-02 a criação ainda na fila e uma edição com evento: a edição vai depois, como item próprio
 * TO-03 a edição de uma tarefa que não está na cópia do celular não grava ali um registro "em branco"
 * TO-04 os eventos que esperam envio aparecem no histórico (só os da fila desta fazenda, só os que aguardam)
 * TO-05 a foto que não sobe por sessão vencida fica guardada (antes a tarefa inteira dava erro)
 * TO-06 a régua do código: o mapa do Google passa o lugar do toque; o rascunho leva fotos e a tarefa original
 * TO-07 sem internet a gravação roda: o React Query não a pausa mais (a tela ficava "Salvando…" para sempre)
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const anexo = vi.hoisted(() => ({ enviar: vi.fn() }));
vi.mock('@/services/tarefasMapaService', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, enviarAnexo: (...a) => anexo.enviar(...a) };
});

const { createOfflineEntityAdapter, resetOfflineEntityRuntime } = await import('@/lib/offline/offlineEntityRuntime');
const { setOfflineTenant, clearOfflineTenant } = await import('@/lib/offline/offlineTenant');
const { eventosDeTarefaNaFila } = await import('@/services/mapaCacheService');
const { enviarOuSepararFotos } = await import('@/services/fotosDeTarefaAguardandoService');
const { API_ERROR_CODES } = await import('@/apis/_core/ApiError');

/** Porta em memória com o mesmo contrato do IndexedDB. */
const criarArmazenamento = () => {
  const cache = new Map();
  const fila = new Map();
  let proximo = 1;
  return {
    cache,
    fila,
    lerCache: async (chave) => [...(cache.get(chave)?.items || [])],
    gravarCache: async (chave, registro) => { cache.set(chave, { cache_key: chave, ...registro }); },
    removerCache: async (chave) => { cache.delete(chave); },
    listarCaches: async () => [...cache.values()],
    listarFila: async () => [...fila.values()],
    adicionarNaFila: async (item) => { const id = proximo++; fila.set(id, { ...item, id }); return id; },
    atualizarNaFila: async (id, campos) => { const a = fila.get(id); if (a) fila.set(id, { ...a, ...campos, id }); },
    removerDaFila: async (id) => { fila.delete(id); },
  };
};

const online = (v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });
const TAREFA = { id: '11111111-1111-4111-8111-111111111111', empresa_id: 'emp-1', titulo: 'CONSERTAR CERCA', status: 'Pendente', coordenadas: { lat: -15, lng: -47 } };

let armazenamento;
let adapter;
const montar = async ({ comTarefa = true } = {}) => {
  adapter = createOfflineEntityAdapter({
    entityName: 'LancamentoTarefa',
    tenantScoped: true,
    idDoAparelho: true,
    campoDoEvento: 'historico_evento',
    storage: armazenamento,
    operations: {
      list: async () => (comTarefa ? [{ ...TAREFA }] : []),
      create: async (dados) => ({ ...dados }),
      update: async (id, dados) => ({ id, ...dados }),
      delete: async () => undefined,
    },
  });
  setOfflineTenant('cli-a');
  localStorage.setItem('empresa_selecionada_id', 'emp-1');
  await adapter.list();
};
const evento = (nome, extra = {}) => ({ ...extra, historico_evento: nome, historico_descricao: `${nome}.`, historico_data_evento: new Date().toISOString() });

beforeEach(() => {
  resetOfflineEntityRuntime();
  armazenamento = criarArmazenamento();
  anexo.enviar.mockReset();
  online(true);
});
afterEach(() => {
  online(true);
  clearOfflineTenant();
  resetOfflineEntityRuntime();
});

describe('TO-01/02 — cada evento do histórico feito sem internet chega ao servidor', () => {
  it('Mudança de Local e depois Conclusão: dois itens na fila, cada um com o seu evento; a edição sem evento soma', async () => {
    await montar();
    online(false);
    await adapter.update(TAREFA.id, evento('Mudança de Local', { coordenadas: { lat: -15.1, lng: -47.1 } }));
    await adapter.update(TAREFA.id, evento('Conclusão', { status: 'Concluída' }));
    const fila = [...armazenamento.fila.values()];
    expect(fila.map((f) => f.data.historico_evento)).toEqual(['Mudança de Local', 'Conclusão']);
    expect(fila[0].data.coordenadas).toEqual({ lat: -15.1, lng: -47.1 });

    // sem evento (só campos): entra na última edição da fila, como antes
    await adapter.update(TAREFA.id, { observacoes: 'LEVAR ALICATE' });
    expect(armazenamento.fila.size).toBe(2);
  });

  it('criação ainda na fila e um evento depois: o evento vai como item próprio, depois da criação', async () => {
    await montar({ comTarefa: false });
    online(false);
    const novo = await adapter.create({ ...evento('Criação'), titulo: 'NOVA', empresa_id: 'emp-1', status: 'Pendente' });
    await adapter.update(novo.id, evento('Mudança de Status', { status: 'Em Andamento' }));
    const fila = [...armazenamento.fila.values()];
    expect(fila.map((f) => [f.operation, f.data.historico_evento])).toEqual([['create', 'Criação'], ['update', 'Mudança de Status']]);
  });
});

describe('TO-03 — edição de tarefa fora da cópia do celular', () => {
  it('não grava na cópia um registro só com o mudado; a fila leva a edição e a volta traz o mudado', async () => {
    await montar({ comTarefa: false });
    online(false);
    const volta = await adapter.update(TAREFA.id, evento('Registro'));
    expect(volta).toMatchObject({ id: TAREFA.id, historico_evento: 'Registro', _isOffline: true });
    const naCopia = [...armazenamento.cache.values()].flatMap((r) => r.items || []);
    expect(naCopia.find((t) => t.id === TAREFA.id), 'nada de tarefa em branco na cópia').toBeUndefined();
    expect([...armazenamento.fila.values()].map((f) => f.operation)).toEqual(['update']);
  });
});

describe('TO-04 — o histórico mostra o que espera envio', () => {
  it('um evento por gravação da fila com evento, desta fazenda, só os que aguardam', () => {
    const fila = [
      { id: 1, entidade: 'LancamentoTarefa', operacao: 'create', registroId: null, situacao: 'aguardando', empresaId: 'emp-1', criado_em: '2026-11-30T10:00:00Z', dados: { id: 't-1', historico_evento: 'Criação', historico_descricao: 'Tarefa criada.', historico_data_evento: '2026-11-30T10:00:00Z', status: 'Pendente' } },
      { id: 2, entidade: 'LancamentoTarefa', operacao: 'update', registroId: 't-1', situacao: 'aguardando', empresaId: 'emp-1', dados: { historico_evento: 'Conclusão', status: 'Concluída' } },
      { id: 3, entidade: 'LancamentoTarefa', operacao: 'update', registroId: 't-1', situacao: 'aguardando', empresaId: 'emp-1', dados: { observacoes: 'SEM EVENTO' } },
      { id: 4, entidade: 'LancamentoTarefa', operacao: 'update', registroId: 't-2', situacao: 'recusado', empresaId: 'emp-1', dados: { historico_evento: 'Edição' } },
      { id: 5, entidade: 'LancamentoTarefa', operacao: 'update', registroId: 't-3', situacao: 'aguardando', empresaId: 'emp-2', dados: { historico_evento: 'Edição' } },
      { id: 6, entidade: 'AreaPastagem', operacao: 'update', registroId: 'a-1', situacao: 'aguardando', empresaId: 'emp-1', dados: { historico_evento: 'X' } },
    ];
    const eventos = eventosDeTarefaNaFila(fila, 'emp-1');
    expect(eventos.map((e) => [e.id, e.tarefa_id, e.evento, e._isOffline])).toEqual([
      ['aguardando:1', 't-1', 'Criação', true],
      ['aguardando:2', 't-1', 'Conclusão', true],
    ]);
    expect(eventos[0]).toMatchObject({ descricao: 'Tarefa criada.', data_evento: '2026-11-30T10:00:00Z', status: 'Pendente' });
  });
});

describe('TO-05 — foto com a sessão vencida fica guardada', () => {
  it('a primeira sobe; a que falha por sessão e as seguintes ficam para depois (sem erro na tarefa)', async () => {
    const sessao = Object.assign(new Error('sem sessão'), { code: API_ERROR_CODES.TENANT_CONTEXT_REQUIRED });
    anexo.enviar.mockResolvedValueOnce({ file_url: 'https://arquivos.exemplo.invalido/1.jpg' }).mockRejectedValueOnce(sessao);
    const fotos = [new Blob(['a']), new Blob(['b']), new Blob(['c'])];
    const r = await enviarOuSepararFotos(fotos);
    expect(r.urls).toEqual(['https://arquivos.exemplo.invalido/1.jpg']);
    expect(r.paraGuardar).toEqual([fotos[1], fotos[2]]);
  });

  it('recusa do servidor continua sendo erro', async () => {
    anexo.enviar.mockRejectedValueOnce(Object.assign(new Error('tipo não aceito'), { code: 'RECUSADO_PELO_SERVIDOR' }));
    await expect(enviarOuSepararFotos([new Blob(['a'])])).rejects.toThrow('tipo não aceito');
  });
});

describe('TO-06 — o ponto da tarefa e o rascunho (régua do código)', () => {
  it('o mapa do Google passa o lugar do toque para a marcação; o site também (pasto, linha e mapa vazio)', () => {
    const nativo = readFileSync('src/components/mapa/MapaGoogleNativo.jsx', 'utf8');
    expect(nativo).toContain('tocarMapaRef.current({ lat: e.latitude, lng: e.longitude })');
    expect(nativo).toContain('tocarMapaRef.current({ lat: m.lat, lng: m.lng })');
    const web = readFileSync('src/lib/mapaNativo/mapaGoogleWeb.js', 'utf8');
    expect(web).toContain('aoClicarPoligono?.({ polygonId: id, tag, ...lugarDoClique(ev) })');
    expect(web).toContain('async setOnMapClickListener(cb)');
    const geral = readFileSync('src/pages/MapaGeral.jsx', 'utf8');
    expect(geral).toContain('onTocarMapa={selecionandoLocalTarefa ?');
    // no MapLibre, marcando o ponto, o clique do mapa vale também em cima de um ícone
    expect(geral).not.toMatch(/if \(!selecionandoLocalTarefa \|\| !event\?\.lngLat\) return;\s*if \(rendererHitRef/);
  });

  it('o rascunho que vai ao mapa leva as fotos novas e a tarefa original; a volta usa a original como "antes"', () => {
    const form = readFileSync('src/components/mapa/FormularioTarefaMapa.jsx', 'utf8');
    expect(form).toContain('_fotosNovas: pendingImageFiles');
    expect(form).toContain('_original: tarefa?._original || initialDraft?._original || (tarefa?.id ? tarefa : null)');
    expect(form).toContain('tarefa?._fotosNovas || initialDraft?._fotosNovas || []');
    const painel = readFileSync('src/components/mapa/TarefasMapaPanel.jsx', 'utf8');
    expect(painel).toContain('previous: editingTarefa?._original || editingTarefa || data');
  });
});

describe('TO-07 — sem internet a gravação roda (não fica pausada)', () => {
  it('o cliente do app roda leituras e gravações sem internet: a fila do celular é quem guarda', async () => {
    const { queryClientInstance } = await import('@/lib/query-client');
    const padrao = queryClientInstance.getDefaultOptions();
    expect(padrao.queries?.networkMode).toBe('always');
    expect(padrao.mutations?.networkMode, 'no padrão (online) a gravação ficava "Salvando…" para sempre').toBe('always');
  });

  it('com o aparelho avisando que está sem rede, a gravação é chamada na hora', async () => {
    const { QueryClient, MutationObserver, onlineManager } = await import('@tanstack/react-query');
    const { queryClientInstance } = await import('@/lib/query-client');
    const qc = new QueryClient({ defaultOptions: queryClientInstance.getDefaultOptions() });
    const gravar = vi.fn(async () => 'salvo no aparelho');
    onlineManager.setOnline(false);
    try {
      const obs = new MutationObserver(qc, { mutationFn: gravar });
      await expect(obs.mutate()).resolves.toBe('salvo no aparelho');
      expect(gravar).toHaveBeenCalledTimes(1);
    } finally {
      onlineManager.setOnline(true);
    }
  });
});
