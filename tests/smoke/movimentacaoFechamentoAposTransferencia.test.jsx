/**
 * D-PROD-440 (fatia 4) — a movimentação de gado NÃO fecha o consumo do cocho, com DetalhesLote e
 * FormularioMovimentacaoLote REAIS (e o suplementacaoService real).
 *
 * Antes (D-PROD-137, SUP-01): "Fechar consumo" calculava o fechamento do período no Mover e o gravava depois de a
 * transferência ser confirmada. Agora o gado consumiu de fato e a movimentação não pergunta nada: o servidor fecha a
 * passagem de quem saiu (estimada) e abre a de quem entrou na mesma transação; o ciclo do cocho continua aberto.
 *
 * Contrato (preserva a intenção da SUP-01 — nenhum período fechado sem o gado ter saído —, agora mais forte: o app
 * nunca fecha o período na movimentação):
 *  - mover de um pasto com cocho aberto não pergunta nada; o comando vai SEM `fechamentos`;
 *  - recusa, cancelamento, sem internet, replay: nenhum PATCH de fechamento;
 *  - comando antigo na fila com `fechamentos` (app de antes desta versão): sobe só a transferência; o ciclo não fecha.
 *
 * Mocks só nas bordas: rede (`nativeRequest`), cache local do mapa, sessão e o
 * `toast` (para ler a mensagem).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, act, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { ApiError, API_ERROR_CODES } from '@/apis/_core/ApiError';

const rede = vi.hoisted(() => ({
  chamadas: /** @type {Array<{metodo: string, caminho: string, body: any}>} */ ([]),
  transferencia: /** @type {(body: any) => any} */ (() => ({ movimentacao: { id: 'mov-1' } })),
  patchEvento: /** @type {(caminho: string, body: any) => any} */ ((caminho, body) => ({ id: 'ev-1', ...body })),
}));
const toast = vi.hoisted(() => {
  const t = /** @type {any} */ (() => {});
  for (const k of ['success', 'error', 'warning', 'info', 'message', 'dismiss', 'loading', 'custom']) t[k] = () => {};
  return t;
});

const EMPRESA = 'emp-1';
const EVENTO_ABERTO = vi.hoisted(() => ({
  id: 'ev-1', empresa_id: 'emp-1', area_id: 'area-a', dias_periodo: null, ponto_suplementacao_id: 'p1', produto: 'SAL MINERAL',
  quantidade_total_kg: 100, sobra_kg: 0, total_cabecas_afetadas: 10, data_lancamento: '2026-10-26',
}));

vi.mock('sonner', async (importOriginal) => ({ ...(await importOriginal()), toast }));
vi.mock('@/lib/AuthContext', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({ clienteId: 'tenant-1', isAuthenticated: true, logout: vi.fn() }),
}));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ id: 'u-1', login: 'vaqueiro', email: 'vaqueiro', cliente_id: 'tenant-1' })),
}));
vi.mock('@/services/mapaCacheService', () => ({
  getMapaCachedData: () => Promise.resolve([]),
  refreshMapaCacheEntry: () => Promise.resolve([]),
  updateMapaCachedData: () => Promise.resolve([]),
}));
vi.mock('@/apis/_core/nativeHttpClient.js', async (importOriginal) => ({
  ...(await importOriginal()),
  nativeRequest: vi.fn(async (caminho, opcoes = {}) => {
    const metodo = opcoes.method || 'GET';
    rede.chamadas.push({ metodo, caminho, body: opcoes.body });
    if (metodo === 'GET' && caminho.startsWith('/suplementacao-eventos')) {
      return [EVENTO_ABERTO];
    }
    if (metodo === 'GET' && caminho.startsWith('/suplementacao-lotes')) {
      return [{ id: 'sl-1', empresa_id: 'emp-1', suplementacao_evento_id: 'ev-1', lote_id: 'l-1', cabecas_na_area: 10 }];
    }
    if (metodo === 'GET' && caminho.startsWith('/pontos-suplementacao')) {
      return [{ id: 'p1', empresa_id: 'emp-1', nome_ponto: 'COCHO 1', categoria_ponto: 'COCHO', area_vinculada_ids: ['area-a'], status: 'Ativo' }];
    }
    if (metodo === 'POST' && caminho === '/rebanho/comandos/transferencia') return rede.transferencia(opcoes.body);
    if (metodo === 'PATCH' && caminho.startsWith('/suplementacao-eventos/')) return rede.patchEvento(caminho, opcoes.body);
    if (metodo === 'PATCH' && caminho.startsWith('/suplementacao-lotes/')) return { id: caminho.split('/').pop(), ...opcoes.body };
    if (metodo === 'GET') return [];
    throw new Error(`rede inesperada no teste: ${metodo} ${caminho}`);
  }),
}));

const POSICAO = { id: 'pos-1', __posicao: true, nome: 'BASE', categoria: 'BOI', quantidade_cabecas: 10, area_atual_id: 'area-a', status: 'Ativo', empresa_id: EMPRESA };

const assentar = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const recusa = (code) => () => { throw new ApiError(API_ERROR_CODES.OPERATION_FAILED, { operation: 'executarTransferenciaLedger', resource: 'Lote', cause: { code } }); };
const patches = () => rede.chamadas.filter((c) => c.metodo === 'PATCH');
const indice = (pred) => rede.chamadas.findIndex(pred);

/** Abre Mover a partir do pasto com cocho aberto (destino já escolhido): nenhuma pergunta, direto no formulário. */
const abrirMover = async () => {
  const { default: DetalhesLote } = await import('@/components/mapa/DetalhesLote');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => {
    render(<QueryClientProvider client={client}><DetalhesLote lotes={[POSICAO]} onClose={() => {}} permissions={{ mover_lotes: true, lancar_suplementacao: true }} /></QueryClientProvider>);
  });
  await assentar();
  await act(async () => { window.dispatchEvent(new CustomEvent('open-movimentacao', { detail: { areaDestinoId: 'area-b' } })); });
  await screen.findByRole('button', { name: /Confirmar Movimentação/ }, { timeout: 3000 });
  await assentar();
  expect(screen.queryByText(/Deseja fechar o consumo antes de mover/), 'nenhuma pergunta do cocho').toBeNull();
  expect(screen.queryByRole('button', { name: 'Fechar consumo' })).toBeNull();
  expect(screen.queryByText(/Aproveitar sobra/)).toBeNull();
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  localStorage.setItem('empresa_selecionada_id', EMPRESA);
  rede.chamadas.length = 0;
  rede.transferencia = () => ({ movimentacao: { id: 'mov-1' } });
  rede.patchEvento = (caminho, body) => ({ id: 'ev-1', ...body });
  for (const k of ['success', 'error', 'warning', 'info']) toast[k] = vi.fn();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
});

describe('D-PROD-440 — a movimentação não fecha o consumo do cocho', () => {
  it('mover de um pasto com cocho aberto NÃO pergunta nada e o comando vai sem `fechamentos`; nenhum PATCH', async () => {
    await abrirMover();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Movimentação/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const envio = rede.chamadas.find((c) => c.metodo === 'POST' && c.caminho === '/rebanho/comandos/transferencia');
    expect(envio).toBeTruthy();
    expect(envio.body).not.toHaveProperty('fechamentos');
    expect(envio.body.data_movimentacao).toBeTruthy();
    expect(patches(), 'o ciclo do cocho continua aberto').toEqual([]);
    expect(toast.warning).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('servidor recusa a transferência (antes do corte): nada gravado — nem transferência nem fechamento', async () => {
    // O DetalhesLote registra a recusa no console ('❌ Erro:'); só esse log é esperado aqui.
    const errorDoSetup = console.error;
    vi.spyOn(console, 'error').mockImplementation((...args) => {
      if (String(args[0]).startsWith('❌ Erro:')) return;
      errorDoSetup(...args);
    });
    rede.transferencia = recusa('REBANHO_ANTES_DO_CORTE');
    await abrirMover();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Movimentação/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(String(toast.error.mock.calls[0][0])).toMatch(/Nada foi gravado/);
    expect(patches()).toEqual([]);
  });

  it('cancelar: nada gravado', async () => {
    await abrirMover();
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/ }));
    await assentar();
    expect(patches()).toEqual([]);
    expect(rede.chamadas.some((c) => c.metodo === 'POST')).toBe(false);
  });

  it('sem internet (D-PROD-429): fica guardada no aparelho sem `fechamentos`; ao voltar a internet, sobe só a transferência', async () => {
    const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
    const { criarFilaEmMemoria } = await import('@/lib/offline/sincronizacao/filaDeEnvio');
    const fila = criarFilaEmMemoria();
    motor.configurarMotorDeSincronizacao({ porta: fila, online: () => navigator.onLine !== false });
    // A configuração de teste zera os tipos: o do rebanho entra de novo (o arquivo já pode ter sido carregado antes).
    (await import('@/services/manejoRebanhoService')).registrarEnvioDoRebanho();
    motor.definirSessaoDaFila({ cliente_id: 'tenant-1', usuario_id: 'u-1' });
    try {
      await abrirMover();
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
      fireEvent.click(screen.getByRole('button', { name: /Confirmar Movimentação/ }));
      await waitFor(() => expect(toast.info).toHaveBeenCalled(), { timeout: 4000 });
      expect(String(toast.info.mock.calls[0][0])).toMatch(/Transferência: sem internet, ficou guardado neste aparelho/);
      expect(toast.error).not.toHaveBeenCalled();
      expect(toast.warning).not.toHaveBeenCalled();
      expect(rede.chamadas.some((c) => c.metodo === 'POST')).toBe(false);
      const [item] = await fila.listar();
      expect(item).toMatchObject({ tipo: 'rebanho.comando', estado: 'pendente' });
      expect(item.payload).not.toHaveProperty('fechamentos');

      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
      await act(async () => { await motor.sincronizar(); });
      const iTransf = indice((c) => c.metodo === 'POST' && c.caminho === '/rebanho/comandos/transferencia');
      expect(iTransf).toBeGreaterThanOrEqual(0);
      expect(rede.chamadas[iTransf].body.operation_id, 'o código do item').toBe(item.id);
      expect(patches()).toEqual([]);
      expect((await fila.listar())[0].estado).toBe('enviado');
    } finally {
      motor.definirSessaoDaFila(null);
    }
  });

  it('comando antigo na fila com `fechamentos` (app de antes da fatia 4): sobe a transferência e o ciclo NÃO é fechado', async () => {
    const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
    const { criarFilaEmMemoria } = await import('@/lib/offline/sincronizacao/filaDeEnvio');
    const { TIPO_COMANDO_REBANHO } = await import('@/lib/offline/sincronizacao/tiposDeEnvio');
    const fila = criarFilaEmMemoria();
    motor.configurarMotorDeSincronizacao({ porta: fila, online: () => navigator.onLine !== false });
    (await import('@/services/manejoRebanhoService')).registrarEnvioDoRebanho();
    motor.definirSessaoDaFila({ cliente_id: 'tenant-1', usuario_id: 'u-1' });
    try {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
      const corpo = { empresa_id: EMPRESA, area_destino_id: 'area-b', data_movimentacao: '2026-10-29', itens: [{ posicao_id: 'pos-1', quantidade: 10 }] };
      const fechamento = { eventoId: 'ev-1', ponto_nome: 'COCHO 1', patchEvento: { dias_periodo: 3, sobra_kg: 0 }, patchesDeLote: [{ id: 'sl-1', patch: { dias_periodo: 3 } }] };
      await motor.enviarOuGuardar(TIPO_COMANDO_REBANHO, { comando: 'transferencia', corpo, tela: { areas: ['area-a', 'area-b'] }, fechamentos: [fechamento] }, { empresaId: EMPRESA });
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
      await act(async () => { await motor.sincronizar(); });
      const envio = rede.chamadas.find((c) => c.metodo === 'POST' && c.caminho === '/rebanho/comandos/transferencia');
      expect(envio).toBeTruthy();
      expect(envio.body).not.toHaveProperty('fechamentos');
      expect(patches(), 'o fechamento do app antigo é ignorado').toEqual([]);
      const [item] = await fila.listar();
      expect(item.estado).toBe('enviado');
      expect(item.resultado).not.toHaveProperty('fechamento_consumo');
    } finally {
      motor.definirSessaoDaFila(null);
    }
  });

  it('idempotência preservada: resultado desconhecido → reenvio com a MESMA chave → replay; nenhum fechamento', async () => {
    const errorDoSetup = console.error;
    vi.spyOn(console, 'error').mockImplementation((...args) => {
      if (String(args[0]).startsWith('❌ Erro:')) return;
      errorDoSetup(...args);
    });
    // 1º envio: o servidor gravou, mas a resposta se perdeu (sem código do servidor).
    rede.transferencia = () => { throw new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: 'executarTransferenciaLedger', resource: 'Lote' }); };
    await abrirMover();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Movimentação/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());

    rede.transferencia = () => ({ replay: true, movimentacao: { id: 'mov-1' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Movimentação/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    const envios = rede.chamadas.filter((c) => c.metodo === 'POST' && c.caminho === '/rebanho/comandos/transferencia');
    expect(envios).toHaveLength(2);
    expect(envios[1].body.operation_id, 'mesma chave idempotente').toBe(envios[0].body.operation_id);
    expect(patches()).toEqual([]);
  });
});
