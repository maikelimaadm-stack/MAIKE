/** D-PROD-743 — o MAK Studio no menu (só administrador, e só com a chave do servidor) e o nome do que está aberto no topo. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPermissionModules } from '@/lib/menuConfig';

const quem = vi.hoisted(() => ({ atual: /** @type {any} */ (null), largura: 1280 }));
vi.mock('@/apis/_core/nativeHttpClient.js', () => ({ nativeRequest: vi.fn(async () => []) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCurrentUser: async () => quem.atual, getCachedUser: () => quem.atual }));
vi.mock('@/services/mapaCacheService', () => ({ getMapaCachedData: async () => [], refreshMapaCacheEntry: async () => [], updateMapaCachedData: async () => [], warmMapaCache: async () => undefined, CACHE_KEYS: [] }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'e1', apelido: 'Retiro' }, { id: 'e2', apelido: 'Boa Vista' }] }));

const voltar = vi.fn();
const abrir = async (usuario, { migalha = '', largura = 1280 } = {}) => {
  quem.atual = { id: 'u1', login: 'dono', nome: 'Dono', ...usuario };
  quem.largura = largura;
  const { default: Layout } = await import('@/Layout');
  const { AuthProvider } = await import('@/lib/AuthContext');
  const { BootSplashProvider } = await import('@/lib/bootSplashContext');
  const { usePublishMobileShell } = await import('@/lib/mobileShellContext');
  const Pagina = () => { usePublishMobileShell(migalha ? { editing: false, migalha, subtitle: 'Rascunho', onBack: voltar } : null); return <div>tela</div>; };
  await act(async () => {
    render(<MemoryRouter initialEntries={['/makstudio']}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthProvider><BootSplashProvider><Layout currentPageName="MakStudio"><Pagina /></Layout></BootSplashProvider></AuthProvider></QueryClientProvider></MemoryRouter>);
  });
};
beforeEach(() => {
  localStorage.clear(); voltar.mockClear();
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || quem.largura >= Number(min)) && (!max || quem.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
});
afterEach(cleanup);

describe('MAK Studio no menu', () => {
  it('aparece em Administração só com a chave do servidor', async () => {
    await abrir({ administrador_fazenda: true, mak_studio: true });
    const menu = await screen.findByTestId('menu-lateral');
    await waitFor(() => expect(within(menu).getByText('MAK Studio')).toBeInTheDocument());
    expect(within(menu).getByText('Construir')).toBeInTheDocument();
  });
  it.each([['administrador sem a chave', { administrador_fazenda: true }], ['quem não é administrador', { administrador_fazenda: false, mak_studio: true }]])('não aparece nem abre para %s', async (_n, usuario) => {
    await abrir(usuario);
    await waitFor(() => expect(screen.queryByText('tela')).toBeNull());
    expect(within(screen.getByTestId('menu-lateral')).queryByText('MAK Studio')).toBeNull();
  });
  it('não é oferecido na tela de Permissões', () => {
    expect(getPermissionModules().flatMap((m) => m.pages.map((p) => p.id))).not.toContain('adm-mak-studio');
  });
});

describe('o que está aberto, no topo', () => {
  it('computador: o nome da tela volta para a lista e o do módulo vem depois', async () => {
    await abrir({ administrador_fazenda: true, mak_studio: true }, { migalha: 'Saída de madeira' });
    expect(await screen.findByTestId('topo-migalha')).toHaveTextContent('Saída de madeira');
    fireEvent.click(screen.getByTestId('topo-tela'));
    expect(voltar).toHaveBeenCalledTimes(1);
  });
  it('celular: o nome do módulo e a situação, sem abrir a troca de fazenda', async () => {
    await abrir({ administrador_fazenda: true, mak_studio: true }, { migalha: 'Saída de madeira', largura: 390 });
    const titulo = await waitFor(() => { const b = document.querySelector('[data-topo-toque]') ?? document.querySelector('.mk-mobile-header, header'); expect(b).not.toBeNull(); return /** @type {HTMLElement} */ (b); });
    expect(titulo.closest('header') ?? titulo).toHaveTextContent('Saída de madeira');
    expect(titulo.closest('header') ?? titulo).toHaveTextContent('Rascunho');
  });
});
