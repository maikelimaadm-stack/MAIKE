/**
 * D-PROD-567 — telas montadas de verdade (auditoria 05, itens de configuração):
 *  - item 5: Consulta do lançamento mostra "Vencido" na parcela vencida;
 *  - item 6: "Confirmados na lista" soma TODOS os confirmados com os filtros (servidor), não só a página carregada;
 *  - item 8: falha ao carregar "Centro pai" aparece no campo;
 *  - item 9: data de nascimento futura é recusada na tela;
 *  - item 10: horímetro menor que a última leitura é recusado ao sair do campo e na Revisão (sem pedir a prévia).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, act, cleanup, waitFor, fireEvent } from '@testing-library/react';
import { semearAbastecimento } from './fixtures/abastecimentosFakeCore.js';
import { abrirNovo, chamadasDe, digitar, montar, permissaoCom, prepararAmbiente, preencherTrator } from './fixtures/abastecimentosTela.jsx';
import ConsultaLancamento from '@/components/financeiroGestao/ConsultaLancamento';
import FormularioCentro from '@/components/gestao/FormularioCentro';
import FormularioParceiro from '@/components/gestao/FormularioParceiro';

const sessao = vi.hoisted(() => ({ permissao: /** @type {any} */ (null), clienteId: 'cli-1' }));

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: sessao.clienteId, user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: sessao.clienteId })),
  carregarPermissaoEfetiva: vi.fn(() => Promise.resolve(sessao.permissao)),
}));
vi.mock('@/services/mapaCacheService', async (importOriginal) => ({
  ...(await importOriginal()),
  refreshMapaCacheEntry: vi.fn(async () => []),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('item 5 — Consulta do lançamento', () => {
  const titulo = (n, vencimento, status) => ({
    id: `t${n}`, numero_parcela: n, total_parcelas: 3, vencimento, valor: '100.00', valor_liquidado: '0.00', saldo: '100.00', status, liquidacoes: [],
  });

  it('parcela em aberto com vencimento antes de hoje da fazenda mostra "Vencido"; as outras seguem o servidor', () => {
    const detalhe = {
      id: 'op-1', numero: 12, status: 'CONFIRMADO', direcao: 'PAGAR', moeda: 'BRL', moeda_casas: 2, parceiro_nome: 'FORNECEDOR',
      titulos: [titulo(1, '2026-12-01', 'ABERTO'), titulo(2, '2026-12-12', 'ABERTO'), titulo(3, '2026-11-01', 'QUITADO')],
      itens: [], rateios: [], historico: [],
    };
    render(
      <ConsultaLancamento
        detalhe={detalhe}
        perfil={{ locale: 'pt-BR', moeda: 'BRL', moeda_casas: 2 }}
        fuso="America/Sao_Paulo"
        hoje="2026-12-12"
        acoes={{}}
        onLiquidar={() => {}}
        onEstornar={() => {}}
        onCancelar={() => {}}
      />,
    );
    expect(screen.getByTestId('titulo-1-status')).toHaveTextContent('Vencido');
    expect(screen.getByTestId('titulo-2-status')).toHaveTextContent('Aberto');
    expect(screen.getByTestId('titulo-3-status')).toHaveTextContent('Quitado');
  });
});

describe('item 8 — Centro pai', () => {
  it('erro ao carregar as opções de pai aparece no campo', () => {
    render(
      <FormularioCentro
        formId="f-centro"
        rotulo="centro de custo"
        onSubmit={() => {}}
        opcoesPai={[]}
        erroPais="Não foi possível carregar os centros pai. Sem conexão."
      />,
    );
    expect(screen.getByText('Não foi possível carregar os centros pai. Sem conexão.')).toBeTruthy();
  });
});

describe('item 9 — Parceiro', () => {
  const parceiro = (data_nascimento) => ({ id: 'pa-1', tipo_pessoa: 'Física', nome: 'JOSÉ', papeis: ['fornecedor'], data_nascimento });

  it('data de nascimento futura (hoje da fazenda) não salva e mostra a mensagem; hoje salva', () => {
    const onSubmit = vi.fn();
    const { unmount } = render(<FormularioParceiro initialData={parceiro('2026-12-13')} hoje="2026-12-12" onSubmit={onSubmit} />);
    fireEvent.submit(screen.getByTestId('b1-form'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Não pode ser futura')).toBeTruthy();
    unmount();
    render(<FormularioParceiro initialData={parceiro('2026-12-12')} hoje="2026-12-12" onSubmit={onSubmit} />);
    fireEvent.submit(screen.getByTestId('b1-form'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].data_nascimento).toBe('2026-12-12');
  });
});

describe('Abastecimentos (itens 6 e 10)', () => {
  let amb;
  beforeEach(async () => {
    sessao.permissao = permissaoCom({ novo: true });
    amb = await prepararAmbiente(vi);
  });
  const semearTrator = (extra = {}) =>
    semearAbastecimento(amb.estado, {
      bem_id: 'b1', tanque_id: 'tq1', produto_id: 'p1', local_estoque_id: 'l1',
      data_operacional: '2026-06-10', quantidade: '10', medidor_leitura: '1530.5', tanque_cheio: false, ...extra,
    });

  it('item 6: total de todos os confirmados com os filtros, mesmo com só uma página carregada', async () => {
    await semearTrator({ quantidade: '0.1', medidor_leitura: '1525.0' });
    await semearTrator({ quantidade: '0.2', medidor_leitura: '1526.0' });
    await semearTrator({ quantidade: '5', medidor_leitura: '1527.0' });
    amb.estado.paginaLista = 1;
    await montar();
    await screen.findByTestId('abastecimento-bem-ab-3');
    expect(screen.queryByTestId('abastecimento-bem-ab-1')).toBeNull();
    expect(await screen.findByTestId('abastecimento-totais')).toHaveTextContent('Confirmados na lista: 3 · 5,3000 L');
  });

  it('item 6: servidor sem o total → soma o que está carregado (como antes)', async () => {
    await semearTrator({ quantidade: '0.1', medidor_leitura: '1525.0' });
    await semearTrator({ quantidade: '0.2', medidor_leitura: '1526.0' });
    amb.estado.semTotaisNaLista = true;
    amb.estado.paginaLista = 1;
    await montar();
    expect(await screen.findByTestId('abastecimento-totais')).toHaveTextContent('Confirmados na lista: 1 · 0,2000 L');
  });

  it('item 10: horímetro menor que a última leitura é recusado ao sair do campo e na Revisão', async () => {
    await montar();
    const form = await abrirNovo();
    await preencherTrator(form, { leitura: '1.500' });
    await waitFor(() => expect(form).toHaveTextContent('Menor que a última leitura (1.520,5 h em 01/06/2026).'));
    // Corrigir apaga o aviso.
    digitar(form, 'abastecimento-leitura', '1.550,5');
    await waitFor(() => expect(form).not.toHaveTextContent('Menor que a última leitura'));
    // Na Revisão também: nada vai ao servidor.
    digitar(form, 'abastecimento-leitura', '1.500');
    await act(async () => {
      within(form).getByTestId('abastecimento-previa').click();
    });
    await waitFor(() => expect(form).toHaveTextContent('Menor que a última leitura (1.520,5 h em 01/06/2026).'));
    expect(chamadasDe(amb.backend, 'POST', '/patrimonio-abastecimentos-previa')).toEqual([]);
  });
});
