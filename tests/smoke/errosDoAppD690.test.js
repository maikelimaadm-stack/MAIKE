/** D-PROD-690 — o erro do aparelho chega ao servidor, sem dado de ninguém e sem atrapalhar a pessoa. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/apis/_core/ApiError';

const CHAVE = 'mk-erros-do-app';
const enviarErrosDoApp = vi.hoisted(() => vi.fn());
vi.mock('@/apis/erros-do-app', () => ({ enviarErrosDoApp }));
vi.mock('@/lib/app/versaoPublicada', () => ({ lerVersaoPublicada: async () => 'abc123' }));

const guardados = () => JSON.parse(localStorage.getItem(CHAVE) || '[]');
let m;
let desligar;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-16T13:00:00Z'));
  localStorage.clear();
  sessionStorage.setItem('maike_native_access_token', 'jwt.falso');
  window.history.replaceState({}, '', '/produtos/12345?cpf=111');
  enviarErrosDoApp.mockReset().mockResolvedValue(null);
  vi.resetModules();
  m = await import('@/lib/app/errosDoApp');
  desligar = m.ligarErrosDoApp();
});
afterEach(() => {
  desligar();
  vi.useRealTimers();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
});

const erroCom = (mensagem, stack) => Object.assign(new Error(mensagem), { stack });

describe('erros do app', () => {
  it('guarda só o resumo: sem e-mail, número longo, endereço, parâmetro nem id na tela', () => {
    m.registrarErroDoApp(
      erroCom('falhou para maria@fazenda.com, conta 123.456.789-00', 'Error: x\n    at abrir (https://site.com/assets/index-a1.js?t=9:10:22)\n    at b (https://site.com/assets/b.js:1:2)'),
      'tela',
    );
    const [e] = guardados();
    expect(e.mensagem).toBe('falhou para [e-mail] conta [número]');
    expect(e.origem).toBe('abrir (/assets/index-a1.js:10:22) < b (/assets/b.js:1:2)');
    expect(e.rota).toBe('/produtos/:id');
    expect(JSON.stringify(e)).not.toMatch(/maria|123\.456|site\.com|cpf/);
  });

  it('repetido soma, e o que não é defeito do app fica de fora', () => {
    const erro = erroCom('x is undefined', '');
    m.registrarErroDoApp(erro, 'codigo');
    m.registrarErroDoApp(erro, 'codigo');
    m.registrarErroDoApp(new ApiError('PROVIDER_UNAVAILABLE'), 'promessa');
    m.registrarErroDoApp(new TypeError('Failed to fetch'), 'promessa');
    m.registrarErroDoApp(new DOMException('cancelado', 'AbortError'), 'promessa');
    m.registrarErroDoApp(erroCom('ResizeObserver loop completed', ''), 'codigo');
    m.registrarErroDoApp(null, 'codigo');
    expect(guardados()).toHaveLength(1);
    expect(guardados()[0].vezes).toBe(2);
  });

  it('manda em lote com a versão e o perfil, e limpa o que foi', async () => {
    m.registrarErroDoApp(erroCom('a', ''), 'codigo');
    m.registrarErroDoApp(erroCom('b', ''), 'promessa');
    await vi.advanceTimersByTimeAsync(2_100);
    expect(enviarErrosDoApp).toHaveBeenCalledTimes(1);
    expect(enviarErrosDoApp.mock.calls[0][0]).toMatchObject({ versao: 'abc123', perfil: 'web', erros: [{ mensagem: 'a' }, { mensagem: 'b' }] });
    expect(guardados()).toEqual([]);
  });

  it('sem internet guarda e manda quando ela volta', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    m.registrarErroDoApp(erroCom('a', ''), 'codigo');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(enviarErrosDoApp).not.toHaveBeenCalled();
    expect(guardados()).toHaveLength(1);
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(31_000);
    expect(enviarErrosDoApp).toHaveBeenCalledTimes(1);
    expect(guardados()).toEqual([]);
  });

  it('servidor fora: fica guardado; formato recusado: não insiste', async () => {
    enviarErrosDoApp.mockRejectedValueOnce(new ApiError('PROVIDER_UNAVAILABLE'));
    m.registrarErroDoApp(erroCom('a', ''), 'codigo');
    await vi.advanceTimersByTimeAsync(2_100);
    expect(guardados()).toHaveLength(1);
    enviarErrosDoApp.mockRejectedValueOnce(new ApiError('OPERATION_FAILED'));
    await m.enviarErrosGuardados();
    expect(guardados()).toEqual([]);
  });

  it('no máximo 20 guardados, e a escuta global pega o que ninguém tratou', () => {
    for (let i = 0; i < 30; i += 1) m.registrarErroDoApp(erroCom(`erro ${'x'.repeat(i + 1)}`, ''), 'codigo');
    expect(guardados()).toHaveLength(20);
    localStorage.clear();
    window.dispatchEvent(new ErrorEvent('error', { error: erroCom('solto', '') }));
    expect(guardados()[0]).toMatchObject({ tipo: 'codigo', mensagem: 'solto' });
  });

  it('sem sessão não envia, e guardar com o armazenamento cheio não quebra', async () => {
    sessionStorage.clear();
    vi.resetModules();
    const semSessao = await import('@/lib/app/errosDoApp');
    semSessao.registrarErroDoApp(erroCom('a', ''), 'codigo');
    expect(await semSessao.enviarErrosGuardados()).toBe(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => semSessao.registrarErroDoApp(erroCom('b', ''), 'tela')).not.toThrow();
  });
});
