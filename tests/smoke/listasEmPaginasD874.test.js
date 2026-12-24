/**
 * D-PROD-874 — planejamentos em páginas e lotes por nota pelo que mudou, dentro do app (sem tela).
 *
 * LP-01 a conta das páginas é a mesma no app e no servidor (arquivo igual), e a do aparelho dá a mesma resposta
 * LP-02 quem precisa de todos recebe a lista inteira, montada das páginas e guardada no caminho de sempre; sem internet, a cópia
 * LP-03 servidor sem a rota de páginas: a lista inteira, como antes
 * LP-04 algo entrou no meio das páginas: lê de novo e não perde ninguém
 * LP-05 a página da tela: com internet, do servidor, sem encher o aparelho de páginas; sem internet, da cópia, igual
 * LP-06 a internet cai entre uma página e outra: a próxima sai da cópia, sem repetir nem pular
 * LP-07 sinal fraco: com cópia, a tela espera 6 s; sem cópia, espera o servidor
 * LP-08 servidor sem a rota: a página sai da lista inteira
 * LP-09 abrir a tela renova a cópia do aparelho por trás; de novo só depois de gravar
 * LP-10 lotes: a lista vem do que mudou, inteira e na ordem de sempre; a segunda leitura traz só a diferença
 * LP-11 lotes: muitos lotes não são conferidos a cada leitura
 * LP-12 lotes: o filtro por depósito sai da mesma lista
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as noApp from '@/domain/atividades/paginaDeProcessos';
import { paginaDaCopiaDeProcessos } from '@/domain/atividades/paginaDaCopiaDeProcessos';

const API = 'https://backend.exemplo.invalido';
const json = (status, corpo) => ({ ok: status < 300, status, text: async () => JSON.stringify(corpo), json: async () => corpo, headers: { get: () => 'application/json' } });
const SEM_ROTA = json(404, { code: 'ROUTE_NOT_FOUND', message: 'não encontrada' });

let online = true;
let conta = '';
const planejamento = (n, extra = {}) => ({
  id: `p${String(n).padStart(4, '0')}`, area_id: `a${n}`, area_nome: `PASTO ${n}`, setor_id: `s${n % 2}`, setor_nome: n % 2 ? 'SEDE' : 'RETIRO', modelo_processo_id: `m${n % 3}`, modelo_processo_nome: `MODELO ${n % 3}`,
  observacao: n % 7 ? null : 'Chuva', situacao: n % 2 ? 'ABERTO' : 'CONCLUIDO', data_inicio: `2027-01-${String(28 - (n % 20)).padStart(2, '0')}`, atraso_dias: n % 2 && n % 5 === 0 ? 3 : 0, custo: { total: n }, etapas: [], ...extra,
});
const naLista = (l) => [...l].sort(noApp.compararNaLista);

/** O servidor de planejamentos: a lista inteira e as páginas (a mesma conta, que o PG-* prova no servidor de verdade). */
const servidor = (processos, { semPaginas = false } = {}) => {
  const s = { processos, chamadas: [], semPaginas, aoPaginar: null, demora: 0 };
  s.fetch = vi.fn(async (url, init) => {
    if (!online) throw new TypeError('Failed to fetch');
    const u = new URL(String(url));
    const caminho = u.pathname.replace('/api/native', '');
    s.chamadas.push(`${caminho}${u.search}`);
    if (s.demora) {
      await new Promise((ok, falha) => {
        setTimeout(ok, s.demora);
        init?.signal?.addEventListener('abort', () => falha(Object.assign(new Error('abortado'), { name: 'AbortError' })));
      });
    }
    if (caminho === '/processos-area') return json(200, naLista(s.processos));
    if (caminho === '/processos-area/pagina') {
      if (s.semPaginas) return SEM_ROTA;
      const { limit, ...q } = Object.fromEntries(u.searchParams);
      const pagina = paginaDaCopiaDeProcessos(naLista(s.processos), { ...q, limit: Math.min(Number(limit ?? 100), 10) });
      s.aoPaginar?.(pagina);
      return json(200, pagina);
    }
    return SEM_ROTA;
  });
  return s;
};

const carregar = async () => {
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(conta);
  const { processoAreaPort } = await import('@/apis/tarefas/processoAreaNativePort.js');
  const { estoqueLoteNotaPort } = await import('@/apis/estoque-lotes-nota/estoqueLoteNotaNativePort.js');
  const { lerResposta, listarCaminhosGuardados } = await import('@/lib/offline/respostasOffline');
  // Quem corta a página da lista do aparelho vem da tela.
  const porta = { ...processoAreaPort, paginar: (/** @type {any} */ p) => processoAreaPort.paginar({ daLista: paginaDaCopiaDeProcessos, ...p }) };
  return { porta, lotes: estoqueLoteNotaPort, guardada: (c) => lerResposta(conta, c), caminhos: () => listarCaminhosGuardados(conta) };
};
const LISTA = '/processos-area?empresa_id=e1';
const ids = (l) => l.map((p) => p.id);

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.localStorage.clear();
  online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  conta = `cli_${Math.random().toString(36).slice(2, 10)}`;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('D-PROD-874 — a conta das páginas', () => {
  it('LP-01 é a mesma no app e no servidor; todas as páginas dão o conjunto filtrado, na ordem da grade', () => {
    const ler = (f) => readFileSync(f, 'utf8');
    expect(ler('src/domain/atividades/paginaDeProcessos.js')).toBe(ler('backend/src/modules/processosArea/paginaDeProcessos.js'));
    const todos = naLista(Array.from({ length: 57 }, (_, i) => planejamento(i + 1)));
    for (const filtros of [{}, { situacao: 'ABERTO' }, { modelo: 'm1', setor: 's0' }, { q: ' chuva' }, { situacao: 'ABERTO', atraso: 'ATRASADOS', q: 'sede' }]) {
      const vistos = [];
      let cursor = null;
      let p;
      do {
        p = paginaDaCopiaDeProcessos(todos, { ...filtros, limit: 10, cursor });
        vistos.push(...p.items);
        cursor = p.next_cursor;
      } while (cursor);
      const q = (filtros.q ?? '').trim();
      const esperados = todos.filter((x) => noApp.casaNosFiltros(x, filtros) && (!filtros.atraso || x.atraso_dias > 0) && noApp.textoDeBuscaDoProcesso(x).includes(q));
      expect(vistos.map((x) => Number(x.id.slice(1)))).toEqual(esperados.map((x) => Number(x.id.slice(1))).sort((a, b) => a - b));
      expect(p.total).toBe(esperados.length);
    }
    // O cursor é o mesmo texto que o servidor escreve, com acento e tudo.
    const primeira = paginaDaCopiaDeProcessos([planejamento(1, { area_nome: 'Açaí ÷ 1' }), planejamento(2, { area_nome: 'Zebu' })], { limit: 1 });
    expect(JSON.parse(Buffer.from(primeira.next_cursor, 'base64url').toString('utf8'))).toEqual({ i: 'p0001', a: 'Açaí ÷ 1', d: '2027-01-27' });
  });
});

describe('D-PROD-874 — planejamentos no app', () => {
  it('LP-02 a lista inteira vem das páginas, fica no caminho de sempre e abre sem internet', async () => {
    const srv = servidor(Array.from({ length: 34 }, (_, i) => planejamento(i + 1)));
    vi.stubGlobal('fetch', srv.fetch);
    const { porta, guardada, caminhos } = await carregar();
    const lista = await porta.list('e1');
    expect(lista).toEqual(naLista(srv.processos));
    expect(srv.chamadas).toHaveLength(4);
    expect(srv.chamadas).not.toContain(LISTA);
    expect((await guardada(LISTA)).corpo).toHaveLength(34);
    expect((await caminhos()).filter((c) => c.includes('pagina'))).toEqual([]);
    online = false;
    expect(await porta.list('e1')).toEqual(lista);
  });

  it('LP-03 servidor sem a rota de páginas: a lista inteira, como antes', async () => {
    const srv = servidor([planejamento(1), planejamento(2)], { semPaginas: true });
    vi.stubGlobal('fetch', srv.fetch);
    const { porta, guardada } = await carregar();
    expect(ids(await porta.list('e1'))).toEqual(['p0001', 'p0002']);
    expect(srv.chamadas[srv.chamadas.length - 1]).toBe(LISTA);
    expect((await guardada(LISTA)).corpo).toHaveLength(2);
  });

  it('LP-04 algo entrou no meio das páginas: lê de novo e não perde ninguém', async () => {
    const srv = servidor(Array.from({ length: 15 }, (_, i) => planejamento(i + 1)));
    let vezes = 0;
    srv.aoPaginar = () => {
      vezes += 1;
      if (vezes === 1) srv.processos.push(planejamento(99, { data_inicio: '2028-01-01' }));
    };
    vi.stubGlobal('fetch', srv.fetch);
    const { porta } = await carregar();
    expect(ids(await porta.list('e1'))).toEqual(ids(naLista(srv.processos)));
    expect(vezes).toBe(4);
  });

  it('LP-05 a página da tela vem do servidor e não enche o aparelho; sem internet, sai igual da cópia', async () => {
    const srv = servidor(Array.from({ length: 34 }, (_, i) => planejamento(i + 1)));
    vi.stubGlobal('fetch', srv.fetch);
    const { porta, caminhos } = await carregar();
    await porta.list('e1');
    srv.chamadas.length = 0;
    const pedido = { empresaId: 'e1', situacao: 'ABERTO', modelo: 'TODOS', setor: 's1', atraso: 'TODOS', q: 'sede', limit: 10, cursor: null };
    const doServidor = await porta.paginar(pedido);
    expect(srv.chamadas).toEqual(['/processos-area/pagina?empresa_id=e1&situacao=ABERTO&modelo=TODOS&setor=s1&atraso=TODOS&q=sede&limit=10']);
    expect(await caminhos()).toEqual([LISTA]);
    online = false;
    expect(await porta.paginar(pedido)).toEqual(doServidor);
    expect(doServidor.total).toBe(17);
    expect(srv.chamadas).toHaveLength(1);
  });

  it('LP-06 a internet cai entre uma página e outra: nada repete nem falta', async () => {
    const srv = servidor(Array.from({ length: 25 }, (_, i) => planejamento(i + 1)));
    vi.stubGlobal('fetch', srv.fetch);
    const { porta } = await carregar();
    await porta.list('e1');
    const p1 = await porta.paginar({ empresaId: 'e1', limit: 10, cursor: null });
    online = false;
    const p2 = await porta.paginar({ empresaId: 'e1', limit: 10, cursor: p1.next_cursor });
    online = true;
    const p3 = await porta.paginar({ empresaId: 'e1', limit: 10, cursor: p2.next_cursor });
    expect([...p1.items, ...p2.items, ...p3.items].map((p) => p.area_nome)).toEqual(Array.from({ length: 25 }, (_, i) => `PASTO ${i + 1}`));
    expect(p3.has_more).toBe(false);
  });

  it('LP-07 sinal fraco: com cópia, espera 6 s; sem cópia, espera o servidor', async () => {
    const srv = servidor([planejamento(1)]);
    vi.stubGlobal('fetch', srv.fetch);
    const { porta } = await carregar();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    srv.demora = 9000;
    const chegou = vi.fn();
    const semCopia = porta.paginar({ empresaId: 'e1' }).then((p) => chegou(p.total));
    await vi.advanceTimersByTimeAsync(8000);
    expect(chegou).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1100);
    await semCopia;
    expect(chegou).toHaveBeenCalledWith(1);
    srv.demora = 0;
    await porta.list('e1');
    srv.demora = 9000;
    const comCopia = porta.paginar({ empresaId: 'e1' });
    await vi.advanceTimersByTimeAsync(6100);
    expect((await comCopia).items).toHaveLength(1);
  });

  it('LP-08 servidor sem a rota: a página sai da lista inteira', async () => {
    const srv = servidor(Array.from({ length: 12 }, (_, i) => planejamento(i + 1)), { semPaginas: true });
    vi.stubGlobal('fetch', srv.fetch);
    const { porta } = await carregar();
    const p = await porta.paginar({ empresaId: 'e1', situacao: 'ABERTO', limit: 4 });
    expect([p.items.length, p.total, p.has_more]).toEqual([4, 6, true]);
  });

  it('LP-09 abrir a tela renova a cópia por trás; de novo só depois de gravar', async () => {
    const srv = servidor([planejamento(1), planejamento(2)]);
    vi.stubGlobal('fetch', srv.fetch);
    const { porta, guardada } = await carregar();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const inteiras = () => srv.chamadas.filter((c) => c.includes('ordem=lista')).length;
    await porta.paginar({ empresaId: 'e1' });
    expect(inteiras()).toBe(0);
    await vi.advanceTimersByTimeAsync(5100);
    await vi.waitFor(async () => expect((await guardada(LISTA))?.corpo).toHaveLength(2));
    await porta.paginar({ empresaId: 'e1' });
    await vi.advanceTimersByTimeAsync(5100);
    expect(inteiras()).toBe(1);
    porta.renovarCopia('e1', { gravou: true });
    await vi.advanceTimersByTimeAsync(5100);
    await vi.waitFor(() => expect(inteiras()).toBe(2));
  });
});

describe('D-PROD-874 — lotes por nota no app', () => {
  const lote = (n, extra = {}) => ({ id: `l${String(n).padStart(5, '0')}`, empresa_id: 'e1', produto_id: 'sal', local_estoque_id: n % 2 ? 'd1' : 'd2', quantidade_disponivel: '10', status: 'Disponivel', created_date: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(), ...extra });
  const deposito = (lotes) => {
    const s = { lotes: new Map(lotes.map((l) => [l.id, l])), mudou: new Set(), chamadas: [], conferencias: 0 };
    s.fetch = vi.fn(async (url, init) => {
      const u = new URL(String(url));
      const caminho = u.pathname.replace('/api/native', '');
      if (caminho === '/estoque-lotes-nota/mudancas/conferir') {
        s.conferencias += 1;
        return json(200, { ausentes: JSON.parse(init.body).ids.filter((id) => !s.lotes.has(id)) });
      }
      s.chamadas.push(`${caminho}${u.search}`);
      if (caminho !== '/estoque-lotes-nota/mudancas') return SEM_ROTA;
      const todos = [...s.lotes.values()].filter((l) => !u.searchParams.get('desde') || s.mudou.has(l.id));
      const inicio = Number(u.searchParams.get('cursor') ?? 0);
      const fim = inicio + Number(u.searchParams.get('limite'));
      return json(200, { agora: '2027-01-01T00:00:00.000Z', itens: todos.slice(inicio, fim), excluidos: [], proximo: fim < todos.length ? String(fim) : null, recarregar: false });
    });
    return s;
  };

  it('LP-10 a lista vem inteira, na ordem de sempre; a segunda leitura traz só a diferença', async () => {
    const srv = deposito(Array.from({ length: 1500 }, (_, i) => lote(i + 1)));
    vi.stubGlobal('fetch', srv.fetch);
    const { lotes } = await carregar();
    const lista = await lotes.list();
    expect(lista).toHaveLength(1500);
    expect([lista[0].id, lista[1499].id]).toEqual(['l01500', 'l00001']);
    expect(srv.chamadas).toHaveLength(2);
    srv.lotes.set('l00001', lote(1, { quantidade_disponivel: '0', status: 'Esgotado' }));
    srv.mudou.add('l00001');
    const depois = await lotes.list();
    expect(srv.chamadas).toHaveLength(3);
    expect(srv.chamadas[2]).toContain('desde=');
    expect(depois).toHaveLength(1500);
    expect(depois[1499]).toMatchObject({ id: 'l00001', status: 'Esgotado' });
  });

  it('LP-11 muitos lotes não são conferidos a cada leitura; poucos, sim', async () => {
    const muitos = deposito(Array.from({ length: 2001 }, (_, i) => lote(i + 1)));
    vi.stubGlobal('fetch', muitos.fetch);
    const { lotes } = await carregar();
    for (let i = 0; i < 3; i += 1) await lotes.list();
    expect(muitos.conferencias).toBe(0);
    muitos.lotes = new Map([...muitos.lotes].slice(0, 5));
    conta = `${conta}b`;
    (await import('@/lib/offline/offlineTenant')).setOfflineTenant(conta);
    await lotes.list();
    await lotes.list();
    expect(muitos.conferencias).toBe(1);
  });

  it('LP-12 o filtro por depósito sai da mesma lista', async () => {
    const srv = deposito([lote(1), lote(2), lote(3)]);
    vi.stubGlobal('fetch', srv.fetch);
    const { lotes } = await carregar();
    expect(ids(await lotes.filter({ local_estoque_id: 'd1' })).sort()).toEqual(['l00001', 'l00003']);
    expect(srv.chamadas.every((c) => c.startsWith('/estoque-lotes-nota/mudancas'))).toBe(true);
  });
});
