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
let servidor; let cair; let segurar; let recusar; let chamadas;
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
  recusar = null;
  ({ chamadas } = instalarBackendFake(async (req) => {
    if (req.path === '/empresas') return { status: 200, body: [{ id: 'emp-1', nome: 'FAZENDA BOA VISTA', ativo: true }] };
    await segurar?.(req);
    const recusa = recusar?.(req);
    if (recusa) return recusa;
    const r = await servidor.responder(req);
    if (cair?.(req)) { cair = null; throw new TypeError('Failed to fetch'); }
    return r ?? undefined;
  }));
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

it('o histórico diz quando há importações mais antigas do que as que vieram (D-PROD-851)', async () => {
  recusar = (req) => (req.method === 'GET' && req.path === '/plataforma/importacoes' ? { status: 200, body: { importacoes: [], proxima: 'mais' } } : null);
  await abrirTela();
  expect(await screen.findByText(/^Aqui estão as 0 mais recentes/)).toBeInTheDocument();
  expect(chamadas.filter((c) => c.path === '/plataforma/importacoes')).toHaveLength(5);
});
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
    const salvos = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b) => { salvos.push(b); return 'blob:x'; }, revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await clicar(screen.getByTestId('importacao-baixar-fora'));
    await waitFor(() => expect(salvos).toHaveLength(1));
    const csv = await new Promise((ok) => { const l = new FileReader(); l.onload = () => ok(l.result); l.readAsText(salvos[0]); });
    const saiu = csv.replace('\ufeff', '').trim().split('\r\n');
    expect(saiu).toHaveLength(4);
    expect(saiu[0]).toMatch(/;O que corrigir$/);
    expect(saiu[1]).toMatch(/Fio de nylon.*ROLO.*não está no cadastro/);
    await clicar(screen.getByRole('radio', { name: 'Prontas' }));
    expect(screen.queryByTestId('importacao-baixar-fora')).toBeNull();
    await waitFor(() => expect(linhas()[0]).toMatch(/^2Sal mineral 80KGNutrição300/));
    expect(servidor.cadastro).toHaveLength(1);
  });
  it('cadastrou o que faltava: confere de novo sem voltar às colunas (D-PROD-856)', async () => {
    await abrirSemeada('conferida');
    servidor.cadastrarUnidade('ROLO');
    await clicar(await screen.findByTestId('importacao-conferir-de-novo'));
    await waitFor(() => expect(texto(screen.getByTestId('importacao-numeros'))).toBe('Prontas para gravar4Já existem ou repetidas2Com erro0'));
    expect(screen.queryByTestId('importacao-conferir-de-novo')).toBeNull();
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

const FORA_DO_AR = { status: 500, body: { code: 'INTERNAL_ERROR', message: 'texto do servidor', request_id: 'r' } };
const comMotivo = (motivo, message) => ({ status: 409, body: { code: 'PLATAFORMA_CONFLITO', message, details: { motivo }, request_id: 'r' } });
const LIMITE = { status: 429, body: { code: 'RATE_LIMITED', message: 'muitas requisições; aguarde e tente de novo', details: { retry_after_segundos: 1 }, request_id: 'r' } };
const soUmaVez = (casa, resposta) => { let foi = false; recusar = (req) => { if (foi || !casa(req)) return null; foi = true; return resposta; }; };
const sempre = (casa, resposta) => { recusar = (req) => (casa(req) ? resposta : null); };
const oQueDisse = async () => { const d = await screen.findByRole('alertdialog'); const frase = texto(d); await noDialogo(/OK|Entendi|Fechar/i); return frase; };
const passo = () => screen.getByRole('tab', { selected: true }).textContent;
const gravarAgora = async () => { await clicar(screen.getByTestId('importacao-gravar')); await noDialogo('Gravar'); };
const pelaValor = async (campo) => { await clicar(screen.getByTestId('importacao-valor-igual')); await clicar(await screen.findByRole('menuitem', { name: campo })); };
/** O servidor dos testes só tem produtos: aqui eles ganham uma data. */
const comData = () => { servidor.campos.push({ id: 'validade', nome: 'Validade', tipo: 'data', sinonimos: [] }); };
const guardarModeloCom = (colunas, padroes = {}) => servidor.modelos.push({ id: 'mod_1', destino: 'produtos', nome: 'Meu modelo', criado_por: 'u1', updatedAt: new Date(), documento: { colunas, padroes } });

describe('quando algo falha', () => {
  it('não deu para ler outra linha de títulos: fica onde estava, avisa e tenta de novo', async () => {
    await abrirSemeada('enviada', 'FAZENDA BOA VISTA\nDescrição;Und\nSal;KG');
    await waitFor(() => expect(texto(campoDa('Descrição'))).toBe('Nome do produto *'));
    soUmaVez((req) => req.path.endsWith('/sugestao'), FORA_DO_AR);
    await escolherOpcao(screen.getByRole('combobox', { name: 'Linha dos títulos' }), /FAZENDA BOA VISTA/);
    const aviso = await screen.findByTestId('importacao-nao-leu');
    expect(aviso).not.toHaveTextContent(/internet/i);
    expect(texto(screen.getByRole('combobox', { name: 'Linha dos títulos' }))).toMatch(/^2: /);
    expect(texto(campoDa('Descrição'))).toBe('Nome do produto *');
    await clicar(within(aviso).getByRole('button'));
    expect(await screen.findByRole('combobox', { name: 'Campo de FAZENDA BOA VISTA' })).toBeInTheDocument();
    expect(screen.queryByTestId('importacao-nao-leu')).toBeNull();
  });
  it('enquanto lê outra linha de títulos, Conferir espera', async () => {
    await abrirSemeada('enviada', 'FAZENDA BOA VISTA\nDescrição;Und\nSal;KG');
    let soltar = () => {};
    segurar = (req) => (req.path.endsWith('/sugestao') ? new Promise((r) => { soltar = r; }) : null);
    await escolherOpcao(screen.getByRole('combobox', { name: 'Linha dos títulos' }), /FAZENDA BOA VISTA/);
    expect(screen.getByRole('tab', { name: '2. Conferir' })).toBeDisabled();
    expect(screen.getByTestId('importacao-conferir')).toBeDisabled();
    await act(async () => { soltar(); });
    expect(await screen.findByRole('combobox', { name: 'Campo de FAZENDA BOA VISTA' })).toBeInTheDocument();
  });
  it('gravar que falha logo no começo volta para Conferir com o motivo, sem dizer que tudo entrou', async () => {
    await abrirSemeada('conferida');
    soUmaVez((req) => req.path.endsWith('/gravar'), comMotivo('OUTRA_GRAVANDO', 'há outra importação gravando neste cadastro; espere ela terminar'));
    await gravarAgora();
    expect(await oQueDisse()).toMatch(/Não deu para gravar.*Há outra importação gravando/);
    expect(screen.queryByText(/Todas as linhas entraram/)).toBeNull();
    expect(passo()).toBe('2. Conferir');
    expect(screen.getByTestId('importacao-gravar')).toBeEnabled();
    expect(servidor.cadastro).toHaveLength(1);
  });
  it('gravar recusado porque o cadastro mudou volta para Colunas e pede para conferir', async () => {
    await abrirSemeada('conferida');
    soUmaVez((req) => req.path.endsWith('/gravar'), comMotivo('CADASTRO_MUDOU', 'uma lista mudou depois da conferência; confira de novo'));
    await gravarAgora();
    expect(await oQueDisse()).toMatch(/Uma lista mudou/);
    expect(passo()).toBe('1. Colunas');
    expect(screen.queryByTestId('importacao-gravar')).toBeNull();
    await conferir();
    await gravarAgora();
    await waitFor(() => expect(servidor.cadastro).toHaveLength(4));
  });
  it('a resposta do último pedaço se perde: diz que terminou', async () => {
    await abrirSemeada('conferida');
    cair = (req) => req.path.endsWith('/gravar');
    await gravarAgora();
    await waitFor(() => expect(screen.getByTestId('importacao-situacao')).toHaveTextContent('Concluída'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  it('as colunas são guardadas e a conferência cai: Gravar some até conferir de novo', async () => {
    const id = await abrirSemeada('conferida');
    await clicar(screen.getByRole('tab', { name: '1. Colunas' }));
    await escolherOpcao(campoDa('Mínimo'), 'Não trazer');
    soUmaVez((req) => req.path.endsWith('/simular'), FORA_DO_AR);
    await clicar(screen.getByRole('tab', { name: '2. Conferir' }));
    expect(await oQueDisse()).not.toMatch(/internet/i);
    expect(servidor.importacoes.get(id).simulacao).toBeNull();
    expect(screen.queryByTestId('importacao-gravar')).toBeNull();
    expect(passo()).toBe('1. Colunas');
    await conferir();
    expect(screen.getByTestId('importacao-gravar')).toBeEnabled();
  });
  it('trocar as de nome parecido e a conferência cair também desliga Gravar, e a escolha não se perde', async () => {
    const id = await abrirSemeada('conferida');
    soUmaVez((req) => req.path.endsWith('/simular'), FORA_DO_AR);
    await clicar(screen.getByRole('switch', { name: 'Gravar também as de nome parecido' }));
    await oQueDisse();
    expect(screen.queryByTestId('importacao-gravar')).toBeNull();
    await conferir();
    expect(servidor.importacoes.get(id).correspondencia.gravar_parecidas).toBe(true);
  });
  it('o limite de pedidos ao gravar espera e continua sozinho', async () => {
    comecarCom({ porChamada: 2 });
    await abrirSemeada('conferida');
    soUmaVez((req) => req.path.endsWith('/gravar'), LIMITE);
    await gravarAgora();
    expect(await screen.findByText(/Continua sozinho em 1 segundos/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('importacao-situacao')).toHaveTextContent('Concluída'), { timeout: 4000 });
    expect(servidor.cadastro).toHaveLength(4);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  it('só fala da internet quando ninguém respondeu', async () => {
    await abrirSemeada('conferida');
    const nada = (req) => req.path.endsWith('/simular');
    const conferirComFalha = async () => { await clicar(screen.getByRole('tab', { name: '1. Colunas' })); await clicar(screen.getByTestId('importacao-conferir')); return oQueDisse(); };
    sempre(nada, FORA_DO_AR);
    expect(await conferirComFalha()).toMatch(/Não foi possível concluir a operação/);
    sempre(nada, LIMITE);
    expect(await conferirComFalha()).toMatch(/Espere um minuto/);
    sempre(nada, { status: 504, body: undefined });
    expect(await conferirComFalha()).toMatch(/internet/i);
  });
  it('não abriu: diz o motivo, sem culpar a internet', async () => {
    const id = await servidor.semear('produtos.csv', PLANILHA);
    sempre((req) => req.path.endsWith(`/${id}`), FORA_DO_AR);
    await abrirTela(`/makstudio?parte=importar&importacao=${id}`);
    expect(await screen.findByText(/Não foi possível concluir a operação/)).toBeInTheDocument();
    recusar = null;
    await clicar(screen.getByRole('button', { name: 'Tentar novamente' }));
    await aberta();
  });
  it('as linhas que não carregaram têm como tentar de novo', async () => {
    sempre((req) => req.path.endsWith('/linhas'), FORA_DO_AR);
    await abrirSemeada('conferida');
    const deNovo = await screen.findByTestId('importacao-linhas-de-novo');
    recusar = null;
    await clicar(deNovo);
    await waitFor(() => expect(linhas()).toHaveLength(3));
    expect(screen.queryByTestId('importacao-linhas-de-novo')).toBeNull();
  });
  it('Pausar responde na hora', async () => {
    comecarCom({ porChamada: 1 });
    await abrirSemeada('conferida');
    let soltar = () => {};
    segurar = (req) => (req.path.endsWith('/gravar') ? new Promise((r) => { soltar = r; }) : null);
    await gravarAgora();
    await clicar(await screen.findByTestId('importacao-pausar'));
    expect(screen.getByTestId('importacao-pausar')).toBeDisabled();
    expect(screen.getByTestId('importacao-pausar')).toHaveTextContent('Pausando…');
    segurar = null;
    await act(async () => { soltar(); });
    expect(await screen.findByTestId('importacao-continuar')).toBeEnabled();
  });
});

describe('o arquivo', () => {
  const escolher = async (arquivo) => {
    const janela = await screen.findByTestId('importacao-janela-nova');
    await act(async () => { fireEvent.change(within(janela).getByTestId('importacao-arquivo'), { target: { files: [arquivo] } }); });
    return within(janela);
  };
  it('o CSV do Android e o do Windows aparecem para escolher, e o .xls antigo é recusado com o motivo', async () => {
    await abrirTela();
    await enviar('a;b', 'foto.pdf');
    const aceitos = screen.getByTestId('importacao-arquivo').getAttribute('accept').split(',');
    expect(aceitos).toEqual(expect.arrayContaining(['.csv', 'text/csv', 'text/comma-separated-values', 'application/vnd.ms-excel']));
    const antigo = new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])], 'produtos.xls', { type: 'application/vnd.ms-excel' });
    const janela = await escolher(antigo);
    await waitFor(() => expect(janela.getByRole('alert')).toHaveTextContent('A planilha é do formato antigo (.xls) ou tem senha; salve como .xlsx, sem senha.'));
  });
  it('arquivo vazio, ou que o aparelho não entrega, é dito sem perguntar ao servidor', async () => {
    await abrirTela();
    await enviar('', 'vazia.csv');
    expect(await screen.findByRole('alert')).toHaveTextContent('O arquivo está vazio.');
    const preso = new File(['a;b'], 'nuvem.csv', { type: 'text/csv' });
    const falhar = () => Promise.reject(new DOMException('x', 'NotReadableError'));
    Object.assign(preso, { arrayBuffer: falhar, slice: () => { throw new DOMException('x', 'NotReadableError'); } });
    const janela = await escolher(preso);
    await waitFor(() => expect(janela.getByRole('alert')).toHaveTextContent(/Não deu para abrir o arquivo/));
    expect(chamadas.filter((c) => c.method === 'POST' && c.path === '/plataforma/importacoes')).toEqual([]);
  });
});

describe('o valor igual para todas', () => {
  const gravado = () => [...servidor.linhas.values()][0].filter((l) => l.corpo).map((l) => l.corpo);
  it('a data é escolhida no campo de data do sistema e vai sem dúvida de dia e mês', async () => {
    comData();
    const id = await abrirSemeada('enviada', 'Descrição;Und\nSal;KG');
    await pelaValor('Validade');
    const campo = within(screen.getByTestId('importacao-igual')).getByPlaceholderText(/dd\/mm/i);
    fireEvent.change(campo, { target: { value: '05/12/2026' } });
    expect(screen.getByTestId('importacao-previa')).toHaveTextContent('05/12/2026');
    await conferir();
    expect(servidor.importacoes.get(id).correspondencia.padroes).toEqual({ validade: '2026-12-05' });
    expect(gravado()[0].validade).toBe('2026-12-05');
  });
  it.each([['pt-BR', 'BRL', '1.500,125', '1500.125'], ['pt-BR', 'BRL', '1,125', '1.125'], ['en-US', 'USD', '1,500.125', '1500.125'], ['en-US', 'USD', '1,500', '1500']])('o número em %s (%s) entra como foi escrito: %s', async (locale, moeda, escrito, valor) => {
    const { usarFormatoDaEmpresa } = await import('@/lib/regional/formato');
    usarFormatoDaEmpresa({ locale, moeda });
    try {
      await abrirSemeada('enviada', 'Descrição;Und\nSal;KG');
      await pelaValor('Estoque mínimo');
      const campo = screen.getByTestId('importacao-igual-numero');
      fireEvent.change(campo, { target: { value: escrito } });
      fireEvent.blur(campo);
      expect(campo).toHaveValue(escrito);
      await conferir();
      expect(gravado()[0].estoque_minimo).toBe(valor);
    } finally { usarFormatoDaEmpresa({ locale: 'pt-BR', moeda: 'BRL' }); }
  });
  it('número que não dá para ler, ou deixado em branco, não some calado', async () => {
    await abrirSemeada('enviada', 'Descrição;Und\nSal;KG');
    await pelaValor('Estoque mínimo');
    const campo = screen.getByTestId('importacao-igual-numero');
    fireEvent.change(campo, { target: { value: 'dez' } });
    fireEvent.blur(campo);
    expect(campo).toHaveValue('dez');
    expect(screen.getByText('Digite só o número.')).toBeInTheDocument();
    await clicar(screen.getByTestId('importacao-conferir'));
    expect(await oQueDisse()).toMatch(/Estoque mínimo: ponha o valor ou tire o campo/);
    expect(servidor.gravacoes).toEqual([]);
  });
  it('número digitado errado e depois um modelo: o campo mostra o do modelo, que é o que vai', async () => {
    guardarModeloCom([{ titulo: 'descricao', campo: 'nome_produto' }, { titulo: 'und', campo: 'unidade_medida' }], { estoque_minimo: '50' });
    await abrirSemeada('enviada', 'Descrição;Und\nSal;KG');
    await clicar(screen.getByRole('button', { name: /Tirar o valor/ }));
    await pelaValor('Estoque mínimo');
    fireEvent.change(screen.getByTestId('importacao-igual-numero'), { target: { value: 'dez' } });
    await clicar(await screen.findByTestId('importacao-modelos'));
    await clicar(await screen.findByRole('menuitem', { name: 'Meu modelo' }));
    expect(screen.getByTestId('importacao-igual-numero')).toHaveValue('50');
    expect(screen.queryByText('Digite só o número.')).toBeNull();
  });
  it('sem nenhuma coluna ligada, diz o que falta em vez de mandar', async () => {
    await abrirSemeada('enviada', 'Descrição;Und\nSal;KG');
    await escolherOpcao(campoDa('Descrição'), 'Não trazer');
    await escolherOpcao(campoDa('Und'), 'Não trazer');
    await pelaValor('Nome do produto');
    fireEvent.change(screen.getByTestId('importacao-igual-valor'), { target: { value: 'SAL' } });
    await pelaValor('Unidade de medida');
    await escolherOpcao(within(screen.getAllByTestId('importacao-igual')[1]).getByRole('combobox'), 'KG');
    await clicar(screen.getByTestId('importacao-conferir'));
    expect(await oQueDisse()).toMatch(/Ligue pelo menos uma coluna/);
    expect(servidor.gravacoes).toEqual([]);
  });
});

describe('o modelo guardado', () => {
  const COLUNAS = [{ titulo: 'descricao', campo: 'nome_produto' }, { titulo: 'und', campo: 'unidade_medida' }, { titulo: 'minimo', campo: 'estoque_minimo', formato: 'ponto' }];
  it('o jeito de ler do modelo não vale contra o que a planilha mostra', async () => {
    guardarModeloCom(COLUNAS);
    await abrirSemeada('enviada', 'Descrição;Und;Mínimo\nSal;KG;1.500,50');
    await clicar(await screen.findByTestId('importacao-modelos'));
    await clicar(await screen.findByRole('menuitem', { name: 'Meu modelo' }));
    await conferir();
    expect([...servidor.linhas.values()][0].find((l) => l.corpo).corpo.estoque_minimo).toBe('1500.5');
  });
  it('sem prova na planilha, o jeito do modelo continua valendo', async () => {
    guardarModeloCom(COLUNAS);
    await abrirSemeada('enviada', 'Descrição;Und;Mínimo\nSal;KG;1.500');
    await conferir();
    expect([...servidor.linhas.values()][0].find((l) => l.corpo).corpo.estoque_minimo).toBe('1.5');
  });
  it('os valores antigos do modelo abrem nos campos certos, menos a data, que era a daquele dia', async () => {
    comData();
    guardarModeloCom(COLUNAS.slice(0, 1), { unidade_medida: 'kg', estoque_minimo: '1.500,50', validade: '05/12/2026', controla_lote: 's' });
    const id = await abrirSemeada('enviada', 'Descrição\nSal');
    expect(screen.getByTestId('importacao-igual-numero')).toHaveValue('1.500,5');
    expect(screen.getAllByTestId('importacao-igual').map(texto).join(' ')).toMatch(/KG.*Sim/);
    await conferir();
    expect(servidor.importacoes.get(id).correspondencia.padroes).toEqual({ unidade_medida: 'KG', estoque_minimo: '1500,5', controla_lote: 'Sim' });
  });
  it('o nome comprido do arquivo cabe no nome do modelo', async () => {
    const id = await servidor.semear(`${'a'.repeat(120)}.csv`, PLANILHA, 'gravada');
    await abrirTela(`/makstudio?parte=importar&importacao=${id}`);
    await aberta();
    await clicar(screen.getByTestId('importacao-guardar-modelo'));
    expect(await screen.findByTestId('importacao-modelo-nome')).toHaveValue('a'.repeat(80));
  });
});

describe('os modelos guardados, na lista', () => {
  const abrirModelos = async () => {
    await abrirTela();
    await clicar(await screen.findByRole('button', { name: 'Mais opções' }));
    await clicar(await screen.findByText('Modelos de planilha'));
    return screen.findByTestId('importacao-janela-modelos');
  };
  it('mostra o cadastro e as colunas de cada um, e exclui depois de perguntar', async () => {
    guardarModeloCom([{ titulo: 'descricao', campo: 'nome_produto' }, { titulo: 'und', campo: 'unidade_medida' }], { estoque_minimo: '50' });
    const janela = await abrirModelos();
    await waitFor(() => expect(within(janela).getByTestId('importacao-modelo')).toHaveTextContent(/Meu modelo.*Produtos · 2 colunas/));
    const quais = [...janela.querySelectorAll('details li')].map(texto);
    expect(quais).toEqual(['descricao → Nome do produto', 'und → Unidade de medida', expect.stringMatching(/^Igual em todas as linhas → .*: 50$/)]);
    await clicar(within(janela).getByRole('button', { name: 'Opções de Meu modelo' }));
    await clicar(await screen.findByRole('menuitem', { name: 'Excluir' }));
    expect(servidor.modelos).toHaveLength(1);
    await noDialogo('Excluir');
    await waitFor(() => expect(janela).toHaveTextContent('Nenhum modelo guardado ainda.'));
    expect(servidor.modelos).toEqual([]);
  });
});

describe('mudar quem já está no cadastro (D-PROD-806)', () => {
  const LISTA = 'Descrição;Mínimo\nSal branco;40\nMilho novo;10';
  const escolher = async (nome) => escolherOpcao(screen.getByRole('combobox', { name: 'Se já estiver no cadastro' }), nome);
  it('muda o que a planilha traz, diz quantas mudam, e o novo sem o obrigatório fica de fora com o motivo', async () => {
    await abrirTela();
    await enviar(LISTA);
    await aberta();
    expect(texto(screen.getByTestId('importacao-falta'))).toContain('Unidade de medida: escolha a coluna');
    await escolher('Mudar com o que a planilha traz');
    // O obrigatório que falta deixa de ser pedido: um valor igual para todas passaria por cima do que cada um tem.
    expect(screen.queryByTestId('importacao-igual')).toBeNull();
    expect(texto(screen.getByTestId('importacao-falta'))).not.toContain('Unidade de medida');
    await conferir();
    expect(screen.getByTestId('importacao-avisos')).toHaveTextContent('1 linha muda quem já está no cadastro');
    expect(linhas().join()).toMatch(/É novo, e a planilha não traz "Unidade de medida"/i);
    await clicar(screen.getByTestId('importacao-gravar'));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('1 muda quem já está no cadastro');
    await noDialogo('Gravar');
    await waitFor(() => expect(screen.getByTestId('importacao-andamento').parentElement).toHaveTextContent('1 mudou quem já estava no cadastro'));
    expect(servidor.cadastro).toEqual([{ id: 'p12', nome_produto: expect.any(String), numero: 12, estoque_minimo: '40' }]);
  });
  it('sem a coluna que diz quem é, avisa e não confere; voltar para deixar de fora pede o obrigatório de novo', async () => {
    await abrirTela();
    await enviar(LISTA);
    await aberta();
    await escolher('Mudar com o que a planilha traz');
    await escolherOpcao(campoDa('Descrição'), 'Não trazer');
    expect(texto(screen.getByTestId('importacao-falta'))).toContain('ligue a coluna de Nome do produto ou Código de barras');
    await clicar(screen.getByTestId('importacao-conferir'));
    await noDialogo(/Entendi|OK|Fechar/);
    expect(servidor.gravacoes.filter((g) => g.includes('correspondencia'))).toEqual([]);
    await escolher('Deixar de fora');
    expect(screen.getAllByTestId('importacao-igual')).toHaveLength(2);
  });
  it('o valor igual é só das linhas novas, e a linha que não muda nada conta à parte', async () => {
    await abrirTela();
    await enviar(LISTA);
    await aberta();
    await escolher('Mudar com o que a planilha traz');
    await clicar(screen.getByTestId('importacao-valor-igual'));
    expect(screen.getByTestId('importacao-colunas')).toHaveTextContent('Valor igual para as linhas novas');
    await clicar(document.body);
    servidor.cadastro[0].nome_produto = 'Sal branco';
    servidor.cadastro[0].estoque_minimo = '40';
    await conferir();
    await clicar(screen.getByTestId('importacao-gravar'));
    await noDialogo('Gravar');
    await waitFor(() => expect(screen.getByTestId('importacao-andamento').parentElement).toHaveTextContent('1 já estava igual: nada mudou nela'));
    expect(screen.getByTestId('importacao-andamento').parentElement).not.toHaveTextContent('mudou quem já estava');
  });
  it('trocar a linha dos títulos não desfaz a escolha de mudar quem já existe', async () => {
    await abrirSemeada('enviada', 'FAZENDA BOA VISTA\nDescrição;Mínimo\nSal branco;40');
    await escolher('Mudar com o que a planilha traz');
    await escolherOpcao(screen.getByRole('combobox', { name: 'Linha dos títulos' }), /FAZENDA BOA VISTA/);
    await screen.findByRole('combobox', { name: 'Campo de FAZENDA BOA VISTA' });
    await escolherOpcao(screen.getByRole('combobox', { name: 'Linha dos títulos' }), /^2: /);
    await waitFor(() => expect(texto(campoDa('Descrição'))).toBe('Nome do produto'));
    expect(texto(screen.getByRole('combobox', { name: 'Se já estiver no cadastro' }))).toBe('Mudar com o que a planilha traz');
    expect(screen.queryByTestId('importacao-igual')).toBeNull();
  });
  it('a planilha de outra pessoa que muda o cadastro diz por que quem não pode editar não confere nem grava', async () => {
    await abrirTela();
    await enviar(LISTA);
    await aberta();
    await escolher('Mudar com o que a planilha traz');
    await conferir();
    const [{ id }] = [...servidor.importacoes.values()];
    cleanup();
    servidor.semMudar();
    await abrirTela(`/makstudio?parte=importar&importacao=${id}`);
    expect(await screen.findByTestId('importacao-sem-poder')).toHaveTextContent('você não tem permissão para editar Produtos');
    expect(screen.getByTestId('importacao-gravar')).toBeDisabled();
    await clicar(screen.getByRole('tab', { name: /Colunas/ }));
    expect(screen.getByTestId('importacao-conferir')).toBeDisabled();
  });
  it('quem não pode editar o cadastro não vê a escolha', async () => {
    servidor.semMudar();
    await abrirTela();
    await enviar(LISTA);
    await aberta();
    expect(screen.queryByRole('combobox', { name: 'Se já estiver no cadastro' })).toBeNull();
  });
});

it('a unidade cadastrada em outra tela aparece ao voltar para a planilha', async () => {
  await abrirSemeada('enviada', 'Descrição\nSal');
  const listaDasUnidades = async () => { const { rotulosDasOpcoes } = await import('./fixtures/gestaoBackendFake.js'); return rotulosDasOpcoes(within(screen.getByTestId('importacao-igual')).getByRole('combobox')); };
  expect(await listaDasUnidades()).not.toContain('SC');
  await clicar(screen.getByTestId('voltar-do-aparelho'));
  await waitFor(() => expect(screen.queryByTestId('importacao-detalhe')).toBeNull());
  servidor.cadastrarUnidade('SC');
  await clicar(screen.getByTestId('avancar-do-aparelho'));
  await aberta();
  await waitFor(async () => expect(await listaDasUnidades()).toContain('SC'));
});

describe('o que foi criado no MAK Studio (D-PROD-796)', () => {
  beforeEach(() => comecarCom({ comModulos: true }));
  const VISITAS = ['Quando;Saída;Talhão;Nota (0 a 10);Foto', '20/12/2026 08:30;10h15;T1;8;a.jpg', '21/12/2026 14:00;;T2;11;'].join('\n');
  const escolher = async (nome) => {
    await clicar((await screen.findAllByRole('button', { name: /Nova importação/ }))[0]);
    const janela = await screen.findByTestId('importacao-janela-nova');
    await escolherOpcao(await within(janela).findByRole('combobox', { name: 'Cadastro' }), nome);
    return janela;
  };

  it('um módulo criado recebe a planilha, com data e hora, e no fim leva para a tela dele', async () => {
    await abrirTela();
    const janela = await escolher('Visitas técnicas');
    await act(async () => { fireEvent.change(within(janela).getByTestId('importacao-arquivo'), { target: { files: [new File([VISITAS], 'visitas.csv', { type: 'text/csv' })] } }); });
    await aberta();
    expect(texto(await screen.findByTestId('importacao-em-palavras'))).toMatch(/Até 2 registros.*Quando, Saída, Talhão, Nota \(0 a 10\).*Os registros entram abertos, para alguém confirmar\./);
    expect(texto(screen.getByTestId('importacao-colunas'))).toMatch(/Foto se põe na tela, depois de importar/);
    await clicar(screen.getByTestId('importacao-conferir'));
    await clicar(await screen.findByTestId('importacao-gravar'));
    expect(texto(await screen.findByRole('alertdialog'))).toMatch(/Entram em Visitas técnicas/);
    await noDialogo('Gravar');
    expect(texto(await screen.findByTestId('importacao-andamento'))).toMatch(/Entrou em Visitas técnicas: 1 registro/);
    expect(servidor.cadastro.at(-1).valores).toEqual({ c_quando: '2026-12-20T08:30', c_saida: '10:15', c_lugar: 'T1', c_nota: '8' });
    await clicar(await screen.findByTestId('importacao-ver'));
    expect(endereco()).toMatch(/ModuloCriado\?m=d1$/i);
  });

  it('quem vem do módulo chega com ele escolhido, e fechar não abre a janela de novo', async () => {
    await abrirTela('/makstudio?parte=importar&para=m_d1');
    const janela = await screen.findByTestId('importacao-janela-nova');
    await waitFor(() => expect(texto(within(janela).getByRole('combobox', { name: 'Cadastro' }))).toBe('Visitas técnicas'));
    await act(async () => { fireEvent.change(within(janela).getByTestId('importacao-arquivo'), { target: { files: [new File([VISITAS], 'visitas.csv', { type: 'text/csv' })] } }); });
    await aberta();
    expect(endereco()).not.toContain('para=');
  });
  it('data com hora igual para todas vai pelo campo do sistema e aparece como a pessoa lê', async () => {
    await abrirTela();
    const janela = await escolher('Visitas técnicas');
    await act(async () => { fireEvent.change(within(janela).getByTestId('importacao-arquivo'), { target: { files: [new File(['Talhão\nT1\nT2'], 'v.csv', { type: 'text/csv' })] } }); });
    await aberta();
    const campo = await screen.findByTestId('importacao-igual-valor');
    const entrada = campo.matches('input') ? campo : campo.querySelector('input');
    expect(entrada).toHaveAttribute('type', 'datetime-local');
    await act(async () => { fireEvent.change(entrada, { target: { value: '2026-12-05T07:45' } }); });
    expect(texto(screen.getByTestId('importacao-previa'))).toMatch(/05\/12\/2026 07:45/);
    await clicar(screen.getByTestId('importacao-conferir'));
    await screen.findByTestId('importacao-gravar');
    expect([...servidor.importacoes.values()][0].correspondencia.padroes).toEqual({ c_quando: '2026-12-05T07:45' });
  });

  it('o que não aceita planilha diz por quê e não deixa enviar; a planilha com os títulos sai pronta para preencher', async () => {
    const salvos = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b) => { salvos.push(b); return 'blob:x'; }, revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await abrirTela();
    const janela = await escolher('Checklists');
    expect(texto(within(janela).getByTestId('importacao-impede'))).toMatch(/Ainda não dá para importar: "Fotos" é obrigatório/);
    expect(within(janela).getByTestId('importacao-escolher')).toBeDisabled();
    expect(within(janela).queryByTestId('importacao-baixar-modelo')).toBeNull();
    await escolherOpcao(within(janela).getByRole('combobox', { name: 'Cadastro' }), 'Visitas técnicas');
    await clicar(within(janela).getByTestId('importacao-baixar-modelo'));
    const lido = await new Promise((ok) => { const l = new FileReader(); l.onload = () => ok(l.result); l.readAsText(salvos[0]); });
    expect(lido.replace('\ufeff', '').trim()).toBe('Quando;Saída;Talhão;Nota (0 a 10)');
  });
});

describe('o estoque inicial (D-PROD-847)', () => {
  it('confere produto e depósito pelo cadastro, deixa de fora o que não tem saldo e grava', async () => {
    comecarCom({ comEstoque: true });
    await abrirTela();
    await clicar((await screen.findAllByRole('button', { name: /Nova importação/ }))[0]);
    const janela = await screen.findByTestId('importacao-janela-nova');
    await waitFor(() => expect(within(janela).getByTestId('importacao-escolher')).toBeEnabled());
    await escolherOpcao(within(janela).getByRole('combobox'), 'Estoque inicial');
    const csv = 'Produto;Depósito;Quantidade;Custo unitário\nSal mineral;Galpão central;1.200,5;4,75\nSal mineral;Sala de sal;300;4,75\nDiesel S10;Tanque;0;6,10\nVacina;Galpão central;5;12,00';
    await act(async () => { fireEvent.change(within(janela).getByTestId('importacao-arquivo'), { target: { files: [new File([csv], 'saldos.csv', { type: 'text/csv' })] } }); });
    await aberta();
    expect(campoDa('Depósito')).toHaveTextContent('Depósito');
    expect(texto(await conferir())).toMatch(/2/);
    expect(screen.getByTestId('importacao-linhas')).toHaveTextContent('Vacina');
    expect(document.body).not.toHaveTextContent('[object Object]');
    expect(screen.getByTestId('importacao-detalhe')).toHaveTextContent('A linha 4 não entra: a quantidade é zero');
    await clicar(screen.getByTestId('importacao-gravar'));
    await noDialogo('Gravar');
    await waitFor(() => expect(servidor.cadastro.filter((r) => r.itens).map((r) => r.itens.length)).toEqual([2]));
  });
});

describe('desfazer (D-PROD-859)', () => {
  const desfazer = async () => { await clicar(await screen.findByTestId('importacao-desfazer')); };
  it('tira só o que ela criou, em pedaços, depois do sim; o que ficou aparece com o motivo, e a lista diz', async () => {
    comecarCom({ porChamada: 2 });
    await abrirSemeada('gravada');
    const presa = servidor.cadastro.find((p) => p.nome_produto === 'DIESEL S10' || p.nome_produto === 'Diesel S10');
    const { desfazer: tirar } = servidor.rota;
    servidor.rota.desfazer = async (l) => (l.id === presa.id ? { status: 409, mensagem: 'este produto já tem estoque lançado', cota: null } : tirar(l));
    await desfazer();
    const dialogo = await screen.findByRole('alertdialog');
    expect(texto(dialogo)).toMatch(/O que ela criou \(3 produtos\) sai do cadastro e fica 30 dias na Lixeira\. O que já foi usado/);
    expect(texto(dialogo)).not.toMatch(/não volta/);
    await noDialogo('Voltar');
    expect(servidor.gravacoes).toEqual([]);
    await desfazer();
    await noDialogo('Desfazer');
    expect(await screen.findByText('2 desfeitas.')).toBeInTheDocument();
    expect(servidor.gravacoes).toEqual(['POST desfazer', 'POST desfazer']);
    expect(servidor.cadastro.map((p) => p.id)).toEqual(['p12', presa.id]);
    await waitFor(() => expect(texto(screen.getByTestId('importacao-linhas'))).toMatch(/Diesel S10.*Este produto já tem estoque lançado.*1 linha ficou no cadastro/i));
    expect(texto(screen.getByTestId('importacao-situacao'))).toBe('Concluída');

    // Resolvido o que prendia, o resto sai, e não há mais o que desfazer.
    servidor.rota.desfazer = tirar;
    await desfazer();
    await noDialogo('Desfazer');
    expect(await screen.findByText('3 desfeitas.')).toBeInTheDocument();
    expect(servidor.cadastro.map((p) => p.id)).toEqual(['p12']);
    expect(texto(screen.getByTestId('importacao-situacao'))).toBe('Desfeita');
    expect(screen.queryByTestId('importacao-desfazer')).toBeNull();
    expect(screen.queryByTestId('importacao-linhas')).toBeNull();
  });

  it('o sistema cai no meio: para, avisa e deixa desfazer de novo', async () => {
    await abrirSemeada('gravada');
    const { desfazer: tirar } = servidor.rota;
    servidor.rota.desfazer = async () => ({ status: 500, mensagem: 'x', cota: null });
    await desfazer();
    await noDialogo('Desfazer');
    expect(await screen.findByText(/Espere um pouco e desfaça de novo/, undefined, { timeout: 6000 })).toBeInTheDocument();
    servidor.rota.desfazer = tirar;
    await noDialogo('Entendi');
    await desfazer();
    await noDialogo('Desfazer');
    expect(await screen.findByText('3 desfeitas.')).toBeInTheDocument();
  }, 15000);

  it('uma linha que derruba o sistema não segura as que vêm depois dela', async () => {
    await abrirSemeada('gravada');
    const { desfazer: tirar } = servidor.rota;
    const [ruim] = servidor.cadastro.filter((p) => p.id !== 'p12');
    servidor.rota.desfazer = async (l) => (l.id === ruim.id ? { status: 500, mensagem: 'x', cota: null } : tirar(l));
    await desfazer();
    await noDialogo('Desfazer');
    expect(await screen.findByText('2 desfeitas.', undefined, { timeout: 6000 })).toBeInTheDocument();
    await waitFor(() => expect(texto(screen.getByTestId('importacao-linhas'))).toMatch(/O sistema falhou nesta linha; desfaça de novo/));
    expect(servidor.cadastro.map((p) => p.id)).toEqual(['p12', ruim.id]);
  }, 15000);

  it('cancelada no meio também se desfaz, e o que ficou se lê mesmo sem as colunas', async () => {
    comecarCom({ porChamada: 1 });
    const id = await abrirSemeada('gravada');
    Object.assign(servidor.importacoes.get(id), { situacao: 'CANCELADA', simulacao: null });
    cleanup();
    servidor.rota.desfazer = async () => ({ status: 409, mensagem: 'em uso', cota: null });
    await abrirTela(`/makstudio?parte=importar&importacao=${id}`);
    await desfazer();
    await noDialogo('Desfazer');
    await waitFor(() => expect(texto(screen.getByTestId('importacao-linhas'))).toMatch(/Sal mineral 80.*Em uso/));
  });

  it('no celular, Desfazer e Guardar como modelo ficam num menu, para caberem na linha', async () => {
    vi.stubGlobal('matchMedia', (q) => ({ matches: /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
    await abrirSemeada('gravada');
    await clicar(await screen.findByTestId('importacao-mais-opcoes'));
    expect(screen.queryByTestId('importacao-desfazer')).toBeNull();
    await clicar(await screen.findByText('Desfazer'));
    await noDialogo('Desfazer');
    expect(await screen.findByText('3 desfeitas.')).toBeInTheDocument();
  });

  it('quem não pode excluir não vê o botão', async () => {
    servidor.semDesfazer();
    await abrirSemeada('gravada');
    await screen.findByTestId('importacao-guardar-modelo');
    expect(screen.queryByTestId('importacao-desfazer')).toBeNull();
  });
});
