/**
 * D-PROD-567 (auditoria 07, itens 4 e 8) — `AuthContext`:
 *  - o evento `sessao-encerrada` com a sessão aberta sai neste aparelho (logout local; a fila de envio não é tocada)
 *    e grava "Sua sessão terminou. Entre de novo." para o login; sem sessão aberta, nada acontece;
 *  - a revalidação em segundo plano recusada pelo servidor também grava o aviso;
 *  - o nome do usuário (`full_name`) vem do contexto da sessão restaurada, da sessão guardada e do login.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

const EVENTO = 'sessao-encerrada';
const AVISO = 'Sua sessão terminou. Entre de novo.';

const sessionService = {
  carregarConfiguracoesPublicas: vi.fn(),
  entrarComSessaoNativa: vi.fn(),
  restaurarSessaoNativaAtual: vi.fn(),
  renovarSessaoNativaAtual: vi.fn(async () => false),
  sessaoNativaGuardada: vi.fn(() => null),
  sairDaSessaoNativa: vi.fn(),
  RAZOES_DE_SESSAO_DO_PRODUTO: { AUTH_REQUIRED: 'auth_required', USER_NOT_REGISTERED: 'user_not_registered', UNKNOWN: 'unknown' },
};
vi.mock('@/services/sessionService', () => sessionService);
let noApp = false;
vi.mock('@/config/runtimeConfig', async (original) => ({ .../** @type {any} */ (await original()), isAppNativo: () => noApp }));

const { AuthProvider, useAuth } = await import('@/lib/AuthContext');

/** @type {any} */
let auth = null;
const Sonda = () => {
  auth = useAuth();
  return <p data-testid="estado">{auth.sessionState}|{auth.user?.full_name ?? ''}</p>;
};
const montar = () => render(<AuthProvider><Sonda /></AuthProvider>);
const estado = () => screen.getByTestId('estado').textContent;

beforeEach(() => {
  vi.clearAllMocks();
  noApp = false;
  auth = null;
  window.sessionStorage.clear();
  sessionService.carregarConfiguracoesPublicas.mockResolvedValue({ ok: true, value: { id: 'app', public_settings: {} } });
  sessionService.sessaoNativaGuardada.mockReturnValue(null);
});

describe('sessão encerrada pelo servidor', () => {
  it('evento com a sessão aberta: logout local uma vez e aviso guardado; o nome vem do contexto', async () => {
    sessionService.restaurarSessaoNativaAtual.mockResolvedValue({
      autenticado: true,
      contexto: { usuario_id: 'u1', cliente_id: 'c1', login: 'maria', nome: 'Maria Souza' },
    });
    montar();
    await waitFor(() => expect(estado()).toBe('autenticada|Maria Souza'));
    act(() => {
      window.dispatchEvent(new CustomEvent(EVENTO));
      window.dispatchEvent(new CustomEvent(EVENTO));
    });
    await waitFor(() => expect(estado()).toBe('nao_autenticada|'));
    expect(sessionService.sairDaSessaoNativa).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem('maike_aviso_login')).toBe(AVISO);
  });

  it('evento sem sessão aberta: nada acontece', async () => {
    sessionService.restaurarSessaoNativaAtual.mockResolvedValue({ autenticado: false, contexto: null });
    montar();
    await waitFor(() => expect(estado()).toBe('nao_autenticada|'));
    act(() => {
      window.dispatchEvent(new CustomEvent(EVENTO));
    });
    expect(sessionService.sairDaSessaoNativa).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem('maike_aviso_login')).toBeNull();
  });

  it('app aberto com a sessão guardada (nome guardado) e o servidor recusa na revalidação: login com o aviso', async () => {
    noApp = true;
    sessionService.sessaoNativaGuardada.mockReturnValue({ usuario_id: 'u1', cliente_id: 'c1', login: 'maria', nome: 'Maria Souza' });
    /** @type {(v: any) => void} */
    let responder = () => {};
    sessionService.restaurarSessaoNativaAtual.mockReturnValue(new Promise((r) => { responder = r; }));
    montar();
    await waitFor(() => expect(estado()).toBe('autenticada|Maria Souza'));
    await act(async () => { responder({ autenticado: false, contexto: null }); });
    await waitFor(() => expect(estado()).toBe('nao_autenticada|'));
    expect(window.sessionStorage.getItem('maike_aviso_login')).toBe(AVISO);
  });
});

describe('nome do usuário no login', () => {
  it('entrar guarda o nome em full_name', async () => {
    sessionService.restaurarSessaoNativaAtual.mockResolvedValue({ autenticado: false, contexto: null });
    sessionService.entrarComSessaoNativa.mockResolvedValue({ usuario: { id: 'u1', login: 'joao', nome: 'João Lima' }, clienteId: 'c1' });
    montar();
    await waitFor(() => expect(estado()).toBe('nao_autenticada|'));
    await act(async () => { await auth.entrar({ login: 'joao', senha: 'x' }); });
    expect(estado()).toBe('autenticada|João Lima');
  });
});
