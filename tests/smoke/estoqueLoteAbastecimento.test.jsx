/**
 * D-PROD-282 — o combustível que controla lote, no lançamento único do abastecimento (D-PROD-760): o campo "Lote"
 * (sugestão FEFO, escolher e dividir) aparece depois do depósito; o corpo leva `lotes` só com a escolha manual; a porta
 * deixa passar `lotes`. Produto sem lote: nada muda. Formulário e hook REAIS; as leituras são de mentira.
 */
import React from 'react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const LOTES = vi.hoisted(() => ({
  unidade: 'L', controla_lote: true, controla_validade: true, hoje: '2027-06-15', dias_aviso: 30,
  lotes: [
    { id: 'cV', lote_fabricante: 'VELHO', data_validade: '2027-06-01', quantidade_disponivel: '100.0000', custo_unitario: '4.0000', vencido: true, vence_em_dias: -14 },
    { id: 'cN', lote_fabricante: 'NOVO', data_validade: '2027-12-31', quantidade_disponivel: '200.0000', custo_unitario: '6.0000', vencido: false, vence_em_dias: 199 },
  ],
}));
const estado = vi.hoisted(() => ({ controlaLote: true }));
const lerLotes = vi.hoisted(() => vi.fn(async () => LOTES));
const lancar = vi.hoisted(() => vi.fn(async () => ({ id: 'ab-1', numero: '1', quantidade: '50.0000', unidade: 'L', avisos: [] })));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/estoqueConsultaService', () => ({ listarLotesDisponiveis: lerLotes }));
vi.mock('@/services/mapaCacheService', async (importOriginal) => ({ ...(await importOriginal()), refreshMapaCacheEntry: vi.fn(async () => []) }));
vi.mock('@/services/abastecimentoService', async (importOriginal) => ({
  ...(await importOriginal()),
  opcoesDoLancamento: vi.fn(async () => ({
    maquinas: [{ id: 'b1', nome: 'Gerador', codigo_frota: 'GR-01', medidor: { tipo: 'SEM_MEDIDOR' } }],
    responsaveis: [{ id: 'f1', nome: 'ANA' }], setores: [], areas: [],
    atividades: [{ maquina_servico_id: 'ms1', bem_id: 'b1', nome: 'ROÇADA', area_id: null }],
    combustiveis: [{ id: 'd1', nome: 'Diesel S10', unidade: 'L', controla_lote: estado.controlaLote, depositos: [{ id: 'l1', nome: 'Tanque da sede', disponivel: '300.0000' }] }],
  })),
  lancarAbastecimento: lancar,
}));

import LancamentoAbastecimento from '@/components/patrimonio/LancamentoAbastecimento';
import { useLancamentoAbastecimento } from '@/hooks/useLancamentoAbastecimento';
import { lancarAbastecimento as lancarApi } from '@/apis/patrimonio/patrimonioApi';

beforeEach(() => {
  estado.controlaLote = true;
  lerLotes.mockClear();
  lancar.mockClear();
});
afterEach(() => cleanup());

const gravado = vi.fn();
function Tela() {
  const lancamento = useLancamentoAbastecimento({ empresaId: 'emp-1', hoje: '2027-06-15', maquinaServicoId: 'ms1', onGravado: gravado, onGuardado: () => {} });
  return <LancamentoAbastecimento lancamento={lancamento} empresaId="emp-1" hoje="2027-06-15" />;
}
const abrir = async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Tela />
    </QueryClientProvider>,
  );
  const campo = await screen.findByTestId('lancamento-quantidade');
  fireEvent.change(campo, { target: { value: '50' } });
  return screen.getByTestId('lancamento-abastecimento');
};
const salvar = (/** @type {HTMLElement} */ form) => act(async () => { fireEvent.submit(form); });

describe('D-PROD-282 — lote no abastecimento', () => {
  it('produto sem lote: sem campo e sem leitura dos lotes; o corpo vai sem `lotes`', async () => {
    estado.controlaLote = false;
    const form = await abrir();
    expect(screen.queryByTestId('lancamento-lotes')).toBeNull();
    await salvar(form);
    await waitFor(() => expect(lancar).toHaveBeenCalledTimes(1));
    expect(lancar.mock.calls[0][0]).toMatchObject({ bem_id: 'b1', maquina_servico_id: 'ms1', produto_id: 'd1', local_estoque_id: 'l1', quantidade: '50' });
    expect('lotes' in lancar.mock.calls[0][0]).toBe(false);
    expect(lerLotes).not.toHaveBeenCalled();
  });

  it('com lote: a sugestão é o mais antigo e vai sem `lotes`', async () => {
    const form = await abrir();
    expect((await screen.findByTestId('lancamento-lotes-sugestao')).textContent).toContain('VELHO');
    await salvar(form);
    await waitFor(() => expect(lancar).toHaveBeenCalledTimes(1));
    expect('lotes' in lancar.mock.calls[0][0]).toBe(false);
  });

  it('escolher 20 VELHO + 30 NOVO manda `lotes`', async () => {
    const form = await abrir();
    await screen.findByTestId('lancamento-lotes-sugestao');
    await act(async () => { fireEvent.click(screen.getByTestId('lancamento-lotes-alternar')); });
    await act(async () => { fireEvent.change(screen.getByTestId('lancamento-lotes-qtd-cV'), { target: { value: '20' } }); });
    await act(async () => { fireEvent.change(screen.getByTestId('lancamento-lotes-qtd-cN'), { target: { value: '30' } }); });
    await salvar(form);
    await waitFor(() => expect(lancar).toHaveBeenCalledTimes(1));
    expect(lancar.mock.calls[0][0].lotes).toEqual([{ estoque_lote_nota_id: 'cV', quantidade: '20' }, { estoque_lote_nota_id: 'cN', quantidade: '30' }]);
  });

  it('a porta recusa campo de fora do lançamento antes da rede (corpo fechado)', async () => {
    const corpo = { empresa_id: 'emp-1', bem_id: 'b1', produto_id: 'd1', local_estoque_id: 'l1', data_operacional: '2027-06-10', quantidade: '50', medidor_leitura: null, tanque_cheio: false };
    for (const extra of [{ tanque_id: 't1' }, { origem: 'EXTERNO' }, { fator: '0.8' }]) {
      const erro = await lancarApi({ ...corpo, ...extra }, {}).catch((e) => e);
      expect([erro?.code, erro?.details?.campo]).toEqual(['API_INVALID_ARGUMENT', 'corpo']);
    }
    expect((await lancarApi({ ...corpo, quantidade: 50 }, {}).catch((e) => e))?.details?.campo).toBe('quantidade');
  });
});
