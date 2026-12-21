/**
 * Localização com a mesma interface de navigator.geolocation (src/lib/nativo/localizacaoNativa.js).
 *
 * No app (iPhone e Android) a posição vem do plugin @capacitor/geolocation, e navigator.geolocation NÃO é chamado
 * (no WKWebView ele mostra o pedido com "localhost"). Na web, delega a navigator.geolocation com os mesmos argumentos.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const cap = vi.hoisted(() => ({ isNativePlatform: vi.fn(() => true) }));
const geo = vi.hoisted(() => ({
  getCurrentPosition: vi.fn(),
  watchPosition: vi.fn(),
  clearWatch: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({ Capacitor: cap }));
vi.mock('@capacitor/geolocation', () => ({ Geolocation: geo }));

import { localizacaoNativa, localizacaoDisponivel } from '@/lib/nativo/localizacaoNativa.js';

const posicaoDoPlugin = (lat = -15.5, lng = -59.25) => ({
  timestamp: 1_700_000_000_000,
  coords: {
    latitude: lat,
    longitude: lng,
    accuracy: 6,
    altitude: null,
    altitudeAccuracy: null,
    speed: 1.2,
    heading: 90,
    magneticHeading: null,
    trueHeading: null,
    headingAccuracy: null,
    course: null,
  },
});

const OPCOES = { enableHighAccuracy: true, timeout: 20_000, maximumAge: 3_000 };

/** Espera as microtarefas pendentes (promises do plugin mockado). */
const esperar = () => new Promise((r) => setTimeout(r, 0));

let geoWeb;
const instalarNavigatorGeolocation = () => {
  geoWeb = {
    getCurrentPosition: vi.fn(),
    watchPosition: vi.fn(() => 42),
    clearWatch: vi.fn(),
  };
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: geoWeb });
};

beforeEach(() => {
  cap.isNativePlatform.mockImplementation(() => true);
  geo.getCurrentPosition.mockImplementation(() => Promise.resolve(posicaoDoPlugin()));
  geo.watchPosition.mockImplementation(() => Promise.resolve('cb-1'));
  geo.clearWatch.mockImplementation(() => Promise.resolve());
  instalarNavigatorGeolocation();
});

afterEach(() => {
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });
});

describe('localizacaoNativa — no app (iOS e Android)', () => {
  it('LN-01 localizacaoDisponivel é true no app, mesmo sem navigator.geolocation', () => {
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });
    expect(localizacaoDisponivel()).toBe(true);
  });

  it('LN-02 getCurrentPosition usa o plugin, devolve o formato GeolocationPosition e repassa as opções', async () => {
    const sucesso = vi.fn();
    const erro = vi.fn();
    localizacaoNativa.getCurrentPosition(sucesso, erro, OPCOES);
    await esperar();

    expect(geo.getCurrentPosition).toHaveBeenCalledWith(OPCOES);
    expect(erro).not.toHaveBeenCalled();
    expect(sucesso).toHaveBeenCalledTimes(1);
    const pos = sucesso.mock.calls[0][0];
    expect(pos.timestamp).toBe(1_700_000_000_000);
    expect(pos.coords).toMatchObject({ latitude: -15.5, longitude: -59.25, accuracy: 6, heading: 90, speed: 1.2 });
  });

  it('LN-03 NÃO chama navigator.geolocation no app (nem na leitura, nem no watch, nem no clearWatch)', async () => {
    localizacaoNativa.getCurrentPosition(vi.fn(), vi.fn(), OPCOES);
    const id = localizacaoNativa.watchPosition(vi.fn(), vi.fn(), OPCOES);
    localizacaoNativa.clearWatch(id);
    await esperar();
    expect(geoWeb.getCurrentPosition).not.toHaveBeenCalled();
    expect(geoWeb.watchPosition).not.toHaveBeenCalled();
    expect(geoWeb.clearWatch).not.toHaveBeenCalled();
  });

  it.each([
    ['0003', 1, 'permissão negada'],
    ['0008', 1, 'permissão restrita'],
    ['0002', 2, 'posição indisponível'],
    ['0007', 2, 'serviços desligados'],
    ['0009', 2, 'pedido para ligar localização negado'],
    ['0014', 2, 'erro de Google Play Services'],
    ['0016', 2, 'erro de configuração de localização'],
    ['0018', 2, 'manifesto sem permissão'],
    ['0010', 3, 'tempo esgotado'],
    ['0099', 2, 'código desconhecido'],
  ])('LN-04 erro OS-PLUG-GLOC-%s (%s) vira code %i', async (codigo, codeEsperado) => {
    geo.getCurrentPosition.mockImplementation(() => Promise.reject({ code: `OS-PLUG-GLOC-${codigo}`, message: 'x' }));
    const erro = vi.fn();
    const sucesso = vi.fn();
    localizacaoNativa.getCurrentPosition(sucesso, erro, OPCOES);
    await esperar();
    expect(sucesso).not.toHaveBeenCalled();
    expect(erro).toHaveBeenCalledTimes(1);
    expect(erro.mock.calls[0][0].code).toBe(codeEsperado);
    expect(erro.mock.calls[0][0]).toMatchObject({ PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
  });

  it('LN-05 erro sem código do plugin (exceção comum) vira code 2 e vai para o callback de erro', async () => {
    geo.getCurrentPosition.mockImplementation(() => Promise.reject(new Error('quebrou')));
    const erro = vi.fn();
    localizacaoNativa.getCurrentPosition(vi.fn(), erro, OPCOES);
    await esperar();
    expect(erro).toHaveBeenCalledTimes(1);
    expect(erro.mock.calls[0][0].code).toBe(2);
    expect(geoWeb.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('LN-06 o plugin lançando de forma síncrona vai para o callback de erro, sem cair no navigator', () => {
    geo.getCurrentPosition.mockImplementation(() => { throw new Error('sync'); });
    const erro = vi.fn();
    expect(() => localizacaoNativa.getCurrentPosition(vi.fn(), erro, OPCOES)).not.toThrow();
    return esperar().then(() => {
      expect(erro).toHaveBeenCalledTimes(1);
      expect(geoWeb.getCurrentPosition).not.toHaveBeenCalled();
    });
  });

  it('LN-07 erro do callback do chamador não vira promise rejeitada sem tratamento', async () => {
    const consoleErro = vi.spyOn(console, 'error').mockImplementation(() => {});
    const naoTratada = vi.fn();
    process.on('unhandledRejection', naoTratada);
    try {
      localizacaoNativa.getCurrentPosition(() => { throw new Error('bug do chamador'); }, vi.fn(), OPCOES);
      await esperar();
      expect(naoTratada).not.toHaveBeenCalled();
      expect(consoleErro).toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', naoTratada);
    }
  });

  it('LN-08 watchPosition devolve um id na hora, entrega posições no formato GeolocationPosition e repassa as opções', async () => {
    const sucesso = vi.fn();
    const erro = vi.fn();
    const id = localizacaoNativa.watchPosition(sucesso, erro, OPCOES);
    expect(typeof id).toBe('number');
    expect(geo.watchPosition).toHaveBeenCalledWith(OPCOES, expect.any(Function));
    await esperar();

    const aoReceber = geo.watchPosition.mock.calls[0][1];
    aoReceber(posicaoDoPlugin(-16, -58));
    expect(sucesso).toHaveBeenCalledTimes(1);
    expect(sucesso.mock.calls[0][0].coords).toMatchObject({ latitude: -16, longitude: -58 });
    expect(erro).not.toHaveBeenCalled();
  });

  it('LN-09 erro do watch do plugin vai para o callback de erro com o code certo', async () => {
    const erro = vi.fn();
    localizacaoNativa.watchPosition(vi.fn(), erro, OPCOES);
    await esperar();
    const aoReceber = geo.watchPosition.mock.calls[0][1];
    aoReceber(null, { code: 'OS-PLUG-GLOC-0010', message: 'tempo' });
    aoReceber(null, { code: 'OS-PLUG-GLOC-0003', message: 'negado' });
    expect(erro.mock.calls.map((c) => c[0].code)).toEqual([3, 1]);
  });

  it('LN-10 clearWatch chamado ANTES de o CallbackID chegar: limpa assim que ele chega, e nenhum callback depois', async () => {
    let resolverId;
    geo.watchPosition.mockImplementation(() => new Promise((r) => { resolverId = r; }));
    const sucesso = vi.fn();
    const erro = vi.fn();
    const id = localizacaoNativa.watchPosition(sucesso, erro, OPCOES);
    localizacaoNativa.clearWatch(id);
    expect(geo.clearWatch).not.toHaveBeenCalled();

    resolverId('cb-tardio');
    await esperar();
    expect(geo.clearWatch).toHaveBeenCalledTimes(1);
    expect(geo.clearWatch).toHaveBeenCalledWith({ id: 'cb-tardio' });

    const aoReceber = geo.watchPosition.mock.calls[0][1];
    aoReceber(posicaoDoPlugin());
    aoReceber(null, { code: 'OS-PLUG-GLOC-0010' });
    expect(sucesso).not.toHaveBeenCalled();
    expect(erro).not.toHaveBeenCalled();
  });

  it('LN-11 depois de clearWatch (com CallbackID já recebido), nenhum callback é chamado', async () => {
    const sucesso = vi.fn();
    const erro = vi.fn();
    const id = localizacaoNativa.watchPosition(sucesso, erro, OPCOES);
    await esperar();
    const aoReceber = geo.watchPosition.mock.calls[0][1];
    localizacaoNativa.clearWatch(id);
    expect(geo.clearWatch).toHaveBeenCalledWith({ id: 'cb-1' });

    aoReceber(posicaoDoPlugin());
    aoReceber(null, { code: 'OS-PLUG-GLOC-0003' });
    expect(sucesso).not.toHaveBeenCalled();
    expect(erro).not.toHaveBeenCalled();
  });

  it('LN-12 se o plugin falhar ao iniciar o watch, chama o callback de erro e não deixa o id ativo', async () => {
    geo.watchPosition.mockImplementation(() => Promise.reject({ code: 'OS-PLUG-GLOC-0003' }));
    const erro = vi.fn();
    const sucesso = vi.fn();
    const id = localizacaoNativa.watchPosition(sucesso, erro, OPCOES);
    await esperar();
    expect(erro).toHaveBeenCalledTimes(1);
    expect(erro.mock.calls[0][0].code).toBe(1);
    expect(() => localizacaoNativa.clearWatch(id)).not.toThrow();
    expect(geo.clearWatch).not.toHaveBeenCalled();
    expect(geoWeb.watchPosition).not.toHaveBeenCalled();
  });

  it('LN-13 o watch síncrono que lança vai para o callback de erro', async () => {
    geo.watchPosition.mockImplementation(() => { throw new Error('sync'); });
    const erro = vi.fn();
    localizacaoNativa.watchPosition(vi.fn(), erro, OPCOES);
    await esperar();
    expect(erro).toHaveBeenCalledTimes(1);
    expect(geoWeb.watchPosition).not.toHaveBeenCalled();
  });

  it('LN-14 ids de watches diferentes são independentes', async () => {
    geo.watchPosition
      .mockImplementationOnce(() => Promise.resolve('cb-a'))
      .mockImplementationOnce(() => Promise.resolve('cb-b'));
    const a = localizacaoNativa.watchPosition(vi.fn(), vi.fn(), OPCOES);
    const b = localizacaoNativa.watchPosition(vi.fn(), vi.fn(), OPCOES);
    expect(a).not.toBe(b);
    await esperar();
    localizacaoNativa.clearWatch(a);
    expect(geo.clearWatch).toHaveBeenCalledTimes(1);
    expect(geo.clearWatch).toHaveBeenCalledWith({ id: 'cb-a' });
  });
});

describe('localizacaoNativa — na web', () => {
  beforeEach(() => {
    cap.isNativePlatform.mockImplementation(() => false);
  });

  it('LN-15 localizacaoDisponivel depende de navigator.geolocation existir', () => {
    expect(localizacaoDisponivel()).toBe(true);
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: undefined });
    expect(localizacaoDisponivel()).toBe(false);
  });

  it('LN-16 getCurrentPosition delega a navigator.geolocation com os mesmos argumentos e não usa o plugin', () => {
    const sucesso = vi.fn();
    const erro = vi.fn();
    localizacaoNativa.getCurrentPosition(sucesso, erro, OPCOES);
    expect(geoWeb.getCurrentPosition).toHaveBeenCalledWith(sucesso, erro, OPCOES);
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
  });

  it('LN-17 watchPosition e clearWatch delegam a navigator.geolocation', () => {
    const sucesso = vi.fn();
    const erro = vi.fn();
    const id = localizacaoNativa.watchPosition(sucesso, erro, OPCOES);
    expect(geoWeb.watchPosition).toHaveBeenCalledWith(sucesso, erro, OPCOES);
    expect(id).toBe(42);
    localizacaoNativa.clearWatch(id);
    expect(geoWeb.clearWatch).toHaveBeenCalledWith(42);
    expect(geo.watchPosition).not.toHaveBeenCalled();
    expect(geo.clearWatch).not.toHaveBeenCalled();
  });
});
