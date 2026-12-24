/**
 * D-PROD-843 na tela — o que já se decidiu continua à vista, o arquivado volta e o filtro dos avisos. O serviço das definições é o
 * real, em memória; o caminho contra o banco está em plataformaAutomacoes e plataformaRelatorios. Dados inventados.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake, rotulosDasOpcoes } from './fixtures/gestaoBackendFake.js';
import { criarServidorDasAutomacoes } from '../apoio/servidorDasAutomacoes.js';
import { criarServidorDosRelatorios } from '../apoio/servidorDosRelatorios.js';
import { documentoPronto } from '@/domain/makAutomacoes/prontas';
import { documentoPronto as relatorioPronto } from '@/domain/makRelatorios/prontos';
import { registroPedido } from '@/lib/vinculos/vinculosBus';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissoes: vi.fn(async () => ({ isAdmin: true, permissoes: [] })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

const feita = (id, mais) => ({ id, titulo: `Revisão ${id}`, operacao_nome: 'Manutenção de máquina', situacao: 'CONFIRMADA', decidida_por_nome: 'ANA', decidida_em: '2026-11-12T13:00:00.000Z', vence_em: '2026-11-20T13:00:00.000Z', registro: null, linhas: [{ rotulo: 'Tipo', valor: 'PREVENTIVA' }], ...mais });
let servidor; let relatorios; let backend; let cair;
const ligar = (o = {}) => { servidor = criarServidorDasAutomacoes(o); };
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  ligar();
  cair = null;
  relatorios = criarServidorDosRelatorios();
  backend = instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    if (cair?.(req)) { cair = null; throw new TypeError('Failed to fetch'); }
    return (await relatorios.responder(req)) ?? (await servidor.responder(req)) ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const texto = (el) => el.textContent.replace(/\s/g, ' ').trim();
const Endereco = () => { const { pathname, search } = useLocation(); return <output data-testid="endereco">{pathname}{search}</output>; };
const abrir = async (parte) => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={[`/makstudio?parte=${parte}`]}><QueryClientProvider client={cliente}><Routes><Route path="/makstudio" element={<MakStudio />} /><Route path="*" element={null} /></Routes><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const noMais = async (nome) => {
  await clicar((await screen.findAllByRole('button', { name: /Mais op/ }))[0]);
  await clicar(await screen.findByRole('menuitem', { name: nome }));
};
const vista = (nome) => clicar(within(screen.getByTestId('propostas-vistas')).getByRole('radio', { name: nome }));

describe('os lançamentos prontos', () => {
  it('com mais de uma página esperando, diz que há mais e carrega o resto; o que é de antes da mudança avisa (D-PROD-851)', async () => {
    ligar({ propostas: Array.from({ length: 53 }, (_, i) => feita(`p${i}`, { situacao: 'PENDENTE', decidida_em: null, de_antes: i === 0, linhas: [] })) });
    await abrir('automacoes');
    expect(await screen.findByTestId('automacao-esperando')).toHaveTextContent('Mais de 50 lançamentos prontos esperam a sua confirmação.');
    await noMais('Lançamentos prontos');
    expect(await screen.findAllByTestId('automacao-proposta')).toHaveLength(50);
    expect(screen.getAllByTestId('automacao-de-antes')).toHaveLength(1);
    await clicar(screen.getByRole('button', { name: 'Carregar mais' }));
    await waitFor(() => expect(screen.getAllByTestId('automacao-proposta')).toHaveLength(53));
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
  });
  it('sem nenhum esperando, o histórico continua no menu: quem lançou, o registro, e o que terminou sem lançar', async () => {
    ligar({ decididas: [
      feita('a', { registro: { tipo: 'studio.mod-1', id: 'reg-7', numero: 7 } }), feita('b', { decidida_por_nome: null }), feita('f', { situacao: 'ENCERRADA', desfeita: true }),
      feita('c', { situacao: 'RECUSADA' }), feita('d', { situacao: 'VENCIDA', decidida_em: null, decidida_por_nome: null }), feita('e', { situacao: 'ENCERRADA', decidida_em: null, decidida_por_nome: null }),
    ] });
    await abrir('automacoes');
    await noMais('Lançamentos prontos');
    await screen.findByText('Nenhum lançamento esperando.');
    await vista('Lançados');
    const [a, b, f] = await screen.findAllByTestId('automacao-decidida');
    expect(texto(f)).toContain('lançado por ANA em 12/11/2026 e depois desfeito');
    expect(texto(a)).toContain('Manutenção de máquina · lançado por ANA em 12/11/2026');
    expect(texto(a)).toContain('Preventiva');
    expect(texto(b)).toContain('lançado em 12/11/2026');
    expect(within(b).queryByRole('button')).toBeNull();
    await vista('Não lançados');
    expect((await screen.findAllByTestId('automacao-decidida')).map((x) => texto(x.querySelector('small')).split(' · ')[1])).toEqual(['recusado por ANA em 12/11/2026', 'venceu em 20/11/2026 sem ninguém decidir', 'a situação acabou antes de alguém decidir']);
    await vista('Lançados');
    await clicar(await screen.findByRole('button', { name: 'Abrir registro: Revisão a' }));
    expect(screen.getByTestId('endereco').textContent).toMatch(/mod-1.*r=reg-7/);
  });
  it('o registro do sistema abre na tela dele, pelo número; e a lista carrega mais', async () => {
    ligar({ decididas: Array.from({ length: 60 }, (_, i) => feita(String(i), { registro: { tipo: 'AbastecimentoBem', id: `ab-${i}`, numero: 90 + i } })) });
    await abrir('automacoes');
    await noMais('Lançamentos prontos');
    await screen.findByTestId('propostas-vistas');
    await vista('Lançados');
    await waitFor(() => expect(screen.getAllByTestId('automacao-decidida')).toHaveLength(50));
    cair = (req) => /depois=/.test(String(req.query ?? req.url));
    await clicar(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Confira a internet');
    await clicar(screen.getByRole('button', { name: 'Carregar mais' }));
    await waitFor(() => expect(screen.getAllByTestId('automacao-decidida')).toHaveLength(60));
    await clicar(screen.getByRole('button', { name: 'Abrir registro: Revisão 3' }));
    expect(registroPedido('AbastecimentoBem')).toMatchObject({ id: 'ab-3', numero: '93' });
  });
});

describe('o arquivado volta', () => {
  const arquivar = async (s, id) => { const { definicao: d } = await s.defs.abrir(s.EU, id); await s.defs.mudarSituacao(s.EU, { operation_id: `arq-${id}`, id, versao: d.versao, situacao: 'arquivado' }); };
  it('automação: a que nunca teve versão volta em rascunho, a que já teve volta fora de uso, e as duas somem dos arquivados', async () => {
    const [nova, usada] = [await servidor.semear(documentoPronto('tarefa-atrasada')), await servidor.semear(documentoPronto('morte-no-rebanho'), { publicada: true, linha: { ativo: false } })];
    await arquivar(servidor, nova);
    await arquivar(servidor, usada);
    await abrir('automacoes');
    await screen.findByText('Do que você quer ser avisado?');
    expect(screen.queryByTestId('studio-meus')).toBeNull();
    await noMais('Arquivados');
    const janela = await screen.findByTestId('studio-janela-arquivados');
    await clicar(await within(janela).findByRole('button', { name: 'Devolver para a lista: Tarefa atrasada' }));
    await waitFor(() => expect(within(janela).queryAllByTestId('studio-arquivado')).toHaveLength(1));
    await clicar(within(janela).getByRole('button', { name: 'Devolver para a lista: Morte no rebanho' }));
    await waitFor(() => expect(within(janela).queryAllByTestId('studio-arquivado')).toHaveLength(0));
    expect(texto(janela)).toContain('Nenhuma automação arquivada.');
    expect([(await servidor.defs.abrir(servidor.EU, nova)).definicao.situacao, (await servidor.defs.abrir(servidor.EU, usada)).definicao.situacao]).toEqual(['rascunho', 'desativado']);
    // As duas voltam para a primeira tela, cada uma dizendo como está.
    await waitFor(() => expect(texto(screen.getByTestId('studio-meus'))).toMatch(/Tarefa atrasadaFalta ligar.*Morte no rebanhoFora de uso|Morte no rebanhoFora de uso.*Tarefa atrasadaFalta ligar/));
  });
  it('relatório: a mesma janela', async () => {
    const { definicao: d } = await relatorios.defs.criar(relatorios.EU, { operation_id: 'nasce-1', documento: relatorioPronto('tarefas-por-responsavel') });
    await relatorios.defs.mudarSituacao(relatorios.EU, { operation_id: 'arq-rel', id: d.id, versao: d.versao, situacao: 'arquivado' });
    await abrir('relatorios');
    await noMais('Arquivados');
    await clicar(await screen.findByRole('button', { name: 'Devolver para a lista: Tarefas por responsável' }));
    await waitFor(async () => expect((await relatorios.defs.abrir(relatorios.EU, d.id)).definicao.situacao).toBe('rascunho'));
    await screen.findByText('Nenhum relatório arquivado.');
  });
});

it('avisos: o filtro por tipo vale na lista e em marcar todos', async () => {
  ligar({ avisos: [{ id: 'a1', modulo: 'estoque', titulo: 'Sal acabando' }, { id: 'a2', modulo: 'financeiro', titulo: 'Conta vence', categoria: 'financeiro' }] });
  await abrir('automacoes');
  await noMais('Avisos');
  await screen.findByText('Conta vence');
  await escolherOpcao(screen.getByRole('combobox', { name: 'Tipo de aviso' }), 'Financeiro');
  const tipos = await rotulosDasOpcoes(screen.getByRole('combobox', { name: 'Tipo de aviso' }));
  expect([tipos[0], tipos.length]).toEqual(['Todos os tipos', 13]);
  await waitFor(() => expect(screen.getAllByTestId('automacao-aviso').map((x) => x.querySelector('b').textContent)).toEqual(['Conta vence']));
  await clicar(screen.getByRole('button', { name: 'Marcar todos como lidos' }));
  await waitFor(() => expect(backend.chamadas.filter((c) => c.path === '/plataforma/avisos/marcar').map((c) => c.body.ids)).toEqual([['a2']]));
  await screen.findByText('Nenhum aviso deste tipo aqui.');
});
