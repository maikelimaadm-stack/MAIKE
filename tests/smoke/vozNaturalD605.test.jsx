/**
 * D-PROD-605 — MAK IA com voz natural: `falar` pede o áudio ao servidor e toca no `Audio` do WebView/navegador;
 * sem a chave no servidor a voz natural desliga na sessão e a fala sai pela voz do aparelho; falha de uma vez cai na
 * voz do aparelho só naquela fala; calar para o áudio e o pedido; sem internet nem tenta. E a porta da API.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { ApiError, API_ERROR_CODES } from '@/apis/_core/ApiError';

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => 'web', isPluginAvailable: () => false }, registerPlugin: () => ({}) }));

const vozNatural = vi.fn();
vi.mock('@/services/assistenteService', () => ({ vozNaturalDaResposta: (t, o) => vozNatural(t, o) }));

import useVozDoAssistente, { religarVozNatural } from '@/hooks/useVozDoAssistente';

/** `Audio` falso: guarda o que foi criado; `tocar` decide o que `play()` faz. */
const audios = [];
let tocar = () => Promise.resolve();
class AudioFalso {
  constructor(src) {
    this.src = src;
    this.pause = vi.fn();
    this.onended = null;
    this.onerror = null;
    audios.push(this);
  }
  play() {
    return tocar(this);
  }
}

let falado = [];
const online = Object.getOwnPropertyDescriptor(window.navigator, 'onLine');

beforeEach(() => {
  religarVozNatural();
  vozNatural.mockReset();
  audios.length = 0;
  tocar = () => Promise.resolve();
  falado = [];
  window.Audio = /** @type {any} */ (AudioFalso);
  window.SpeechSynthesisUtterance = /** @type {any} */ (
    function (t) {
      this.text = t;
    }
  );
  window.speechSynthesis = /** @type {any} */ ({
    speaking: false,
    speak: (u) => {
      falado.push(u.text);
      setTimeout(() => u.onend?.(), 0);
    },
    cancel: vi.fn(),
    getVoices: () => [{ lang: 'pt-BR', name: 'Luciana' }],
  });
});
afterEach(() => {
  delete window.SpeechSynthesisUtterance;
  delete window.speechSynthesis;
  if (online) Object.defineProperty(window.navigator, 'onLine', online);
  else delete window.navigator.onLine;
});

const montar = () => renderHook(() => useVozDoAssistente({ aoOuvir: () => undefined }));
const esperar = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('useVozDoAssistente — voz natural (D-PROD-605)', () => {
  it('toca o MP3 do servidor e só termina quando o áudio acaba; não usa a voz do aparelho', async () => {
    vozNatural.mockResolvedValue({ audio: 'SUQz', tipo: 'audio/mpeg' });
    const { result } = montar();
    let fim;
    await act(async () => {
      fim = result.current.falar('**Tem 120 cabeças** no pasto Ipê.');
    });
    expect(vozNatural).toHaveBeenCalledTimes(1);
    expect(vozNatural.mock.calls[0][0]).toBe('Tem 120 cabeças no pasto Ipê.');
    expect(vozNatural.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(audios).toHaveLength(1);
    expect(audios[0].src).toBe('data:audio/mpeg;base64,SUQz');
    expect(result.current.falando).toBe(true);
    await act(async () => {
      audios[0].onended();
      await fim;
    });
    expect(result.current.falando).toBe(false);
    expect(falado).toEqual([]);
  });

  it('sem chave no servidor: a voz do aparelho fala e a voz natural não é pedida de novo na sessão', async () => {
    vozNatural.mockRejectedValue(new ApiError(API_ERROR_CODES.ASSISTENTE_VOZ_NAO_CONFIGURADA));
    const { result } = montar();
    await act(async () => {
      await result.current.falar('Bom dia.');
    });
    expect(falado).toEqual(['Bom dia.']);
    await act(async () => {
      await result.current.falar('Boa tarde.');
    });
    expect(vozNatural).toHaveBeenCalledTimes(1);
    expect(falado).toEqual(['Bom dia.', 'Boa tarde.']);
    expect(audios).toHaveLength(0);
  });

  it('falha só desta vez (prazo, rede): esta fala vai pela voz do aparelho e a próxima tenta de novo', async () => {
    vozNatural.mockRejectedValueOnce(new ApiError(API_ERROR_CODES.ASSISTENTE_VOZ_INDISPONIVEL)).mockResolvedValueOnce({ audio: 'SUQz', tipo: 'audio/mpeg' });
    const { result } = montar();
    await act(async () => {
      await result.current.falar('Primeira.');
    });
    expect(falado).toEqual(['Primeira.']);
    let fim;
    await act(async () => {
      fim = result.current.falar('Segunda.');
    });
    expect(vozNatural).toHaveBeenCalledTimes(2);
    expect(audios).toHaveLength(1);
    await act(async () => {
      audios[0].onended();
      await fim;
    });
    expect(falado).toEqual(['Primeira.']);
  });

  it('o aparelho não deixou tocar o áudio: cai na voz do aparelho', async () => {
    vozNatural.mockResolvedValue({ audio: 'SUQz', tipo: 'audio/mpeg' });
    tocar = () => Promise.reject(Object.assign(new Error('bloqueado'), { name: 'NotAllowedError' }));
    const { result } = montar();
    await act(async () => {
      await result.current.falar('Pasto pronto.');
    });
    expect(audios).toHaveLength(1);
    expect(falado).toEqual(['Pasto pronto.']);
    expect(result.current.falando).toBe(false);
  });

  it('calar no meio do áudio para o áudio e não fala com a outra voz', async () => {
    vozNatural.mockResolvedValue({ audio: 'SUQz', tipo: 'audio/mpeg' });
    const { result } = montar();
    let fim;
    await act(async () => {
      fim = result.current.falar('Uma resposta longa.');
    });
    expect(result.current.falando).toBe(true);
    await act(async () => {
      result.current.calar();
      await fim;
    });
    expect(audios[0].pause).toHaveBeenCalled();
    expect(result.current.falando).toBe(false);
    expect(falado).toEqual([]);
  });

  it('calar enquanto o áudio ainda vem cancela o pedido e não toca nada', async () => {
    let sinal;
    vozNatural.mockImplementation(
      (_t, o) =>
        new Promise((_ok, falhar) => {
          sinal = o.signal;
          o.signal.addEventListener('abort', () => falhar(Object.assign(new Error('requisição cancelada'), { name: 'AbortError' })));
        }),
    );
    const { result } = montar();
    let fim;
    await act(async () => {
      fim = result.current.falar('Vai ser calada.');
    });
    await act(async () => {
      result.current.calar();
      await fim;
    });
    expect(sinal.aborted).toBe(true);
    expect(audios).toHaveLength(0);
    expect(falado).toEqual([]);
  });

  it('áudio pausado pelo sistema no meio: a fala acaba ali, sem repetir com a outra voz', async () => {
    vozNatural.mockResolvedValue({ audio: 'SUQz', tipo: 'audio/mpeg' });
    const { result } = montar();
    let fim;
    await act(async () => {
      fim = result.current.falar('Ligação no meio.');
    });
    await act(async () => {
      audios[0].onpause();
      await fim;
    });
    expect(result.current.falando).toBe(false);
    expect(falado).toEqual([]);
  });

  it('sem internet: nem pede a voz natural', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => false });
    const { result } = montar();
    await act(async () => {
      await result.current.falar('Sem sinal.');
    });
    expect(vozNatural).not.toHaveBeenCalled();
    expect(falado).toEqual(['Sem sinal.']);
  });

  it('fechar o chat (desmontar) para o áudio que está tocando', async () => {
    vozNatural.mockResolvedValue({ audio: 'SUQz', tipo: 'audio/mpeg' });
    const { result, unmount } = montar();
    await act(async () => {
      result.current.falar('Tchau.');
    });
    await esperar();
    expect(audios).toHaveLength(1);
    unmount();
    expect(audios[0].pause).toHaveBeenCalled();
  });
});

describe('porta da voz natural (D-PROD-605)', () => {
  it('POST /assistente/voz com só o texto, autenticado e com prazo', async () => {
    vi.resetModules();
    const nativeRequest = vi.fn().mockResolvedValue({ audio: 'SUQz', tipo: 'audio/mpeg' });
    vi.doMock('@/apis/_core/nativeHttpClient.js', () => ({ nativeRequest, nativeStream: vi.fn() }));
    const { vozNaturalDoAssistente } = await import('@/apis/assistente/assistenteNativePort.js');
    const controle = new AbortController();
    await expect(vozNaturalDoAssistente({ texto: 'Oi.' }, { signal: controle.signal })).resolves.toEqual({ audio: 'SUQz', tipo: 'audio/mpeg' });
    const [caminho, opcoes, contexto] = nativeRequest.mock.calls[0];
    expect(caminho).toBe('/assistente/voz');
    expect(opcoes).toMatchObject({ method: 'POST', body: { texto: 'Oi.' }, autenticado: true, signal: controle.signal });
    expect(opcoes.timeoutMs).toBeGreaterThan(10_000);
    expect(contexto.resource).toBe('Assistente');
    vi.doUnmock('@/apis/_core/nativeHttpClient.js');
  });
});
