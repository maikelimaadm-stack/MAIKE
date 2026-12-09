/**
 * Política do cache offline do mapa (P1.2).
 *
 * A P1.2 separou armazenamento, política e busca. Estes testes fixam a
 * **semântica preservada** — se algum item mudar, é regressão, não detalhe.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const armazenamento = new Map();
const chave = (k, e) => `${k}::${e}`;

vi.mock('@/components/offline/IndexedDBManager', () => ({
  getEntityCacheItems: vi.fn(async (k, e) => armazenamento.get(chave(k, e))),
  setEntityCacheItems: vi.fn(async (k, e, items) => { armazenamento.set(chave(k, e), items); }),
}));

const listAreas = vi.fn();
const listIcones = vi.fn();
const listProdutos = vi.fn();

vi.mock('@/apis/mapa', () => ({
  listAreas: (...a) => listAreas(...a),
  listPontos: async () => [],
  listPontosSuplementacao: async () => [],
  listLinhas: async () => [],
  listIcones: (...a) => listIcones(...a),
}));
const listMovimentacoesLote = vi.fn(async () => []);
vi.mock('@/apis/lotes', () => ({
  listLotes: async () => [],
  // R2E-P1: empresa sem ledger → o loader do mapa cai nos lotes legados.
  listarPosicoesRebanhoServidor: async () => ({ ativo: false, data_corte: null, itens: [] }),
  listMovimentacoes: (...a) => listMovimentacoesLote(...a),
  listSuplementacaoEventos: async () => [],
  listSuplementacaoLotes: async () => [],
  listCategoriasManejo: async () => [],
}));
vi.mock('@/apis/estoque', () => ({
  listLotesNota: async () => [],
  listMovimentacoes: async () => [],
  listProdutos: (...a) => listProdutos(...a),
}));
const listLancamentosDoServidor = vi.fn(async () => []);
const comAcoesDoAparelho = vi.fn(async (lista) => lista);
vi.mock('@/apis/tarefas', () => ({
  listLancamentos: async () => [],
  listLancamentosDoServidor: (...a) => listLancamentosDoServidor(...a),
  comAcoesDoAparelho: (...a) => comAcoesDoAparelho(...a),
  listHistorico: async () => [],
}));
vi.mock('@/apis/session', () => ({ listPermissoes: async () => [] }));
// D-PROD-205: leituras de cocho (o farol do mapa).
vi.mock('@/apis/leituras-cocho', () => ({ listLeiturasCocho: async () => [] }));
vi.mock('@/apis/medicoes-forragem', () => ({ listMedicoesForragem: async () => [], listDescansoPastos: async () => [], listOcupacaoPastos: async () => [] }));
vi.mock('@/apis/estacoes', () => ({ listEstacoes: async () => [] }));
vi.mock('@/apis/rebanho', () => ({
  listAplicacoesMedicamento: async () => [],
  listEventosSanitarios: async () => [],
  listManejosTecnicos: async () => [],
}));

const {
  getMapaCachedData,
  refreshMapaCacheEntry,
  refreshMapaCacheEntryDetalhado,
  updateMapaCachedData,
  warmMapaCache,
  temCapacidade,
  CACHE_KEYS,
  MIN_REFRESH_INTERVAL_MS,
  GLOBAL_EMPRESA_KEY,
  __resetMapaCachePolicy,
} = await import('@/services/mapaCacheService');
const { ApiError, API_ERROR_CODES } = await import('@/apis/_core/ApiError');
const { setOfflineTenant, clearOfflineTenant } = await import('@/lib/offline/offlineTenant');

const EMPRESA = 'empresa-1';
const areaDa = (id) => ({ id, empresa_id: EMPRESA, ativo: true });

beforeEach(() => {
  armazenamento.clear();
  __resetMapaCachePolicy();
  vi.clearAllMocks();
  vi.useFakeTimers();
  listAreas.mockResolvedValue([areaDa('a1')]);
  listIcones.mockResolvedValue([{ id: 'i1', ativo: true }]);
  listProdutos.mockResolvedValue([{ id: 'p1', empresa_id: EMPRESA, ativo: true }]);
});
afterEach(() => vi.useRealTimers());

describe('cache do mapa — leitura e escrita', () => {
  it('C1 — devolve o que está em cache sem chamar a API', async () => {
    armazenamento.set(chave('mapa_areas', EMPRESA), [areaDa('cacheada')]);
    const itens = await getMapaCachedData('areas', EMPRESA);
    expect(itens).toEqual([areaDa('cacheada')]);
    expect(listAreas).not.toHaveBeenCalled();
  });

  it('C2 — sem cache, busca na API e grava', async () => {
    const itens = await refreshMapaCacheEntry('areas', EMPRESA);
    expect(itens).toEqual([areaDa('a1')]);
    expect(armazenamento.get(chave('mapa_areas', EMPRESA))).toEqual([areaDa('a1')]);
  });

  /**
   * C3 — o padrão que a UI aplica: ler o cache, devolver, e só então revalidar.
   *
   * O que se prova aqui é a ordem. O dado antigo tem de chegar ao chamador
   * **antes** de a rede responder; se o `getMapaCachedData` esperasse o
   * refresh, o mapa ficaria em branco a cada abertura com rede lenta.
   */
  it('C3 — stale-while-revalidate entrega o cache antes do refresh terminar', async () => {
    armazenamento.set(chave('mapa_areas', EMPRESA), [areaDa('antiga')]);
    let concluirBusca;
    listAreas.mockReturnValue(new Promise((r) => { concluirBusca = r; }));

    const ordem = [];
    const cacheada = await getMapaCachedData('areas', EMPRESA);
    ordem.push('cache');
    expect(cacheada).toEqual([areaDa('antiga')]);

    const revalidacao = refreshMapaCacheEntry('areas', EMPRESA).then((fresca) => {
      ordem.push('rede');
      return fresca;
    });

    concluirBusca([areaDa('nova')]);
    const fresca = await revalidacao;

    expect(ordem).toEqual(['cache', 'rede']);
    expect(fresca).toEqual([areaDa('nova')]);
    expect(armazenamento.get(chave('mapa_areas', EMPRESA))).toEqual([areaDa('nova')]);
  });

  it('C4 — chamadas concorrentes deduplicam numa única busca', async () => {
    let resolver;
    listAreas.mockReturnValue(new Promise((r) => { resolver = r; }));
    const p1 = refreshMapaCacheEntry('areas', EMPRESA);
    const p2 = refreshMapaCacheEntry('areas', EMPRESA);
    resolver([areaDa('a1')]);
    await Promise.all([p1, p2]);
    expect(listAreas).toHaveBeenCalledTimes(1);
  });

  it('C5 — dentro do intervalo mínimo não busca de novo', async () => {
    await refreshMapaCacheEntry('areas', EMPRESA);
    expect(listAreas).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(MIN_REFRESH_INTERVAL_MS - 1);
    await refreshMapaCacheEntry('areas', EMPRESA);
    expect(listAreas).toHaveBeenCalledTimes(1);
  });

  it('C5b — passado o intervalo mínimo, busca de novo', async () => {
    await refreshMapaCacheEntry('areas', EMPRESA);
    vi.advanceTimersByTime(MIN_REFRESH_INTERVAL_MS + 1);
    await refreshMapaCacheEntry('areas', EMPRESA);
    expect(listAreas).toHaveBeenCalledTimes(2);
  });

  it('C6 — force ignora o intervalo mínimo', async () => {
    await refreshMapaCacheEntry('areas', EMPRESA);
    await refreshMapaCacheEntry('areas', EMPRESA, { force: true });
    expect(listAreas).toHaveBeenCalledTimes(2);
  });

  it('C7 — erro retryable ativa cooldown e devolve o cache', async () => {
    armazenamento.set(chave('mapa_areas', EMPRESA), [areaDa('antiga')]);
    listAreas.mockRejectedValue(new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: 'listAreas' }));

    const itens = await refreshMapaCacheEntry('areas', EMPRESA, { force: true });
    expect(itens).toEqual([areaDa('antiga')]);

    listAreas.mockResolvedValue([areaDa('nova')]);
    vi.advanceTimersByTime(1000);
    const durante = await refreshMapaCacheEntry('areas', EMPRESA);
    expect(durante).toEqual([areaDa('antiga')]);
  });

  it('C8 — a decisão de cooldown não olha o texto do erro', async () => {
    // Só o código: o comentário que documenta a abordagem antiga cita o texto
    // de propósito, e não pode reprovar o teste.
    const codigo = (await import('node:fs'))
      .readFileSync('src/services/mapaCacheService.js', 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    expect(codigo).not.toContain('rate limit exceeded');
    expect(codigo).not.toContain('network error');
    expect(codigo).not.toMatch(/error\??\.message/);
  });

  it('C9/C10 — a promise sai do mapa após sucesso e após falha', async () => {
    await refreshMapaCacheEntry('areas', EMPRESA);
    listAreas.mockRejectedValueOnce(new ApiError(API_ERROR_CODES.OPERATION_FAILED, { operation: 'x' }));
    await refreshMapaCacheEntry('areas', EMPRESA, { force: true });
    listAreas.mockResolvedValue([areaDa('depois')]);
    const itens = await refreshMapaCacheEntry('areas', EMPRESA, { force: true });
    expect(itens).toEqual([areaDa('depois')]);
  });

  // Contrato novo (D-PROD-137, GET-06): ícones e permissões deixaram de usar a
  // chave global — são do TENANT (`cli:<tenant>`; ver mapaCacheIconesTenant.test.js).
  // Dado de EMPRESA sem empresa continua na chave global, como antes.
  it('C11 — empresa ausente usa a chave global (dado de empresa)', async () => {
    await refreshMapaCacheEntry('areas', null);
    expect(armazenamento.has(chave('mapa_areas', GLOBAL_EMPRESA_KEY))).toBe(true);
  });

  it('C12 — produtos tem capacidade real; antes a query voltava vazia em silêncio', async () => {
    expect(temCapacidade('produtos')).toBe(true);
    expect(CACHE_KEYS).toContain('produtos');
    const itens = await refreshMapaCacheEntry('produtos', EMPRESA);
    expect(listProdutos).toHaveBeenCalled();
    expect(itens).toEqual([{ id: 'p1', empresa_id: EMPRESA, ativo: true }]);
  });

  it('C13 — warmMapaCache cobre todas as chaves', async () => {
    // D-PROD-137 (GET-06): dado do tenant vai para a chave do tenant da sessão.
    setOfflineTenant('tenant-1');
    try {
      await warmMapaCache(EMPRESA);
      for (const k of CACHE_KEYS) {
        const dono = k === 'icones' || k === 'permissoes' ? 'cli:tenant-1' : EMPRESA;
        expect(armazenamento.has(chave(`mapa_${k}`, dono)), k).toBe(true);
      }
    } finally {
      clearOfflineTenant();
    }
  });

  it('C14 — updater funcional recebe o conteúdo atual e não muta o anterior', async () => {
    const originais = [areaDa('a1')];
    armazenamento.set(chave('mapa_areas', EMPRESA), originais);
    const proximos = await updateMapaCachedData('areas', EMPRESA, (atuais) => [...atuais, areaDa('a2')]);
    expect(proximos).toHaveLength(2);
    expect(originais).toHaveLength(1);
  });

  it('C15 — etapa 1b do SQLite (achado 3.3): a cópia das tarefas é a lista CRUA do servidor; as ações do aparelho só na visão', async () => {
    const tarefa = { id: 't1', empresa_id: EMPRESA, status: 'Pendente', coordenadas: { lat: 1, lng: 2 } };
    listLancamentosDoServidor.mockResolvedValue([tarefa]);
    comAcoesDoAparelho.mockImplementation(async (lista) => lista.map((t) => ({ ...t, status: 'Em Andamento', _acoesDoAparelho: true })));
    const vista = await refreshMapaCacheEntry('tarefas', EMPRESA, { force: true });
    expect(vista).toEqual([{ ...tarefa, status: 'Em Andamento', _acoesDoAparelho: true }]);
    expect(armazenamento.get(chave('mapa_tarefas', EMPRESA))).toEqual([tarefa]);
    // a leitura da cópia aplica as ações de novo (a 2ª ação da mesma tarefa também aparece)
    expect(await getMapaCachedData('tarefas', EMPRESA)).toEqual(vista);
  });

  it('C16 — etapa 1b do SQLite: erro ao ler a cópia é "sem cópia" (a tela segue para a rede, não cai)', async () => {
    const idb = await import('@/components/offline/IndexedDBManager');
    vi.mocked(idb.getEntityCacheItems).mockRejectedValueOnce(Object.assign(new Error('banco do aparelho falhou'), { name: 'Error' }));
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await getMapaCachedData('areas', EMPRESA)).toEqual([]);
    expect(aviso).toHaveBeenCalled();
  });

  it('capacidade inexistente devolve lista vazia sem quebrar', async () => {
    expect(await refreshMapaCacheEntry('nao-existe', EMPRESA)).toEqual([]);
  });
  it('R2A-R1 P1-B — cache de histórico guarda ativos E cancelados; o operacional só ativos', async () => {
    const cancelado = { id: 'm2', empresa_id: EMPRESA, tipo: 'Morte', situacao: 'cancelado', cancelamento: { motivo: 'duplicado', por_login: 'admin' } };
    listMovimentacoesLote.mockResolvedValue([
      { id: 'm1', empresa_id: EMPRESA, tipo: 'Morte' },
      cancelado,
      { id: 'm3', empresa_id: 'outra', tipo: 'Morte', situacao: 'cancelado' },
    ]);
    expect(CACHE_KEYS).toContain('movimentacoesHistorico');
    const operacional = await refreshMapaCacheEntry('movimentacoes', EMPRESA);
    const historico = await refreshMapaCacheEntry('movimentacoesHistorico', EMPRESA);
    expect(operacional.map((m) => m.id)).toEqual(['m1']);
    expect(historico.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(historico[1]).toEqual(cancelado);
  });
});

describe('cache do mapa — leitura forçada depois de gravação (D-PROD-250)', () => {
  it('C-F1 — comum no ar (saiu antes da gravação) + forçada → a forçada busca de novo e grava o novo', async () => {
    const respostas = [];
    listAreas.mockImplementation(() => new Promise((resolve) => respostas.push(resolve)));
    const comum = refreshMapaCacheEntry('areas', EMPRESA);
    await Promise.resolve();
    // a gravação no rebanho acontece com a leitura comum ainda no ar
    const forcada = refreshMapaCacheEntry('areas', EMPRESA, { force: true });
    const outraForcada = refreshMapaCacheEntry('areas', EMPRESA, { force: true });
    await vi.waitFor(() => expect(respostas).toHaveLength(1));
    respostas[0]([areaDa('velha')]); // retrato de ANTES da gravação
    await expect(comum).resolves.toEqual([areaDa('velha')]);
    await vi.waitFor(() => expect(respostas).toHaveLength(2)); // a forçada foi ao servidor de novo
    respostas[1]([areaDa('velha'), areaDa('nova')]);
    await expect(forcada).resolves.toHaveLength(2);
    await expect(outraForcada).resolves.toHaveLength(2); // forçadas simultâneas: um GET só
    expect(listAreas).toHaveBeenCalledTimes(2);
    // a leitura comum seguinte (< 60 s) devolve o novo, que a forçada gravou
    await expect(refreshMapaCacheEntry('areas', EMPRESA)).resolves.toHaveLength(2);
    expect(listAreas).toHaveBeenCalledTimes(2);
  });

  it('C-F2 — leitura comum que chega durante a forçada espera a forçada (não volta com o velho)', async () => {
    const respostas = [];
    listAreas.mockImplementation(() => new Promise((resolve) => respostas.push(resolve)));
    const forcada = refreshMapaCacheEntry('areas', EMPRESA, { force: true });
    const comum = refreshMapaCacheEntry('areas', EMPRESA);
    await vi.waitFor(() => expect(respostas).toHaveLength(1));
    respostas[0]([areaDa('nova')]);
    await expect(forcada).resolves.toEqual([areaDa('nova')]);
    await expect(comum).resolves.toEqual([areaDa('nova')]);
    expect(listAreas).toHaveBeenCalledTimes(1);
  });
});

describe('cache do mapa — origem do dado e troca de sessão (D-PROD-250)', () => {

  it('C-F3 — servidor respondeu: origem rede; falha de rede: devolve a cópia com origem cache e o código do erro', async () => {
    armazenamento.set(chave('mapa_areas', EMPRESA), [areaDa('copia')]);
    await expect(refreshMapaCacheEntryDetalhado('areas', EMPRESA, { force: true })).resolves.toEqual({ dados: [areaDa('a1')], origem: 'rede', erro: null });
    listAreas.mockRejectedValueOnce(new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, {}));
    const falha = await refreshMapaCacheEntryDetalhado('areas', EMPRESA, { force: true });
    expect(falha.origem).toBe('cache');
    expect(falha.erro).toBe(API_ERROR_CODES.PROVIDER_UNAVAILABLE);
    expect(falha.dados).toEqual([areaDa('a1')]);
    // a leitura comum continua devolvendo só os dados
    await expect(refreshMapaCacheEntry('areas', EMPRESA)).resolves.toEqual([areaDa('a1')]);
  });

  it('C-F4 — sessão trocou durante a leitura: a resposta NÃO é gravada no cache da empresa', async () => {
    setOfflineTenant('cli-A');
    try {
      armazenamento.set(chave('mapa_areas', EMPRESA), [areaDa('de-A')]);
      let responder;
      listAreas.mockImplementation(() => new Promise((r) => { responder = r; }));
      const leitura = refreshMapaCacheEntryDetalhado('areas', EMPRESA, { force: true });
      await vi.waitFor(() => expect(responder).toBeTypeOf('function'));
      setOfflineTenant('cli-B'); // outra sessão entrou no mesmo navegador
      responder([]);
      const r = await leitura;
      expect(r.origem).toBe('cache');
      expect(r.erro).toBe('TENANT_TROCOU');
      expect(armazenamento.get(chave('mapa_areas', EMPRESA))).toEqual([areaDa('de-A')]);
    } finally {
      clearOfflineTenant();
    }
  });
});
