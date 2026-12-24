/**
 * D-PROD-805 — os avisos das automações no MAK Studio: ler, abrir o registro, adiar, arquivar e escolher o que avisa.
 * Mocks só da borda: sessão e rede. Dados inventados.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDasAutomacoes } from '../apoio/servidorDasAutomacoes.js';
import { encontrar, montarAvisos } from '../../compartilhado/plataforma/automacoes/index.js';
import { destinoDoAviso, voltaEm } from '@/domain/makAutomacoes/avisos';
import { registroPedido } from '@/lib/vinculos/vinculosBus';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissoes: vi.fn(async () => ({ isAdmin: true, permissoes: [] })) }));

/** A lista do sistema, no lugar do aparelho: `tem` liga o recurso, `pedido` é o que a tela mandou. @type {{ tem: boolean, abre: boolean, pedido: any }} */
const aparelho = vi.hoisted(() => ({ tem: false, abre: true, pedido: null }));
vi.mock('@/lib/nativo/listaDoSistema', async (importOriginal) => ({ ...(await importOriginal()), listaComChaveDisponivel: () => aparelho.tem, useListaDoSistema: (/** @type {any} */ p) => { if (p.aberta) aparelho.pedido = p; return Boolean(p.aberta) && aparelho.abre; } }));

const AVISOS = [
  { id: 'a1', modulo: 'estoque', titulo: 'Sal mineral acabando', texto: 'Sal mineral: 40 kg', prioridade: 'critica', registro_tipo: 'Produto', registro_id: 'p1' },
  { id: 'a2', modulo: 'studio', titulo: 'Venda de madeira entregue', texto: 'João: entregue', categoria: 'tarefa', registro_tipo: 'studio.mod-1', registro_id: 'reg-9' },
  { id: 'a3', modulo: 'patrimonio', titulo: 'Revisão pronta para conferir', categoria: 'aprovacao', registro_tipo: 'PropostaAutomacao' },
  { id: 'a4', modulo: 'automacoes', titulo: 'Lembrete da semana', categoria: 'informacao', lido_em: '2026-11-15T10:00:00.000Z' },
];
let backend; let cair; let caixa;
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  Element.prototype.scrollIntoView = vi.fn();
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  Object.assign(aparelho, { tem: false, abre: true, pedido: null });
  caixa = AVISOS;
  let servidor = null;
  cair = null;
  backend = instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    if (cair?.(req)) { cair = null; throw new TypeError('Failed to fetch'); }
    servidor ??= criarServidorDasAutomacoes({ avisos: caixa });
    return (await servidor.responder(req)) ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const Endereco = () => { const { pathname, search } = useLocation(); return <output data-testid="endereco">{pathname}{search}</output>; };
const abrir = async () => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={['/makstudio?parte=automacoes']}><QueryClientProvider client={cliente}><Routes><Route path="/makstudio" element={<MakStudio />} /><Route path="*" element={null} /></Routes><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
  await clicar(within(await screen.findByTestId('automacao-avisos-novos')).getByRole('button', { name: 'Ver avisos' }));
  return screen.findByTestId('automacao-janela-avisos');
};
const endereco = () => screen.getByTestId('endereco').textContent;
const titulos = () => screen.queryAllByTestId('automacao-aviso').map((x) => x.querySelector('b').textContent);
const naLinha = async (titulo) => within((await screen.findByText(titulo)).closest('li'));
const pelaMenu = async (titulo, opcao) => { await clicar((await naLinha(titulo)).getByRole('button', { name: `Opções de ${titulo}` })); await clicar(await screen.findByRole('menuitem', { name: opcao })); };
const vista = (nome) => clicar(within(screen.getByTestId('avisos-vistas')).getByRole('radio', { name: nome }));
const marcacoes = () => backend.chamadas.filter((c) => c.path === '/plataforma/avisos/marcar').map((c) => c.body);

describe('os avisos', () => {
  it('a lista diz quantos são novos, e a janela mostra só os novos', async () => {
    const janela = await abrir();
    expect(screen.getByTestId('automacao-avisos-novos')).toHaveTextContent('3 avisos novos, 1 crítico');
    await waitFor(() => expect(titulos()).toEqual(['Sal mineral acabando', 'Venda de madeira entregue', 'Revisão pronta para conferir']));
    expect(janela).toHaveTextContent('Crítico');
    expect(janela).toHaveTextContent('Sal mineral: 40 kg');
    await vista('Todos');
    await waitFor(() => expect(titulos()).toContain('Lembrete da semana'));
    // O lembrete não é de um registro: só informa.
    expect((await naLinha('Lembrete da semana')).queryByRole('button', { name: /Abrir registro/ })).toBeNull();
  });

  it('adiar e arquivar tiram da lista, e devolver traz de volta', async () => {
    await abrir();
    await pelaMenu('Sal mineral acabando', 'Adiar 3 dias');
    await waitFor(() => expect(titulos()).not.toContain('Sal mineral acabando'));
    expect(marcacoes()[0]).toEqual({ empresa_id: 'emp-1', ids: ['a1'], acao: 'adiar', ate: voltaEm(3) });
    await pelaMenu('Venda de madeira entregue', 'Arquivar');
    await waitFor(() => expect(titulos()).toEqual(['Revisão pronta para conferir']));
    await vista('Adiados');
    await waitFor(() => expect(titulos()).toEqual(['Sal mineral acabando']));
    expect(screen.getByTestId('automacao-aviso')).toHaveTextContent('volta em');
    await pelaMenu('Sal mineral acabando', 'Devolver para a lista');
    await waitFor(() => expect(screen.getByText('Nenhum aviso adiado.')).toBeTruthy());
    await vista('Arquivados');
    await waitFor(() => expect(titulos()).toEqual(['Venda de madeira entregue']));
  });

  it('marcar todos como lidos esvazia os novos e a faixa some', async () => {
    await abrir();
    await waitFor(() => expect(titulos()).toHaveLength(3));
    await clicar(screen.getByRole('button', { name: 'Marcar todos como lidos' }));
    expect(await screen.findByText('Nenhum aviso novo.')).toBeTruthy();
    expect(marcacoes()).toEqual([{ empresa_id: 'emp-1', ids: ['a1', 'a2', 'a3'], acao: 'ler' }]);
    await waitFor(() => expect(screen.queryByTestId('automacao-avisos-novos')).toBeNull());
  });

  it('com mais avisos do que a janela carregou, marcar todos alcança os outros', async () => {
    caixa = Array.from({ length: 230 }, (_, n) => ({ ...AVISOS[0], id: `v${n}`, titulo: `Aviso ${n}` }));
    await abrir();
    await waitFor(() => expect(titulos()).toHaveLength(50));
    await clicar(screen.getByRole('button', { name: 'Marcar todos como lidos' }));
    expect(await screen.findByText('Nenhum aviso novo.')).toBeTruthy();
    expect(marcacoes().map((m) => m.ids.length)).toEqual([100, 100, 30]);
  });

  it('sem internet, o aviso continua e a pessoa sabe', async () => {
    await abrir();
    cair = (req) => req.path === '/plataforma/avisos/marcar';
    await pelaMenu('Sal mineral acabando', 'Arquivar');
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para mudar');
    await waitFor(() => expect(titulos()).toContain('Sal mineral acabando'));
  });

  it('abrir leva ao registro do módulo criado e conta como lido', async () => {
    await abrir();
    await clicar((await naLinha('Venda de madeira entregue')).getByRole('button', { name: /Abrir registro/ }));
    await waitFor(() => expect(endereco().toLowerCase()).toBe('/modulocriado?m=mod-1&r=reg-9'));
    expect(marcacoes()).toEqual([{ empresa_id: 'emp-1', ids: ['a2'], acao: 'ler' }]);
  });

  it('abrir um registro do sistema vai para a tela dele, com o registro pedido', async () => {
    await abrir();
    await clicar((await naLinha('Sal mineral acabando')).getByRole('button', { name: /Abrir registro/ }));
    await waitFor(() => expect(endereco().toLowerCase()).toBe('/produtos'));
    expect(registroPedido(['Produto'])).toMatchObject({ tipo: 'Produto', id: 'p1' });
  });

  it('o que está pronto para conferir abre os lançamentos', async () => {
    await abrir();
    await clicar((await naLinha('Revisão pronta para conferir')).getByRole('button', { name: /Abrir registro|Ver lançamentos/ }));
    expect(await screen.findByTestId('automacao-janela-propostas')).toBeTruthy();
  });

  it('o que me avisa: desligar um assunto e pôr horário de silêncio', async () => {
    await abrir();
    await clicar(screen.getByRole('button', { name: 'O que me avisa' }));
    const janela = await screen.findByTestId('automacao-janela-preferencias');
    await clicar(await within(janela).findByRole('switch', { name: 'Máquinas' }));
    await clicar(within(janela).getByRole('switch', { name: 'Horário de silêncio' }));
    await escolherOpcao(within(janela).getByLabelText('Até as'), '05:00');
    await clicar(within(janela).getByRole('button', { name: 'Salvar' }));
    await screen.findByTestId('automacao-janela-avisos');
    const gravou = backend.chamadas.find((c) => c.method === 'PUT');
    expect(gravou.body).toEqual({ desligadas: ['maquinas'], silencio_de: 21, silencio_ate: 5 });
    await clicar(screen.getByRole('button', { name: 'O que me avisa' }));
    expect(await screen.findByRole('switch', { name: 'Máquinas' })).toHaveAttribute('aria-checked', 'false');
  });

  it('no iPhone, os assuntos abrem na lista do sistema; se ela não abrir, valem as chaves da página', async () => {
    aparelho.tem = true;
    await abrir();
    await clicar(screen.getByRole('button', { name: 'O que me avisa' }));
    const janela = await screen.findByTestId('automacao-janela-preferencias');
    await clicar(await within(janela).findByRole('button', { name: /^Assuntos: (\d+) de \1 avisam$/ }));
    expect(within(janela).queryByRole('switch', { name: 'Máquinas' })).toBeNull();
    expect(aparelho.pedido.opcoes).toContainEqual({ id: 'maquinas', rotulo: 'Máquinas', tipo: 'chave', ligado: true });
    // Duas trocas seguidas, antes de a tela desenhar de novo.
    await act(async () => { aparelho.pedido.aoChavear('maquinas', false); aparelho.pedido.aoChavear('estoque', false); });
    await act(async () => { aparelho.pedido.aoFechar(); });
    await clicar(within(janela).getByRole('button', { name: 'Salvar' }));
    await screen.findByTestId('automacao-janela-avisos');
    expect(backend.chamadas.find((c) => c.method === 'PUT').body.desligadas).toEqual(['maquinas', 'estoque']);
    aparelho.abre = false;
    await clicar(screen.getByRole('button', { name: 'O que me avisa' }));
    await clicar(await screen.findByRole('button', { name: /^Assuntos:/ }));
    expect(screen.getByRole('switch', { name: 'Máquinas' })).toHaveAttribute('aria-checked', 'false');
  });
});

describe('para onde leva', () => {
  it('o registro inativo, que a tela dele não mostra, não vira botão; o ativo abre pelo número (D-PROD-853)', () => {
    const doc = { olhar: { fonte: 'f' }, se: null };
    const existe = /** @type {any} */ ({ fontes: { f: { nome: 'F', chave: [], campos: [{ id: 'nome', nome: 'Nome', tipo: 'texto' }] } }, fatos: {}, indicadores: {}, operacoes: {} });
    const acao = { id: 'a', tipo: 'avisar', titulo: 'x', texto: '{nome}', categoria: 'geral', prioridade: 'normal', juntar: false };
    const avisoDe = (/** @type {any} */ l) => montarAvisos(acao, encontrar(doc, [{ _id: 'r1', nome: 'TRATOR', ...l }], /** @type {any} */ ({ existe, hoje: '2026-12-24' })), { campos: existe.fontes.f.campos, formatar: (/** @type {any} */ v) => String(v) })[0];
    expect(avisoDe({ _abre: null })).toMatchObject({ registro_id: null, abre: null });
    expect(avisoDe({ _abre: { tipo: 'T', id: 'r1', numero: '7' } })).toMatchObject({ registro_id: 'r1', abre: { numero: '7' } });
    expect(avisoDe({})).toMatchObject({ registro_id: 'r1', abre: null });
  });
  it('sem registro, ou de tela que não existe, o aviso só informa', () => {
    expect(destinoDoAviso({ registro_tipo: null, registro_id: null }, 'emp-1')).toBeNull();
    expect(destinoDoAviso({ registro_tipo: 'PosicaoRebanho', registro_id: 'x' }, 'emp-1')).toBeNull();
  });
  it('o que abre um relatório leva a ele (D-PROD-850)', () => {
    // A conta a vencer abre o lançamento dela, achado pelo número (D-PROD-853).
    expect(destinoDoAviso({ registro_tipo: 'OperacaoFinanceira', registro_id: 'op1', dados: { registro: { numero: 'LF-7', titulo: null } } }, 'emp-1')).toMatchObject({ tipo: 'registro', destino: { tela: 'LancamentosFinanceiros', id: 'op1', busca: 'LF-7' } });
    expect(destinoDoAviso({ registro_tipo: 'Relatorio', registro_id: 'r1' }, 'emp-1')).toEqual({ tipo: 'relatorio', url: 'MakStudio?parte=relatorios&relatorio=d%3Ar1' });
  });
  it('adiar volta de manhã, no dia certo, também na virada do mês', () => {
    const d = new Date(voltaEm(3, new Date(2026, 10, 29, 23, 50)));
    expect([d.getMonth(), d.getDate(), d.getHours()]).toEqual([11, 2, 6]);
  });
});
