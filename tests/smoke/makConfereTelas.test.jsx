/**
 * Uso real nas telas mais novas do MAK Studio: internet que cai, voltar no meio, datas ao contrário e o que muda por fora.
 * Definições, conferência e contas reais; o servidor é o dos outros testes.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDosRelatorios } from '../apoio/servidorDosRelatorios.js';
import { criarServidorDoImportador } from '../apoio/servidorDoImportador.js';
import { documentoPronto } from '@/domain/makRelatorios/prontos';
import { blocosDoPainel } from '@/domain/makRelatorios/meuPainel';
import { painelVazio } from '../../compartilhado/plataforma/paineis/index.js';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

const texto = (el) => el.textContent.replace(/\s/g, ' ').trim();
const clicar = (el) => act(async () => { fireEvent.click(el); });
const digitar = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
let servidor; let importador; let cair; let segurar; let cliente;
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1'); window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  servidor = criarServidorDosRelatorios({ bens: { b1: 'TRATOR TP-02' } });
  importador = criarServidorDoImportador({ porChamada: 1 });
  cair = null; segurar = null;
  instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    if (cair?.(req)) throw new TypeError('Failed to fetch');
    await segurar?.(req);
    return (await servidor.responder(req)) ?? (await importador.responder(req)) ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const Endereco = () => { const ir = useNavigate(); return <><output data-testid="endereco">{useLocation().search}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /></>; };
const abrir = async (busca) => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={['/makstudio?parte=importar', `/makstudio?${busca}`]} initialIndex={1}><QueryClientProvider client={cliente}><MakStudio /><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const abrirPaineis = (mais = '') => abrir(`parte=relatorios&ver=paineis${mais}`);
const noDialogo = async (nome) => clicar(within(await screen.findByRole('alertdialog')).getByRole('button', { name: nome }));
const cartao = (nome) => screen.findByRole('region', { name: new RegExp(`^${nome}( ·|$)`) }, { timeout: 4000 });
const parteDe = (chave, o = {}) => ({ id: 'r', tipo: 'relatorio', ...(chave.startsWith('g:') ? { salvo: chave.slice(2) } : { relatorio: chave.slice(2) }), mostra: 'grafico', largura: 'meia', ...o });
const INDICADOR = { id: 'i', tipo: 'indicador', indicador: 'patrimonio.custo_combustivel' };

describe('ver um painel', () => {
  it('a lista dos painéis que não veio é dita, e tentar de novo traz o dela', async () => {
    await servidor.semear({ ...painelVazio('Meu painel'), partes: [INDICADOR] }, 'so_eu');
    cair = (req) => req.path === '/plataforma/paineis';
    await abrirPaineis();
    expect(await screen.findByText(/Confira a internet/)).toBeInTheDocument();
    cair = null;
    await clicar(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByTestId('meu-painel')).toBeInTheDocument();
  }, 20_000);

  it('sem período no painel, cada indicador diz de quando é; com período, o que é de agora também', async () => {
    await servidor.semear({ ...painelVazio('Meu'), partes: [INDICADOR, { id: 'c', tipo: 'indicador', indicador: 'rebanho.cabecas' }] }, 'so_eu');
    await servidor.semear({ ...painelVazio('No mês'), periodo: { tipo: 'mes_anterior' }, partes: [INDICADOR, { id: 'c', tipo: 'indicador', indicador: 'rebanho.cabecas' }] }, 'so_eu');
    const linhas = async () => (await within(await screen.findByTestId('meu-painel')).findAllByRole('listitem')).map((l) => [...l.querySelectorAll('small')].map(texto).filter((x) => !x.startsWith('Antes')));
    await abrirPaineis('&meu=g:meu_1');
    expect(await linhas()).toEqual([['Últimos 90 dias'], ['Situação de agora']]);
    cleanup();
    await abrirPaineis('&meu=g:meu_2');
    expect(await linhas()).toEqual([[], ['Situação de agora']]);
  }, 20_000);

  it('atualizar que falha não deixa os números de antes passarem por novos', async () => {
    const r = await servidor.semear(documentoPronto('combustivel'), 'todos');
    await servidor.semear({ ...painelVazio('Meu'), partes: [INDICADOR, parteDe(r)] }, 'so_eu');
    await abrirPaineis();
    await cartao('Combustível por máquina');
    await waitFor(() => expect(screen.getByTestId('relatorio-grafico')).toBeInTheDocument());
    cair = (req) => /\/(gerar|valores)$/.test(req.path);
    await act(async () => { await cliente.refetchQueries({ predicate: (q) => ['painel', 'indicadores-do-painel'].includes(String(q.queryKey[1])) }); });
    await waitFor(() => expect(screen.getAllByText(/estes números são os de antes/)).toHaveLength(2));
    expect(screen.getByTestId('relatorio-grafico')).toBeInTheDocument();
    cair = null;
    for (const b of screen.getAllByRole('button', { name: 'Tentar novamente' })) await clicar(b);
    await waitFor(() => expect(screen.queryByText(/estes números são os de antes/)).toBeNull());
  }, 20_000);

  it('só dá para imprimir depois que os números chegam', async () => {
    let soltar; const espera = new Promise((ok) => { soltar = ok; });
    segurar = (req) => (req.path === '/plataforma/indicadores' ? espera : null);
    await servidor.semear({ ...painelVazio('Meu'), partes: [INDICADOR] }, 'so_eu');
    await abrirPaineis();
    await clicar(await screen.findByTestId('painel-mais'));
    expect(await screen.findByRole('menuitem', { name: 'Imprimir' })).toBeDisabled();
    await act(async () => { soltar(); });
  }, 20_000);

  it('no papel, a parte que não veio diz que não veio, e não que ainda está fazendo as contas', async () => {
    window.print = vi.fn();
    const r = await servidor.semear(documentoPronto('combustivel'), 'todos');
    await servidor.semear({ ...painelVazio('Meu'), partes: [INDICADOR, parteDe(r)] }, 'so_eu');
    cair = (req) => /\/(gerar|valores)$/.test(req.path);
    await abrirPaineis();
    await waitFor(() => expect(screen.getAllByText(/Confira a internet/)).toHaveLength(2));
    // A internet volta devagar: o que se pedisse de novo agora não chegaria a tempo.
    let soltar; const espera = new Promise((ok) => { soltar = ok; });
    cair = null;
    segurar = (req) => (/\/(gerar|valores)$/.test(req.path) ? espera : null);
    await clicar(await screen.findByTestId('painel-mais'));
    await clicar(await screen.findByRole('menuitem', { name: 'Imprimir' }));
    let noPapel = '';
    window.print = vi.fn(() => { noPapel = texto(screen.getByTestId('cadastro-impressao')); });
    await waitFor(() => expect(noPapel).toMatch(/Confira a internet/));
    expect(noPapel).not.toMatch(/Fazendo as contas/);
    await act(async () => { soltar(); });
  }, 20_000);

  it('num aparelho antigo, sem Array.at, os indicadores seguidos continuam juntos', () => {
    const { at } = Array.prototype;
    try {
      delete Array.prototype.at;
      const doc = { ...painelVazio('x'), partes: [INDICADOR, { ...INDICADOR, id: 'j', indicador: 'a.b' }] };
      expect(blocosDoPainel(doc, [], [{ id: INDICADOR.indicador }, { id: 'a.b' }]).blocos.map((b) => b.partes.length)).toEqual([2]);
    } finally { Object.defineProperty(Array.prototype, 'at', { value: at, configurable: true, writable: true, enumerable: false }); }
  });
});

describe('montar um painel', () => {
  it('com as datas ao contrário na tela, não guarda as de antes dizendo que deu certo', async () => {
    const painel = await servidor.semear({ ...painelVazio('Meu'), periodo: { tipo: 'intervalo', de: '2026-11-01', ate: '2026-11-10' }, partes: [INDICADOR] }, 'so_eu');
    await abrirPaineis(`&painel=${encodeURIComponent(painel)}`);
    await digitar(await screen.findByTestId('painel-nome'), 'Outro');
    await digitar(screen.getByLabelText(/^De/), '2026-11-20');
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('O fim vem antes do começo.'));
    await clicar(screen.getByTestId('painel-guardar'));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('O fim vem antes do começo.');
    expect(servidor.gravacoes.filter((g) => g.startsWith('PUT'))).toEqual([]);
    await noDialogo(/Entendi|OK/);
    await clicar(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.queryByText('O fim vem antes do começo.')).toBeNull();
  }, 20_000);

  it('carregar a versão atual pergunta antes de jogar fora o que ela montou', async () => {
    const painel = await servidor.semear({ ...painelVazio('Meu'), partes: [INDICADOR] }, 'so_eu');
    await abrirPaineis(`&painel=${encodeURIComponent(painel)}`);
    await digitar(await screen.findByTestId('painel-nome'), 'O meu nome');
    servidor.meus.get(painel.slice(2)).documento = { ...painelVazio('De outro aparelho'), partes: [INDICADOR] };
    await act(async () => { await cliente.invalidateQueries({ queryKey: ['mak-relatorios', 'painel-aberto'] }); });
    await clicar(await screen.findByRole('button', { name: 'Carregar a versão atual' }));
    await noDialogo('Cancelar');
    expect(screen.getByTestId('painel-nome')).toHaveValue('O meu nome');
    await clicar(screen.getByRole('button', { name: 'Carregar a versão atual' }));
    await noDialogo('Carregar');
    expect(screen.getByTestId('painel-nome')).toHaveValue('De outro aparelho');
  }, 20_000);

  it('Incluir não diz que ela não tem relatórios quando a lista é que não veio', async () => {
    await servidor.semear(documentoPronto('combustivel'), 'so_eu');
    cair = (req) => ['/plataforma/relatorios', '/plataforma/indicadores'].includes(req.path);
    await abrirPaineis();
    await clicar(await screen.findByTestId('painel-novo'));
    await clicar(await screen.findByTestId('painel-incluir'));
    const janela = within(await screen.findByTestId('painel-janela-incluir'));
    expect(await janela.findByText(/Confira a internet/)).toBeInTheDocument();
    expect(janela.queryByText(/Você ainda não tem relatórios|Nenhum indicador disponível/)).toBeNull();
    cair = null;
    await clicar(janela.getByRole('button', { name: 'Tentar novamente' }));
    await clicar(janela.getByRole('radio', { name: 'Relatórios' }));
    expect(await janela.findByRole('switch', { name: 'Combustível por máquina' })).toBeInTheDocument();
  }, 20_000);

  it('o relatório sem gráfico não oferece mostrar o gráfico', async () => {
    const r = await servidor.semear({ ...documentoPronto('combustivel'), grafico: null }, 'so_eu');
    const painel = await servidor.semear({ ...painelVazio('Meu'), partes: [parteDe(r, { mostra: 'tabela' })] }, 'so_eu');
    await abrirPaineis(`&painel=${encodeURIComponent(painel)}`);
    await cartao('Combustível por máquina');
    await clicar(screen.getByRole('button', { name: 'Opções de Combustível por máquina' }));
    expect(await screen.findByRole('menuitem', { name: 'Tirar do painel' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Mostrar o gráfico' })).toBeNull();
  }, 20_000);
});

describe('indicador só de uma máquina', () => {
  it('a conta que caiu tem como tentar de novo, sem fechar a janela', async () => {
    const { default: JanelaDoIndicador } = await import('@/components/makRelatorios/JanelaDoIndicador');
    const bens = () => ({ status: 200, body: { items: [{ id: 'b1', nome: 'TRATOR TP-02' }], has_more: false, next_cursor: null } });
    vi.unstubAllGlobals();
    instalarBackendFake(async (req) => { if (req.path === '/bens-patrimoniais') return bens(); if (cair?.(req)) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
    cair = (req) => req.path === '/plataforma/indicadores/valores';
    const indicador = { id: INDICADOR.indicador, nome: 'Custo de combustível', valor: '1', casas: 0, avisos: [], periodo: null, recortes: [{ campo: 'bem_id' }] };
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><JanelaDoIndicador indicador={indicador} empresaId="emp-1" comparar={null} abrirRelatorio={() => {}} aoFechar={() => {}} /></QueryClientProvider></MemoryRouter>);
    const campo = await screen.findByTestId('indicador-bem_id');
    await clicar(campo.matches('button,input') ? campo : within(campo).queryByRole('combobox') ?? within(campo).getByRole('button'));
    await clicar(await screen.findByText(/TRATOR TP-02/));
    const tentar = await screen.findByRole('button', { name: 'Tentar novamente' });
    cair = null;
    await clicar(tentar);
    expect(await screen.findByText(/7\.564/)).toBeInTheDocument();
  }, 20_000);
});

describe('desfazer uma importação', () => {
  const PLANILHA = ['Descrição;Und;Grupo;Mínimo;Preço', 'Sal mineral 80;KG;Nutrição;300;4,75', 'Milho moído;KG;Nutrição;1.500,50;1,20', 'Diesel S10;L;Combustível;;6,10'].join('\n');
  const comecar = async () => {
    const id = await importador.semear('produtos.csv', PLANILHA, 'gravada');
    const { desfazer } = importador.rota;
    let soltar; const espera = new Promise((ok) => { soltar = ok; });
    let vez = 0;
    importador.rota.desfazer = async (l) => { vez += 1; if (vez === 2) await espera; return desfazer(l); };
    await abrir(`parte=importar&importacao=${id}`);
    await clicar(await screen.findByTestId('importacao-desfazer'));
    await noDialogo('Desfazer');
    await screen.findByTestId('importacao-pausar');
    return { id, soltar };
  };
  it('voltar no meio pergunta antes de parar', async () => {
    const { id, soltar } = await comecar();
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await noDialogo('Cancelar');
    expect(texto(screen.getByTestId('endereco'))).toContain(id);
    await act(async () => { soltar(); });
    expect(await screen.findByText('3 desfeitas.')).toBeInTheDocument();
  }, 20_000);
  it('pausado no meio, diz que falta e como terminar', async () => {
    const { soltar } = await comecar();
    await clicar(screen.getByTestId('importacao-pausar'));
    await act(async () => { soltar(); });
    expect(await screen.findByText('2 desfeitas.')).toBeInTheDocument();
    expect(screen.getByText(/Parou no meio\. Toque em Desfazer/)).toBeInTheDocument();
    await clicar(screen.getByTestId('importacao-desfazer'));
    await noDialogo('Desfazer');
    expect(await screen.findByText('3 desfeitas.')).toBeInTheDocument();
    expect(screen.queryByText(/Parou no meio/)).toBeNull();
  }, 20_000);
});
