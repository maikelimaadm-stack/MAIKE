/**
 * Site institucional em `/` (para quem não entrou no navegador comum), login em `/entrar`
 * e app nativo / PWA instalado sem site. Monta o `App` real com o `AuthContext` simulado.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';

const mockAuth = vi.hoisted(() => ({ estado: {} }));

vi.mock('@/lib/AuthContext', () => ({
  AuthProvider: ({ children }) => <>{children}</>,
  useAuth: () => ({
    isLoadingAuth: false,
    isLoadingPublicSettings: false,
    authError: null,
    isAuthenticated: false,
    sessionValidationError: null,
    entrar: vi.fn(),
    revalidarSessao: vi.fn(),
    encerrarValidacaoEIrParaLogin: vi.fn(),
    logout: vi.fn(),
    clienteId: null,
    ...mockAuth.estado,
  }),
}));

import App from '@/App';

/** Coloca a URL de teste (jsdom) no caminho pedido, sem recarregar a página. */
const irPara = (caminho) => window.history.replaceState({}, '', caminho);

const montarEm = async (caminho, estado = {}) => {
  irPara(caminho);
  mockAuth.estado = estado;
  return render(<App />);
};

const modoNativo = (ativo) => {
  if (ativo) window.Capacitor = { isNativePlatform: () => true };
  else delete window.Capacitor;
};

const modoPwa = (ativo) => {
  window.matchMedia = (consulta) => ({
    matches: ativo && consulta === '(display-mode: standalone)',
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  });
};

beforeEach(() => {
  window.localStorage.clear();
  modoNativo(false);
  modoPwa(false);
});

afterEach(() => {
  modoNativo(false);
  delete window.matchMedia;
  mockAuth.estado = {};
  irPara('/');
});

describe('SITE — / para quem não entrou no navegador comum', () => {
  it('SITE-01 mostra a apresentação e os botões Entrar e Fale conosco', async () => {
    await montarEm('/');

    expect(await screen.findByRole('heading', { level: 1, name: /fazenda inteira/i })).toBeInTheDocument();
    expect(screen.getByText(/rebanho, o mapa de pastagens, o estoque e o financeiro/)).toBeInTheDocument();

    // "Entrar" aparece no cabeçalho e no botão da apresentação: os dois levam a /entrar.
    const entrares = screen.getAllByRole('link', { name: 'Entrar' });
    expect(entrares.length).toBe(2);
    for (const entrar of entrares) expect(entrar.getAttribute('href')).toBe('/entrar');
    const suporte = screen.getByRole('link', { name: 'Fale conosco' });
    expect(suporte.getAttribute('href')).toBe('/suporte');

    // A tela de login não aparece em `/`.
    expect(screen.queryByText('Bem-vindo de volta')).toBeNull();
    expect(screen.queryByLabelText('Usuário')).toBeNull();
  });

  it('SITE-02 o cabeçalho tem Início, Privacidade, Termos, Suporte e Entrar, e NÃO tem Excluir conta', async () => {
    await montarEm('/');

    const menu = await screen.findByRole('navigation', { name: 'Menu do site' });
    for (const rotulo of ['Início', 'Privacidade', 'Termos', 'Suporte', 'Entrar']) {
      expect(within(menu).getByRole('link', { name: rotulo })).toBeInTheDocument();
    }
    expect(within(menu).queryByText('Excluir conta')).toBeNull();
    expect(document.querySelector('header a[href="/excluir-conta"]')).toBeNull();
  });

  it('SITE-03 o rodapé tem os links legais e um "Excluir conta" discreto', async () => {
    await montarEm('/');

    const rodape = await screen.findByRole('navigation', { name: 'Links do rodapé' });
    expect(within(rodape).getByRole('link', { name: 'Privacidade' }).getAttribute('href')).toBe('/privacidade');
    expect(within(rodape).getByRole('link', { name: 'Termos' }).getAttribute('href')).toBe('/termos');
    expect(within(rodape).getByRole('link', { name: 'Suporte' }).getAttribute('href')).toBe('/suporte');

    const excluir = document.querySelector('footer a[href="/excluir-conta"]');
    expect(excluir).toBeTruthy();
    expect(excluir.textContent).toBe('Excluir conta');
    expect(new RegExp(`© ${new Date().getFullYear()} MAK Gestão`).test(document.querySelector('footer').textContent)).toBe(true);
  });

  it('SITE-04 o site fica num contêiner próprio com rolagem (não depende do overflow do app)', async () => {
    await montarEm('/');

    const caixa = await screen.findByTestId('layout-site');
    expect(caixa.className).toContain('fixed');
    expect(caixa.className).toContain('overflow-y-auto');
  });
});

describe('SITE — app nativo e PWA instalado nunca mostram o site', () => {
  it('SITE-05 no Capacitor, / deslogado mostra o login', async () => {
    modoNativo(true);
    await montarEm('/');

    expect(await screen.findByLabelText('Usuário')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /fazenda inteira/i })).toBeNull();
  });

  it('SITE-06 no PWA instalado (standalone), / deslogado mostra o login', async () => {
    modoPwa(true);
    await montarEm('/');

    expect(await screen.findByLabelText('Usuário')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /fazenda inteira/i })).toBeNull();
  });
});

describe('SITE — /entrar e o estado de sessão', () => {
  it('SITE-07 /entrar mostra o login, com Privacidade, Termos e Suporte e SEM Excluir conta', async () => {
    await montarEm('/entrar');

    expect(await screen.findByRole('heading', { name: 'Bem-vindo de volta' })).toBeInTheDocument();
    const legais = screen.getByRole('navigation', { name: 'Documentos legais' });
    expect(within(legais).getByText('Privacidade')).toBeInTheDocument();
    expect(within(legais).getByText('Termos')).toBeInTheDocument();
    expect(within(legais).getByText('Suporte')).toBeInTheDocument();
    expect(within(legais).queryByText('Excluir conta')).toBeNull();
    expect(screen.queryByRole('heading', { level: 1, name: /fazenda inteira/i })).toBeNull();
  });

  it('SITE-08 /entrar com a sessão já aberta vai para a abertura do sistema, não para o login', async () => {
    await montarEm('/entrar', { isAuthenticated: true });

    expect(await screen.findByTestId('tela-inicio', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByLabelText('Usuário')).toBeNull();
  });

  it('SITE-09 / com sessão aberta continua indo para o sistema, não para o site', async () => {
    await montarEm('/', { isAuthenticated: true });

    expect(await screen.findByTestId('tela-inicio', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /fazenda inteira/i })).toBeNull();
  });

  it('SITE-10 / com a validação de sessão indisponível NÃO mostra o site', async () => {
    await montarEm('/', { sessionValidationError: 'Serviço de dados indisponível no momento.' });

    expect(await screen.findByText('Não foi possível validar sua sessão.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: /fazenda inteira/i })).toBeNull();
  });

  it('SITE-11 / enquanto a sessão carrega NÃO mostra o site (sem piscar)', async () => {
    await montarEm('/', { isLoadingAuth: true });

    expect(screen.queryByRole('heading', { level: 1, name: /fazenda inteira/i })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Fale conosco' })).toBeNull();
  });
});
