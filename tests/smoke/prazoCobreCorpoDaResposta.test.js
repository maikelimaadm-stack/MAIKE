/** O prazo do pedido cobre a leitura do corpo: a resposta que para no meio não segura a sincronização, e a que segue chegando não é cortada. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.mock('@/config/runtimeConfig', () => ({ getNativeApiUrl: () => 'http://servidor', isAppNativo: () => true }));
vi.mock('@/lib/auth/nativeTokenStorage', () => ({ getNativeToken: () => 'tok', tokenLembrado: () => false }));
import { nativeRequest } from '@/apis/_core/nativeHttpClient';
import { naVezDaSincronia } from '@/lib/offline/sincronizacao/vezDaSincronia';

const CTX = { operation: 'x', resource: 'y' };
const abortado = () => Object.assign(new Error('aborted'), { name: 'AbortError' });
/**
 * Resposta que entrega um pedaço a cada `intervaloMs` e, sem `termina`, para depois do último. Aborta como o navegador.
 * @param {{pedacos: Uint8Array[], intervaloMs: number, termina?: boolean, ouveAborto?: boolean}} o
 */
const respostaEmPedacos = ({ pedacos, intervaloMs, termina = true, ouveAborto = true }) =>
  vi.fn(async (_url, { signal }) => new Response(new ReadableStream({
    start(controle) {
      if (ouveAborto) signal.addEventListener('abort', () => controle.error(abortado()));
      pedacos.forEach((p, i) => setTimeout(() => { if (!signal.aborted) controle.enqueue(p); }, intervaloMs * (i + 1)));
      if (termina) setTimeout(() => { if (!signal.aborted) controle.close(); }, intervaloMs * (pedacos.length + 1));
    },
  }), { status: 200, headers: { 'content-type': 'application/zip' } }));
/** Marca quando a promessa termina, sem esperar por ela. @param {Promise<any>} p */
const observar = (p) => { const o = { fim: /** @type {any} */ (null) }; p.then((v) => { o.fim = { ok: v }; }, (e) => { o.fim = { erro: e?.code }; }); return o; };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('o prazo cobre o corpo da resposta', () => {
  it('cabeçalho veio e o corpo parou: vence em 20 s, como falta de rede', async () => {
    vi.stubGlobal('fetch', respostaEmPedacos({ pedacos: [new TextEncoder().encode('[{"a"')], intervaloMs: 1000, termina: false }));
    const o = observar(nativeRequest('/lista', { autenticado: true }, CTX));
    await vi.advanceTimersByTimeAsync(20_500);
    expect(o.fim).toBe(null); // o prazo recomeçou no pedaço que chegou
    await vi.advanceTimersByTimeAsync(1_000);
    expect(o.fim).toEqual({ erro: 'API_PROVIDER_UNAVAILABLE' });
  });

  it('mesmo com o aparelho que não avisa a leitura do corpo sobre o cancelamento', async () => {
    vi.stubGlobal('fetch', respostaEmPedacos({ pedacos: [], intervaloMs: 1, termina: false, ouveAborto: false }));
    const o = observar(nativeRequest('/gravar', { method: 'POST', body: {}, autenticado: true }, CTX));
    await vi.advanceTimersByTimeAsync(20_100);
    expect(o.fim).toEqual({ erro: 'API_PROVIDER_UNAVAILABLE' });
  });

  it('a vez da sincronização volta', async () => {
    vi.stubGlobal('fetch', respostaEmPedacos({ pedacos: [], intervaloMs: 1, termina: false }));
    void naVezDaSincronia(() => nativeRequest('/gravar', { method: 'POST', body: {}, autenticado: true }, CTX)).catch(() => {});
    const o = observar(naVezDaSincronia(async () => 'RODOU'));
    await vi.advanceTimersByTimeAsync(20_100);
    expect(o.fim).toEqual({ ok: 'RODOU' });
  });

  it('arquivo grande que demora 2 minutos, mas segue chegando, não é cortado e chega inteiro', async () => {
    const pedacos = Array.from({ length: 12 }, (_, i) => new Uint8Array(1000).fill(i));
    vi.stubGlobal('fetch', respostaEmPedacos({ pedacos, intervaloMs: 10_000 }));
    const o = observar(nativeRequest('/planilha', { method: 'POST', body: {}, autenticado: true, arquivo: true }, CTX));
    await vi.advanceTimersByTimeAsync(140_000);
    const bytes = new Uint8Array(o.fim.ok.bytes);
    expect([o.fim.ok.tipo, bytes.length, bytes[0], bytes[11_999]]).toEqual(['application/zip', 12_000, 0, 11]);
  });

  it('lista em pedaços com acento cortado ao meio chega certa', async () => {
    const tudo = new TextEncoder().encode('[{"nome":"SÃO JOÃO"}]');
    vi.stubGlobal('fetch', respostaEmPedacos({ pedacos: [tudo.slice(0, 12), tudo.slice(12)], intervaloMs: 15_000 }));
    const o = observar(nativeRequest('/lista', { autenticado: true }, CTX));
    await vi.advanceTimersByTimeAsync(50_000);
    expect(o.fim).toEqual({ ok: [{ nome: 'SÃO JOÃO' }] });
  });

  it('foto grande subindo numa conexão lenta tem prazo maior; o pedido comum segue nos 20 s', async () => {
    const fetch = vi.fn((_url, { signal }) => new Promise((_, falha) => { signal.addEventListener('abort', () => falha(abortado())); }));
    vi.stubGlobal('fetch', fetch);
    const foto = observar(nativeRequest('/anexos', { method: 'POST', body: { conteudo: 'x'.repeat(2_000_000) }, autenticado: true }, CTX));
    const comum = observar(nativeRequest('/setores', { method: 'POST', body: { nome: 'A' }, autenticado: true }, CTX));
    await vi.advanceTimersByTimeAsync(20_100);
    expect([foto.fim, comum.fim]).toEqual([null, { erro: 'API_PROVIDER_UNAVAILABLE' }]);
    await vi.advanceTimersByTimeAsync(120_100);
    expect(foto.fim).toEqual({ erro: 'API_PROVIDER_UNAVAILABLE' });
  });
});
