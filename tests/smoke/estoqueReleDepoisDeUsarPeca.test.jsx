/** Produto usado em manutenção, atividade, diário ou abastecimento: quando sobe (ou é salvo com internet), as telas de estoque releem o saldo. */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';

const API = 'https://backend.exemplo.invalido';
const EMP = 'emp-1';
let online = true;
let motor;
let conta;
const resposta = (status, corpo) => ({ ok: status < 300, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(corpo) });

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.localStorage.clear();
  online = true;
  conta = `cli_${Math.random().toString(36).slice(2, 8)}`;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  vi.stubGlobal('fetch', vi.fn(async (_url, init = {}) => (init.method && init.method !== 'GET' ? resposta(201, { id: 'srv-1', ...JSON.parse(init.body ?? '{}') }) : resposta(200, []))));
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(conta);
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.definirSessaoDaFila({ cliente_id: conta, usuario_id: 'usr_1' });
});
afterEach(() => {
  motor.definirSessaoDaFila(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const CASOS = {
  'manutenção com peça': async () =>
    (await import('@/apis/tarefas/manutencaoBemNativePort')).lancarManutencaoDoBem({ empresa_id: EMP, bem_id: 'bem-1', tipo: 'CORRETIVA', data_abertura: '2026-12-20', descricao: 'FILTRO', operation_id: 'manut-teste-1', pecas: [{ produto_id: 'p1', local_estoque_id: 'd1', quantidade: '2' }] }),
  'diário da máquina': async () =>
    (await import('@/apis/tarefas/maquinasServicoNativePort')).lancarDiaDaMaquina({ maquina_servico_id: 'ms1', tipo: 'servico', data: '2026-12-20', operation_id: 'diario-teste-1', tela: { empresa_id: EMP } }),
  atividade: async () =>
    (await import('@/apis/tarefas/processoAreaNativePort')).processoAreaPort.lancarAvulso({ empresa_id: EMP, area_id: 'a1', tipo_atividade_id: 't1', data: '2026-12-20', operation_id: 'ativ-teste-01', produtos: [{ produto_id: 'p1', local_estoque_id: 'd1', quantidade: '2' }] }),
  abastecimento: async () =>
    (await import('@/apis/patrimonio/patrimonioNativePort')).guardarAbastecimentoNativo({ empresa_id: EMP, bem_patrimonial_id: 'b1', data_operacional: '2026-12-20' }, {}),
};

describe('estoque relido depois de usar produto', () => {
  it.each(Object.keys(CASOS))('%s feito sem internet: ao subir, manda reler o saldo', async (nome) => {
    online = false;
    await CASOS[nome]();
    const reler = [];
    const ouvir = (e) => reler.push(...(e.detail?.atualizar ?? []));
    window.addEventListener(motor.EVENTO_FILA_DE_ENVIO, ouvir);
    online = true;
    expect(await motor.sincronizar()).toMatchObject({ aguardando: 0, atencao: 0 });
    window.removeEventListener(motor.EVENTO_FILA_DE_ENVIO, ouvir);
    expect(reler).toEqual(expect.arrayContaining(['estoqueLotes', 'movimentacaoEstoque']));
  });

  it('o aviso da fila também relê as telas do Estoque e de Produtos, não só o mapa', async () => {
    const { iniciarSincronizacaoAutomatica } = await import('@/lib/offline/sincronizacao/gatilhosDeSincronizacao');
    const { queryClientInstance } = await import('@/lib/query-client');
    const spy = vi.spyOn(queryClientInstance, 'invalidateQueries');
    iniciarSincronizacaoAutomatica();
    window.dispatchEvent(new CustomEvent(motor.EVENTO_FILA_DE_ENVIO, { detail: { atualizar: ['estoqueLotes'], consultas: [] } }));
    const releu = (chave) => spy.mock.calls.some(([f]) => f.predicate?.({ queryKey: chave }));
    expect([releu(['estoque', 'saldo']), releu(['produtos']), releu(['areas'])]).toEqual([true, true, false]);
  });

  it('manutenção salva com internet relê o estoque; a que ficou no aparelho, não', async () => {
    const { queryClientInstance: qc } = await import('@/lib/query-client');
    const { useManutencaoDoBem } = await import('@/components/manutencao-bem/useManutencaoDoBem');
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const { result } = renderHook(() => useManutencaoDoBem(EMP, 'bem-1', 'TRATOR'), { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    const releu = () => spy.mock.calls.some(([f]) => f.predicate?.({ queryKey: ['estoque', 'saldo'] }));
    const dados = { tipo: 'CORRETIVA', data_abertura: '2026-12-20', descricao: 'FILTRO', pecas: [{ produto_id: 'p1', local_estoque_id: 'd1', quantidade: '2' }] };
    online = false;
    await act(async () => void (await result.current.lancar.mutateAsync(dados)));
    expect(releu()).toBe(false);
    online = true;
    await act(async () => void (await result.current.excluir.mutateAsync('srv-9')));
    expect(releu()).toBe(true);
  });
});
