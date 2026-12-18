/**
 * D-PROD-436 / D-PROD-346 — `AuthContext.logout()` desliga o aviso de tarefa e zera o aviso de envio na hora:
 *  - chama `desligarAvisosDeTarefa` e `zerarPendentesDoAvisoDeEnvio` de forma síncrona, sem esperar o relógio de 60 s;
 *  - o logout segue normal (sessão vira não autenticada) mesmo se esses módulos falharem ao carregar, lançarem ou rejeitarem;
 *  - sem o plugin (web, iPhone, APK antigo), zerar pendentes não faz nada e não lança.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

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
vi.mock('@/config/runtimeConfig', async (original) => ({ .../** @type {any} */ (await original()), isAppNativo: () => false }));
vi.mock('@/lib/app/avisoDeTarefas', () => ({ desligarAvisosDeTarefa: vi.fn(async () => undefined) }));
vi.mock('@/lib/app/avisoDeEnvio', async (original) => ({
  .../** @type {any} */ (await original()),
  zerarPendentesDoAvisoDeEnvio: vi.fn(),
}));

const { AuthProvider, useAuth } = await import('@/lib/AuthContext');
const { desligarAvisosDeTarefa } = await import('@/lib/app/avisoDeTarefas');
const { zerarPendentesDoAvisoDeEnvio } = await import('@/lib/app/avisoDeEnvio');

/** @type {any} */
let auth = null;
const Sonda = () => {
  auth = useAuth();
  return <p data-testid="estado">{auth.sessionState}|{auth.user?.full_name ?? ''}</p>;
};
const estado = () => screen.getByTestId('estado').textContent;

/** Monta com uma sessão aberta e espera ela aparecer. */
const montarAutenticado = async () => {
  sessionService.restaurarSessaoNativaAtual.mockResolvedValue({
    autenticado: true,
    contexto: { usuario_id: 'u1', cliente_id: 'c1', login: 'maria', nome: 'Maria Souza' },
  });
  render(<AuthProvider><Sonda /></AuthProvider>);
  await waitFor(() => expect(estado()).toBe('autenticada|Maria Souza'));
};

beforeEach(() => {
  vi.clearAllMocks();
  auth = null;
  window.sessionStorage.clear();
  sessionService.carregarConfiguracoesPublicas.mockResolvedValue({ ok: true, value: { id: 'app', public_settings: {} } });
  sessionService.sessaoNativaGuardada.mockReturnValue(null);
});

describe('logout limpa os avisos do Android na hora', () => {
  it('chama desligarAvisosDeTarefa e zerarPendentesDoAvisoDeEnvio na hora (sem esperar o relógio de 60 s) e encerra a sessão', async () => {
    await montarAutenticado();
    act(() => {
      auth.logout();
    });
    // Logo em seguida, sem avançar nenhum relógio.
    await waitFor(() => {
      expect(desligarAvisosDeTarefa).toHaveBeenCalledTimes(1);
      expect(zerarPendentesDoAvisoDeEnvio).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => expect(estado()).toBe('nao_autenticada|'));
    expect(sessionService.sairDaSessaoNativa).toHaveBeenCalledTimes(1);
  });

  it('o logout segue mesmo se desligarAvisosDeTarefa lançar', async () => {
    await montarAutenticado();
    desligarAvisosDeTarefa.mockImplementationOnce(() => { throw new Error('plugin quebrado'); });
    act(() => { auth.logout(); });
    await waitFor(() => expect(estado()).toBe('nao_autenticada|'));
    expect(zerarPendentesDoAvisoDeEnvio).toHaveBeenCalledTimes(1);
    expect(sessionService.sairDaSessaoNativa).toHaveBeenCalledTimes(1);
  });

  it('o logout segue mesmo se desligarAvisosDeTarefa rejeitar', async () => {
    await montarAutenticado();
    desligarAvisosDeTarefa.mockImplementationOnce(() => Promise.reject(new Error('falha do Android')));
    act(() => { auth.logout(); });
    await waitFor(() => expect(estado()).toBe('nao_autenticada|'));
    expect(sessionService.sairDaSessaoNativa).toHaveBeenCalledTimes(1);
  });

  it('o logout segue mesmo se zerarPendentesDoAvisoDeEnvio lançar', async () => {
    await montarAutenticado();
    zerarPendentesDoAvisoDeEnvio.mockImplementationOnce(() => { throw new Error('plugin quebrado'); });
    act(() => { auth.logout(); });
    await waitFor(() => expect(estado()).toBe('nao_autenticada|'));
    expect(sessionService.sairDaSessaoNativa).toHaveBeenCalledTimes(1);
  });
});

describe('zerarPendentesDoAvisoDeEnvio sem o plugin', () => {
  it('não faz nada e não lança quando o plugin não está disponível (web, iPhone, APK antigo)', async () => {
    const real = await vi.importActual('@/lib/app/avisoDeEnvio');
    expect(() => real.zerarPendentesDoAvisoDeEnvio()).not.toThrow();
    expect(real.zerarPendentesDoAvisoDeEnvio()).toBeUndefined();
  });
});
