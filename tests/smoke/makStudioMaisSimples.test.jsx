/**
 * O caminho curto do MAK Studio: escolher um pronto, mudar tocando no campo, usar agora e já estar lançando. A página, o
 * service, a porta HTTP e o serviço real das definições (armazém em memória). Dados inventados.
 */
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (original) => ({ ...(await original()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

let servidor; let backend;
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  servidor = criarServidorDoStudio();
  backend = instalarBackendFake(async (req) => (await servidor.responder(req)) ?? undefined);
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const Endereco = () => { const l = useLocation(); return <output data-testid="endereco">{l.pathname + l.search}</output>; };
const abrir = async () => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: Avisos } = await import('@/components/common/MaikeAvisosHost');
  render(<MemoryRouter initialEntries={['/makstudio']}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MakStudio /><Avisos /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const gravacoes = () => backend.chamadas.filter((c) => c.method !== 'GET');
const escolher = async (nome) => { await clicar(await screen.findByRole('button', { name: nome })); await screen.findByTestId('studio-montar'); };
const usarAgora = async () => { await waitFor(() => expect(screen.getByTestId('studio-publicar')).toBeEnabled()); await clicar(screen.getByTestId('studio-publicar')); };

it('escolher um pronto e tocar em Usar agora já abre o lançamento, com o módulo em uso', async () => {
  await abrir();
  expect(await screen.findByText('O que você quer controlar?')).toBeInTheDocument();
  await escolher(/^Visita técnica/);
  expect(gravacoes()).toEqual([]);
  await usarAgora();
  await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('/modulocriado?m=mod_1&lancar=1'));
  const { definicao } = await servidor.defs.abrir(servidor.EU, 'mod_1');
  expect(definicao.versao_real).toBe(1);
});

it('a primeira mudança já fica guardada, sem botão de salvar', async () => {
  await abrir();
  await escolher(/^Visita técnica/);
  await clicar(screen.getAllByRole('button', { name: 'Novo campo' })[0]);
  const janela = await screen.findByTestId('studio-janela-campo');
  await act(async () => { fireEvent.change(within(janela).getByTestId('studio-campo-nome'), { target: { value: 'Turno' } }); });
  const opcoes = within(janela).queryByRole('textbox', { name: /^Opções/ });
  if (opcoes) await act(async () => { fireEvent.change(opcoes, { target: { value: 'Manhã\nTarde' } }); });
  await clicar(within(janela).getByRole('button', { name: 'Salvar' }));
  await waitFor(async () => expect((await servidor.defs.abrir(servidor.EU, 'mod_1')).definicao.rascunho.campos.some((c) => c.rotulo === 'Turno')).toBe(true));
  expect(await screen.findByRole('button', { name: 'Mudar Turno' })).toBeInTheDocument();
  expect(screen.queryByTestId('studio-pendente')).toBeNull();
});

it('o que só está simulado é perguntado uma vez, e o resto entra em uso', async () => {
  await abrir();
  await escolher(/^Saída de madeira/);
  await usarAgora();
  await clicar(await screen.findByRole('button', { name: 'Usar assim' }));
  await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('lancar=1'));
});

it('o módulo em uso abre num toque pela primeira tela; o que falta terminar continua de onde parou', async () => {
  await servidor.semear({ pecas: servidor.doModelo('checklist-de-maquinas'), ate: 'todos', registros: 48 });
  await servidor.semear({ pecas: servidor.doModelo('saida-de-madeira') });
  await abrir();
  const meus = await screen.findByTestId('studio-meus');
  expect(meus).toHaveTextContent('48 registros');
  await clicar(within(meus).getByRole('button', { name: 'Continuar: Saída de madeira' }));
  await screen.findByTestId('studio-montar');
  expect(gravacoes()).toEqual([]);
});
