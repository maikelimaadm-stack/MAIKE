/**
 * Início com o serviço de verdade e o servidor fora do ar: cada bloco diz que não leu. (O teste da D-PROD-558 troca o
 * serviço por um que rejeita; este garante que o serviço rejeita mesmo, em vez de devolver lista vazia.)
 */
import React from 'react';
import { it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';

const cai = vi.hoisted(() => async () => {
  const { API_ERROR_CODES, ApiError } = await import('@/apis/_core/ApiError');
  throw new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: 'x', resource: 'x' });
});
vi.mock('@/apis/lotes', () => ({ listarPosicoesRebanhoServidor: cai, consultarSaldosRebanhoPorDatasServidor: cai, consultarSaldosRebanhoServidor: cai }));
vi.mock('@/apis/areas', () => ({ listAreas: cai }));
vi.mock('@/apis/produtos', () => ({ listProdutos: cai }));
vi.mock('@/apis/tarefas', () => ({ listLancamentos: cai }));
vi.mock('@/services/estoqueConsultaService', () => ({ obterRelatorioEstoqueAtual: cai }));
vi.mock('@/hooks/useEmpresaSelecionadaId', () => ({ useEmpresaSelecionadaId: () => 'emp-1' }));

import Inicio from '@/pages/Inicio';

afterEach(cleanup);

it('servidor fora do ar: nunca "0 cabeças" nem "Nenhum…"', async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><Inicio /></MemoryRouter></QueryClientProvider>);
  expect(await screen.findAllByText('Sem conexão: não foi possível ler agora.')).toHaveLength(4);
  const texto = screen.getByTestId('tela-inicio').textContent;
  expect(texto).not.toMatch(/0cabeças/);
  expect(texto).not.toMatch(/Nenhum animal no rebanho|Nenhum pasto cadastrado|Nenhuma tarefa para hoje/);
  expect(screen.getByTestId('inicio-kpi-rebanho').textContent).toBe('Rebanho–Sem conexão');
});
