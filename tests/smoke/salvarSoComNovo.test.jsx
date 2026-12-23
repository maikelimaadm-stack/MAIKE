/** Quem tem só "Novo" (ou só "Editar") consegue salvar o formulário: o servidor aceita novo OU salvar, editar OU salvar. */
import { it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import React from 'react';
const sessao = vi.hoisted(() => ({ usuario: null, permissoes: [] })); const rede = vi.hoisted(() => ({ chamadas: [] }));
vi.mock('@/apis/_core/nativeHttpClient.js', async (o) => ({ ...(await o()), nativeRequest: vi.fn(async (caminho, op = {}) => {
  const metodo = op.method || 'GET'; rede.chamadas.push({ metodo, caminho, body: op.body });
  if (metodo === 'GET' && caminho.startsWith('/marcas/page')) return { items: [], total: 0, limit: 50, has_more: false, next_cursor: null };
  if (metodo === 'POST') return { id: 'n', numero_marca: '1', ...op.body };
  return []; }) }));
vi.mock('@/services/mapaCacheService', () => ({ getMapaCachedData: () => Promise.resolve([]), refreshMapaCacheEntry: () => Promise.resolve([]), updateMapaCachedData: () => Promise.resolve([]), warmMapaCache: () => Promise.resolve(), CACHE_KEYS: [] }));
vi.mock('@/apis/session', async (o) => ({ ...(await o()), getCurrentUser: vi.fn(async () => sessao.usuario), listPermissoes: vi.fn(async () => sessao.permissoes) }));
beforeEach(() => { localStorage.clear(); localStorage.setItem('empresa_selecionada_id', 'empresa-smoke'); rede.chamadas.length = 0;
  sessao.usuario = { id: 'u-op', login: 'vaqueiro', email: 'vaqueiro', nome: 'V', administrador_fazenda: false, cliente_id: 'fazenda-1' };
  sessao.permissoes = [{ id: 'p', user_email: 'vaqueiro', is_admin: false, modulos_permitidos: ['suporte-mapa'], mobile_menu_ids: [], permissoes_telas: [{ modulo_id: 'suporte-mapa', tela_id: 'sup-marcas', visualizar: true, novo: true, salvar: false, editar: false, excluir: false }] }];
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); });
it('quem tem Ver e Novo em Marcas consegue salvar a marca nova (o servidor aceita)', async () => {
  const { default: Layout } = await import('@/Layout'); const { default: Marcas } = await import('@/pages/Marcas');
  const { AuthProvider } = await import('@/lib/AuthContext'); const { BootSplashProvider } = await import('@/lib/bootSplashContext');
  await act(async () => { render(<MemoryRouter initialEntries={['/marcas']}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><AuthProvider><BootSplashProvider><Routes><Route path="*" element={<Layout currentPageName="Marcas"><Marcas /></Layout>} /></Routes></BootSplashProvider></AuthProvider></QueryClientProvider></MemoryRouter>); });
  const novo = (await screen.findAllByRole('button', { name: /^novo$/i }, { timeout: 5000 }))[0];
  await act(async () => { fireEvent.click(novo); });
  const nome = await waitFor(() => { const i = document.querySelector('form input[type=text], form input:not([type])'); if (!i) throw new Error('sem campo'); return i; });
  await act(async () => { fireEvent.change(nome, { target: { value: 'NELORE' } }); });
  const salvar = screen.getAllByRole('button', { name: /salvar/i });
  await act(async () => { fireEvent.click(salvar[0]); });
  await new Promise((r) => setTimeout(r, 300));
  expect(screen.queryByText(/Você não tem permissão para/)).toBeNull();
});
it('ao salvar basta novo, editar ou salvar; as outras ações continuam exatas', async () => {
  const { acaoDoBotaoPermitida } = await import('@/lib/permissions');
  const com = (acoes) => ({ modulos_permitidos: ['suporte-mapa'], permissoes_telas: [{ modulo_id: 'suporte-mapa', tela_id: 'sup-marcas', visualizar: true, ...acoes }] });
  const pode = (acoes, acao) => acaoDoBotaoPermitida(com(acoes), 'sup-marcas', 'suporte-mapa', acao);
  expect([pode({ novo: true }, 'salvar'), pode({ editar: true }, 'salvar'), pode({ salvar: true }, 'salvar')]).toEqual([true, true, true]);
  expect([pode({}, 'salvar'), pode({ excluir: true }, 'salvar')]).toEqual([false, false]);
  expect([pode({ salvar: true }, 'novo'), pode({ salvar: true }, 'editar'), pode({ novo: true }, 'editar'), pode({ novo: true, editar: true, salvar: true }, 'excluir')]).toEqual([false, false, false, false]);
});
