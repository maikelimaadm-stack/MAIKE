/**
 * Decisão do site na raiz: navegador comum sim; app nativo, PWA instalado, sessão em
 * carregamento ou validação indisponível, não.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { estaNoPwaInstalado, ehContextoDoApp, deveMostrarSiteInstitucional } from '@/lib/site/ehContextoDoApp';

const janelaCom = ({ standalone, matches } = {}) => ({
  navigator: standalone === undefined ? {} : { standalone },
  matchMedia: (consulta) => ({ matches: Boolean(matches) && consulta === '(display-mode: standalone)' }),
});

afterEach(() => {
  delete window.Capacitor;
});

describe('estaNoPwaInstalado', () => {
  it('display-mode standalone é PWA instalado', () => {
    expect(estaNoPwaInstalado(janelaCom({ matches: true }))).toBe(true);
  });

  it('iOS com navigator.standalone é PWA instalado', () => {
    expect(estaNoPwaInstalado(janelaCom({ standalone: true }))).toBe(true);
  });

  it('navegador comum não é PWA instalado', () => {
    expect(estaNoPwaInstalado(janelaCom({ matches: false, standalone: false }))).toBe(false);
  });

  it('sem matchMedia (ambiente sem janela de navegador) não quebra', () => {
    expect(estaNoPwaInstalado({ navigator: {} })).toBe(false);
    expect(estaNoPwaInstalado(undefined)).toBe(false);
  });
});

describe('ehContextoDoApp', () => {
  it('Capacitor nativo conta como app', () => {
    window.Capacitor = { isNativePlatform: () => true };
    expect(ehContextoDoApp(janelaCom({ matches: false }))).toBe(true);
  });

  it('navegador comum, sem Capacitor, não é app', () => {
    expect(ehContextoDoApp(janelaCom({ matches: false }))).toBe(false);
  });
});

describe('deveMostrarSiteInstitucional', () => {
  const base = { caminho: '/', autenticado: false, carregando: false, erroDeSessao: null, doApp: false };

  it('/ deslogado no navegador comum mostra o site', () => {
    expect(deveMostrarSiteInstitucional(base)).toBe(true);
  });

  it('só a raiz: /entrar e as outras rotas não mostram o site', () => {
    expect(deveMostrarSiteInstitucional({ ...base, caminho: '/entrar' })).toBe(false);
    expect(deveMostrarSiteInstitucional({ ...base, caminho: '/mapageral' })).toBe(false);
  });

  it('logado não vê o site', () => {
    expect(deveMostrarSiteInstitucional({ ...base, autenticado: true })).toBe(false);
  });

  it('enquanto carrega, não mostra (não pisca o site para quem já entrou)', () => {
    expect(deveMostrarSiteInstitucional({ ...base, carregando: true })).toBe(false);
  });

  it('com erro de validação de sessão, não mostra (a tela de indisponibilidade ganha)', () => {
    expect(deveMostrarSiteInstitucional({ ...base, erroDeSessao: 'Serviço indisponível.' })).toBe(false);
  });

  it('no app ou PWA instalado, não mostra', () => {
    expect(deveMostrarSiteInstitucional({ ...base, doApp: true })).toBe(false);
  });
});
