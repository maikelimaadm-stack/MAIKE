/**
 * D-PROD-475 — `FormularioPonto` aberto em cima do Mapa Geral (o editor do mapa): "Selecionar no mapa" escolhe no
 * PRÓPRIO mapa, sem trocar de tela.
 *  EF-1. com `escolhaNoMapa`, o botão dos pastos pede a escolha ao mapa (não abre a tela de seleção) e vira
 *        "Concluir escolha"; o toque num pasto marca, outro toque desmarca, e o mapa fica sabendo dos marcados;
 *  EF-2. o toque num depósito grava o depósito de origem e termina a escolha; depósito fora da lista não entra;
 *  EF-3. sem `escolhaNoMapa` (o Cadastro do Mapa, sem mapa atrás) vale a tela de seleção de sempre.
 */
import React, { useMemo, useState } from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const svc = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));

vi.mock('@/hooks/useEmpresaSelecionadaId', () => ({ useEmpresaSelecionadaId: () => 'emp-1' }));
vi.mock('@/services/mapaService', () => ({
  listarIconesPorTipoEntidade: vi.fn(async () => []),
  listarTodosPontos: vi.fn(async () => []),
  listarPontosAtivos: vi.fn(async () => []),
  listarTodosPontosSuplementacao: vi.fn(async () => [
    { id: 'dep1', nome_ponto: 'DEP. 01', categoria_ponto: 'DEPOSITO', empresa_id: 'emp-1', status: 'Ativo' },
    { id: 'dep2', nome_ponto: 'DEP. 02', categoria_ponto: 'DEPOSITO', empresa_id: 'emp-1', status: 'Ativo' },
  ]),
  listarTodosBebedouros: vi.fn(async () => []),
  listarSetoresAtivos: vi.fn(async () => [{ id: 's1', nome: 'SETOR 1', empresa_id: 'emp-1' }, { id: 's2', nome: 'SETOR 2', empresa_id: 'emp-1' }]),
  listarAreasAtivas: vi.fn(async () => [
    { id: 'a1', nome: 'PASTO 1', setor_id: 's1', empresa_id: 'emp-1' },
    { id: 'a2', nome: 'PASTO 2', setor_id: 's1', empresa_id: 'emp-1' },
  ]),
  criarPonto: vi.fn(),
  atualizarPonto: vi.fn(),
  criarPontoSuplementacao: vi.fn(),
  atualizarPontoSuplementacao: vi.fn(),
}));
vi.mock('@/services/estoqueMapaService', () => ({
  listarTodosProdutos: vi.fn(async () => []),
  listarTodosLocais: vi.fn(async () => []),
  criarLocal: vi.fn(),
  atualizarLocal: vi.fn(),
  buscarLotesNotaPorCriterio: vi.fn(async () => []),
  atualizarLoteNota: vi.fn(),
  listarMovimentacoesRecentes: vi.fn(async () => []),
  atualizarMovimentacao: vi.fn(),
}));
vi.mock('@/services/bebedouroDataService', () => ({ atualizarBebedouro: vi.fn(), criarBebedouro: vi.fn() }));
vi.mock('@/components/mapa/CapturaGPSPonto', () => ({ default: () => null }));
vi.mock('@/components/mapa/SelecaoAreasMapa', () => ({ default: () => <div data-testid="tela-selecao-areas" /> }));
vi.mock('@/components/mapa/SelecaoDepositoMapa', () => ({ default: () => <div data-testid="tela-selecao-deposito" /> }));
vi.mock('sonner', () => ({ toast: { success: (...a) => svc.toastSuccess(...a), error: (...a) => svc.toastError(...a) } }));

const { default: FormularioPonto } = await import('@/components/mapa/FormularioPonto');

const COCHO = { id: 'p1', nome: 'COCHO 1', tipo: 'COCHO', setor_id: 's1', area_vinculada_ids: ['a1'], area_vinculada_id: 'a1', deposito_origem_id: 'dep1' };
/** o que o editor do mapa faz: guarda a escolha, os marcados e manda os toques */
const mapa = { ativa: null, ids: [], tocar: (_tipo, _id) => {}, pedidos: [] };

function NoEditor({ comEscolha }) {
  const [ativa, setAtiva] = useState(/** @type {any} */ (null));
  const [toque, setToque] = useState(/** @type {any} */ (null));
  const [ids, setIds] = useState(/** @type {string[]} */ ([]));
  mapa.ativa = ativa;
  mapa.ids = ids;
  mapa.tocar = (tipo, id) => setToque((antes) => ({ n: (antes?.n || 0) + 1, tipo, item: { id } }));
  const escolha = useMemo(() => ({ ativa, pedir: (tipo) => { mapa.pedidos.push(tipo); setAtiva(tipo); }, toque, aoMudar: setIds }), [ativa, toque]);
  return <FormularioPonto layout="registro" coordenadas={{ lat: -15.6, lng: -56.1 }} item={COCHO} onSave={() => {}} onCancel={() => {}} escolhaNoMapa={comEscolha ? escolha : null} />;
}

const montar = async (comEscolha = true) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={qc}><NoEditor comEscolha={comEscolha} /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByText('Dados do Cocho')).toBeTruthy());
  await waitFor(() => expect(screen.getByText('PASTO 2')).toBeTruthy());
};
const tocar = async (tipo, id) => { await act(async () => { mapa.tocar(tipo, id); }); };
const marcado = (nome) => screen.getByText(nome).closest('label')?.querySelector('[role="checkbox"]')?.getAttribute('aria-checked');

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
});
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  svc.toastSuccess.mockReset();
  svc.toastError.mockReset();
  mapa.pedidos = [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('FormularioPonto — escolher no próprio mapa (D-PROD-475)', () => {
  it('EF-1 — pastos: o botão pede a escolha ao mapa, sem trocar de tela; o toque marca e desmarca', async () => {
    await montar();
    await waitFor(() => expect(mapa.ids).toEqual(['a1']));
    const botao = screen.getByTestId('ponto-selecionar-pastos');
    expect(botao.textContent).toBe('Selecionar no mapa');
    fireEvent.click(botao);
    expect(mapa.pedidos).toEqual(['areas']);
    expect(screen.queryByTestId('tela-selecao-areas'), 'o formulário continua na tela').toBeNull();
    expect(screen.getByTestId('b1-form-ponto')).toBeTruthy();
    expect(screen.getByTestId('ponto-selecionar-pastos').textContent).toBe('Concluir escolha');

    await tocar('area', 'a2');
    expect(mapa.ids).toEqual(['a1', 'a2']);
    expect(marcado('PASTO 2')).toBe('true');
    await tocar('area', 'a1');
    expect(mapa.ids).toEqual(['a2']);
    expect(marcado('PASTO 1')).toBe('false');

    fireEvent.click(screen.getByTestId('ponto-selecionar-pastos'));
    expect(mapa.pedidos).toEqual(['areas', null]);
    expect(mapa.ids, 'concluir não desfaz o que foi marcado').toEqual(['a2']);
  });

  it('EF-2 — depósito: o toque grava o depósito e termina a escolha; fora da lista não entra', async () => {
    await montar();
    fireEvent.click(screen.getByTestId('ponto-selecionar-deposito'));
    expect(mapa.pedidos).toEqual(['deposito']);
    expect(screen.queryByTestId('tela-selecao-deposito')).toBeNull();

    await tocar('deposito', 'dep-de-fora');
    expect(svc.toastError).toHaveBeenCalledTimes(1);
    expect(mapa.ativa, 'continua escolhendo').toBe('deposito');

    await tocar('deposito', 'dep2');
    expect(svc.toastSuccess).toHaveBeenCalledWith('Depósito DEP. 02 escolhido');
    expect(mapa.ativa).toBeNull();
    expect(screen.getByTestId('ponto-selecionar-deposito').textContent).toBe('Selecionar no mapa');
  });

  it('EF-3 — sem o mapa atrás (Cadastro do Mapa): abre a tela de seleção de sempre', async () => {
    await montar(false);
    fireEvent.click(screen.getByTestId('ponto-selecionar-pastos'));
    expect(screen.getByTestId('tela-selecao-areas')).toBeTruthy();
  });
});
