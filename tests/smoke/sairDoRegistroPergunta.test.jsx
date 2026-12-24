/**
 * Sair de um cadastro em edição pelo menu, pelo ‹/gesto ou pelo voltar do Android pergunta antes de descartar o que a
 * pessoa mexeu (o mesmo aviso do movimento do estoque). Sem nada mexido, sai direto.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';

vi.mock('@/apis/_core/nativeHttpClient.js', () => ({ nativeRequest: vi.fn(async () => []) }));
vi.mock('@/services/sessionService', async (importOriginal) => {
  const admin = { id: 'u-smoke', login: 'smoke', email: 'smoke', nome: 'Smoke', administrador_fazenda: true };
  return { .../** @type {any} */ (await importOriginal()), getCurrentUser: async () => admin, getCachedUser: () => admin };
});

import Layout from '@/Layout';
import MaikeAvisosHost from '@/components/common/MaikeAvisosHost';
import { AuthProvider } from '@/lib/AuthContext';
import { BootSplashProvider } from '@/lib/bootSplashContext';
import { voltarUmPasso } from '@/lib/app/botaoVoltar';
import { usePublishMobileShell } from '@/lib/mobileShellContext';

const aoVoltar = vi.fn();
/** Um registro em edição, publicado como o motor dos cadastros publica. */
const Cadastro = ({ extra }) => {
  usePublishMobileShell({ editing: true, title: 'NELORE', formId: 'f', onBack: aoVoltar, ...extra });
  return <form id="f"><input aria-label="Nome" /><button type="button" role="switch" aria-checked="false">Ativo</button></form>;
};
const Onde = () => <output data-testid="onde">{useLocation().pathname}</output>;

const montar = async (extra = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/marcas']}>
        <QueryClientProvider client={client}>
          <AuthProvider>
            <BootSplashProvider>
              <Onde />
              <Layout currentPageName="Marcas"><Cadastro extra={extra} /></Layout>
              <MaikeAvisosHost />
            </BootSplashProvider>
          </AuthProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
  });
  await screen.findByLabelText('Nome');
};
const digitar = () => fireEvent.input(screen.getByLabelText('Nome'), { target: { value: 'X' } });
const onde = () => screen.getByTestId('onde').textContent;
const irAoInicio = () => act(async () => { fireEvent.click(screen.getAllByRole('link', { name: 'Início' })[0]); });
const responder = (nome) => act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: nome })); });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('empresa_selecionada_id', 'empresa-smoke');
  aoVoltar.mockClear();
});
afterEach(cleanup);

describe('sair do registro em edição', () => {
  it('pelo menu, com algo digitado: pergunta; continuar fica, descartar sai', async () => {
    await montar();
    digitar();
    await irAoInicio();
    expect(onde()).toBe('/marcas');
    expect(screen.getByRole('alertdialog').textContent).toMatch(/Descartar edição\?/);
    await responder('Continuar editando');
    expect(onde()).toBe('/marcas');
    await irAoInicio();
    await responder('Descartar');
    await waitFor(() => expect(onde()).toBe('/inicio'));
  });

  it('pelo menu, sem mexer em nada: sai direto', async () => {
    await montar();
    await irAoInicio();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onde()).toBe('/inicio');
  });

  it('pelo voltar do Android: uma chave mudada também pergunta', async () => {
    await montar();
    fireEvent.click(screen.getByRole('switch', { name: 'Ativo' }));
    await act(async () => { voltarUmPasso(); });
    expect(aoVoltar).not.toHaveBeenCalled();
    await responder('Descartar');
    expect(aoVoltar).toHaveBeenCalledTimes(1);
  });

  it('as telas do Studio, com algo por guardar: o menu pergunta; o ‹ é a própria tela que pergunta (D-PROD-851)', async () => {
    await montar({ editing: false, pendente: true });
    await irAoInicio();
    expect(onde()).toBe('/marcas');
    await responder('Continuar editando');
    expect(onde()).toBe('/marcas');
    await act(async () => { voltarUmPasso(); });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(aoVoltar).toHaveBeenCalledTimes(1);
    await irAoInicio();
    await responder('Descartar');
    expect(onde()).toBe('/inicio');
  });

  it('a tela que já pergunta ao cancelar não pergunta duas vezes', async () => {
    await montar({ perguntaAoCancelar: true });
    digitar();
    await act(async () => { voltarUmPasso(); });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(aoVoltar).toHaveBeenCalledTimes(1);
  });
});
