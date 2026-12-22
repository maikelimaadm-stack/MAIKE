/**
 * D-PROD-692 — o prazo máximo de uso sem falar com o servidor (aparelho perdido ou de quem saiu) e a fila de envio, que
 * não se perde quando ele acaba.
 *
 * Cadeia real `nativeSessionApi → nativeHttpClient` e motor de envio sobre IndexedDB em memória, com `fetch` trocado e o
 * relógio do aparelho na mão do teste.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DIAS_SEM_SERVIDOR, passarTempo } from '@/lib/auth/prazoSemServidor';

const API = 'https://backend.exemplo.invalido';
const HORA = 3600 * 1000;
const DIA = 24 * HORA;
const INICIO = Date.UTC(2026, 11, 1, 12);
const respostaJson = (/** @type {number} */ status, /** @type {any} */ corpo) => ({
  ok: status < 300, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(corpo),
});
const b64 = (/** @type {any} */ o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** O token do teste vence bem depois do prazo: quem fecha o app aqui é o prazo, não o token. */
const TOKEN = `${b64({ alg: 'HS256' })}.${b64({ exp: (INICIO + 400 * DIA) / 1000 })}.x`;

let agora = INICIO;
let online = true;
let conta = 'cli_1';
/** @type {any[]} */
let gravados = [];
/** @type {any} */
let motorAberto = null;

const servidor = () =>
  vi.fn(async (url, init = {}) => {
    if (!online) throw new TypeError('Failed to fetch');
    const caminho = String(url).replace(`${API}/api/native`, '').split('?')[0];
    if (caminho === '/auth/login') return respostaJson(200, { token: TOKEN, usuario: { id: 'usr_1', login: 'joao', nome: 'João' }, cliente_id: conta });
    if (caminho === '/auth/contexto') return respostaJson(200, { cliente_id: conta, usuario_id: 'usr_1', login: 'joao' });
    if (init.method === 'POST') gravados.push(JSON.parse(init.body));
    return respostaJson(200, init.method === 'POST' ? { id: `srv-${gravados.length}` } : []);
  });

const abrirApp = async () => {
  vi.resetModules();
  const sessao = await import('@/apis/session/nativeSessionApi');
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motorAberto = motor;
  return { sessao, motor };
};
const entrar = async (/** @type {any} */ app) => {
  await app.sessao.login({ login: 'joao', senha: 's3nh4', lembrar: true });
  app.motor.definirSessaoDaFila({ cliente_id: conta, usuario_id: 'usr_1' });
};

beforeEach(() => {
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  vi.spyOn(Date, 'now').mockImplementation(() => agora);
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  vi.stubGlobal('fetch', servidor());
  window.localStorage.clear();
  window.sessionStorage.clear();
  agora = INICIO;
  online = true;
  gravados = [];
  conta = `cli_${Math.random().toString(36).slice(2, 8)}`;
});
afterEach(() => {
  motorAberto?.definirSessaoDaFila(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('D-PROD-692 — a conta do tempo', () => {
  const zero = { confirmado: INICIO, visto: INICIO, usado: 0 };

  it('PR-01 soma o tempo que passou; diferença pequena de relógio não conta', () => {
    const p = passarTempo(passarTempo(zero, INICIO + 3 * DIA), INICIO + 5 * DIA);
    expect(p.usado).toBe(5 * DIA);
    expect(passarTempo(p, INICIO + 5 * DIA - 10 * 60 * 1000).usado).toBe(5 * DIA);
  });

  it('PR-02 voltar o relógio não devolve dias: gasta um dia, e o tempo dali em diante continua contando', () => {
    const p = passarTempo(passarTempo(zero, INICIO + 20 * DIA), INICIO + 2 * DIA);
    expect(p.usado).toBe(21 * DIA);
    expect(passarTempo(p, INICIO + 6 * DIA).usado).toBe(25 * DIA);
  });

  it('PR-03 relógio zerado pela bateria e depois acertado: perde um dia, não o acesso', () => {
    const zerado = passarTempo(passarTempo(zero, INICIO + 10 * DIA), 0);
    const certo = passarTempo(zerado, INICIO + 10 * DIA + HORA);
    expect(certo.usado).toBe(11 * DIA);
  });
});

describe('D-PROD-692 — abrir sem internet', () => {
  it('PR-04 até o prazo abre com os dados salvos; depois dele, pede internet sem apagar a sessão', async () => {
    const app = await abrirApp();
    await entrar(app);
    online = false;
    agora = INICIO + (DIAS_SEM_SERVIDOR - 1) * DIA;
    expect(await app.sessao.restaurarSessao()).toMatchObject({ autenticado: true, offline: true });
    agora = INICIO + (DIAS_SEM_SERVIDOR + 1) * DIA;
    expect(app.sessao.sessaoGuardadaUtilizavel()).toBeNull();
    expect(app.sessao.sessaoGuardadaVencida()).toBe(true);
    await expect(app.sessao.restaurarSessao()).rejects.toMatchObject({ code: 'API_PROVIDER_UNAVAILABLE' });
    // A internet volta e o servidor ainda aceita: abre sem pedir senha, e o prazo recomeça.
    online = true;
    expect(await app.sessao.restaurarSessao()).toMatchObject({ autenticado: true });
    online = false;
    expect(app.sessao.sessaoGuardadaUtilizavel()).not.toBeNull();
  });

  it('PR-05 qualquer resposta do servidor recomeça o prazo, mesmo com o app aberto o tempo todo', async () => {
    const app = await abrirApp();
    await entrar(app);
    const { nativeRequest } = await import('@/apis/_core/nativeHttpClient');
    agora = INICIO + 25 * DIA;
    await nativeRequest('/setores', { autenticado: true }, { operation: 'teste', resource: 'Setor' });
    online = false;
    agora = INICIO + 50 * DIA;
    expect(app.sessao.sessaoGuardadaUtilizavel()).not.toBeNull();
  });

  it('PR-06 voltar o relógio não reabre o aparelho que passou do prazo', async () => {
    const app = await abrirApp();
    await entrar(app);
    online = false;
    agora = INICIO + (DIAS_SEM_SERVIDOR + 1) * DIA;
    expect(app.sessao.sessaoGuardadaUtilizavel()).toBeNull();
    agora = INICIO + DIA;
    expect(app.sessao.sessaoGuardadaUtilizavel()).toBeNull();
  });

  it('PR-07 aparelho que já estava em uso antes desta versão: começa a contar na primeira abertura', async () => {
    const app = await abrirApp();
    await entrar(app);
    window.localStorage.removeItem('maike_prazo_sem_servidor');
    online = false;
    agora = INICIO + 10 * DIA;
    expect(app.sessao.sessaoGuardadaUtilizavel()).not.toBeNull();
    agora = INICIO + 39 * DIA;
    expect(app.sessao.sessaoGuardadaUtilizavel()).not.toBeNull();
    agora = INICIO + 41 * DIA;
    expect(app.sessao.sessaoGuardadaUtilizavel()).toBeNull();
  });
});

describe('D-PROD-692 — a fila de envio quando o prazo acaba', () => {
  const lancamento = { empresa_id: 'emp-1', bebedouro_id: 'b1', bebedouro_nome: 'NORTE', tipo_lancamento: 'Limpeza', responsavel: 'Fulano', data_lancamento: '2026-12-02' };

  /** Lança sem internet, deixa o prazo acabar e fecha o app. */
  const lancarEVencer = async () => {
    const app = await abrirApp();
    await entrar(app);
    online = false;
    await (await import('@/services/bebedouroDataService')).criarHistorico(lancamento);
    agora = INICIO + (DIAS_SEM_SERVIDOR + 5) * DIA;
    app.motor.definirSessaoDaFila(null);
    return abrirApp();
  };

  it('PR-08 entra de novo com a mesma conta: o lançamento continua lá e sobe uma vez só', async () => {
    const app = await lancarEVencer();
    expect(app.sessao.sessaoGuardadaUtilizavel()).toBeNull();
    online = true;
    // "Entrar com usuário e senha": descarta o token e entra outra vez.
    (await import('@/lib/auth/nativeTokenStorage')).clearNativeToken();
    await entrar(app);
    await import('@/services/bebedouroDataService');
    expect((await app.motor.resumoDaFila()).itens).toHaveLength(1);
    await app.motor.sincronizar();
    await app.motor.sincronizar();
    expect(gravados.filter((g) => g.tipo_lancamento === 'Limpeza')).toHaveLength(1);
    expect((await app.motor.resumoDaFila()).itens).toEqual([]);
  });

  it('PR-09 outra conta no mesmo aparelho não vê nem envia; a fila espera a conta dona', async () => {
    const app = await lancarEVencer();
    const dona = conta;
    online = true;
    conta = `${dona}_outra`;
    await entrar(app);
    await import('@/services/bebedouroDataService');
    expect((await app.motor.resumoDaFila()).itens).toEqual([]);
    await app.motor.sincronizar();
    expect(gravados.filter((g) => g.tipo_lancamento)).toEqual([]);
    app.sessao.logout();
    conta = dona;
    await entrar(app);
    expect((await app.motor.resumoDaFila()).itens).toHaveLength(1);
  });
});
