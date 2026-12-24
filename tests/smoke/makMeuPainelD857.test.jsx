/** D-PROD-857 — o painel montado pela pessoa: escolher, arrumar, guardar, publicar e ver. Definições, conferência e contas reais. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDosRelatorios } from '../apoio/servidorDosRelatorios.js';
import { documentoPronto } from '@/domain/makRelatorios/prontos';
import { criarFila } from '@/lib/filaDePedidos';
import { aceitosDoPainel, blocosDoPainel, jaIncluidos, parteDoRelatorio, pedidoDaParte, tituloDaParte, vizinhosDaParte } from '@/domain/makRelatorios/meuPainel';
import { painelVazio } from '../../compartilhado/plataforma/paineis/index.js';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

const texto = (el) => el.textContent.replace(/\s/g, ' ').trim();
const clicar = (el) => act(async () => { fireEvent.click(el); });
const digitar = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
let servidor; let cair;
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1'); window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  servidor = criarServidorDosRelatorios({ bens: { b1: 'TRATOR TP-02' } });
  cair = null;
  instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    if (req.path === '/bens-patrimoniais') return { status: 200, body: { items: [{ id: 'b1', nome: 'TRATOR 01' }], has_more: false, next_cursor: null } };
    if (cair?.(req)) throw new TypeError('Failed to fetch');
    return (await servidor.responder(req)) ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const Endereco = () => <output data-testid="endereco">{useLocation().search}</output>;
const abrir = async (mais = '') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  render(<MemoryRouter initialEntries={[`/makstudio?parte=relatorios&ver=paineis${mais}`]}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })}><MakStudio /><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const noDialogo = async (nome) => clicar(within(await screen.findByRole('alertdialog')).getByRole('button', { name: nome }));
const cartao = (nome) => screen.findByRole('region', { name: new RegExp(`^${nome}( ·|$)`) }, { timeout: 4000 });
const noMenu = async (nome, opcao) => { await clicar(screen.getByRole('button', { name: `Opções de ${nome}` })); await clicar(await screen.findByRole('menuitem', { name: opcao })); };
const ligar = async (nome) => clicar(await within(screen.getByTestId('painel-janela-incluir')).findByRole('switch', { name: nome }));
const ordem = () => [...screen.getByTestId('meu-painel').children].map((x) => x.getAttribute('aria-label') ?? texto(x).slice(0, 24));

describe('as regras', () => {
  const linha = (id, o = {}) => /** @type {any} */ ({ id, nome: id, fonte: 'f', periodo: { tipo: 'mes_atual' }, situacao: 'todos', motivo: null, por_tempo: false, grafico: true, ...o });
  it('indicadores seguidos ficam juntos; o que ela não abre fica de fora, sem quebrar o resto', () => {
    const doc = { ...painelVazio('x'), partes: [{ id: '1', tipo: 'indicador', indicador: 'a.b' }, { id: '2', tipo: 'indicador', indicador: 'c.d' }, { id: '3', tipo: 'relatorio', relatorio: 'r1' }, { id: '4', tipo: 'indicador', indicador: 'nao.vejo' }, { id: '5', tipo: 'relatorio', relatorio: 'saiu' }, { id: '6', tipo: 'titulo', texto: 'T' }, { id: '7', tipo: 'do_futuro' }] };
    const { blocos, fora } = blocosDoPainel(doc, [linha('d:r1')], [{ id: 'a.b' }, { id: 'c.d' }]);
    expect(blocos.map((b) => [b.tipo, b.partes?.length])).toEqual([['indicadores', 2], ['relatorio', undefined], ['titulo', undefined]]);
    expect(fora.map((p) => p.id)).toEqual(['4', '5']);
    expect([...jaIncluidos(doc).keys()]).toEqual(['i:a.b', 'i:c.d', 'd:r1', 'i:nao.vejo', 'd:saiu']);
  });
  it('o período do painel vale para cada relatório, menos a linha do tempo e o que olha para a frente', () => {
    const mes = { tipo: 'mes_anterior' };
    expect(pedidoDaParte(linha('d:1'), mes)).toEqual({ id: '1', ajustes: { periodo: mes } });
    expect(pedidoDaParte(linha('g:1', { por_tempo: true }), mes)).toEqual({ salvo: '1' });
    expect(pedidoDaParte(linha('d:1', { periodo: { tipo: 'proximos_dias', dias: 7 } }), mes)).toEqual({ id: '1' });
    expect(pedidoDaParte(linha('d:1'), null)).toEqual({ id: '1' });
    expect([parteDoRelatorio(linha('g:9')), parteDoRelatorio(linha('d:8', { grafico: false }))]).toEqual([{ tipo: 'relatorio', salvo: '9', mostra: 'grafico', largura: 'meia' }, { tipo: 'relatorio', relatorio: '8', mostra: 'tabela', largura: 'inteira' }]);
  });
});

describe('as regras da revisão', () => {
  const linha = (id, o = {}) => /** @type {any} */ ({ id, nome: id, fonte: 'f', periodo: { tipo: 'mes_atual' }, situacao: 'todos', motivo: null, por_tempo: false, grafico: true, ...o });
  it('o que está fora de uso, em teste ou em rascunho não vira cartão de erro', () => {
    const doc = { ...painelVazio('x'), partes: ['a', 'b', 'c', 'd'].map((id) => ({ id, tipo: 'relatorio', relatorio: id })) };
    const { blocos, fora } = blocosDoPainel(doc, [linha('d:a'), linha('d:b', { situacao: 'fora' }), linha('d:c', { situacao: 'teste' }), linha('d:d', { situacao: 'rascunho' })], []);
    expect([blocos.map((b) => b.id), fora.map((p) => p.id)]).toEqual([['a'], ['b', 'c', 'd']]);
    expect([vizinhosDaParte({ partes: [doc.partes[0], doc.partes[1], { id: 'z' }] }, [doc.partes[1]], 'z'), vizinhosDaParte(doc, fora, 'b')]).toEqual([{ antes: 0, depois: null }, { antes: null, depois: null }]);
  });
  it('quem não segue o período do painel diz qual é o dele', () => {
    const mes = { tipo: 'mes_anterior' };
    expect([tituloDaParte(linha('A'), mes), tituloDaParte(linha('A', { periodo: { tipo: 'proximos_dias', dias: 7 } }), mes), tituloDaParte(linha('A', { periodo: null }), null)]).toEqual(['A', 'A · Próximos 7 dias', 'A']);
    expect(tituloDaParte(linha('A'), null)).toMatch(/^A · Este mês/);
  });
  it('a fila manda poucos por vez, na ordem, e segue depois de um erro', async () => {
    const fila = criarFila(2);
    const abertos = []; const soltar = [];
    const pedir = (n) => fila(() => { abertos.push(n); return new Promise((ok, nao) => { soltar[n] = n === 1 ? () => nao(new Error('caiu')) : () => ok(n); }); });
    const todos = Promise.allSettled([0, 1, 2, 3].map(pedir));
    await Promise.resolve(); await Promise.resolve();
    expect(abertos).toEqual([0, 1]);
    soltar[1](); await new Promise((r) => { setTimeout(r); });
    expect(abertos).toEqual([0, 1, 2]);
    soltar[0](); soltar[2](); await new Promise((r) => { setTimeout(r); });
    soltar[3]();
    expect((await todos).map((x) => x.value ?? x.reason.message)).toEqual([0, 'caiu', 2, 3]);
  });
});

describe('só de uma máquina, de um produto ou de um depósito (D-PROD-858)', () => {
  const linha = (so_de) => /** @type {any} */ ({ id: 'd:1', nome: 'A', fonte: 'f', periodo: { tipo: 'mes_atual' }, situacao: 'todos', motivo: null, por_tempo: false, grafico: true, so_de });
  const trator = { bem_id: 'b1' };
  it('soma ao que o relatório já separa; quem não se separa por isso continua inteiro, e o nome diz', () => {
    const mes = { tipo: 'mes_anterior' };
    const [segue, fixo, nada] = [{ recorte: { local_id: 'x' }, aceita: ['bem_id'] }, { recorte: { bem_id: 'b9' }, aceita: [] }, { recorte: {}, aceita: ['produto_id'] }].map(linha);
    expect([segue, fixo, nada].map((l) => pedidoDaParte(l, mes, trator).ajustes)).toEqual([{ periodo: mes, recorte: { local_id: 'x', bem_id: 'b1' } }, { periodo: mes }, { periodo: mes }]);
    expect([segue, fixo, nada].map((l) => tituloDaParte(l, mes, trator))).toEqual(['A', 'A · com a escolha dele', 'A · toda a fazenda']);
    expect(pedidoDaParte(nada, mes, { produto_id: 'p', bem_id: 'b1' }).ajustes.recorte).toBeUndefined();
    const blocos = [{ id: '1', tipo: 'relatorio', parte: {}, linha: segue }, { id: '2', tipo: 'indicadores', partes: [{ indicador: 'x' }] }, { id: '3', tipo: 'titulo', parte: {} }];
    expect(aceitosDoPainel(/** @type {any} */ (blocos), [{ id: 'x', recortes: [{ campo: 'produto_id' }, { campo: 'bem_id' }] }])).toEqual(['bem_id', 'produto_id']);
  });
  it('escolhe a máquina no alto: relatório e indicador que se separam seguem, e o resto diz que é da fazenda toda', async () => {
    const r = await servidor.semear(documentoPronto('combustivel'), 'todos');
    const g = await servidor.semear(documentoPronto('gastos-por-natureza'), 'todos');
    await servidor.semear({ ...painelVazio('Meu'), periodo: { tipo: 'mes_ate_hoje' }, partes: [{ id: 'a', tipo: 'indicador', indicador: 'patrimonio.custo_combustivel' }, { id: 'b', tipo: 'indicador', indicador: 'rebanho.mortalidade' }, ...[r, g].map((x, i) => ({ id: `r${i}`, tipo: 'relatorio', relatorio: x.slice(2), mostra: 'grafico', largura: 'meia' }))] }, 'so_eu');
    await abrir();
    await cartao('Combustível por máquina');
    await screen.findByText('Mortalidade (%)');
    const gravou = servidor.gravacoes.length;
    await clicar(screen.getByTestId('relatorio-ver-so-de'));
    await clicar(await screen.findByTestId('ver-bem_id'));
    await clicar(await screen.findByText('TRATOR 01'));
    await clicar(within(screen.getByTestId('relatorio-janela-so-de')).getByRole('button', { name: 'Pronto' }));
    await waitFor(() => expect(servidor.pedidos.at(-1).ajustes).toEqual({ periodo: { tipo: 'mes_ate_hoje' }, recorte: { bem_id: 'b1' } }));
    expect(await screen.findByRole('region', { name: 'Gastos por natureza · toda a fazenda' })).toBeInTheDocument();
    expect(await screen.findByText('Mortalidade (%) · toda a fazenda')).toBeInTheDocument();
    // O indicador que se separa por máquina mostra o dela, e não o da fazenda com o nome limpo.
    await waitFor(() => expect(texto(screen.getByText('Custo de combustível').closest('li'))).toMatch(/R\$ 7\.564,00.*Antes: R\$ 6\.750,00/));
    expect(screen.getByRole('region', { name: 'Combustível por máquina' })).toBeInTheDocument();
    expect(servidor.gravacoes.length).toBe(gravou);
  }, 20_000);
});

describe('imprimir (D-PROD-860)', () => {
  const folha = () => screen.queryByTestId('cadastro-impressao');
  const pedirAFolha = async () => { await clicar(await screen.findByTestId('painel-mais')); await clicar(await screen.findByRole('menuitem', { name: 'Imprimir' })); await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1)); };
  beforeEach(() => { window.print = vi.fn(); document.documentElement.setAttribute('data-tema', 'escuro'); });
  afterEach(() => document.documentElement.removeAttribute('data-tema'));

  it('leva o painel montado como está na tela, com o período no alto, no papel claro; e desfaz no fim', async () => {
    const r = await servidor.semear(documentoPronto('gastos-por-natureza'), 'todos');
    await servidor.semear({ ...painelVazio('Minha folha'), periodo: { tipo: 'mes_ate_hoje' }, partes: [{ id: 't', tipo: 'titulo', texto: 'Dinheiro' }, { id: 'a', tipo: 'indicador', indicador: 'patrimonio.custo_combustivel' }, { id: 'r', tipo: 'relatorio', relatorio: r.slice(2), mostra: 'grafico', largura: 'meia' }] }, 'so_eu');
    await abrir();
    await cartao('Gastos por natureza');
    await screen.findByText('Custo de combustível');
    const antes = servidor.pedidos.length;
    await pedirAFolha();
    const papel = within(folha());
    expect(papel.getByRole('heading', { name: 'Minha folha' })).toBeInTheDocument();
    expect(folha().querySelector('.er-filtros')).toHaveTextContent('Este mês, até hoje');
    expect(papel.getByText('Dinheiro')).toBeInTheDocument();
    expect(papel.getByText('Custo de combustível')).toBeInTheDocument();
    expect(within(papel.getByRole('region', { name: 'Gastos por natureza' })).getByTestId('relatorio-grafico')).toBeInTheDocument();
    expect(papel.queryByText('Nenhum registro encontrado com os filtros atuais.')).toBeNull();
    expect(servidor.pedidos.length).toBe(antes);
    expect(document.documentElement).toHaveAttribute('data-tema', 'claro');
    await act(async () => { window.dispatchEvent(new Event('afterprint')); });
    expect(folha()).toBeNull();
    expect(document.documentElement).toHaveAttribute('data-tema', 'escuro');
    expect(document.body).not.toHaveClass('er-imprimindo');
  }, 20_000);

  it('o painel pronto de uma lista também sai, sem os botões de ajustar', async () => {
    await abrir('&de=patrimonio.abastecimentos');
    const [ajustar] = await screen.findAllByRole('button', { name: /^Ajustar / });
    expect(ajustar).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('[data-testid="painel-numeros"][aria-busy="false"]')).not.toBeNull());
    await pedirAFolha();
    expect(within(folha()).queryAllByRole('button', { name: /^Ajustar / })).toHaveLength(0);
    expect(within(folha()).getByTestId('painel-numeros')).toBeInTheDocument();
    expect(within(folha()).getAllByRole('region').length).toBeGreaterThan(0);
  }, 20_000);
});

describe('montar', () => {
  it('escolhe, arruma, guarda só para ela, e o painel passa a abrir primeiro', async () => {
    await servidor.semear(documentoPronto('gastos-por-natureza'), 'todos');
    await servidor.semear(documentoPronto('combustivel'), 'so_eu');
    servidor.gravacoes.length = 0;
    await abrir();
    await clicar(await screen.findByTestId('painel-novo'));
    expect(await screen.findByTestId('painel-detalhe')).toHaveTextContent('Toque em Incluir');
    await digitar(screen.getByTestId('painel-nome'), 'Minha fazenda');
    await clicar(screen.getByTestId('painel-incluir'));
    await ligar('Gastos por natureza');
    await ligar('Combustível por máquina');
    await clicar(screen.getByRole('radio', { name: 'Indicadores' }));
    await digitar(screen.getByTestId('painel-incluir-busca'), 'mortalidade');
    await ligar('Mortalidade (%)');
    await clicar(screen.getByRole('button', { name: 'Pronto' }));
    await cartao('Gastos por natureza');
    await waitFor(() => expect(ordem()).toEqual([expect.stringMatching(/^Gastos por natureza · /), expect.stringMatching(/^Combustível por máquina · /), expect.stringMatching(/Mortalidade/)]));
    await noMenu('Mortalidade (%)', 'Mover para o começo');
    await noMenu('Gastos por natureza', 'Largura inteira');
    await noMenu('Combustível por máquina', 'Mostrar a tabela');
    expect(ordem()[0]).toMatch(/Mortalidade/);
    expect((await cartao('Gastos por natureza')).className).toContain('is-inteira');
    expect(await within(await cartao('Combustível por máquina')).findByRole('table')).toBeInTheDocument();
    expect(servidor.gravacoes).toEqual([]);
    await clicar(screen.getByTestId('painel-guardar'));
    await waitFor(() => expect(texto(screen.getByTestId('endereco'))).toMatch(/painel=g/));
    expect([...servidor.meus.values()].find((m) => m.documento.tipo === 'painel').documento.partes.map((p) => [p.tipo, p.mostra, p.largura])).toEqual([['indicador', undefined, undefined], ['relatorio', 'grafico', 'inteira'], ['relatorio', 'tabela', expect.any(String)]]);
    cleanup();
    await abrir();
    expect(await screen.findByTestId('painel-aberto')).toHaveTextContent('Minha fazenda');
    await waitFor(() => expect(ordem()).toHaveLength(3));
    expect(screen.queryByRole('button', { name: /^Opções de/ })).toBeNull();
    // Guardar só para si não pede a ação de criar do Studio: a trava que lê o rótulo do botão não vale aqui.
    expect(screen.getByTestId('painel-novo').closest('[data-permissao-explicita]')).not.toBeNull();
  }, 20_000);
  it('título, período do painel e o que é só dela: publicar para todos diz o que falta', async () => {
    const chave = await servidor.semear(documentoPronto('combustivel'), 'so_eu');
    const painel = await servidor.semear({ ...painelVazio('Dinheiro'), partes: [{ id: 'a', tipo: 'relatorio', salvo: chave.slice(2), mostra: 'grafico', largura: 'meia' }] }, 'so_eu');
    await abrir(`&painel=${encodeURIComponent(painel)}`);
    await screen.findByTestId('painel-detalhe');
    await clicar(screen.getByTestId('painel-incluir-titulo'));
    await digitar(await screen.findByTestId('painel-titulo-texto'), 'Máquinas');
    await clicar(screen.getByRole('button', { name: 'Aplicar' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Máquinas' })).toBeInTheDocument());
    await escolherOpcao(screen.getByRole('combobox', { name: 'Período' }), 'Mês passado');
    await waitFor(() => expect(servidor.pedidos.at(-1).ajustes).toEqual({ periodo: { tipo: 'mes_anterior' } }));
    await clicar(screen.getByTestId('painel-publicar'));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(/só você abre: publique ele antes/);
  }, 20_000);
  it('publica para todos, e quem abre escolhe o período só para ver', async () => {
    const r = await servidor.semear(documentoPronto('combustivel'), 'todos');
    await abrir();
    await clicar(await screen.findByTestId('painel-novo'));
    await digitar(await screen.findByTestId('painel-nome'), 'De todos');
    await escolherOpcao(screen.getByRole('combobox', { name: 'Período' }), 'Este mês, até hoje');
    await clicar(screen.getByTestId('painel-incluir'));
    await ligar('Combustível por máquina');
    await clicar(screen.getByRole('button', { name: 'Pronto' }));
    await clicar(screen.getByTestId('painel-publicar'));
    await noDialogo('Publicar');
    await waitFor(() => expect(texto(screen.getByTestId('endereco'))).toMatch(/painel=d/));
    const lista = await servidor.responder({ method: 'GET', path: '/plataforma/paineis' });
    expect(lista.body.publicados[0].documento).toMatchObject({ nome: 'De todos', periodo: { tipo: 'mes_ate_hoje' }, partes: [{ relatorio: r.slice(2) }] });
    cleanup();
    await abrir();
    await screen.findByTestId('painel-aberto');
    await cartao('Combustível por máquina');
    const antes = servidor.gravacoes.length;
    await clicar(screen.getByTestId('relatorio-periodo'));
    await clicar(await within(await screen.findByTestId('relatorio-periodo-itens')).findByText('Mês passado'));
    await waitFor(() => expect(servidor.pedidos.at(-1).ajustes).toEqual({ periodo: { tipo: 'mes_anterior' } }));
    expect(servidor.gravacoes.length).toBe(antes);
  }, 20_000);
  it('sair com mudança pergunta; excluir tira o painel e deixa os relatórios', async () => {
    const r = await servidor.semear(documentoPronto('combustivel'), 'so_eu');
    const painel = await servidor.semear({ ...painelVazio('Meu'), partes: [{ id: 'a', tipo: 'relatorio', salvo: r.slice(2), mostra: 'grafico', largura: 'meia' }] }, 'so_eu');
    await abrir();
    await clicar(await screen.findByTestId('painel-montar'));
    await digitar(await screen.findByTestId('painel-nome'), 'Outro nome');
    expect(await screen.findByTestId('painel-pendente')).toBeInTheDocument();
    await clicar(screen.getByRole('button', { name: 'Descartar' }));
    expect(screen.queryByTestId('painel-pendente')).toBeNull();
    await clicar(screen.getByRole('tab', { name: 'Uso' }));
    await clicar(screen.getByTestId('painel-excluir'));
    await noDialogo('Excluir');
    await waitFor(() => expect([...servidor.meus.keys()]).toEqual([r.slice(2)]));
    expect(painel).toMatch(/^g:/);
    expect(await screen.findByTestId('painel-da-fonte')).toBeInTheDocument();
  }, 20_000);
  it('guardar não refaz as contas; o relatório que não chega a esta fazenda não impede, mas impede publicar', async () => {
    const r = await servidor.semear(documentoPronto('combustivel'), 'so_eu');
    const painel = await servidor.semear({ ...painelVazio('Meu'), partes: [{ id: 'a', tipo: 'relatorio', salvo: r.slice(2), mostra: 'grafico', largura: 'meia' }, { id: 'b', tipo: 'relatorio', relatorio: 'de_outra', mostra: 'grafico', largura: 'meia' }] }, 'so_eu');
    await abrir(`&painel=${encodeURIComponent(painel)}`);
    await digitar(await screen.findByTestId('painel-nome'), 'Outro nome');
    await cartao('Combustível por máquina');
    await waitFor(() => expect(servidor.pedidos).toHaveLength(1));
    await clicar(await screen.findByTestId('painel-guardar'));
    await waitFor(() => expect([...servidor.meus.values()].map((m) => m.documento.nome)).toContain('Outro nome'));
    await waitFor(() => expect(screen.queryByTestId('painel-pendente')).toBeNull());
    expect(servidor.pedidos).toHaveLength(1);
    await clicar(screen.getByTestId('painel-publicar'));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(/só você abre/);
  }, 20_000);
  it('trocar o período apaga os números antigos até os novos chegarem', async () => {
    await servidor.semear({ ...painelVazio('Meu'), periodo: { tipo: 'mes_ate_hoje' }, partes: [{ id: 'b', tipo: 'indicador', indicador: 'rebanho.mortalidade' }] }, 'so_eu');
    await abrir();
    await screen.findByText('Mortalidade (%)');
    const lista = () => screen.getByTestId('relatorio-indicadores').parentElement;
    expect(lista()).toHaveAttribute('aria-busy', 'false');
    let soltar; const espera = new Promise((ok) => { soltar = ok; });
    const responder = servidor.responder;
    servidor = { ...servidor, responder: async (req) => { if (req.path === '/plataforma/indicadores/valores') await espera; return responder(req); } };
    await clicar(screen.getByTestId('relatorio-periodo'));
    await clicar(await within(await screen.findByTestId('relatorio-periodo-itens')).findByText('Mês passado'));
    await waitFor(() => expect(lista()).toHaveAttribute('aria-busy', 'true'));
    await act(async () => { soltar(); });
    await waitFor(() => expect(lista()).toHaveAttribute('aria-busy', 'false'));
  }, 20_000);
  it('a parte que saiu de uso é contada, e as outras aparecem; sem internet, tentar de novo', async () => {
    await servidor.semear({ ...painelVazio('Meu'), partes: [{ id: 'a', tipo: 'relatorio', salvo: 'nao_existe', mostra: 'grafico', largura: 'meia' }, { id: 'b', tipo: 'indicador', indicador: 'rebanho.mortalidade' }] }, 'so_eu');
    cair = (req) => req.path === '/plataforma/indicadores/valores';
    await abrir();
    const tentar = await screen.findByRole('button', { name: 'Tentar novamente' }, { timeout: 4000 });
    expect(screen.getByText('1 parte não aparece: saiu de uso, ou você não vê esses dados.')).toBeInTheDocument();
    cair = null;
    await clicar(tentar);
    expect(await screen.findByText('Mortalidade (%)')).toBeInTheDocument();
  }, 20_000);
});
