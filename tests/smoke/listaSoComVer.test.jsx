/** Quem só pode ver usa filtro, pesquisa, colunas e a fila da Sincronização: são da lista e do aparelho, não do cadastro. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import CadastroSearchPill from '@/components/cadastro/base1/CadastroSearchPill';
import ConfiguracaoColunasB1Dialog from '@/components/cadastro/base1/ConfiguracaoColunasB1Dialog';
import ConfirmDialog from '@/components/common/ConfirmDialog';

const sessao = vi.hoisted(() => ({ usuario: /** @type {any} */ (null), permissoes: /** @type {any[]} */ ([]) }));
const MARCAS = [{ id: 'm1', numero_marca: '1', nome: 'NELORE', ativo: true }, { id: 'm2', numero_marca: '2', nome: 'TORTUGA', ativo: true }];
vi.mock('@/apis/_core/nativeHttpClient.js', async (o) => ({
  .../** @type {any} */ (await o()),
  nativeRequest: vi.fn(async (/** @type {string} */ caminho) => (caminho.startsWith('/marcas') ? { items: MARCAS, total: 2, limit: 50, has_more: false, next_cursor: null } : [])),
}));
vi.mock('@/services/mapaCacheService', () => ({ getMapaCachedData: () => Promise.resolve([]), refreshMapaCacheEntry: () => Promise.resolve([]), updateMapaCachedData: () => Promise.resolve([]), warmMapaCache: () => Promise.resolve(), CACHE_KEYS: [] }));
vi.mock('@/apis/session', async (o) => ({ .../** @type {any} */ (await o()), getCurrentUser: vi.fn(async () => sessao.usuario), listPermissoes: vi.fn(async () => sessao.permissoes) }));

const matchMediaOriginal = window.matchMedia;
const celular = (/** @type {boolean} */ ligado) => {
  window.matchMedia = /** @type {any} */ ((/** @type {string} */ q) => ({ matches: ligado && /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
};
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('empresa_selecionada_id', 'empresa-smoke');
  sessao.usuario = { id: 'u-op', login: 'vaqueiro', email: 'vaqueiro', nome: 'V', administrador_fazenda: false, cliente_id: 'fazenda-1' };
  sessao.permissoes = [{ id: 'p', user_email: 'vaqueiro', is_admin: false, modulos_permitidos: ['suporte-mapa'], mobile_menu_ids: [], permissoes_telas: [{ modulo_id: 'suporte-mapa', tela_id: 'sup-marcas', visualizar: true }] }];
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  window.matchMedia = matchMediaOriginal;
  vi.unstubAllGlobals();
});
const abrir = async () => {
  const { default: Layout } = await import('@/Layout');
  const { default: Marcas } = await import('@/pages/Marcas');
  const { AuthProvider } = await import('@/lib/AuthContext');
  const { BootSplashProvider } = await import('@/lib/bootSplashContext');
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/marcas']}>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
          <AuthProvider><BootSplashProvider><Layout currentPageName="Marcas"><Marcas /></Layout></BootSplashProvider></AuthProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
  });
  await screen.findAllByText('TORTUGA', {}, { timeout: 5000 });
};
const semAviso = () => expect(screen.queryByText(/Você não tem permissão para/)).toBeNull();
/** O botão está numa área em que a trava por rótulo não vale? */
const livre = (/** @type {Element} */ el) => Boolean(el.closest('[data-permissao-explicita]'));

describe('quem só vê', () => {
  it('o ✓ da pesquisa e "Remover coluna" não pedem permissão', async () => {
    celular(false);
    const aplicar = vi.fn();
    render(<CadastroSearchPill value="NEL" onChange={() => {}} onApply={aplicar} suggestions={[]} />);
    fireEvent.focus(screen.getByRole('textbox'));
    expect(livre(screen.getByRole('button', { name: 'Confirmar' }))).toBe(true);
    render(<ConfiguracaoColunasB1Dialog open onFechar={() => {}} onAplicar={() => {}} onRestaurar={() => {}} colunas={[{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]} ocultas={[]} />);
    expect(livre(screen.getByRole('button', { name: 'Remover coluna selecionada' }))).toBe(true);
  });
  it('celular, na tela de verdade: "Adicionar filtro" abre a lista de filtros', async () => {
    celular(true);
    await abrir();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Filtros' })); });
    await act(async () => { fireEvent.click(await screen.findByRole('button', { name: 'Adicionar filtro' })); });
    semAviso();
    expect(screen.queryByRole('button', { name: 'Adicionar filtro' })).toBeNull(); // saiu do menu para a lista
  });
  it('a fila da Sincronização: a janela inteira é do aparelho', () => {
    expect(readFileSync('src/components/offline/DadosOffline.jsx', 'utf8')).toMatch(/className="mk-sinc" data-permissao-explicita=""/);
  });
  it('o pedido de confirmação não é conferido de novo pelo rótulo', () => {
    render(<ConfirmDialog open variant="destructive" />);
    expect(livre(screen.getByRole('button', { name: 'Excluir' }))).toBe(true);
  });
});
