/**
 * D-PROD-636 — no iPhone o som da resposta só toca se foi liberado no toque do microfone.
 */
import { describe, test, expect, vi, afterEach } from 'vitest';

import { liberarAudio, esquecerAudioLiberado, ehIOS } from '@/hooks/useVozDoAssistente';

const ua = Object.getOwnPropertyDescriptor(window.navigator, 'userAgent');
afterEach(() => {
  esquecerAudioLiberado();
  if (ua) Object.defineProperty(window.navigator, 'userAgent', ua);
  else delete window.navigator.userAgent;
  vi.restoreAllMocks();
});

const comoIphone = () => Object.defineProperty(window.navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', configurable: true });

describe('voz no iPhone (D-PROD-636/637)', () => {
  test('fora do iPhone não mexe em nada', () => {
    const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    expect(ehIOS()).toBe(false);
    liberarAudio();
    expect(play).not.toHaveBeenCalled();
  });

  test('no iPhone, o toque toca um som mudo uma vez só', () => {
    comoIphone();
    const play = vi.spyOn(window.HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
    expect(ehIOS()).toBe(true);
    liberarAudio();
    liberarAudio();
    expect(play).toHaveBeenCalledTimes(1);
  });
});
