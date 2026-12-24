/**
 * D-PROD-749 — campos criados no MAK Studio dentro de Produtos, de ponta a ponta: a tela do Studio, a de Produtos, a cópia e a
 * fila do aparelho, com o serviço real do Studio por trás. Mocks só da borda: sessão e empresas. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1', studio: true }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: estado.studio, administrador_fazenda: true }), getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: estado.conta, role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const CAMPOS = [
  { id: 'c_principio', tipo: 'texto_curto', rotulo: 'Princípio ativo', ajuda: 'Está no rótulo do produto' },
  { id: 'c_classe', tipo: 'lista', rotulo: 'Classe toxicológica', opcoes: [{ id: 'o_4', rotulo: 'Classe 4' }, { id: 'o_5', rotulo: 'Classe 5' }] },
  { id: 'c_fabricante', tipo: 'vinculo', rotulo: 'Fabricante', alvo: 'parceiro' },
  { id: 'c_vence', tipo: 'data', rotulo: 'Registro vence em' },
  { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo negociado' },
];
const produto = (id, numero, nome, extras = {}) => ({
  id, empresa_id: 'emp-1', numero_produto: String(numero), codigo_interno: String(numero), nome_produto: nome, tipo_uso: 'Defensivo', categoria: 'DEFENSIVOS', marca: 'CAMPO', unidade_medida: 'L',
  unidade_principal_estoque: 'L', estoque_atual: 120, estoque_minimo: '200.0000', ativo: true, unidades_conversao: [], extras,
});
let servidor; let backend; let linhas;
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  Object.assign(estado, { rede: true, largura: 1280, studio: true, conta: `cli-${Math.random().toString(36).slice(2, 9)}` });
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.rede });
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => 'blob:x'); URL.revokeObjectURL = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  servidor = criarServidorDoStudio({ cadastros: { parceiro: { f1: { id: 'f1', rotulo: 'Agropecuária Central', ativo: true, dados: {}, listas: {} } } } });
  linhas = [produto('p1', 1, 'GLIFOSATO', { c_principio: 'Glifosato 480 g/l', c_classe: 'o_5', c_fabricante: { id: 'f1', rotulo: 'Agropecuária Central' }, c_vence: '2027-06-30', c_custo: '12.50' }), produto('p2', 2, 'UREIA')];
  const produtos = servidor.cadastroComExtras('produto', '/produtos', linhas);
  backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? (await produtos(req)) ?? undefined; });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const escrever = (el, value) => act(async () => { fireEvent.change(el, { target: { value } }); });
const Endereco = () => { const { pathname, search } = useLocation(); return <output data-testid="endereco">{pathname + search}</output>; };
const abrir = async (pagina, endereco) => {
  const { default: Tela } = pagina === 'Produtos' ? await import('@/pages/Produtos') : await import('@/pages/MakStudio');
  const { default: Avisos } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' }, mutations: { networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco ?? '/']}><QueryClientProvider client={cliente}><Tela /><Avisos /><Endereco /></QueryClientProvider></MemoryRouter>); });
};
const enviados = (metodo) => backend.chamadas.filter((c) => c.method === metodo && c.path.startsWith('/produtos'));
const cabecalhos = () => screen.getAllByRole('columnheader').map((x) => x.textContent);
const editar = async (nome) => {
  await screen.findByText(nome);
  if (estado.studio) await waitFor(() => expect(screen.getAllByRole('columnheader').length).toBeGreaterThan(10));
  await act(async () => { fireEvent.doubleClick(screen.getByText(nome).closest('tr')); });
  await screen.findByTestId('b1-form-produto');
  await clicar(screen.getAllByRole('button', { name: /^Editar/ })[0]);
};
const salvar = () => act(async () => { fireEvent.submit(screen.getByTestId('b1-form-produto')); });

describe('no Studio', () => {
  const novoCampo = async (nome, tipo) => {
    await clicar(await screen.findByRole('button', { name: 'Novo campo' }));
    const janela = await screen.findByTestId('studio-janela-campo');
    await escrever(within(janela).getByLabelText(/^Nome/), nome);
    if (tipo) await escrever(within(janela).getByLabelText(/^Tipo/), tipo);
    await clicar(within(janela).getByRole('button', { name: 'Salvar' }));
    return janela;
  };
  it('escolhe o cadastro, cria o campo, publica num toque só e o campo já vale em Produtos', async () => {
    await abrir('MakStudio', '/makstudio?cadastro=produto');
    await screen.findByTestId('studio-extensao');
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Prévia', 'Campos', 'Versões']);
    expect(screen.queryByTestId('studio-testar')).toBeNull();
    expect(screen.getByTestId('studio-ja-vem')).toHaveTextContent('Carência (dias)');
    expect(backend.chamadas.filter((c) => c.method !== 'GET')).toEqual([]);

    await novoCampo('Princípio ativo');
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent('definicao='));
    await waitFor(() => { expect(screen.getByText('Princípio ativo')).toBeInTheDocument(); });
    await clicar(screen.getByTestId('studio-publicar'));
    const pergunta = await screen.findByRole('alertdialog').catch(() => screen.findByRole('dialog'));
    expect(pergunta).toHaveTextContent('só quem tem o MAK Studio ligado vê estes campos');
    await clicar(within(pergunta).getByRole('button', { name: 'Usar agora' }));
    await waitFor(async () => expect(await servidor.defs.disponiveis(servidor.EU, { empresa_id: 'emp-1', ambiente: 'real' })).toMatchObject([{ tipo: 'extensao', documento: { alvo: 'produto', campos: [{ rotulo: 'Princípio ativo' }] } }]));
    await waitFor(() => expect(screen.getByTestId('studio-situacao')).toHaveTextContent('Em uso'));

    await clicar(screen.getByRole('tab', { name: 'Versões' }));
    expect(screen.queryByText(/registros? guardado/)).toBeNull();
    await clicar(screen.getByTestId('studio-abrir-cadastro'));
    expect(screen.getByTestId('endereco')).toHaveTextContent('/produtos');
  });
  it('não deixa repetir um campo do sistema nem um que já foi criado', async () => {
    await abrir('MakStudio', '/makstudio?cadastro=produto');
    const janela = await novoCampo('marca');
    expect(within(janela).getByRole('alert')).toHaveTextContent('já é um campo deste cadastro');
    expect(backend.chamadas.filter((c) => c.method !== 'GET')).toEqual([]);
  });
  it('na lista é uma linha só, e "Campos num cadastro" abre a que já existe', async () => {
    const id = await servidor.semearExtensao('produto', 'Produtos', CAMPOS);
    await abrir('MakStudio', '/makstudio?tabela=1');
    const linha = (await screen.findByText('Produtos')).closest('tr');
    expect(linha).toHaveTextContent('Campos de cadastro');
    await clicar(screen.getAllByRole('button', { name: /Novo/ })[0]);
    await clicar(await screen.findByRole('menuitem', { name: 'Campos num cadastro' }));
    await clicar(within(await screen.findByTestId('studio-janela-cadastro')).getByRole('button', { name: /Produtos/ }));
    await waitFor(() => expect(screen.getByTestId('endereco')).toHaveTextContent(`definicao=${encodeURIComponent(id)}`));
    expect(await screen.findByTestId('studio-campo-c_classe')).toHaveTextContent('Lista de opções');
  });
});

describe('em Produtos', () => {
  it('sem o Studio ligado, ou sem campo criado, a tela é a de sempre e nada do Studio é pedido', async () => {
    estado.studio = false;
    await servidor.semearExtensao('produto', 'Produtos', CAMPOS);
    await abrir('Produtos');
    await screen.findByText('GLIFOSATO');
    expect(cabecalhos().join()).not.toContain('Princípio ativo');
    expect(backend.chamadas.some((c) => c.path.startsWith('/studio'))).toBe(false);
    await editar('GLIFOSATO');
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['1. Principal', '2. Estoque', '3. Conversão de unidades']);
  });
  it('viram colunas no fim, com o valor escrito, e a lista vira filtro', async () => {
    await servidor.semearExtensao('produto', 'Produtos', CAMPOS);
    await abrir('Produtos');
    const linha = (await screen.findByText('GLIFOSATO')).closest('tr');
    await waitFor(() => expect(cabecalhos().slice(-5).map((x) => x.replace(/\W+$/, ''))).toEqual(CAMPOS.map((c) => c.rotulo)));
    for (const v of ['Glifosato 480 g/l', 'Classe 5', 'Agropecuária Central', '30/06/2027', /R\$\s?12,50/]) expect(linha).toHaveTextContent(v);
    expect(document.querySelector('.b1-fr')).toHaveTextContent('Classe toxicológica');
  });
  it('a coluna criada depois aparece mesmo para quem já tinha escolhido colunas; a que a pessoa tirou continua fora', async () => {
    const { loadCadastroBase1ColumnPrefs: ler, persistCadastroBase1ColumnPrefs: gravar } = await import('@/lib/cadastroBase1ColumnPrefs');
    const base = [{ id: 'nome' }, { id: 'marca' }];
    const estadoDe = (cols, p) => ({ ...p, aMais: cols.filter((c) => c.aMais).map((c) => c.id) });
    gravar('k', { ...estadoDe(base, ler('k', base)), colunasVisiveis: ['nome'] });
    const uma = [...base, { id: 'extra_a', aMais: true }];
    expect(ler('k', uma).colunasVisiveis).toEqual(['nome', 'extra_a']);
    gravar('k', { ...estadoDe(uma, ler('k', uma)), colunasVisiveis: ['nome'] });
    const duas = [...uma, { id: 'extra_b', aMais: true }];
    expect(ler('k', duas).colunasVisiveis).toEqual(['nome', 'extra_b']);
  });
  it('a ficha ganha a guia "4. Mais campos"; editar manda só o que mudou e a versão', async () => {
    await servidor.semearExtensao('produto', 'Produtos', CAMPOS);
    await abrir('Produtos');
    await editar('GLIFOSATO');
    await clicar(screen.getByRole('tab', { name: '4. Mais campos' }));
    const bloco = screen.getByTestId('mais-campos');
    expect(within(bloco).getByLabelText('Princípio ativo')).toHaveValue('Glifosato 480 g/l');
    await escrever(within(bloco).getByLabelText('Princípio ativo'), 'Glifosato 620 g/l');
    await salvar();
    await waitFor(() => expect(enviados('PATCH')).toHaveLength(1));
    expect(enviados('PATCH')[0].body).toMatchObject({ extras: { c_principio: 'Glifosato 620 g/l' }, extras_versao: 1 });
    expect(Object.keys(enviados('PATCH')[0].body.extras)).toEqual(['c_principio']);
    expect(linhas[0].extras).toMatchObject({ c_principio: 'Glifosato 620 g/l', c_classe: 'o_5' });
    await waitFor(() => expect(within(screen.getByTestId('mais-campos')).getByLabelText('Princípio ativo')).toHaveValue('Glifosato 620 g/l'));
  });
  it('quem não mexe neles não manda nada; o obrigatório vazio leva à guia e não grava', async () => {
    await servidor.semearExtensao('produto', 'Produtos', [CAMPOS[0], { ...CAMPOS[3], obrigatorio: true }]);
    await abrir('Produtos');
    await editar('GLIFOSATO');
    await salvar();
    await waitFor(() => expect(enviados('PATCH')).toHaveLength(1));
    expect(enviados('PATCH')[0].body).not.toHaveProperty('extras');
    cleanup();
    await abrir('Produtos');
    await editar('UREIA');
    await salvar();
    await waitFor(() => expect(screen.getByRole('tab', { name: /4\. Mais campos/ })).toHaveAttribute('aria-selected', 'true'));
    expect(enviados('PATCH')).toHaveLength(1);
    expect(screen.getByTestId('mais-campos').querySelector('.is-invalid')).not.toBeNull();
  });
  it('sem internet, a edição fica no aparelho com os outros campos no lugar', async () => {
    await servidor.semearExtensao('produto', 'Produtos', CAMPOS);
    await abrir('Produtos');
    await editar('GLIFOSATO');
    await clicar(screen.getByRole('tab', { name: '4. Mais campos' }));
    estado.rede = false;
    await escrever(within(screen.getByTestId('mais-campos')).getByLabelText('Princípio ativo'), 'SEM SINAL');
    await salvar();
    await waitFor(() => { expect(screen.getAllByRole('button', { name: /^Editar/ })[0]).toBeInTheDocument(); });
    const bloco = screen.getByTestId('mais-campos');
    await waitFor(() => expect(within(bloco).getByLabelText('Princípio ativo')).toHaveAttribute('readonly'));
    expect(within(bloco).getByLabelText('Princípio ativo')).toHaveValue('SEM SINAL');
    expect(within(bloco).getByLabelText('Registro vence em')).toHaveValue('30/06/2027');
  });
  it('a lista que o campo oferece também fica no aparelho', async () => {
    await servidor.semearExtensao('produto', 'Produtos', CAMPOS);
    const { operacoesDoStudio, prepararStudioSemInternet } = await import('@/apis/mak-studio');
    const onde = { empresa_id: 'emp-1', ambiente: 'real' };
    expect(await prepararStudioSemInternet(onde)).toEqual({ total: 1, vieram: 1 });
    const [{ id }] = await operacoesDoStudio.disponiveis(onde);
    estado.rede = false;
    expect(await operacoesDoStudio.opcoes({ ...onde, modulo_id: id, campo_id: 'c_fabricante' })).toMatchObject({ itens: [{ id: 'f1', rotulo: 'Agropecuária Central' }] });
  });
  it('duas edições na fila se somam, sem perder a primeira', async () => {
    const { somarEdicao } = await import('@/lib/offline/somarEdicao');
    expect(somarEdicao({ marca: 'A', extras: { a: 1, b: 2 }, extras_versao: 1 }, { extras: { b: null }, extras_versao: 2 })).toEqual({ marca: 'A', extras: { a: 1, b: null }, extras_versao: 2 });
    expect(somarEdicao({ marca: 'A' }, { marca: 'B' })).toEqual({ marca: 'B' });
    const { aplicarPendenciasNaListaBase1 } = await import('@/lib/offline/pendenciasListaBase1');
    const pendencia = { id: 1, entidade: 'Produto', operacao: 'update', registroId: 'p1', situacao: /** @type {const} */ ('aguardando'), dados: { extras: { c_principio: 'novo' } }, empresaId: 'emp-1' };
    expect(aplicarPendenciasNaListaBase1([{ id: 'p1', extras: { c_principio: 'velho', c_classe: 'o_5' } }], [pendencia], { entidade: 'Produto', empresaId: 'emp-1' }).items[0].extras).toEqual({ c_principio: 'novo', c_classe: 'o_5' });
  });
  it('no celular, os valores entram na segunda linha, logo depois da categoria, e o filtro deles vem primeiro', async () => {
    estado.largura = 390;
    await servidor.semearExtensao('produto', 'Produtos', CAMPOS);
    await abrir('Produtos');
    const cartao = (await screen.findByText('GLIFOSATO')).closest('[data-testid="produto-card-celular"]');
    await waitFor(() => expect(cartao.isConnected ? cartao : screen.getByText('GLIFOSATO').closest('[data-testid="produto-card-celular"]')).toHaveTextContent('DEFENSIVOS · Glifosato 480 g/l · Classe 5 · Agropecuária Central'));
    expect(screen.queryByText(/12,50/)).toBeNull();
    expect(document.querySelector('.b1-fr')?.textContent).toMatch(/^\W*Filtro\W*Classe toxicológica/);
  });
  it('a planilha da empresa leva as colunas no fim, uma linha por produto', async () => {
    const { montarCsvDeProdutos } = await import('@/domain/produtos/csvProduto');
    const { prepararMaisCampos } = await import('@/components/makStudio/maisCampos');
    const mais = prepararMaisCampos(/** @type {any} */ ({ id: 'x', tipo: 'extensao', versao: 1, acoes: [], grupos: null, documento: { alvo: 'produto', nome: 'Produtos', campos: [{ id: 'c_a', tipo: 'texto_longo', rotulo: 'Nota' }] } }));
    const [topo, linha, ...resto] = montarCsvDeProdutos([{ nome_produto: 'A', extras: { c_a: 'um\ndois; três' } }], mais).split('\n');
    expect(topo.endsWith(';Obs;Nota')).toBe(true);
    expect(linha.endsWith(';"um dois; três"')).toBe(true);
    expect(resto).toEqual([]);
    expect(montarCsvDeProdutos([]).endsWith(';Obs')).toBe(true);
  });
});
