/**
 * Correções pequenas da sincronização e do dia civil.
 *
 *  (a) item RETIDO numa passada anterior nunca é enviado, mesmo que o motivo
 *      original suma (ex.: a criação retida de que ele dependia foi excluída);
 *      e a criação já retida continua segurando quem a cita;
 *  (b) a passada da fila antiga pedida pela volta da internet entra na vez da
 *      sincronização (não roda no meio de uma baixa de dados); e um
 *      `navigator.locks.request` que lança na hora não derruba a sincronização;
 *  (d) dias do alerta de lote e o filtro de meses do histórico contam DIA CIVIL
 *      (o `hoje` da fazenda), e o lote "aguardando envio" sem data leva o dia
 *      local — às 22h30 no Brasil o dia em UTC já é amanhã.
 */
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';

/** Porta em memória com o mesmo contrato do armazenamento IndexedDB. */
const memoria = () => {
  const cache = new Map();
  const fila = new Map();
  let proximo = 1;
  return {
    cache,
    fila,
    lerCache: async (k) => [...(cache.get(k) || [])],
    gravarCache: async (k, r) => { cache.set(k, r.items); },
    listarFila: async () => [...fila.values()],
    adicionarNaFila: async (i) => { const id = proximo++; fila.set(id, { ...i, id }); return id; },
    atualizarNaFila: async (id, c) => { const a = fila.get(id); if (a) fila.set(id, { ...a, ...c, id }); },
    removerDaFila: async (id) => { fila.delete(id); },
    removerCache: async (k) => { cache.delete(k); },
  };
};

const storage = memoria();

const {
  createOfflineEntityAdapter, syncOfflineEntityQueue, instalarSincronizacaoAoVoltarOnline,
} = await import('@/lib/offline/offlineEntityRuntime');
const { naVezDaSincronia } = await import('@/lib/offline/sincronizacao/vezDaSincronia');
const { setOfflineTenant } = await import('@/lib/offline/offlineTenant');
const { API_ERROR_CODES } = await import('@/apis/_core/ApiError');
const { buildMapaAlertasSuplementacao } = await import('@/components/mapa/mapaAlertasSuplementacaoUtils');
const { filtrarHistoricoPorMeses } = await import('@/components/suplementacao/suplementacaoResumoUtils');
const { aplicarMovimentosAosLotes } = await import('@/services/estoqueAguardandoEnvioService');

const opsA = { list: vi.fn(async () => []), create: vi.fn(async (d) => ({ id: 'srv-a', ...d })), update: vi.fn(async (id, d) => ({ id, ...d })) };
const opsB = { list: vi.fn(async () => []), create: vi.fn(async (d) => ({ id: 'srv-b', ...d })), update: vi.fn(async (id, d) => ({ id, ...d })) };
// O primeiro adaptador fixa o armazenamento do catálogo da fila: o deste arquivo, em memória.
createOfflineEntityAdapter({ entityName: 'EntidadeRetidaA', operations: opsA, storage });
createOfflineEntityAdapter({ entityName: 'EntidadeRetidaB', operations: opsB, storage });

const online = (v) => Object.defineProperty(window.navigator, 'onLine', { value: v, configurable: true });
/** Espera tudo o que estiver na vez da sincronização terminar. */
const esperarAVez = () => naVezDaSincronia(async () => undefined);

beforeEach(() => {
  for (const ops of [opsA, opsB]) Object.values(ops).forEach((f) => f.mockClear());
  storage.fila.clear();
  storage.cache.clear();
  setOfflineTenant('cli-1');
  localStorage.setItem('empresa_selecionada_id', 'emp-1');
  online(true);
});

const retido = (extra) => ({
  empresa_id: 'emp-1', created_at: '2026-11-01T00:00:00Z',
  quarentena: { codigo: API_ERROR_CODES.OFFLINE_ENTITY_UNSUPPORTED, mensagem: 'retido', em: '2026-11-01T00:00:00Z' },
  ...extra,
});

describe('(a) item retido numa passada anterior', () => {
  it('não é enviado quando o motivo some (a criação de que dependia foi excluída da fila)', async () => {
    await storage.adicionarNaFila(retido({
      entity_name: 'EntidadeRetidaB', operation: 'create', record_id: 'offline_b_1',
      data: { id: 'offline_b_1', nome: 'B1', a_id: 'offline_a_1' },
      quarentena: { codigo: API_ERROR_CODES.OFFLINE_ENTITY_UNSUPPORTED, depende_de: 'offline_a_1', mensagem: 'retido', em: '2026-11-01T00:00:00Z' },
    }));

    const r = await syncOfflineEntityQueue();

    expect(opsB.create).not.toHaveBeenCalled();
    expect(r.retidos).toBe(1);
    expect([...storage.fila.values()].map((f) => [f.record_id, f.quarentena?.codigo])).toEqual([
      ['offline_b_1', API_ERROR_CODES.OFFLINE_ENTITY_UNSUPPORTED],
    ]);
  });

  it('a criação já retida continua segurando quem a cita; o resto da fila segue', async () => {
    await storage.adicionarNaFila(retido({
      entity_name: 'EntidadeRetidaA', operation: 'create', record_id: 'offline_a_9',
      data: { id: 'offline_a_9', nome: 'A9' },
    }));
    await storage.adicionarNaFila({
      entity_name: 'EntidadeRetidaB', empresa_id: 'emp-1', operation: 'create', record_id: 'offline_b_9',
      data: { id: 'offline_b_9', nome: 'B9', a_id: 'offline_a_9' }, created_at: '2026-11-02T00:00:00Z',
    });
    await storage.adicionarNaFila({
      entity_name: 'EntidadeRetidaB', empresa_id: 'emp-1', operation: 'update', record_id: 'b-real',
      data: { nome: 'OUTRO' }, created_at: '2026-11-03T00:00:00Z',
    });

    const r = await syncOfflineEntityQueue();

    expect(opsA.create).not.toHaveBeenCalled();
    expect(opsB.create).not.toHaveBeenCalled();
    expect(opsB.update).toHaveBeenCalledWith('b-real', { nome: 'OUTRO' });
    expect(r.retidos).toBe(2);
    expect([...storage.fila.values()].map((f) => f.record_id)).toEqual(['offline_a_9', 'offline_b_9']);

    // de novo: nada sobe, nada se perde
    const r2 = await syncOfflineEntityQueue();
    expect(r2.retidos).toBe(2);
    expect(opsA.create).not.toHaveBeenCalled();
    expect(opsB.create).not.toHaveBeenCalled();
    expect(storage.fila.size).toBe(2);
  });
});

describe('(b) vez da sincronização', () => {
  afterEach(() => {
    vi.useRealTimers();
    delete /** @type {any} */ (window.navigator).locks;
  });

  it('a passada pedida pela volta da internet espera o que está na vez (ex.: uma baixa de dados)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    await storage.adicionarNaFila({
      entity_name: 'EntidadeRetidaA', empresa_id: 'emp-1', operation: 'update', record_id: 'a-real',
      data: { nome: 'NOVO' }, created_at: '2026-11-01T00:00:00Z',
    });
    let liberar = () => {};
    const baixa = naVezDaSincronia(() => new Promise((r) => { liberar = r; }));

    instalarSincronizacaoAoVoltarOnline();
    window.dispatchEvent(new Event('online'));
    vi.advanceTimersByTime(1000);
    await Promise.resolve();
    await new Promise((r) => queueMicrotask(r));
    expect(opsA.update).not.toHaveBeenCalled();

    liberar();
    await baixa;
    await esperarAVez();
    expect(opsA.update).toHaveBeenCalledWith('a-real', { nome: 'NOVO' });
    expect(storage.fila.size).toBe(0);
  });

  it('navigator.locks.request que lança na hora: roda sem a trava', async () => {
    Object.defineProperty(window.navigator, 'locks', {
      configurable: true,
      value: { request: () => { throw new Error('trava indisponível'); } },
    });
    await expect(naVezDaSincronia(async () => 42)).resolves.toBe(42);
  });

  it('erro de quem está na vez continua subindo (a trava não engole)', async () => {
    Object.defineProperty(window.navigator, 'locks', {
      configurable: true,
      value: { request: (_n, _o, fn) => Promise.resolve().then(fn) },
    });
    await expect(naVezDaSincronia(async () => { throw new Error('falhou'); })).rejects.toThrow('falhou');
    await expect(naVezDaSincronia(async () => 'segue')).resolves.toBe('segue');
  });
});

describe('(d) dia civil', () => {
  const TZ_ORIGINAL = process.env.TZ;
  beforeAll(() => { process.env.TZ = 'America/Cuiaba'; });
  afterAll(() => {
    if (TZ_ORIGINAL === undefined) delete process.env.TZ;
    else process.env.TZ = TZ_ORIGINAL;
  });
  afterEach(() => vi.useRealTimers());

  const COCHO = { id: 'c1', empresa_id: 'emp-1', nome_ponto: 'COCHO 1', categoria_ponto: 'COCHO', status: 'Ativo', area_vinculada_ids: ['a1'] };
  const LOTE = { id: 'lote-1', status: 'Ativo', area_atual_id: 'a1', quantidade_cabecas: 100, peso_medio_kg: 300 };
  const evento = (data) => ({ id: 'e1', empresa_id: 'emp-1', ponto_suplementacao_id: 'c1', data_lancamento: data, quantidade_total_kg: 50, sobra_kg: 0, consumo_esperado_pv_kg: 50 });
  const alertaDoLote = (data, hoje) =>
    buildMapaAlertasSuplementacao({ lotes: [LOTE], pontosSuplementacao: [COCHO], eventosSupl: [evento(data)], hoje }).alertasLote.get('lote-1');

  it('alerta de lote conta dias civis até o `hoje` dado (não blocos de 24 h desde a meia-noite UTC)', () => {
    // 22h30 em Cuiabá = já é dia 2 em UTC; o lançamento de hoje não conta dia passado.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-02T02:30:00Z'));
    expect(alertaDoLote('2026-11-01', '2026-11-01')).toEqual([]);

    const [alerta] = alertaDoLote('2026-11-01', '2026-11-04');
    expect(alerta).toMatchObject({ tipo: 'suplementacao_pendente', diasSemLancamento: 3, diasCoberturaRestante: 0 });
    expect(alerta.descricao).toBe('A cobertura estimada acabou há 2 dia(s).');

    // data com horário: vale o dia escrito, não o instante convertido para UTC
    expect(alertaDoLote('2026-11-02T22:00:00-04:00', '2026-11-04')[0].diasSemLancamento).toBe(2);
  });

  it('filtro de meses do histórico usa o `hoje` dado e inclui o dia do limite', () => {
    const r = [
      { id: 'antes', data_lancamento: '2026-08-10' },
      { id: 'limite', data_lancamento: '2026-08-11' },
      { id: 'com-hora', data_lancamento: '2026-08-11T23:00:00-04:00' },
      { id: 'hoje', data_lancamento: '2026-11-11' },
      { id: 'sem-data', data_lancamento: null },
    ];
    expect(filtrarHistoricoPorMeses(r, 3, '2026-11-11').map((x) => x.id)).toEqual(['limite', 'com-hora', 'hoje']);
    // fim de mês: 31/05 − 3 meses volta como o setMonth de antes (31/02 → 03/03)
    expect(filtrarHistoricoPorMeses([{ id: 'x', data_lancamento: '2026-03-02' }, { id: 'y', data_lancamento: '2026-03-03' }], 3, '2026-05-31').map((x) => x.id)).toEqual(['y']);
  });

  it('lote "aguardando envio" sem data leva o dia local, não o dia em UTC', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-02T02:30:00Z')); // 01/11 22h30 em Cuiabá
    const [novo] = aplicarMovimentosAosLotes([], [
      { operationId: 'op-1', empresa_id: 'emp-1', produto_id: 'p1', quantidade: 10, local_destino_id: 'loc-1' },
    ]);
    expect(novo.data_documento).toBe('2026-11-01');
  });
});
