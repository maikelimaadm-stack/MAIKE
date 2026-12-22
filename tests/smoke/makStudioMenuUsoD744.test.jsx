/** D-PROD-744 — os módulos criados no menu: só os que o servidor diz que a pessoa usa, cada um com o próprio endereço. */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_MENU, comModulosCriados, findMenuItemByUrl, getPermissionModules, urlDoModuloCriado } from '@/lib/menuConfig';
import { createPageUrl } from '@/utils';

const MODULOS = [
  { id: 'd1', tipo: 'modulo', versao: 1, acoes: ['visualizar'], documento: { nome: 'Saída de madeira', nome_plural: 'Saídas de madeira' } },
  { id: 'd2', tipo: 'modulo', versao: 1, acoes: ['visualizar'], documento: { nome: 'Checklist de máquina' } },
  { id: 'd3', tipo: 'aplicativo', versao: 1, acoes: ['visualizar'], documento: { nome: 'Aplicativo da madeira' } },
];
const quem = vi.hoisted(() => ({ atual: /** @type {any} */ (null), pedidos: /** @type {string[]} */ ([]) }));
vi.mock('@/apis/_core/nativeHttpClient.js', () => ({ nativeRequest: vi.fn(async (/** @type {string} */ caminho) => { quem.pedidos.push(caminho); return caminho.startsWith('/studio/disponiveis') ? { definicoes: MODULOS } : []; }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCurrentUser: async () => quem.atual, getCachedUser: () => quem.atual }));
vi.mock('@/services/mapaCacheService', () => ({ getMapaCachedData: async () => [], refreshMapaCacheEntry: async () => [], updateMapaCachedData: async () => [], warmMapaCache: async () => undefined, CACHE_KEYS: [] }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'e1', apelido: 'Retiro' }] }));

const Endereco = () => <output data-testid="endereco">{useLocation().search}</output>;
const abrir = async (usuario, endereco) => {
  quem.atual = { id: 'u1', login: 'dono', nome: 'Dono', ...usuario };
  const { default: Layout } = await import('@/Layout');
  const { AuthProvider } = await import('@/lib/AuthContext');
  const { BootSplashProvider } = await import('@/lib/bootSplashContext');
  await act(async () => {
    render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuthProvider><BootSplashProvider><Layout currentPageName="ModuloCriado"><div>tela</div></Layout><Endereco /></BootSplashProvider></AuthProvider></QueryClientProvider></MemoryRouter>);
  });
};
beforeEach(() => {
  localStorage.clear(); quem.pedidos.length = 0;
  localStorage.setItem('empresa_selecionada_id', 'e1'); localStorage.setItem('empresa_selecionada_cliente_id', 'c1');
  window.matchMedia = /** @type {any} */ ((q) => { const min = /min-width:\s*(\d+)/.exec(q)?.[1]; const max = /max-width:\s*(\d+)/.exec(q)?.[1]; return { matches: (!min || 1280 >= Number(min)) && (!max || 1280 <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }; });
});
afterEach(cleanup);

describe('Módulos criados no menu', () => {
  it('mostra os módulos (não os aplicativos), marca o que está aberto e diz o nome dele no topo', async () => {
    await abrir({ administrador_fazenda: true, mak_studio: true }, '/modulocriado?m=d1');
    const menu = await screen.findByTestId('menu-lateral');
    const aberto = await waitFor(() => within(menu).getByText('Saídas de madeira'));
    expect(aberto.closest('a')).toHaveAttribute('aria-current', 'page');
    expect(within(menu).getByText('Checklist de máquina').closest('a')).toHaveAttribute('href', '/modulocriado?m=d2');
    expect(within(menu).getByText('Checklist de máquina').closest('a')).not.toHaveAttribute('aria-current');
    expect(within(menu).queryByText('Aplicativo da madeira')).toBeNull();
    expect(screen.getByTestId('topo-tela')).toHaveTextContent('Saídas de madeira');
    expect(screen.getByText('tela')).toBeInTheDocument();
  });
  it('na versão em teste, clicar no módulo sai do teste; na de verdade, o clique repetido não faz nada', async () => {
    const { deveBloquearCliqueMenu } = await import('@/lib/menuNavigation');
    expect(deveBloquearCliqueMenu('/modulocriado?m=d1', '/modulocriado?m=d1', null)).toBe(true);
    await abrir({ administrador_fazenda: true, mak_studio: true }, '/modulocriado?m=d1&teste=1');
    const menu = await screen.findByTestId('menu-lateral');
    const item = await waitFor(() => within(menu).getByText('Saídas de madeira'));
    await act(async () => { fireEvent.click(item.closest('a')); });
    expect(screen.getByTestId('endereco')).toHaveTextContent('?m=d1');
    expect(screen.getByTestId('endereco')).not.toHaveTextContent('teste');
  });
  it('sem a chave do servidor, não pergunta nem mostra', async () => {
    await abrir({ administrador_fazenda: true }, '/modulocriado?m=d1');
    const menu = await screen.findByTestId('menu-lateral');
    expect(within(menu).queryByText('Módulos criados')).toBeNull();
    expect(quem.pedidos.some((c) => c.startsWith('/studio/'))).toBe(false);
  });
  it('sem módulo o menu é o de sempre; com módulo, o grupo entra antes da Administração e não vira linha em Permissões', () => {
    expect(comModulosCriados(DEFAULT_MENU, [])).toBe(DEFAULT_MENU);
    const menu = comModulosCriados(DEFAULT_MENU, MODULOS.slice(0, 2));
    expect(menu.map((m) => m.id).slice(-2)).toEqual(['modulos-criados', 'administracao']);
    expect(findMenuItemByUrl(menu, urlDoModuloCriado('d2'))).toMatchObject({ title: 'Checklist de máquina' });
    expect(createPageUrl(urlDoModuloCriado('d2'))).toBe('/modulocriado?m=d2');
    expect(getPermissionModules().some((m) => m.id === 'modulos-criados')).toBe(false);
  });
});
