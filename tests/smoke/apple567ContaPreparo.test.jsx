/**
 * D-PROD-567 (auditoria 07, item 5) — primeira abertura: baixando há 12 s, "Abrir assim mesmo" aparece; aos 60 s a
 * tela passa para "parcial" (tentar de novo ou abrir assim mesmo). Mesmo botão e variante que já existiam.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';

const servico = {
  baixarDadosParaOffline: vi.fn(),
  estaSemInternet: vi.fn(() => false),
  garantirEmpresaSelecionada: vi.fn(async () => 'emp-1'),
};
vi.mock('@/services/dadosOfflineService', () => servico);
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1' }) }));

const { default: PreparoDoApp, ABRIR_ASSIM_MESMO_APOS_MS, LIMITE_DO_PREPARO_MS } = await import('@/components/offline/PreparoDoApp');

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  // A baixa nunca termina (rede muito lenta).
  servico.baixarDadosParaOffline.mockImplementation(() => new Promise(() => {}));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('PreparoDoApp — saída enquanto baixa', () => {
  it('os prazos são 12 s e 60 s', () => {
    expect(ABRIR_ASSIM_MESMO_APOS_MS).toBe(12_000);
    expect(LIMITE_DO_PREPARO_MS).toBe(60_000);
  });

  it('antes de 12 s não há botão; depois, "Abrir assim mesmo" abre o app', async () => {
    const aoConcluir = vi.fn();
    render(<PreparoDoApp aoConcluir={aoConcluir} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(11_000); });
    expect(screen.queryByRole('button', { name: 'Abrir assim mesmo' })).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(1_500); });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    await act(async () => { screen.getByRole('button', { name: 'Abrir assim mesmo' }).click(); });
    expect(aoConcluir).toHaveBeenCalledTimes(1);
  });

  it('aos 60 s passa para "parcial", com "Tentar de novo" e "Abrir assim mesmo"', async () => {
    render(<PreparoDoApp aoConcluir={vi.fn()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_500); });
    expect(screen.getByText(/O preparo está demorando mais que o normal/)).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir assim mesmo' })).toBeInTheDocument();
    // A baixa anterior ainda está a caminho: "Tentar de novo" volta a mostrar o andamento, sem pedir de novo.
    await act(async () => { screen.getByRole('button', { name: 'Tentar de novo' }).click(); });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(servico.baixarDadosParaOffline).toHaveBeenCalledTimes(1);
  });
});
