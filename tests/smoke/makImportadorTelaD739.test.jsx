/**
 * D-PROD-739 — importar planilha dentro do MAK Studio: tela, service e porta HTTP, com a leitura, a conferência e a gravação
 * reais por trás (em memória). Mocks só da borda: sessão. O caminho contra o banco está em plataformaImportador. Dados inventados.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoImportador } from '../apoio/servidorDoImportador.js';

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'DONO' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: 'cli-1', role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));

const PLANILHA = ['Descrição;Und;Grupo;Mínimo;Preço', 'Sal mineral 80;KG;Nutrição;300;4,75', 'Milho moído;KG;Nutrição;1.500,50;1,20', 'Diesel S10;L;Combustível;;6,10', 'Fio de nylon;ROLO;Cercas;;9', 'Sal branco;KG;Nutrição;;2', 'Milho moído;KG;Nutrição;;1'].join('\n');
let servidor; let cair; let segurar;
const comecarCom = (o) => { servidor = criarServidorDoImportador(o); };
beforeEach(async () => {
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste');
  comecarCom({});
  cair = null;
  segurar = null;
  instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    await segurar?.(req);
    const r = await servidor.responder(req);
    if (cair?.(req)) { cair = null; throw new TypeError('Failed to fetch'); }
    return r ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const Endereco = () => { const ir = useNavigate(); const { pathname, search } = useLocation(); return <><output data-testid="endereco">{pathname}{search}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /><button type="button" data-testid="avancar-do-aparelho" onClick={() => ir(1)} /></>; };
const abrirTela = async (endereco = '/makstudio?parte=importar') => {
  const { default: MakStudio } = await import('@/pages/MakStudio');
  const { default: AvisosHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<MemoryRouter initialEntries={['/inicio', endereco]} initialIndex={1}><QueryClientProvider client={cliente}><MakStudio /><AvisosHost /><Endereco /></QueryClientProvider></MemoryRouter>);
};
const endereco = () => screen.getByTestId('endereco').textContent;
const noDialogo = async (nome) => clicar(within(await screen.findByRole('alertdialog')).getByRole('button', { name: nome }));
const naLista = async (nome) => (await screen.findByText(nome)).closest('tr');
const texto = (el) => el.textContent.replace(/\s/g, ' ').trim();
const enviar = async (conteudo = PLANILHA, nome = 'produtos.csv') => {
  await clicar((await screen.findAllByRole('button', { name: /Nova importação/ }))[0]);
  const janela = await screen.findByTestId('importacao-janela-nova');
  await waitFor(() => expect(within(janela).getByTestId('importacao-escolher')).toBeEnabled());
  await act(async () => { fireEvent.change(within(janela).getByTestId('importacao-arquivo'), { target: { files: [new File([conteudo], nome, { type: 'text/csv' })] } }); });
};
const aberta = () => screen.findByTestId('importacao-detalhe');
const campoDa = (coluna) => screen.getByRole('combobox', { name: `Campo de ${coluna}` });
const conferir = async () => { await clicar(await screen.findByTestId('importacao-conferir')); return screen.findByTestId('importacao-numeros'); };
const linhas = () => within(screen.getByTestId('importacao-linhas')).getAllByRole('row').slice(1).map(texto);
const abrirSemeada = async (ate, csv = PLANILHA) => { const id = await servidor.semear('produtos.csv', csv, ate); servidor.gravacoes.length = 0; await abrirTela(`/makstudio?parte=importar&importacao=${id}`); await aberta(); return id; };

describe('a lista', () => {
  it('mostra cada planilha enviada com o que entrou, e abre pelo endereço', async () => {
    await servidor.semear('conferida.csv', PLANILHA, 'conferida');
    const id = await servidor.semear('gravada.csv', PLANILHA, 'gravada');
    await servidor.semear('desistida.csv', PLANILHA, 'cancelada');
    servidor.gravacoes.length = 0;
    await abrirTela();
    expect(texto(await naLista('conferida.csv'))).toMatch(/Produtos.*6.*–.*Espera você/);
    expect(texto(await naLista('gravada.csv'))).toMatch(/Produtos.*6.*3.*Concluída/);
    expect(texto(await naLista('desistida.csv'))).toMatch(/Cancelada/);
    const linha = await naLista('gravada.csv');
    await act(async () => { fireEvent.doubleClick(linha); });
    await aberta();
    expect(endereco()).toContain(`importacao=${id}`);
    expect(servidor.gravacoes).toEqual([]);
  });
});

describe('enviar', () => {
  it('manda o arquivo e abre nas colunas, com a sugestão e o motivo do que não entra', async () => {
    await abrirTela();
    await enviar();
    await aberta();
    expect([...servidor.importacoes.values()][0]).toMatchObject({ arquivo_nome: 'produtos.csv', destino: 'produtos', empresa_id: 'emp-1' });
    expect(['Descrição', 'Und', 'Grupo', 'Mínimo', 'Preço'].map((c) => texto(campoDa(c)))).toEqual(['Nome do produto *', 'Unidade de medida *', 'Categoria', 'Estoque mínimo', 'Não trazer']);
    expect(screen.getByText(/O preço vem das entradas de estoque/)).toBeInTheDocument();
    const palavras = texto(screen.getByTestId('importacao-em-palavras'));
    expect(palavras).toContain('Até 6 produtos');
    expect(palavras).toMatch(/Nome do produto, Unidade de medida, Categoria, Estoque mínimo.*Preço/);
    expect(screen.getByTestId('importacao-previa')).toHaveTextContent('Sal mineral 80');
    expect(servidor.cadastro).toHaveLength(1);
  });
  it('diz o que houve com o arquivo recusado, e repetir depois da queda não envia duas vezes', async () => {
    await abrirTela();
    await enviar('a;b', 'foto.pdf');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Envie uma planilha/);
    cair = (req) => req.method === 'POST' && req.path === '/plataforma/importacoes';
    const janela = screen.getByTestId('importacao-janela-nova');
    const mandar = () => act(async () => { fireEvent.change(within(janela).getByTestId('importacao-arquivo'), { target: { files: [new File([PLANILHA], 'produtos.csv', { type: 'text/csv', lastModified: 1 })] } }); });
    await mandar();
    await waitFor(() => expect(within(janela).getByRole('alert')).toHaveTextContent(/internet/i));
    await mandar();
    await aberta();
    expect(servidor.importacoes.size).toBe(1);
  });
});

describe('as colunas', () => {
  it('sem o obrigatório, diz o que falta e não pergunta ao servidor; o valor igual para todas resolve', async () => {
    await abrirSemeada('enviada', 'Descrição;Cor\nSal;AZUL\nMilho;VERDE');
    expect(screen.getByTestId('importacao-falta')).toHaveTextContent('Unidade de medida: escolha a coluna');
    await clicar(screen.getByTestId('importacao-conferir'));
    await noDialogo(/OK|Entendi|Fechar/i);
    expect(servidor.gravacoes).toEqual([]);
    await escolherOpcao(within(screen.getByTestId('importacao-igual')).getByRole('combobox'), 'KG');
    expect(screen.queryByTestId('importacao-falta')).toBeNull();
    expect(texto(await conferir())).toMatch(/Prontas para gravar2/);
    expect(servidor.cadastro).toHaveLength(1);
  });
  it('trocar o campo de uma coluna tira da outra, e o modelo guardado liga de novo', async () => {
    await abrirSemeada('gravada');
    await clicar(screen.getByTestId('importacao-guardar-modelo'));
    await clicar(within(await screen.findByTestId('importacao-janela-modelo')).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(servidor.modelos).toHaveLength(1));
    cleanup();
    const id = await servidor.semear('outra.csv', PLANILHA);
    await abrirTela(`/makstudio?parte=importar&importacao=${id}`);
    await aberta();
    await escolherOpcao(campoDa('Preço'), 'Categoria');
    expect(texto(campoDa('Grupo'))).toBe('Não trazer');
    await clicar(await screen.findByTestId('importacao-modelos'));
    await clicar(await screen.findByRole('menuitem', { name: 'produtos' }));
    expect([texto(campoDa('Grupo')), texto(campoDa('Preço'))]).toEqual(['Categoria', 'Não trazer']);
  });
  it('número com duas leituras: a pessoa escolhe como ler antes de conferir', async () => {
    await abrirSemeada('enviada', 'Descrição;Und;Mínimo\nSal;KG;1.500\nMilho;KG;2.250');
    expect(screen.getByTestId('importacao-falta')).toHaveTextContent('Mínimo: escolha como ler');
    await escolherOpcao(screen.getByRole('combobox', { name: 'Como ler Mínimo' }), /Vírgula nas casas/);
    expect(screen.queryByTestId('importacao-falta')).toBeNull();
    await conferir();
    expect([...servidor.linhas.values()][0].filter((l) => l.corpo).map((l) => l.corpo.estoque_minimo)).toEqual(['1500', '2250']);
  });
  it('outra linha de títulos lê as colunas de novo', async () => {
    await abrirSemeada('enviada', 'FAZENDA BOA VISTA\nDescrição;Und\nSal;KG');
    await waitFor(() => expect(texto(campoDa('Descrição'))).toBe('Nome do produto *'));
    await escolherOpcao(screen.getByRole('combobox', { name: 'Linha dos títulos' }), /FAZENDA BOA VISTA/);
    expect(await screen.findByRole('combobox', { name: 'Campo de FAZENDA BOA VISTA' })).toBeInTheDocument();
  });
  it('conferida com outra linha de títulos, sair e abrir de novo mostra a mesma ligação', async () => {
    const id = await abrirSemeada('enviada', 'Descrição;Und\nNome do produto;Unidade\nSal mineral;KG');
    await waitFor(() => expect(texto(campoDa('Descrição'))).toBe('Nome do produto *'));
    await escolherOpcao(screen.getByRole('combobox', { name: 'Linha dos títulos' }), /^2: /);
    await screen.findByRole('combobox', { name: 'Campo de Unidade' });
    await conferir();
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await waitFor(() => expect(screen.queryByTestId('importacao-detalhe')).toBeNull());
    await clicar(screen.getByTestId('avancar-do-aparelho'));
    await aberta();
    await clicar(screen.getByRole('tab', { name: '1. Colunas' }));
    expect(texto(await screen.findByRole('combobox', { name: 'Campo de Unidade' }))).toBe('Unidade de medida *');
    expect(servidor.importacoes.get(id).cabecalho).toBe(2);
  });
});

describe('conferir e gravar', () => {
  it('separa o que entra do que fica de fora, com o motivo, sem gravar nada', async () => {
    await abrirSemeada('enviada');
    const numeros = texto(await conferir());
    expect(numeros).toBe('Prontas para gravar3Já existem ou repetidas2Com erro1');
    await waitFor(() => expect(linhas()).toHaveLength(3));
    expect(linhas()[0]).toMatch(/^5Fio de nylonCom erroUnidade de medida: não está no cadastro \("ROLO"\)$/);
    expect(linhas()[1]).toMatch(/^6Sal brancoJá existeMesmo nome de um cadastro que já existe \(nº 12\)/);
    expect(linhas()[2]).toMatch(/^7Milho moídoRepetidaMesmo nome da linha 3/);
    expect(screen.getByTestId('importacao-avisos')).toHaveTextContent('Unidade de medida "ROLO" não está no cadastro: 1 linha');
    await clicar(screen.getByRole('radio', { name: 'Prontas' }));
    await waitFor(() => expect(linhas()[0]).toMatch(/^2Sal mineral 80KGNutrição300/));
    expect(servidor.cadastro).toHaveLength(1);
  });
  it('grava em pedaços só depois do sim, e mostra o resultado', async () => {
    comecarCom({ porChamada: 1 });
    await abrirSemeada('conferida');
    await clicar(screen.getByTestId('importacao-gravar'));
    await noDialogo('Cancelar');
    expect(servidor.gravacoes).toEqual([]);
    await clicar(screen.getByTestId('importacao-gravar'));
    await noDialogo('Gravar');
    await waitFor(() => expect(screen.getByTestId('importacao-situacao')).toHaveTextContent('Concluída'));
    expect(servidor.gravacoes).toEqual(['POST gravar', 'POST gravar', 'POST gravar']);
    expect(servidor.cadastro.slice(1).map((p) => p.nome_produto)).toEqual(['Sal mineral 80', 'Milho moído', 'Diesel S10']);
    expect(texto(screen.getByTestId('importacao-andamento'))).toBe('Entrou no cadastro: 3 produtos3 de 3');
    expect(texto(screen.getByTestId('importacao-resultado'))).toBe('Gravadas3Já existiam ou repetidas2Com erro1');
    await clicar(screen.getByTestId('importacao-ver'));
    expect(endereco()).toMatch(/^\/produtos$/i);
  });
  it('a internet cai no meio: para, conta o que entrou e continua sem repetir', async () => {
    comecarCom({ porChamada: 2 });
    await abrirSemeada('conferida');
    cair = (req) => req.path.endsWith('/gravar');
    await clicar(screen.getByTestId('importacao-gravar'));
    await noDialogo('Gravar');
    await noDialogo(/OK|Entendi|Fechar/i);
    expect(screen.getByTestId('importacao-situacao')).toHaveTextContent('Falta terminar');
    expect(texto(screen.getByTestId('importacao-andamento'))).toContain('2 de 3');
    await clicar(screen.getByTestId('importacao-continuar'));
    await waitFor(() => expect(screen.getByTestId('importacao-situacao')).toHaveTextContent('Concluída'));
    expect(servidor.cadastro).toHaveLength(4);
  });
  it('o cadastro fora do ar: tenta, para e avisa, sem ficar rodando sozinho', async () => {
    await abrirSemeada('conferida');
    servidor.rota.gravar = async () => ({ lancado: false, status: 500, cota: null });
    await clicar(screen.getByTestId('importacao-gravar'));
    await noDialogo('Gravar');
    expect(await screen.findByRole('alertdialog', {}, { timeout: 6000 })).toHaveTextContent(/parou de responder/);
    const antes = servidor.gravacoes.length;
    expect(antes).toBe(2);
    // Nenhuma linha boa foi para o erro por causa da queda.
    expect([...servidor.linhas.values()][0].filter((l) => l.situacao === 'PRONTA')).toHaveLength(3);
    await new Promise((r) => { setTimeout(r, 50); });
    expect(servidor.gravacoes).toHaveLength(antes);
  });
  it('pausar deixa o resto para depois; cancelar descarta só o que falta', async () => {
    comecarCom({ porChamada: 1 });
    await abrirSemeada('conferida');
    let soltar = () => {};
    segurar = (req) => (req.path.endsWith('/gravar') ? new Promise((r) => { soltar = r; }) : null);
    await clicar(screen.getByTestId('importacao-gravar'));
    await noDialogo('Gravar');
    await clicar(await screen.findByTestId('importacao-pausar'));
    segurar = null;
    await act(async () => { soltar(); });
    expect(await screen.findByTestId('importacao-continuar')).toBeEnabled();
    expect(servidor.cadastro).toHaveLength(2);
    await clicar(screen.getByTestId('importacao-cancelar'));
    await noDialogo('Cancelar importação');
    await waitFor(() => expect(screen.getByTestId('importacao-situacao')).toHaveTextContent('Cancelada'));
    expect(screen.getByText(/O que já tinha entrado continua no cadastro/)).toBeInTheDocument();
    expect(servidor.cadastro).toHaveLength(2);
  });
  it('mudar as colunas depois de conferir pede conferir de novo antes de gravar', async () => {
    await abrirSemeada('conferida');
    expect(screen.getByTestId('importacao-gravar')).toBeEnabled();
    await clicar(screen.getByRole('tab', { name: '1. Colunas' }));
    await escolherOpcao(campoDa('Mínimo'), 'Não trazer');
    await clicar(screen.getByRole('tab', { name: '2. Conferir' }));
    await waitFor(() => expect(servidor.gravacoes).toEqual(['PUT correspondencia', 'POST simular']));
    await clicar(await screen.findByTestId('importacao-gravar'));
    await noDialogo('Gravar');
    await waitFor(() => expect(servidor.cadastro).toHaveLength(4));
    expect(servidor.cadastro[1].estoque_minimo).toBeUndefined();
  });
  it('sair com coluna mudada pergunta, também no Voltar do aparelho', async () => {
    const id = await servidor.semear('produtos.csv', PLANILHA);
    await abrirTela();
    const linha = await naLista('produtos.csv');
    await act(async () => { fireEvent.doubleClick(linha); });
    await aberta();
    await escolherOpcao(campoDa('Grupo'), 'Não trazer');
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    await noDialogo('Cancelar');
    expect(endereco()).toContain(id);
    expect(texto(campoDa('Grupo'))).toBe('Não trazer');
  });
});
