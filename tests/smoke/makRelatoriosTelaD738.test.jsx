/**
 * D-PROD-738 — relatórios e indicadores dentro do MAK Studio: tela, service e porta HTTP, com o serviço real das definições, a
 * conferência e a conta reais por trás (em memória). Mocks só da borda: sessão. O caminho contra o banco está em
 * plataformaRelatorios. Dados inventados.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake, rotulosDasOpcoes } from './fixtures/gestaoBackendFake.js';
import { criarServidorDosRelatorios } from '../apoio/servidorDosRelatorios.js';
import { ID_DO_MODULO } from '../apoio/moduloComoFonte.js';
import { documentoPronto } from '@/domain/makRelatorios/prontos';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

let consultas; let servidor; let backend; let cair; let segurar; let mexer;
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  servidor = criarServidorDosRelatorios();
  cair = null;
  segurar = null;
  mexer = null;
  backend = instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    if (req.path === '/bens-patrimoniais') return { status: 200, body: { items: [{ id: 'bem-1', nome: 'TRATOR 01' }], has_more: false, next_cursor: null } };
    const r = await servidor.responder(req);
    await segurar?.(req);
    if (cair?.(req)) { cair = null; throw new TypeError('Failed to fetch'); }
    return (mexer ? mexer(req, r) : r) ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const digitar = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
const Endereco = () => { const ir = useNavigate(); return <><output data-testid="endereco">{useLocation().search}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /></>; };
const abrirTela = async (endereco = '/makstudio?parte=relatorios&tabela=1') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = consultas = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><MakStudio /><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const endereco = () => screen.getByTestId('endereco').textContent;
const noDialogo = async (nome) => clicar(within(await screen.findByRole('alertdialog')).getByRole('button', { name: nome }));
const naLista = async (nome) => (await screen.findByText(nome)).closest('tr');
const abrirDaLista = async (nome) => { const linha = await naLista(nome); await act(async () => { fireEvent.doubleClick(linha); }); return screen.findByTestId('relatorio-detalhe'); };
const aba = (nome) => clicar(screen.getByRole('tab', { name: nome }));
const comecar = async (pronto) => {
  await clicar(screen.getAllByRole('button', { name: 'Módulos' })[0]);
  await clicar(screen.getAllByRole('button', { name: 'Relatórios' })[0]);
  await clicar(await screen.findByRole('button', { name: pronto ? /^Ver os \d+ prontos$/ : 'Criar do zero' }));
  if (pronto) await clicar(await within(await screen.findByTestId('relatorio-janela-prontos')).findByText(pronto));
  return screen.findByTestId('relatorio-detalhe');
};
const escolherNoMenu = async (testId, opcao) => { await clicar(screen.getByTestId(testId)); await clicar(await within(await screen.findByTestId(`${testId}-itens`)).findByText(opcao)); };
const texto = (el) => el.textContent.replace(/\s/g, ' ').trim();
const colunas = () => screen.queryAllByTestId('relatorio-coluna').map(texto);

describe('a lista', () => {
  it('mostra quem abre cada um, com os dados e o período, e abre pelo endereço sem gravar nada', async () => {
    const chave = await servidor.semear(documentoPronto('combustivel'), 'todos');
    await servidor.semear(documentoPronto('contas-da-semana'), 'so_eu');
    await servidor.semear(documentoPronto('rebanho-por-pasto'));
    servidor.gravacoes.length = 0;
    await abrirTela();
    const linha = await naLista('Combustível por máquina');
    expect(within(screen.getByTestId('studio-partes')).getByRole('button', { name: 'Relatórios' })).toHaveAttribute('aria-current', 'page');
    await waitFor(() => { for (const x of ['Abastecimentos', 'Este mês, até hoje', 'Período anterior', 'Todos']) expect(linha).toHaveTextContent(x); });
    expect(await naLista('Contas a pagar da semana')).toHaveTextContent(/Próximos 7 dias.*Só eu/);
    expect(await naLista('Rebanho por pasto e categoria')).toHaveTextContent('Falta guardar');
    await abrirDaLista('Combustível por máquina');
    expect(endereco()).toContain(`relatorio=${encodeURIComponent(chave)}`);
    expect(servidor.gravacoes).toEqual([]);
  });
  it('sem internet diz que não carregou', async () => {
    cair = (req) => req.path === '/plataforma/relatorios';
    await abrirTela();
    expect(await screen.findByText(/Não foi possível carregar os relatórios|Sem internet|internet/i)).toBeInTheDocument();
  });
});

describe('ver', () => {
  beforeEach(async () => { await servidor.semear(documentoPronto('combustivel'), 'todos'); await abrirTela(); await abrirDaLista('Combustível por máquina'); });
  it('traz a tabela, o total, os indicadores e com que dias compara', async () => {
    const linha = (await screen.findByText('TRATOR TP-02', { selector: 'td, td button' })).closest('tr');
    expect(texto(linha)).toBe('TRATOR TP-021.240 LR$ 7.564,0032,4%R$ 6.750,00+12,1%');
    expect(texto(screen.getByTestId('relatorio-total'))).toBe('Total3.830 LR$ 23.363,00100,0%R$ 22.915,00+2,0%');
    const cartao = within(screen.getByTestId('relatorio-indicadores')).getByText('Custo de combustível').closest('li');
    expect(cartao).toHaveTextContent('+2,0%');
    expect(cartao.querySelector('.is-ruim')).not.toBeNull();
    expect(screen.getByText('01/11/2026 a 16/11/2026, com 01/10/2026 a 16/10/2026')).toBeInTheDocument();
    expect(screen.getByText('5 linhas, de 5 registros')).toBeInTheDocument();
  });
  it('trocar o período ou a ordem muda o que se vê, e não o que está guardado', async () => {
    await screen.findByText('TRATOR TP-02', { selector: 'td, td button' });
    await escolherNoMenu('relatorio-periodo', 'Mês passado');
    await waitFor(() => expect(servidor.pedidos.at(-1).ajustes).toEqual({ periodo: { tipo: 'mes_anterior' }, comparar: 'periodo_anterior' }));
    await screen.findByText('TRATOR TP-02', { selector: 'td, td button' });
    await clicar(screen.getByRole('button', { name: /^Quantidade/ }));
    await waitFor(() => expect(servidor.pedidos.at(-1).documento.ordenar).toEqual([{ coluna: 'total_quantidade', sentido: 'decresce' }]));
    expect(screen.queryByTestId('relatorio-pendente')).toBeNull();
    // As colunas "antes" e variação precisam da comparação: não dá para tirar.
    await clicar(screen.getByTestId('relatorio-comparar'));
    expect(within(await screen.findByTestId('relatorio-comparar-itens')).queryByText('Não comparar')).toBeNull();
    expect(servidor.gravacoes.filter((g) => !g.includes('publicar') && g !== 'POST /studio/definicoes')).toEqual([]);
  });
  it('escolher as datas pede as duas, e o fim não vem antes do começo', async () => {
    await screen.findByText('TRATOR TP-02', { selector: 'td, td button' });
    await escolherNoMenu('relatorio-periodo', 'Escolher as datas');
    const janela = await screen.findByTestId('relatorio-janela-datas');
    await clicar(within(janela).getByRole('button', { name: 'Aplicar' }));
    await waitFor(() => expect(servidor.pedidos.at(-1).ajustes.periodo).toMatchObject({ tipo: 'intervalo', de: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) }));
  });
  it('baixa a planilha com o que está na tela', async () => {
    await screen.findByText('TRATOR TP-02', { selector: 'td, td button' });
    const criar = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: criar, revokeObjectURL: vi.fn() });
    const nomes = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function clique() { nomes.push(this.download); });
    const antes = backend.fetchFake.getMockImplementation();
    backend.fetchFake.mockImplementation(async (url, init) => (String(url).includes('/exportar') ? { ok: true, status: 200, headers: new Headers({ 'content-type': 'text/csv' }), arrayBuffer: async () => new TextEncoder().encode('a;b').buffer, text: async () => 'a;b' } : antes(url, init)));
    await escolherNoMenu('relatorio-baixar', 'Arquivo CSV');
    await waitFor(() => expect(nomes).toEqual(['combustivel-por-maquina-2026-11-16.csv']));
    const pedido = JSON.parse(backend.fetchFake.mock.calls.find(([u]) => String(u).includes('/exportar'))[1].body);
    expect(pedido).toMatchObject({ empresa_id: 'emp-1', formato: 'csv', ajustes: { periodo: { tipo: 'mes_ate_hoje' } } });
  });
});

describe('imprimir', () => {
  it('a folha traz os indicadores e o gráfico antes da tabela, e o total dela (D-PROD-860)', async () => {
    window.print = vi.fn();
    const chave = await servidor.semear(documentoPronto('combustivel'), 'so_eu');
    await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`);
    await screen.findByTestId('relatorio-tabela');
    await clicar(screen.getByRole('button', { name: 'Imprimir' }));
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
    const folha = screen.getByTestId('cadastro-impressao');
    expect(within(folha).getByRole('heading', { name: 'Combustível por máquina' })).toBeInTheDocument();
    const [indicadores, grafico, tabela] = [within(folha).getByTestId('relatorio-indicadores'), within(folha).getByTestId('relatorio-grafico'), folha.querySelector('.er-sec table')];
    expect(indicadores.compareDocumentPosition(grafico) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(grafico.compareDocumentPosition(tabela) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await act(async () => { window.dispatchEvent(new Event('afterprint')); });
    expect(screen.queryByTestId('cadastro-impressao')).toBeNull();
  });
});

describe('o que vale para todos', () => {
  it('com o rascunho mudado, Ver mostra e baixa o publicado; Montar guarda o rascunho', async () => {
    const chave = await servidor.semear(documentoPronto('combustivel'), 'todos');
    const id = chave.slice(2);
    const { definicao } = await servidor.defs.abrir(servidor.EU, id);
    await servidor.defs.trocarRascunho(servidor.EU, { operation_id: 'mudou-rascunho', id, versao: definicao.versao, documento: { ...definicao.rascunho, nome: 'Rascunho novo', periodo: { tipo: 'mes_anterior' }, ordenar: [] } });
    await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`);
    await screen.findByText('TRATOR TP-02', { selector: 'td, td button' });
    expect(screen.getByText(/Este é o que todos abrem/)).toBeInTheDocument();
    expect(servidor.pedidos.at(-1)).toMatchObject({ id, ajustes: { periodo: { tipo: 'mes_ate_hoje' }, comparar: 'periodo_anterior' } });
    await escolherNoMenu('relatorio-periodo', 'Mês passado');
    await waitFor(() => expect(servidor.pedidos.at(-1)).toMatchObject({ id, ajustes: { periodo: { tipo: 'mes_anterior' } } }));
    await aba('Mudar');
    expect(screen.getByTestId('relatorio-nome')).toHaveValue('Rascunho novo');
    await digitar(screen.getByTestId('relatorio-nome'), 'Mais novo');
    await aba('Ver');
    expect(screen.queryByText(/Este é o que todos abrem/)).toBeNull();
    await waitFor(() => expect(servidor.pedidos.at(-1)).toMatchObject({ id: null, documento: { nome: 'Mais novo' } }));
  });
  it('quem não vê uma coluna ou um indicador abre o relatório sem eles', async () => {
    const documento = documentoPronto('combustivel');
    documento.indicadores = [...documento.indicadores, 'coisa.que_nao_ve'];
    servidor.meus.set('meu_1', { id: 'meu_1', documento });
    await abrirTela('/makstudio?parte=relatorios&relatorio=g%3Ameu_1');
    await screen.findByText('TRATOR TP-02', { selector: 'td, td button' });
    expect(screen.getByText(/^1 coluna não aparece/)).toBeInTheDocument();
    await aba('Mudar');
    expect(screen.getByTestId('relatorio-problemas')).toBeInTheDocument();
  });
});

describe('montar', () => {
  it('em branco: escolher os dados já dá um relatório; juntar por máquina e pôr a parte do total', async () => {
    await abrirTela();
    await comecar();
    expect(screen.getByTestId('relatorio-problemas')).toBeInTheDocument();
    await escolherOpcao(screen.getByRole('combobox', { name: /Olhar/ }), 'Abastecimentos');
    expect(screen.queryByTestId('relatorio-problemas')).toBeNull();
    expect(await within(screen.getByTestId('relatorio-previa')).findByText('TRATOR TP-02', {}, { timeout: 3000 })).toBeInTheDocument();
    await escolherNoMenu('relatorio-mais-grupo', 'Máquina ou veículo');
    expect(colunas()).toEqual(['QuantidadeSoma', 'CustoSoma']);
    await escolherNoMenu('relatorio-mais-coluna', 'Custo');
    await clicar(screen.getAllByTestId('relatorio-conta')[2]);
    await clicar(await screen.findByRole('menuitemradio', { name: 'Parte do total' }));
    expect(colunas()).toEqual(['QuantidadeSoma', 'CustoSoma', 'CustoParte do total']);
    expect(await within(screen.getByTestId('relatorio-previa')).findByText('32,4%', {}, { timeout: 3000 })).toBeInTheDocument();
    await digitar(screen.getByTestId('relatorio-nome'), 'Diesel por máquina');
    await clicar(screen.getByTestId('relatorio-guardar'));
    await waitFor(() => expect(endereco()).toMatch(/relatorio=g%3Ameu_/));
    expect([...servidor.meus.values()][0].documento).toMatchObject({ nome: 'Diesel por máquina', fonte: 'patrimonio.abastecimentos', grupos: [{ campo: 'bem' }, { campo: 'unidade' }] });
    expect(servidor.gravacoes).toEqual(['POST /plataforma/relatorios/meus']);
  });
  it('conta própria: custo por litro calculado, mudado depois, e só as primeiras linhas (D-PROD-804)', async () => {
    await abrirTela();
    await comecar();
    await escolherOpcao(screen.getByRole('combobox', { name: /Olhar/ }), 'Abastecimentos');
    await escolherNoMenu('relatorio-mais-grupo', 'Máquina ou veículo');
    await escolherNoMenu('relatorio-mais-coluna', 'Conta própria…');
    const janela = await screen.findByTestId('relatorio-janela-conta');
    await escolherOpcao(within(janela).getByRole('combobox', { name: 'Pegar' }), 'Custo');
    await escolherOpcao(within(janela).getByRole('combobox', { name: 'Com' }), 'Quantidade');
    expect(within(janela).getByTestId('relatorio-conta-fica')).toHaveTextContent('A coluna fica: Custo por Quantidade');
    await clicar(within(janela).getByTestId('relatorio-conta-pronta'));
    expect(colunas()).toEqual(['QuantidadeSoma', 'CustoSoma', 'Custo por QuantidadeConta própria']);
    await clicar(screen.getByRole('button', { name: 'Custo por Quantidade' }));
    await clicar(await screen.findByTestId('relatorio-mudar-conta'));
    const outra = await screen.findByTestId('relatorio-janela-conta');
    await escolherOpcao(within(outra).getByRole('combobox', { name: 'Conta' }), '× vezes');
    await escolherOpcao(within(outra).getByRole('combobox', { name: 'Com' }), 'Um número');
    expect(within(outra).getByTestId('relatorio-conta-pronta')).toBeDisabled();
    expect(within(outra).getByTestId('relatorio-conta-problema')).toHaveTextContent('Diga os dois lados da conta.');
    await digitar(within(outra).getByTestId('relatorio-conta-numero-b'), '1,5');
    await digitar(within(outra).getByTestId('relatorio-conta-titulo'), 'Custo com margem');
    await clicar(within(outra).getByTestId('relatorio-conta-pronta'));
    await escolherOpcao(screen.getByRole('combobox', { name: 'Quantas linhas' }), 'As 5 primeiras');
    expect(screen.queryByTestId('relatorio-problemas')).toBeNull();
    await clicar(screen.getByTestId('relatorio-guardar'));
    await waitFor(() => expect(servidor.meus.size).toBe(1));
    const { documento } = [...servidor.meus.values()][0];
    expect(documento.limite).toBe(5);
    expect(documento.colunas[2]).toEqual({ id: 'conta', nome: 'Custo com margem', formula: { op: 'multiplicar', args: [{ campo: documento.colunas[1].id }, { valor: '1.5' }] } });
  });
  it('um módulo criado no MAK Studio serve de dados, sem mostrar os códigos (D-PROD-773)', async () => {
    await abrirTela();
    await comecar();
    await escolherOpcao(screen.getByRole('combobox', { name: /Olhar/ }), 'Saídas de madeira');
    expect(screen.queryByTestId('relatorio-problemas')).toBeNull();
    expect(colunas()).toEqual(['Data', 'Responsável', 'Motorista', 'Veículo', 'Quantidade (m³)Soma', 'Valor totalSoma']);
    const previa = () => within(screen.getByTestId('relatorio-previa'));
    expect((await previa().findAllByText('João Ávila', {}, { timeout: 3000 })).length).toBe(2);
    await clicar(screen.getByTestId('relatorio-mais-grupo'));
    const itens = await screen.findByTestId('relatorio-mais-grupo-itens');
    expect(texto(itens)).not.toContain('código');
    expect(texto(itens)).toContain('Situação');
    await clicar(within(itens).getByText('Espécie'));
    expect(await previa().findByText('Teca', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(await previa().findByText('39,5 m³')).toBeInTheDocument();
  });
  it('a condição e o que depende de uma coluna: tirar o custo avisa que a parte sai junto', async () => {
    await abrirTela();
    await comecar('Combustível por máquina');
    await aba('Mudar');
    await clicar(screen.getByTestId('relatorio-condicao-mais'));
    expect(screen.getByTestId('relatorio-em-palavras')).toHaveTextContent('Filtro');
    await clicar(within(screen.getAllByTestId('relatorio-coluna')[1]).getByRole('button', { name: /^Tirar/ }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Sai junto');
    await noDialogo('Tirar');
    expect(colunas()).toEqual(['QuantidadeSoma']);
  });
  it('publicar para todos cria uma vez só, mesmo quando a internet cai no meio', async () => {
    await abrirTela();
    await comecar('Combustível por máquina');
    const publicar = async () => { await clicar(screen.getByTestId('relatorio-publicar')); await clicar(within(await screen.findByTestId('relatorio-janela-publicar')).getByTestId('relatorio-confirmar-publicar')); };
    cair = (req) => req.method === 'POST' && req.path === '/studio/definicoes';
    await publicar();
    await noDialogo(/OK|Entendi|Fechar/i);
    await publicar();
    await waitFor(() => expect(endereco()).toMatch(/relatorio=d%3Arel_/));
    const todas = await servidor.defs.listar(servidor.EU);
    expect(todas).toHaveLength(1);
    expect(todas[0]).toMatchObject({ situacao: 'publicado', versao_real: 1 });
    expect(servidor.meus.size).toBe(0);
  });
  it('enquanto guarda, nada muda; o que foi guardado é o que fica', async () => {
    await abrirTela();
    await comecar('Combustível por máquina');
    await aba('Mudar');
    let soltar = () => {};
    segurar = (req) => (req.method === 'POST' && req.path === '/plataforma/relatorios/meus' ? new Promise((r) => { soltar = r; }) : null);
    await digitar(screen.getByTestId('relatorio-nome'), 'Nome um');
    await clicar(screen.getByTestId('relatorio-guardar'));
    await waitFor(() => expect(screen.getByTestId('relatorio-nome').closest('[inert]')).not.toBeNull());
    await digitar(screen.getByTestId('relatorio-nome'), 'Nome dois');
    await act(async () => { soltar(); });
    await waitFor(() => expect(endereco()).toContain('relatorio='));
    expect(await screen.findByRole('heading', { name: 'Nome um' })).toBeInTheDocument();
    expect([...servidor.meus.values()].map((m) => m.nome ?? m.documento?.nome)).toEqual(['Nome um']);
  });
  it('sair com mudança pergunta, também no Voltar do aparelho', async () => {
    await servidor.semear(documentoPronto('contas-da-semana'), 'so_eu');
    await abrirTela();
    await abrirDaLista('Contas a pagar da semana');
    await aba('Mudar');
    await digitar(screen.getByTestId('relatorio-nome'), 'Contas da semana');
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await noDialogo('Cancelar');
    expect(screen.getByTestId('relatorio-nome')).toHaveValue('Contas da semana');
    await clicar(screen.getByTestId('relatorio-guardar'));
    await waitFor(() => expect(servidor.gravacoes.at(-1)).toMatch(/^PUT \/plataforma\/relatorios\/meus\//));
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    expect(await naLista('Contas da semana')).toHaveTextContent('Só eu');
  });
  it('excluir o que é só dela pergunta antes e volta à lista', async () => {
    await servidor.semear(documentoPronto('contas-da-semana'), 'so_eu');
    await abrirTela();
    await abrirDaLista('Contas a pagar da semana');
    await aba('Uso');
    await clicar(screen.getByTestId('relatorio-excluir'));
    expect(servidor.meus.size).toBe(1);
    await noDialogo('Excluir');
    await screen.findByText('Nenhum relatório ainda');
    expect(servidor.meus.size).toBe(0);
  });
  it('quem não publica só guarda para si', async () => {
    servidor = criarServidorDosRelatorios({ pode: { ver: true, montar: false, publicar: false } });
    await abrirTela();
    await comecar('Combustível por máquina');
    expect(screen.getByTestId('relatorio-guardar')).toBeInTheDocument();
    expect(screen.queryByTestId('relatorio-publicar')).toBeNull();
  });
  it('quem publica e não monta: publica o rascunho pronto, e não cria um de todos', async () => {
    servidor = criarServidorDosRelatorios({ pode: { ver: true, montar: false, publicar: true } });
    await servidor.semear(documentoPronto('contas-da-semana'));
    await abrirTela();
    await comecar('Combustível por máquina');
    expect(screen.queryByTestId('relatorio-publicar')).toBeNull();
    cleanup();
    await abrirTela();
    await abrirDaLista('Contas a pagar da semana');
    expect(screen.getByTestId('relatorio-publicar')).toBeInTheDocument();
  });
});

describe('nada do que a pessoa montou se perde', () => {
  const deOutraPessoa = async (chave, mudanca) => {
    const id = chave.slice(2);
    const { definicao } = await servidor.defs.abrir(servidor.EU, id);
    await servidor.defs.trocarRascunho(servidor.EU, { operation_id: `outra-${mudanca.nome}`, id, versao: definicao.versao, documento: { ...definicao.rascunho, ...mudanca } });
  };
  const publicar = async () => { await clicar(screen.getByTestId('relatorio-publicar')); await clicar(within(await screen.findByTestId('relatorio-janela-publicar')).getByTestId('relatorio-confirmar-publicar')); };
  const abrirParaMontar = async (chave) => { await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`); await screen.findByTestId('relatorio-detalhe'); await aba('Mudar'); };
  it('ordenar por duas coisas: a segunda só com a primeira, sem repetir, e trocar uma não perde a outra (D-PROD-844)', async () => {
    await abrirParaMontar(await servidor.semear(documentoPronto('combustivel'), 'todos'));
    const etapa = await screen.findByTestId('relatorio-ordem');
    const ordens = () => waitFor(() => { const o = servidor.pedidos.at(-1).documento.ordenar; expect(o).toHaveLength(2); return o; });
    const primeira = () => within(etapa).getByRole('combobox', { name: 'Ordenar por' });
    const segunda = () => within(etapa).queryByRole('combobox', { name: 'Depois por' });
    expect(segunda()).not.toBeNull();
    const atual = primeira().textContent;
    expect(await rotulosDasOpcoes(segunda())).not.toContain(atual);
    await escolherOpcao(segunda(), 'Máquina ou veículo');
    expect(within(etapa).getAllByRole('combobox', { name: 'Sentido' })[1]).toHaveTextContent('De A a Z');
    expect((await ordens()).map((o) => o.sentido)).toEqual(['decresce', 'cresce']);
    await escolherOpcao(primeira(), 'Como vier');
    expect(segunda()).toBeNull();
  });

  it('escolher de novo a mesma lista de dados não apaga as colunas', async () => {
    await abrirTela();
    await comecar('Combustível por máquina');
    await aba('Mudar');
    const antes = colunas();
    await escolherOpcao(screen.getByRole('combobox', { name: /Olhar/ }), 'Abastecimentos');
    expect(colunas()).toEqual(antes);
  });
  it('outra pessoa mudou antes: publicar é recusado, o montado fica, e dá para guardar só para si ou carregar o de agora', async () => {
    const chave = await servidor.semear(documentoPronto('combustivel'), 'todos');
    await abrirParaMontar(chave);
    await digitar(screen.getByTestId('relatorio-nome'), 'O meu nome');
    await deOutraPessoa(chave, { nome: 'O nome dela' });
    await publicar();
    await noDialogo(/OK|Entendi|Fechar/i);
    const aviso = await screen.findByTestId('relatorio-mudou-por-fora');
    expect(screen.getByTestId('relatorio-nome')).toHaveValue('O meu nome');
    // Insistir não passa por cima do dela.
    await publicar();
    await noDialogo(/OK|Entendi|Fechar/i);
    expect((await servidor.defs.abrir(servidor.EU, chave.slice(2))).definicao.rascunho.nome).toBe('O nome dela');
    expect(screen.getByTestId('relatorio-nome')).toHaveValue('O meu nome');
    expect(screen.getByTestId('relatorio-guardar')).toBeEnabled();
    await clicar(within(aviso).getByRole('button', { name: 'Carregar a versão atual' }));
    await noDialogo('Cancelar');
    expect(screen.getByTestId('relatorio-nome')).toHaveValue('O meu nome');
    await clicar(within(screen.getByTestId('relatorio-mudou-por-fora')).getByRole('button', { name: 'Carregar a versão atual' }));
    await noDialogo('Carregar');
    expect(screen.getByTestId('relatorio-nome')).toHaveValue('O nome dela');
    expect(screen.queryByTestId('relatorio-mudou-por-fora')).toBeNull();
    expect(screen.queryByTestId('relatorio-pendente')).toBeNull();
    await publicar();
    await waitFor(async () => expect((await servidor.defs.abrir(servidor.EU, chave.slice(2))).publicacao.igual).toBe(true));
  });
  it('a conversa mudou o rascunho: sem mudança dela a tela acompanha; com mudança, o montado fica', async () => {
    const chave = await servidor.semear(documentoPronto('combustivel'), 'todos');
    await abrirParaMontar(chave);
    await deOutraPessoa(chave, { nome: 'Pela conversa' });
    await act(async () => { await consultas.invalidateQueries({ queryKey: ['mak-relatorios'] }); });
    await waitFor(() => expect(screen.getByTestId('relatorio-nome')).toHaveValue('Pela conversa'));
    await digitar(screen.getByTestId('relatorio-nome'), 'O meu');
    await deOutraPessoa(chave, { nome: 'Pela conversa de novo' });
    await act(async () => { await consultas.invalidateQueries({ queryKey: ['mak-relatorios'] }); });
    expect(await screen.findByTestId('relatorio-mudou-por-fora')).toBeInTheDocument();
    expect(screen.getByTestId('relatorio-nome')).toHaveValue('O meu');
  });
  it('sem mudança dela, publicar não leva para todos um rascunho que ela não viu', async () => {
    const chave = await servidor.semear(documentoPronto('contas-da-semana'));
    await abrirParaMontar(chave);
    await deOutraPessoa(chave, { nome: 'Trocado escondido' });
    await publicar();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Alguém mudou este relatório');
    await noDialogo(/OK|Entendi|Fechar/i);
    expect((await servidor.defs.abrir(servidor.EU, chave.slice(2))).definicao.situacao).toBe('rascunho');
    expect(screen.getByTestId('relatorio-nome')).toHaveValue('Trocado escondido');
  });
  it('guardar só para si sem resposta: guardar de novo adota o que ficou, e não cria outro', async () => {
    await abrirTela();
    await comecar('Combustível por máquina');
    await aba('Mudar');
    cair = (req) => req.method === 'POST' && req.path === '/plataforma/relatorios/meus';
    await clicar(screen.getByTestId('relatorio-guardar'));
    await noDialogo(/OK|Entendi|Fechar/i);
    await digitar(screen.getByTestId('relatorio-nome'), 'Com outro nome');
    await clicar(screen.getByTestId('relatorio-guardar'));
    await waitFor(() => expect(endereco()).toContain('relatorio=g'));
    expect(servidor.meus.size).toBe(1);
  });
  it('o banco devolve as chaves em outra ordem, e isso não é mudança por guardar', async () => {
    const chave = await servidor.semear(documentoPronto('contas-da-semana'), 'so_eu');
    await abrirParaMontar(chave);
    await digitar(screen.getByTestId('relatorio-nome'), 'Contas  ');
    const guardado = servidor.meus.get(chave.slice(2));
    segurar = (req) => { if (req.method === 'PUT') { const m = servidor.meus.get(guardado.id); servidor.meus.set(m.id, { ...m, documento: Object.fromEntries(Object.entries({ ...m.documento, nome: 'Contas' }).reverse()) }); } return null; };
    await clicar(screen.getByTestId('relatorio-guardar'));
    await waitFor(() => expect(screen.getByTestId('relatorio-nome')).toHaveValue('Contas'));
    expect(screen.queryByTestId('relatorio-pendente')).toBeNull();
    expect(screen.queryByTestId('relatorio-mudou-por-fora')).toBeNull();
  });
  it('o título de uma coluna se apaga, e fica o nome de sempre como dica', async () => {
    await abrirTela();
    await comecar('Combustível por máquina');
    await aba('Mudar');
    await clicar(within(screen.getAllByTestId('relatorio-coluna')[1]).getByTitle('Mudar o título'));
    const campo = await screen.findByTestId('relatorio-coluna-titulo');
    await digitar(campo, '');
    expect(screen.getByTestId('relatorio-coluna-titulo')).toHaveValue('');
    expect(screen.getByTestId('relatorio-coluna-titulo')).toHaveAttribute('placeholder', 'Custo (soma)');
    await digitar(screen.getByTestId('relatorio-coluna-titulo'), 'G');
    expect(screen.getByTestId('relatorio-coluna-titulo')).toHaveValue('G');
  });
});

describe('o período e as contas', () => {
  it('diz por qual data o período vale, deixa trocar, e ver com outro período não perde a data', async () => {
    await abrirTela();
    await comecar('Contas a pagar da semana');
    await aba('Mudar');
    expect(screen.getByRole('combobox', { name: 'Período, por Vencimento' })).toBeInTheDocument();
    await escolherOpcao(screen.getByRole('combobox', { name: 'Por qual data' }), 'Emissão');
    expect(screen.getByRole('combobox', { name: 'Período, por Emissão' })).toBeInTheDocument();
    await escolherOpcao(screen.getByRole('combobox', { name: 'Período, por Emissão' }), 'Últimos dias');
    await act(async () => { fireEvent.change(screen.getByLabelText(/^Dias/), { target: { value: '14' } }); });
    expect(screen.getByRole('combobox', { name: 'Período, por Emissão' })).toBeInTheDocument();
    await escolherOpcao(screen.getByRole('combobox', { name: 'Período, por Emissão' }), 'Este mês');
    await clicar(screen.getByTestId('relatorio-guardar'));
    await waitFor(() => expect([...servidor.meus.values()][0]?.documento.periodo).toEqual({ tipo: 'mes_atual', campo: 'emissao' }));
    await screen.findByRole('tab', { name: 'Uso' });
    await aba('Ver');
    expect(await screen.findByTestId('relatorio-periodo')).toHaveTextContent('Este mês, por Emissão');
    await escolherNoMenu('relatorio-periodo', 'Mês passado');
    await waitFor(() => expect(servidor.pedidos.at(-1).ajustes.periodo).toEqual({ tipo: 'mes_anterior', campo: 'emissao' }));
  });
  it('o módulo perdeu as datas: o período que ficou aparece, e dá para tirar', async () => {
    const documento = { ...documentoPronto('rebanho-por-pasto'), nome: 'Preso', periodo: { tipo: 'hoje' } };
    servidor.meus.set('meu_1', { id: 'meu_1', documento });
    await abrirTela('/makstudio?parte=relatorios&relatorio=g%3Ameu_1');
    await screen.findByTestId('relatorio-detalhe');
    await aba('Mudar');
    expect(screen.getByTestId('relatorio-problemas')).toBeInTheDocument();
    await escolherOpcao(screen.getByRole('combobox', { name: 'Período' }), 'Sem período');
    expect(screen.queryByTestId('relatorio-problemas')).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Período' })).toBeNull();
  });
  it('o que ficou fora da conta aparece embaixo da tabela e no indicador', async () => {
    servidor = criarServidorDosRelatorios({
      linhas: { 'patrimonio.abastecimentos': [{ data: '2026-11-02', bem: 'TRATOR', quantidade: '10', unidade: 'L', custo: '5' }, { data: '2026-11-03', bem: 'TRATOR', quantidade: '3', unidade: 'L', custo: null }] },
      doIndicador: { 'patrimonio.litros_por_hora': { avisos: [{ codigo: 'ESTIMADO' }] } },
    });
    await servidor.semear(documentoPronto('combustivel'), 'todos');
    await abrirTela();
    await abrirDaLista('Combustível por máquina');
    expect(await screen.findByTestId('relatorio-notas')).toHaveTextContent('Registros sem valor ficaram fora da conta: Custo (1).');
    expect(within(screen.getByTestId('relatorio-indicadores')).getByText('Valor estimado.')).toBeInTheDocument();
  });
  it('as outras linhas não vieram: diz o que houve e deixa tentar de novo', async () => {
    servidor = criarServidorDosRelatorios({ linhas: { 'financeiro.titulos': Array.from({ length: 130 }, (_, i) => ({ vencimento: '2026-11-17', parceiro: `P${i}`, descricao: `CONTA ${i}`, direcao: 'PAGAR', situacao: 'ABERTO', saldo: '1', moeda: 'BRL' })) } });
    await servidor.semear(documentoPronto('contas-da-semana'), 'so_eu');
    await abrirTela();
    await abrirDaLista('Contas a pagar da semana');
    await screen.findByTestId('relatorio-mais');
    cair = (req) => req.path.endsWith('/gerar') && req.body.pagina === 2;
    await clicar(screen.getByTestId('relatorio-mais'));
    expect(await screen.findByText(/As outras linhas não vieram/)).toBeInTheDocument();
    expect(screen.getByTestId('relatorio-tabela')).toHaveTextContent('130 linhas');
    await clicar(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => expect(screen.queryByTestId('relatorio-mais')).toBeNull());
    expect(screen.queryByText(/As outras linhas não vieram/)).toBeNull();
  });
});

describe('exportar as listas', () => {
  let arquivo;
  beforeEach(() => {
    arquivo = null;
    Object.assign(URL, { createObjectURL: vi.fn((b) => { arquivo = b; return 'blob:x'; }), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  });
  const conteudo = () => new Promise((ok) => { const l = new FileReader(); l.onload = () => ok(String(l.result)); l.readAsText(arquivo); });
  const exportar = async () => { await clicar((await screen.findAllByRole('button', { name: /Mais opções/ }))[0]); await clicar(await screen.findByText('Exportar (CSV)')); };

  it('duplicar abre outro igual com outro nome, e a lista não muda', async () => {
    await servidor.semear(documentoPronto('combustivel'), 'todos');
    await abrirTela();
    await clicar(await naLista('Combustível por máquina'));
    await clicar((await screen.findAllByRole('button', { name: /Mais opções/ }))[0]);
    await clicar(await screen.findByText('Duplicar'));
    expect(await screen.findByRole('heading', { name: 'Combustível por máquina (cópia)' })).toBeTruthy();
  });
  it('a lista de relatórios sai com o nome dos dados', async () => {
    await servidor.semear(documentoPronto('combustivel'), 'todos');
    await abrirTela();
    await waitFor(async () => expect(await naLista('Combustível por máquina')).toHaveTextContent('Abastecimentos'));
    await exportar();
    expect(await conteudo()).toContain('"Combustível por máquina";"Abastecimentos";"Este mês, até hoje"');
  });
  it('indicador que ela não pode exportar fica fora do arquivo, e a tela diz; sem nenhum, não há arquivo', async () => {
    servidor = criarServidorDosRelatorios({ exportavel: (id) => !id.startsWith('financeiro.') });
    await abrirTela('/makstudio?parte=relatorios&ver=indicadores');
    await naLista('Custo de combustível');
    await exportar();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('ficaram de fora');
    const texto = await conteudo();
    expect(texto).toContain('Custo de combustível');
    expect(texto).not.toContain('Recebido no período');
    cleanup();
    arquivo = null;
    servidor = criarServidorDosRelatorios({ exportavel: () => false });
    await abrirTela('/makstudio?parte=relatorios&ver=indicadores');
    await naLista('Custo de combustível');
    await exportar();
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('mas não exportar');
    expect(arquivo).toBeNull();
  });
});

describe('publicar de novo o que é só dela (D-PROD-807)', () => {
  const publicar = async (trocar) => {
    await clicar(await screen.findByTestId('relatorio-publicar'));
    const janela = within(await screen.findByTestId('relatorio-janela-publicar'));
    if (trocar !== undefined) { await janela.findByTestId('relatorio-ja-existe'); if (!trocar) await clicar(janela.getByRole('switch', { name: 'Trocar o que já existe' })); }
    await clicar(janela.getByTestId('relatorio-confirmar-publicar'));
    await waitFor(() => expect(endereco()).toMatch(/relatorio=d%3A/));
  };
  const guardado = async () => { await clicar(await screen.findByTestId('relatorio-guardar')); await waitFor(() => expect(endereco()).toMatch(/relatorio=g%3A/)); return endereco(); };
  it.each([[true, 1], [false, 2]])('trocar o que já existe: %s', async (trocar, quantos) => {
    await abrirTela();
    await comecar('Combustível por máquina');
    const meu = await guardado();
    await publicar();
    cleanup();
    await abrirTela(`/makstudio${meu}`);
    await screen.findByTestId('relatorio-detalhe');
    await publicar(trocar);
    const todas = await servidor.defs.listar(servidor.EU);
    expect(todas).toHaveLength(quantos);
    expect(todas.every((d) => d.situacao === 'publicado')).toBe(true);
    expect(servidor.meus.size).toBe(1);
  });
  it('o de todos com mudança que ninguém publicou não é trocado por baixo (D-PROD-851)', async () => {
    const doc = documentoPronto('combustivel');
    const chave = await servidor.semear(doc, 'todos');
    const { definicao } = await servidor.defs.abrir(servidor.EU, chave.slice(2));
    await servidor.defs.trocarRascunho(servidor.EU, { id: definicao.id, versao: definicao.versao, operation_id: 'op-de-outro', documento: { ...doc, descricao: 'de outra pessoa' } });
    const meu = await servidor.semear({ ...doc, descricao: 'a minha' }, 'so_eu');
    await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(meu)}`);
    await clicar(await screen.findByTestId('relatorio-publicar'));
    const janela = within(await screen.findByTestId('relatorio-janela-publicar'));
    await janela.findByTestId('relatorio-ja-existe');
    await clicar(janela.getByTestId('relatorio-confirmar-publicar'));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('tem mudanças guardadas que ninguém publicou');
    expect((await servidor.defs.abrir(servidor.EU, definicao.id)).definicao.rascunho.descricao).toBe('de outra pessoa');
  });
  it('trocado mas não publicado, por queda da internet: tentar de novo segue de onde parou', async () => {
    await abrirTela();
    await comecar('Combustível por máquina');
    const meu = await guardado();
    await publicar();
    cleanup();
    await abrirTela(`/makstudio${meu}`);
    await screen.findByTestId('relatorio-detalhe');
    // Uma mudança, para a troca ter o que gravar.
    await aba('Mudar');
    await clicar(screen.getAllByRole('switch', { name: /Mostrar no painel/ })[0]);
    await clicar(await screen.findByTestId('relatorio-publicar'));
    const janela = within(await screen.findByTestId('relatorio-janela-publicar'));
    await janela.findByTestId('relatorio-ja-existe');
    cair = (req) => req.method === 'POST' && req.path.endsWith('/publicar');
    servidor.gravacoes.length = 0;
    await clicar(janela.getByTestId('relatorio-confirmar-publicar'));
    await waitFor(() => expect(cair).toBeNull());
    await noDialogo('Entendi');
    await publicar(true);
    expect(servidor.gravacoes.filter((g) => g.includes('rascunho'))).toHaveLength(1);
    expect(await servidor.defs.listar(servidor.EU)).toHaveLength(1);
  });
});

describe('ver com os dados de agora (D-PROD-851)', () => {
  const gerou = () => backend.chamadas.filter((c) => c.path === '/plataforma/relatorios/gerar');
  const ver = async () => { const chave = await servidor.semear(documentoPronto('combustivel'), 'todos'); await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`); await screen.findByTestId('relatorio-tabela'); };
  it('alguém lança entre uma página e outra: lê tudo de novo, sem juntar duas contas', async () => {
    let marca = 'a';
    let linhas = [];
    mexer = (req, r) => { if (!req.path.endsWith('/gerar')) return r; if (r.body.linhas.length) ({ linhas } = r.body); return { ...r, body: { ...r.body, marca, linhas, paginas: 2, linhas_no_total: 10 } }; };
    await ver();
    const antes = gerou().length;
    marca = 'b';
    await clicar(screen.getByTestId('relatorio-mais'));
    // A segunda página, já de outra conta, e as duas de novo.
    await waitFor(() => expect(gerou().slice(antes).map((c) => c.body.pagina ?? 1)).toEqual([2, 1, 2]));
  });
  it('"Atualizar" refaz as contas', async () => {
    await ver();
    const antes = gerou().length;
    await clicar(screen.getByRole('button', { name: 'Atualizar' }));
    await waitFor(() => expect(gerou().length).toBe(antes + 1));
  });
  it('sem saber o que vale para todos, não faz as contas com o período do rascunho: diz e deixa tentar', async () => {
    const doc = documentoPronto('combustivel');
    const chave = await servidor.semear(doc, 'todos');
    const { definicao } = await servidor.defs.abrir(servidor.EU, chave.slice(2));
    await servidor.defs.trocarRascunho(servidor.EU, { id: definicao.id, versao: definicao.versao, operation_id: 'op-outra', documento: { ...doc, periodo: { tipo: 'ano_atual' } } });
    let fora = true;
    mexer = (req, r) => { if (fora && req.method === 'GET' && req.path === '/plataforma/relatorios') throw new TypeError('Failed to fetch'); return r; };
    await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`);
    const denovo = await screen.findByRole('button', { name: 'Tentar novamente' });
    expect(gerou()).toEqual([]);
    fora = false;
    await clicar(denovo);
    await screen.findByTestId('relatorio-tabela');
    expect(servidor.pedidos.at(-1).ajustes.periodo).toEqual(doc.periodo);
  });
});

describe('os registros de uma linha (D-PROD-852)', () => {
  const abrir = async () => { const chave = await servidor.semear(documentoPronto('combustivel'), 'todos'); await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`); return screen.findByRole('button', { name: 'Ver os registros de TRATOR TP-02' }); };
  it('no computador, pelo nome ou com dois cliques: os registros, com o mesmo total da linha', async () => {
    await clicar(await abrir());
    const janela = await screen.findByTestId('relatorio-janela-registros');
    expect(await within(janela).findByText(/^Abastecimentos: \d+ registros? form/)).toBeInTheDocument();
    expect(servidor.pedidos.at(-1).dentro, 'a unidade ao lado do número também separa a linha').toEqual({ bem: 'TRATOR TP-02', unidade: 'L' });
    expect(within(janela).getByTestId('relatorio-total')).toHaveTextContent(/7\.564,00/);
    expect(within(janela).queryByRole('button', { name: /Ver os registros/ })).toBeNull();
    await clicar(within(janela).getByRole('button', { name: 'Baixar' }));
    await waitFor(() => expect(backend.fetchFake.mock.calls.some(([u, i]) => String(u).includes('/exportar') && JSON.parse(i.body).formato === 'xlsx' && JSON.parse(i.body).dentro?.bem === 'TRATOR TP-02')).toBe(true));
    if (screen.queryByRole('alertdialog')) await clicar(within(screen.getByRole('alertdialog')).getAllByRole('button').at(-1));
    await clicar(within(janela).getAllByRole('button', { name: 'Fechar' }).at(-1));
    expect(screen.queryByTestId('relatorio-janela-registros')).toBeNull();
    await act(async () => { fireEvent.doubleClick(screen.getByRole('button', { name: 'Ver os registros de CAMINHÃO 01' }).closest('tr')); });
    await waitFor(() => expect(servidor.pedidos.at(-1).dentro).toEqual({ bem: 'CAMINHÃO 01', unidade: 'L' }));
  });
  it('Atualizar que não consegue diz que os números são os de antes (D-PROD-852)', async () => {
    await abrir();
    const antes = backend.fetchFake.getMockImplementation();
    backend.fetchFake.mockImplementation(async (url, init) => { if (String(url).includes('/gerar')) throw new TypeError('Failed to fetch'); return antes(url, init); });
    await clicar(screen.getByRole('button', { name: 'Atualizar' }));
    expect(await screen.findByText(/estes números são os de antes/)).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('button', { name: 'Ver os registros de TRATOR TP-02' })).toBeInTheDocument();
  });
  it('o total não abre nada, e a lista, que já é de registros, também não', async () => {
    await abrir();
    await act(async () => { fireEvent.doubleClick(screen.getByTestId('relatorio-total')); });
    expect(screen.queryByTestId('relatorio-janela-registros')).toBeNull();
    cleanup();
    await abrirTela();
    await comecar();
    await escolherOpcao(screen.getByRole('combobox', { name: /Olhar/ }), 'Abastecimentos');
    await aba('Ver');
    await screen.findByTestId('relatorio-tabela');
    expect(screen.queryByRole('button', { name: /Ver os registros/ })).toBeNull();
    // Sem dizer qual registro é, a linha não abre nada (D-PROD-853).
    expect(within(screen.getByTestId('relatorio-tabela')).queryByRole('button', { name: /^Abrir / })).toBeNull();
  });
});

describe('do número ao registro (D-PROD-853)', () => {
  const doModulo = (mais) => ({ ...documentoPronto('combustivel'), nome: 'Saídas', fonte: ID_DO_MODULO, periodo: null, comparar: null, indicadores: [], ordenar: [], destaques: undefined, ...mais });
  const LISTA = { grupos: [], grafico: undefined, colunas: [{ id: 'a', nome: 'Motorista', campo: 'c_destino' }, { id: 'q', nome: 'Quantidade', campo: 'c_quantidade' }] };
  const abrirDoModulo = async (mais) => { const chave = await servidor.semear(doModulo(mais), 'todos'); await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`); };
  it('na lista, a linha abre o registro na tela dele', async () => {
    await abrirDoModulo(LISTA);
    await clicar((await screen.findAllByRole('button', { name: 'Abrir Serraria Central' }))[0]);
    await waitFor(() => expect(endereco()).toMatch(/r=reg-1$/));
  });
  it('na coluna do gráfico: no toque, o segundo abre; no teclado, Enter abre e não fecha', async () => {
    await abrirDoModulo({ grupos: [{ campo: 'c_destino' }], colunas: [{ id: 'n', nome: 'Registros', conta: 'contagem' }], grafico: { tipo: 'colunas', colunas: ['n'] } });
    const svg = (await screen.findByTestId('relatorio-grafico')).querySelector('svg');
    // Quem não paira sai do desenho ao levantar o dedo, antes do clique.
    const mandar = (tipo) => { const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: 90, clientY: 80 }); Object.defineProperty(e, 'pointerType', { value: 'touch' }); fireEvent(svg, e); };
    const tocar = async () => { for (const tipo of ['pointerdown', 'pointerup', 'pointerout', 'click']) await act(async () => mandar(tipo)); };
    await tocar();
    expect(await screen.findByText('Toque de novo para ver os registros')).toBeInTheDocument();
    expect(screen.queryByTestId('relatorio-janela-registros')).toBeNull();
    await tocar();
    const janela = await screen.findByTestId('relatorio-janela-registros');
    await clicar(within(janela).getAllByRole('button', { name: 'Fechar' }).at(-1));
    await act(async () => { fireEvent.keyDown(svg, { key: 'ArrowRight' }); });
    let passou = true;
    await act(async () => { passou = fireEvent.keyDown(svg, { key: 'Enter' }); });
    expect(passou, 'o mesmo Enter não chega ao botão da janela').toBe(false);
    expect(await screen.findByTestId('relatorio-janela-registros')).toBeInTheDocument();
  });
  it('com mais de uma cor, os registros vêm sem total, porque não se somam', async () => {
    await abrirDoModulo({ grupos: [{ campo: 'c_destino' }, { campo: 'c_especie' }], colunas: [{ id: 'q', nome: 'Quantidade', conta: 'soma', campo: 'c_quantidade' }], grafico: { tipo: 'barras', colunas: ['q'] } });
    await clicar(within(await screen.findByTestId('relatorio-grafico')).getByRole('button', { name: 'Ver os registros de Serraria Central' }));
    const janela = await screen.findByTestId('relatorio-janela-registros');
    expect(await within(janela).findByText('Saídas de madeira: 2 registros.')).toBeInTheDocument();
    expect(within(janela).queryByTestId('relatorio-total')).toBeNull();
  });
  it('do gráfico aos registros do ponto, e deles ao registro', async () => {
    await abrirDoModulo({ grupos: [{ campo: 'c_destino' }], colunas: [{ id: 'n', nome: 'Registros', conta: 'contagem' }], grafico: { tipo: 'barras', colunas: ['n'] } });
    await clicar(within(await screen.findByTestId('relatorio-grafico')).getByRole('button', { name: 'Ver os registros de Serraria Central' }));
    const janela = await screen.findByTestId('relatorio-janela-registros');
    expect(await within(janela).findByText(/2 registros formam/)).toBeInTheDocument();
    expect(servidor.pedidos.at(-1).dentro).toEqual({ c_destino: 'Serraria Central' });
    await clicar(within(janela).getAllByRole('button', { name: /^Abrir / })[0]);
    await waitFor(() => expect(endereco()).toMatch(/r=reg-[13]$/));
  });
});

describe('de uma máquina só (D-PROD-809)', () => {
  it('escolhe a máquina na aba de montar, e a tabela e os indicadores são pedidos só dela', async () => {
    await abrirTela();
    await comecar('Combustível por máquina');
    await aba('Mudar');
    await escolherNoMenu('relatorio-so-de-mais', 'Máquina ou bem');
    await clicar(await screen.findByTestId('relatorio-so-de-bem_id'));
    await clicar(await screen.findByText('TRATOR 01'));
    await aba('Ver');
    await waitFor(() => expect(servidor.pedidos.at(-1).documento.recorte).toEqual({ bem_id: 'bem-1' }));
  });

  it('quem só vê também escolhe, sem mudar o que está guardado; o que o relatório já separa não se troca (D-PROD-849)', async () => {
    const chave = await servidor.semear(documentoPronto('combustivel'), 'todos');
    await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`);
    await clicar(await screen.findByTestId('relatorio-ver-so-de'));
    const janela = await screen.findByTestId('relatorio-janela-so-de');
    await clicar(within(janela).getByTestId('ver-bem_id'));
    await clicar(await screen.findByText('TRATOR 01'));
    const daTela = () => servidor.pedidos.filter((p) => p.documento.nome === 'Combustível por máquina').at(-1);
    await waitFor(() => expect(daTela().ajustes.recorte).toEqual({ bem_id: 'bem-1' }));
    expect([daTela().documento.recorte, daTela().ajustes.periodo.tipo]).toEqual([{}, daTela().documento.periodo.tipo]);
    await clicar(within(janela).getByRole('button', { name: 'Pronto' }));
    expect(screen.queryByTestId('relatorio-janela-so-de')).toBeNull();
    await waitFor(() => expect(screen.getByTestId('relatorio-ver-so-de')).toHaveAccessibleName(/^Só de um: .+/));
    expect(servidor.gravacoes).toEqual([]);
  });
  it('com um indicador que não se separa por máquina, a escolha sai junto e a tela não trava', async () => {
    const chave = await servidor.semear(documentoPronto('combustivel'), 'so_eu');
    await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`);
    await clicar(await screen.findByTestId('relatorio-ver-so-de'));
    await clicar(within(await screen.findByTestId('relatorio-janela-so-de')).getByTestId('ver-bem_id'));
    await clicar(await screen.findByText('TRATOR 01'));
    await clicar(within(screen.getByTestId('relatorio-janela-so-de')).getByRole('button', { name: 'Pronto' }));
    await aba('Mudar');
    await escolherNoMenu('relatorio-mais-indicador', 'Pago no período');
    await aba('Ver');
    await waitFor(() => expect(screen.queryByTestId('relatorio-ver-so-de')).toBeNull());
    const daTela = () => servidor.pedidos.filter((p) => p.documento.nome === 'Combustível por máquina').at(-1);
    await waitFor(() => expect(daTela().documento.indicadores).toContain('financeiro.pago'));
    expect(daTela().ajustes.recorte).toBeUndefined();
  });
  it('separado por uma máquina ao montar, a escolha não aparece para ela', async () => {
    const chave = await servidor.semear({ ...documentoPronto('combustivel'), recorte: { bem_id: 'bem-1' } }, 'todos');
    await abrirTela(`/makstudio?parte=relatorios&relatorio=${encodeURIComponent(chave)}`);
    await screen.findByTestId('relatorio-periodo');
    expect(screen.queryByTestId('relatorio-ver-so-de')).toBeNull();
  });
});

describe('os indicadores', () => {
  it('de uma máquina só: escolhe na janela, e o valor é o dela, no mesmo período', async () => {
    await abrirTela('/makstudio?parte=relatorios&ver=indicadores');
    const custo = await naLista('Custo de combustível');
    await act(async () => { fireEvent.doubleClick(custo); });
    await clicar(within(await screen.findByTestId('indicador-janela')).getByTestId('indicador-bem_id'));
    await clicar(await screen.findByText('TRATOR 01'));
    await waitFor(() => expect(backend.chamadas.filter((c) => c.path === '/plataforma/indicadores/valores').at(-1).query).toMatchObject({ ids: 'patrimonio.custo_combustivel', bem_id: 'bem-1' }));
    expect(backend.chamadas.at(-1).query.periodo).toBeUndefined();
    await waitFor(() => expect(texto(screen.getByTestId('indicador-janela'))).toContain('R$ 23.363,00'));
  });
  it('escolher o período já traz quantos dias, e vale para todos', async () => {
    await abrirTela('/makstudio?parte=relatorios&ver=indicadores');
    await naLista('Custo de combustível');
    await escolherOpcao(screen.getByRole('combobox', { name: 'Escolher o período' }), 'Últimos 180 dias');
    await waitFor(() => expect(backend.chamadas.filter((c) => c.path === '/plataforma/indicadores/valores').at(-1).query).toMatchObject({ periodo: 'ultimos_dias', dias: '180' }));
    await waitFor(async () => expect(texto(await naLista('Custo de combustível'))).toContain('Últimos 180 dias'));
  });
  it('tirar as datas volta ao período de cada um', async () => {
    await abrirTela('/makstudio?parte=relatorios&ver=indicadores');
    await naLista('Custo de combustível');
    await escolherOpcao(screen.getByRole('combobox', { name: 'Escolher o período' }), 'Escolher as datas');
    const ultimo = () => backend.chamadas.filter((c) => c.path === '/plataforma/indicadores/valores').at(-1).query;
    await waitFor(() => expect(ultimo().periodo).toBe('intervalo'));
    await clicar(screen.getByRole('button', { name: 'Tirar filtro de Datas' }));
    await waitFor(async () => expect(texto(await naLista('Custo de combustível'))).toContain('Últimos 90 dias'));
    expect(screen.queryByRole('button', { name: 'Tirar filtro de Datas' })).toBeNull();
  });
  it('o aviso do valor aparece na lista e por extenso na janela', async () => {
    servidor = criarServidorDosRelatorios({ doIndicador: { 'patrimonio.custo_combustivel': { avisos: [{ codigo: 'PERIODO_COMECA_EM', desde: '2026-11-03' }] } } });
    await abrirTela('/makstudio?parte=relatorios&ver=indicadores');
    const custo = await naLista('Custo de combustível');
    expect(within(custo).getByRole('img', { name: 'Só há dados a partir de 03/11/2026.' })).toBeInTheDocument();
    await act(async () => { fireEvent.doubleClick(custo); });
    expect(await screen.findByTestId('indicador-janela')).toHaveTextContent('Só há dados a partir de 03/11/2026.');
  });
  it('valor, antes e variação; a cor só onde o sentido é certo; o toque diz como se calcula', async () => {
    await abrirTela();
    await clicar(await screen.findByRole('radio', { name: 'Indicadores' }));
    const custo = await naLista('Custo de combustível');
    expect(texto(custo)).toContain('MáquinasR$ 23.363,00Últimos 90 diasR$ 22.915,00+2,0%');
    expect(custo.querySelector('.is-ruim')).not.toBeNull();
    expect((await naLista('Recebido no período')).querySelector('.is-bom')).not.toBeNull();
    expect((await naLista('Pago no período')).querySelector('.is-bom, .is-ruim')).toBeNull();
    // Sem escolha, cada um vem no período dele, e a coluna diz qual (D-PROD-807).
    expect(backend.chamadas.filter((c) => c.path === '/plataforma/indicadores/valores').every((c) => !c.query.periodo)).toBe(true);
    // Até 20 por pedido.
    const pedidos = backend.chamadas.filter((c) => c.path === '/plataforma/indicadores/valores').map((c) => c.query.ids.split(',').length);
    expect(pedidos).toEqual([20, Object.keys(servidor.existe.indicadores).length - 20]);
    await act(async () => { fireEvent.doubleClick(custo); });
    expect(await screen.findByTestId('indicador-janela')).toHaveTextContent('Conta de teste de Custo de combustível.');
    expect(servidor.gravacoes).toEqual([]);
  });
});
