// @vitest-environment jsdom
/**
 * D-PROD-558 — Início sem internet ou com erro na leitura: o cartão diz que não leu, nunca "0 cabeças"
 * nem "Nenhum pasto" como se fosse dado real. Com a leitura certa, os números voltam.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const svc = vi.hoisted(() => ({
  lerRebanhoDoInicio: vi.fn(),
  lerSerieDoRebanho: vi.fn(),
  lerAreasDoInicio: vi.fn(),
  lerEstoqueDoInicio: vi.fn(),
  lerTarefasDoInicio: vi.fn(),
}));
vi.mock('@/services/inicioService', () => svc);
vi.mock('@/hooks/useEmpresaSelecionadaId', () => ({ useEmpresaSelecionadaId: () => 'emp-1' }));

import Inicio from '@/pages/Inicio';

const montar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Inicio />
      </MemoryRouter>
    </QueryClientProvider>
  );
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('D-PROD-558 — Início sem leitura', () => {
  it('com erro na leitura, cada cartão diz que não leu, sem zero nem "Nenhum"', async () => {
    for (const f of Object.values(svc)) f.mockRejectedValue(new Error('sem rede'));
    montar();
    const avisos = await screen.findAllByText('Sem conexão: não foi possível ler agora.');
    expect(avisos.length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByText('Nenhum animal no rebanho.')).toBeNull();
    expect(screen.queryByText('Nenhum pasto cadastrado.')).toBeNull();
    expect(screen.queryByText('Nenhuma tarefa para hoje.')).toBeNull();
    expect(screen.getByTestId('inicio-rebanho').textContent).not.toMatch(/0\s*cabeças/);
    // a faixa de números: o traço e o motivo, nunca um zero que não foi lido
    for (const id of ['inicio-kpi-rebanho', 'inicio-kpi-gmd', 'inicio-kpi-tarefas']) {
      expect(screen.getByTestId(id).textContent, id).toMatch(/–Sem conexão$/);
    }
  });

  it('com a leitura certa e vazia, os textos de vazio continuam', async () => {
    svc.lerRebanhoDoInicio.mockResolvedValue([]);
    svc.lerSerieDoRebanho.mockResolvedValue([]);
    svc.lerAreasDoInicio.mockResolvedValue([]);
    svc.lerEstoqueDoInicio.mockResolvedValue(null);
    svc.lerTarefasDoInicio.mockResolvedValue([]);
    montar();
    expect(await screen.findByText('Nenhum animal no rebanho.')).toBeTruthy();
    expect(await screen.findByText('Nenhuma tarefa para hoje.')).toBeTruthy();
    expect(screen.getByTestId('inicio-kpi-rebanho').textContent).toBe('Rebanho0cabeças0 lotes');
    expect(screen.getByTestId('inicio-kpi-tarefas').textContent).toBe('Tarefas de hoje0Nenhuma atrasada');
    // sem o estoque (sem permissão), o cartão e o número somem
    expect(screen.queryByTestId('inicio-estoque')).toBeNull();
    expect(screen.queryByTestId('inicio-kpi-estoque')).toBeNull();
    expect(screen.queryByText('Sem conexão: não foi possível ler agora.')).toBeNull();
  });

  it('sem acesso à tela de origem, o número não vira zero e o cartão diz por quê', async () => {
    svc.lerRebanhoDoInicio.mockResolvedValue(null);
    svc.lerSerieDoRebanho.mockResolvedValue(null);
    svc.lerAreasDoInicio.mockResolvedValue(null);
    svc.lerEstoqueDoInicio.mockResolvedValue(null);
    svc.lerTarefasDoInicio.mockResolvedValue(null);
    montar();
    expect(await screen.findAllByText('Você não tem acesso a estes dados.')).toHaveLength(4);
    expect(screen.getByTestId('inicio-kpi-rebanho').textContent).toBe('Rebanho–Sem acesso');
    expect(screen.getByTestId('inicio-kpi-tarefas').textContent).toBe('Tarefas de hoje–Sem acesso');
  });
});
