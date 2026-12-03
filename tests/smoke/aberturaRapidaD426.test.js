/**
 * D-PROD-426 — a abertura do app mais leve e mais rápida, com e sem internet.
 *
 *  AR1 a biblioteca do mapa do site carrega só quando um mapa dela vai abrir (uma vez; pedidos juntos dividem);
 *  AR2 nenhum arquivo de `src/` traz a biblioteca do mapa no pacote inicial (só tipos e o carregamento sob demanda);
 *  AR3 a mesma leitura pedida duas vezes ao mesmo tempo vai uma vez à rede, e cada um recebe o seu objeto;
 *  AR4 `/auth/contexto`: quem só quer saber quem está logado reaproveita a confirmação por segundos; a confirmação da
 *      sessão pergunta sempre; outro token pergunta de novo;
 *  AR5 o ponto do nome do pasto é calculado uma vez por forma do pasto;
 *  AR6 o aviso de "servidor de volta" chega a quem escuta.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const API = 'https://backend.exemplo.invalido';

const respostaJson = (status, corpo) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (corpo === undefined ? '' : JSON.stringify(corpo)),
});

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.sessionStorage.clear();
  window.localStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.doUnmock('maplibre-gl');
});

describe('D-PROD-426 — abertura rápida', () => {
  it('AR1 a biblioteca do mapa carrega sob demanda, uma vez; antes dela o mapa não é criado', async () => {
    const Map = vi.fn(function Map() {
      return { on: vi.fn(), touchZoomRotate: { disableRotation: vi.fn() }, remove: vi.fn() };
    });
    let carregamentos = 0;
    vi.doMock('maplibre-gl', () => {
      carregamentos += 1;
      return { default: { Map, Marker: vi.fn() } };
    });
    vi.doMock('maplibre-gl/dist/maplibre-gl.css', () => ({}));
    const sob = await import('@/lib/maplibre/carregarMapLibre.js');
    const { createEditorMap, maplibregl } = await import('@/lib/maplibre/lifecycle.js');

    expect(sob.mapLibreCarregada()).toBeNull();
    expect(() => createEditorMap(document.createElement('div'))).toThrow(/ainda não carregou/);

    const [a, b] = await Promise.all([sob.carregarMapLibre(), sob.carregarMapLibre()]);
    expect(a).toBe(b);
    expect(carregamentos).toBe(1);
    expect(sob.mapLibreCarregada()).toBe(a);

    const criado = createEditorMap(document.createElement('div'));
    expect(Map).toHaveBeenCalledTimes(1);
    expect(typeof criado.dispose).toBe('function');
    // quem já usava `new maplibregl.Marker(...)` recebe a biblioteca carregada
    expect(maplibregl.Marker).toBe(a.Marker);
  });

  it('AR2 nenhum arquivo de src/ importa a biblioteca do mapa direto (fica fora do pacote inicial)', () => {
    const raiz = path.resolve(__dirname, '../../src');
    /** @type {string[]} */
    const achados = [];
    const andar = (dir) => {
      for (const nome of fs.readdirSync(dir)) {
        const p = path.join(dir, nome);
        if (fs.statSync(p).isDirectory()) andar(p);
        else if (/\.(js|jsx|ts|tsx)$/.test(nome)) {
          const texto = fs.readFileSync(p, 'utf8');
          // import estático (`import x from "maplibre-gl"` ou `import "maplibre-gl/..."`); `import('maplibre-gl')` em
          // comentário de tipo e o `import("maplibre-gl")` dinâmico ficam de fora
          if (/^\s*import\s+(?:[^'"]*?\s+from\s+)?["']maplibre-gl(?:\/[^"']*)?["']/m.test(texto)) achados.push(path.relative(raiz, p));
        }
      }
    };
    andar(raiz);
    expect(achados).toEqual([]);
  });

  it('AR3 a mesma leitura pedida junto vai uma vez à rede; cada um recebe o seu objeto', async () => {
    let soltar;
    const fetch = vi.fn(
      () =>
        new Promise((r) => {
          soltar = () => r(respostaJson(200, [{ id: 'a1', nome: 'Pasto 1' }]));
        })
    );
    vi.stubGlobal('fetch', fetch);
    const { nativeRequest } = await import('@/apis/_core/nativeHttpClient.js');
    const ctx = { operation: 'listar', resource: 'teste' };
    const p1 = nativeRequest('/areas-pastagem', {}, ctx);
    const p2 = nativeRequest('/areas-pastagem', {}, ctx);
    await vi.waitFor(() => expect(soltar).toBeTypeOf('function'));
    soltar();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(r1).toEqual(r2);
    expect(r1).not.toBe(r2);

    // terminada a viagem, o próximo pedido vai à rede de novo (nada de resposta velha)
    fetch.mockImplementation(() => Promise.resolve(respostaJson(200, [])));
    expect(await nativeRequest('/areas-pastagem', {}, ctx)).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);

    // gravação nunca é dividida
    fetch.mockImplementation(() => Promise.resolve(respostaJson(200, { ok: true })));
    await Promise.all([
      nativeRequest('/areas-pastagem', { method: 'POST', body: { a: 1 } }, ctx),
      nativeRequest('/areas-pastagem', { method: 'POST', body: { a: 1 } }, ctx),
    ]);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('AR4 /auth/contexto: a sessão pergunta sempre; o resto reaproveita por segundos; outro token pergunta', async () => {
    const CONTEXTO = { cliente_id: 'cli_1', usuario_id: 'usr_1', login: 'joao' };
    const fetch = vi.fn(() => Promise.resolve(respostaJson(200, CONTEXTO)));
    vi.stubGlobal('fetch', fetch);
    const storage = await import('@/lib/auth/nativeTokenStorage');
    const sessao = await import('@/apis/session/nativeSessionApi');
    storage.setNativeToken('token-1', { lembrar: false });

    expect((await sessao.restaurarSessao()).autenticado).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    // o menu e as telas querem só saber quem está logado: reaproveitam
    const u1 = await sessao.obterUsuarioAtualLegado();
    const u2 = await sessao.obterUsuarioAtualLegado();
    expect(u1?.login).toBe('joao');
    expect(u2?.login).toBe('joao');
    expect(fetch).toHaveBeenCalledTimes(1);
    // a confirmação da sessão pergunta de novo
    await sessao.restaurarSessao();
    expect(fetch).toHaveBeenCalledTimes(2);
    // outro token: pergunta
    storage.setNativeToken('token-2', { lembrar: false });
    await sessao.obterUsuarioAtualLegado();
    expect(fetch).toHaveBeenCalledTimes(3);
    // saiu: esquece
    sessao.logout();
    storage.setNativeToken('token-2', { lembrar: false });
    await sessao.obterUsuarioAtualLegado();
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('AR5 o ponto do nome é calculado uma vez por forma do pasto (mesmo resultado; outra forma, outro cálculo)', async () => {
    const { pontoEFolga, pontoMaisDentro, centroideArea } = await import('@/lib/maplibre/mapaGeralRender.js');
    // um L: o ponto fica dentro, longe das bordas
    const L = [
      { lat: 0, lng: 0 },
      { lat: 0, lng: 0.004 },
      { lat: 0.001, lng: 0.004 },
      { lat: 0.001, lng: 0.001 },
      { lat: 0.004, lng: 0.001 },
      { lat: 0.004, lng: 0 },
    ];
    const a = pontoEFolga(L);
    const b = pontoEFolga(L.map((p) => ({ ...p })));
    expect(b).toEqual(a);
    expect(b).not.toBe(a);
    expect(pontoMaisDentro(L)).toEqual({ lat: a.lat, lng: a.lng });
    expect(centroideArea({ coordenadas: { coords: L } })).toEqual({ lat: a.lat, lng: a.lng });
    // mexer no resultado não estraga a memória
    a.lat = 99;
    expect(pontoEFolga(L).lat).not.toBe(99);
    // outra forma: outro ponto
    const quadrado = [
      { lat: 0, lng: 0 },
      { lat: 0, lng: 0.002 },
      { lat: 0.002, lng: 0.002 },
      { lat: 0.002, lng: 0 },
    ];
    const q = pontoEFolga(quadrado);
    expect(q.lat).toBeCloseTo(0.001, 6);
    expect(q.lng).toBeCloseTo(0.001, 6);
  });

  it('AR6 o aviso de servidor de volta chega a quem escuta', async () => {
    const { EVENTO_SERVIDOR_DE_VOLTA, avisarServidorDeVolta } = await import('@/lib/app/servidorDeVolta');
    const ouvinte = vi.fn();
    window.addEventListener(EVENTO_SERVIDOR_DE_VOLTA, ouvinte);
    avisarServidorDeVolta();
    window.removeEventListener(EVENTO_SERVIDOR_DE_VOLTA, ouvinte);
    expect(ouvinte).toHaveBeenCalledTimes(1);
    const { TENTATIVAS_RAPIDAS_MS } = await import('@/lib/AuthContext');
    expect(TENTATIVAS_RAPIDAS_MS[0]).toBeLessThanOrEqual(5000);
    expect([...TENTATIVAS_RAPIDAS_MS]).toEqual([...TENTATIVAS_RAPIDAS_MS].sort((x, y) => x - y));
  });
});
