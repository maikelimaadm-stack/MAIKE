/** D-PROD-807 — a segunda revisão das quatro abas: o que a simulação diz, o painel sem repetidos, o período de cada um e a hora da fazenda. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AbaHistorico from '@/components/makAutomacoes/AbaHistorico';
import { simulacaoEmFrases } from '@/components/makAutomacoes/PainelDaAutomacao';
import { escolhaDoPeriodo, escolhasDePeriodo } from '@/components/makRelatorios/PecasDoRelatorio';
import VersoesDaDefinicao from '@/components/makStudio/VersoesDaDefinicao';
import { periodoDoTipo } from '@/domain/makRelatorios/editor';
import { doPainel, oDeTodosIgual } from '@/domain/makRelatorios/lista';
import { cartoesDoPainel, pedidoDoCartao } from '@/domain/makRelatorios/painel';
import { avisosDoIndicador } from '@/domain/makRelatorios/valores';
import { listEmpresas } from '@/services/empresaService';
import { historicoDaAutomacao } from '@/services/makAutomacoesService';

vi.mock('@/services/empresaService', async (o) => ({ ...(await o()), listEmpresas: vi.fn() }));
vi.mock('@/services/makAutomacoesService', async (o) => ({ ...(await o()), historicoDaAutomacao: vi.fn() }));
beforeEach(() => { vi.mocked(listEmpresas).mockResolvedValue([{ id: 'e1', nome: 'Boa Vista', fuso_horario: 'America/Cuiaba' }]); });
afterEach(cleanup);
const montar = (x) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{x}</QueryClientProvider>);

describe('o que a simulação diz', () => {
  const avisar = { id: 'a', tipo: 'avisar' };
  const doc = (o) => ({ quando: { tipo: 'fato', fatos: ['abastecimento.confirmado'] }, olhar: null, entao: [avisar], ...o });
  const h = { dias: 30, fatos: 12, avisos: 0, cortado: false };
  it('quem olha outros dados, ou só deixa pronto, não "não teria avisado": diz quantas vezes teria rodado', () => {
    expect(simulacaoEmFrases({ agora: { total: 3 }, historico: h }, doc({ olhar: { fonte: 'patrimonio.manutencoes' } }))).toEqual(['Se rodasse agora, acharia 3 casos.', 'Nos últimos 30 dias, teria rodado 12 vezes.']);
    expect(simulacaoEmFrases({ agora: null, historico: { ...h, cortado: true } }, doc({ entao: [{ id: 'p', tipo: 'propor' }] }))).toEqual(['Nos últimos 30 dias, teria rodado mais de 12 vezes.']);
    expect(simulacaoEmFrases({ agora: null, historico: { ...h, fatos: 0 } }, doc({ entao: [{ id: 'p', tipo: 'propor' }] }))).toEqual(['Nos últimos 30 dias, não teria rodado.']);
  });
  it('só o que acabou de acontecer: os casos são dos últimos dias, e não de agora', () => {
    expect(simulacaoEmFrases({ agora: { total: 40 }, historico: { ...h, avisos: 5 } }, doc({ olhar: { fonte: 'x', so_do_fato: true } }))).toEqual(['Nos últimos 30 dias, houve 40 casos.', 'Nos últimos 30 dias, teria avisado 5 vezes.']);
  });
  it('por horário, continua como estava', () => {
    expect(simulacaoEmFrases({ agora: { total: 0 }, historico: { dias: 7, fatos: null, avisos: 0 } }, doc({ quando: { tipo: 'horario' } }))).toEqual(['Se rodasse agora, não acharia nada.', 'Nos últimos 7 dias, não teria avisado.']);
  });
});

describe('o painel', () => {
  const l = (id, o = {}) => /** @type {any} */ ({ id, nome: 'Vendas', fonte: 'f', situacao: id[0] === 'g' ? 'so_eu' : 'todos', motivo: null, painel: { grupo: null, por_tempo: false }, periodo: null, ...o });
  it('o guardado e o publicado com o mesmo nome aparecem uma vez, o dela', () => {
    expect(doPainel([l('g:1'), l('d:1', { nome: 'vendas ' }), l('d:2', { nome: 'Outro' })], 'f').map((x) => x.id)).toEqual(['g:1', 'd:2']);
    expect(oDeTodosIgual([l('g:1'), l('d:1')], { nome: ' VENDAS', fonte: 'f' })?.id).toBe('d:1');
    expect(oDeTodosIgual([l('d:1')], { nome: 'Vendas', fonte: 'outra' })).toBe(null);
  });
  it('o que olha para a frente fica no período dele, e o título diz qual', () => {
    const [c] = cartoesDoPainel([l('d:1', { nome: 'Contas a pagar', periodo: { tipo: 'proximos_dias', dias: 7 } })], []);
    expect([c.titulo, pedidoDoCartao(c, { tipo: 'mes_ate_hoje' })]).toEqual(['Contas a pagar · Próximos 7 dias', { id: '1' }]);
  });
});

describe('os indicadores e os períodos', () => {
  it('quantos dias já vêm na escolha, com o que está em uso', () => {
    const atual = { tipo: 'ultimos_dias', dias: 45 };
    expect(escolhasDePeriodo(atual).filter((o) => o.value.startsWith('ultimos')).map((o) => o.label)).toEqual([7, 30, 45, 90, 180, 365].map((n) => `Últimos ${n} dias`));
    for (const o of escolhasDePeriodo(atual)) expect(escolhaDoPeriodo(periodoDoTipo(o.value, null, '2026-12-23'))).toBe(o.value);
  });
  it('vazio sempre diz por quê', () => {
    for (const motivo of ['SEM_DADOS', 'VALOR_AUSENTE', 'DIVISAO_POR_ZERO']) expect(avisosDoIndicador({ valor: null, motivo })).toHaveLength(1);
  });
});

describe('o histórico e as versões', () => {
  it('sem a lista, não diz que nunca rodou: carrega, ou deixa tentar de novo', () => {
    const refetch = vi.fn();
    const { rerender } = montar(<AbaHistorico andamentoId={null} empresaId="e1" daLista={{ isPending: true, error: null, refetch }} />);
    expect(screen.getByText('Carregando…')).toBeInTheDocument();
    rerender(<QueryClientProvider client={new QueryClient()}><AbaHistorico andamentoId={null} empresaId="e1" daLista={{ isPending: false, error: new Error('x'), refetch }} /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(refetch).toHaveBeenCalled();
    rerender(<QueryClientProvider client={new QueryClient()}><AbaHistorico andamentoId={null} empresaId="e1" daLista={{ isPending: false, error: null, refetch }} /></QueryClientProvider>);
    expect(screen.getByText('O histórico começa depois de publicar e ligar.')).toBeInTheDocument();
  });
  it('a hora é a da fazenda, e com cem a lista diz que há mais', async () => {
    vi.mocked(historicoDaAutomacao).mockResolvedValue(Array.from({ length: 100 }, (_, i) => ({ id: String(i), em: '2026-11-16T11:00:00.000Z', resultado: 'FEZ', avisos: 1, propostas: 0 })));
    montar(<AbaHistorico andamentoId="x" empresaId="e1" />);
    expect(await screen.findByText('As 100 mais recentes.')).toBeInTheDocument();
    expect((await screen.findAllByText(/16\/11\/2026,? 07:00/)).length).toBe(100);
  });
  it('quem só vê não ganha botão que o servidor recusaria', () => {
    const props = /** @type {any} */ ({ gravada: { definicao: { nome: 'X', situacao: 'publicado', versao_real: 1 }, publicacao: { igual: false }, versoes: [{ numero: 1, criado_em: '2026-11-16T11:00:00.000Z' }] }, pendente: false, travada: false, testId: 'v', porta: {}, textos: {}, aoMudar: async () => {}, aoArquivar: () => {}, empresaId: 'e1' });
    montar(<VersoesDaDefinicao {...props} pode={{ montar: false, publicar: false }} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent.trim())).toEqual(['O que mudou']);
    cleanup();
    montar(<VersoesDaDefinicao {...props} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent.trim())).toEqual(['O que mudou', 'Voltar', 'Tirar de uso', 'Arquivar']);
  });
});
