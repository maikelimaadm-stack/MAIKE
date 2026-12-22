/**
 * D-PROD-580 — as abas Reposição (D-PROD-578) e Reservas (D-PROD-577) da tela Estoque, montadas de verdade
 * (página → CadastroBase1Screen → service → API → porta) sobre o backend falso. Mocks só da borda: sessão e permissão.
 *
 *  - Reposição: lista agrupada (produto, depósito, ponto, máximo) com o aviso "Pede reposição: repor X";
 *    tocar na linha abre o ponto para editar (produto e depósito travados) e Salvar manda o PUT;
 *    o "Novo ponto" lista só os depósitos que têm o produto (o servidor filtra por produto_ids);
 *    sem a ação `ajuste` não há "Novo ponto" nem edição.
 *  - Reservas: disponível, saldo e reservado, "Vai faltar X"; tocar abre as etapas que reservam o produto.
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { rotearEstoque } from './fixtures/estoqueConsultaFake.js';

const sessao = vi.hoisted(() => ({ permissao: /** @type {any} */ (null), clienteId: 'cli-1' }));

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: sessao.clienteId, user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: sessao.clienteId })),
  carregarPermissaoEfetiva: vi.fn(() => Promise.resolve(sessao.permissao)),
}));

const permissaoCom = (extras = {}) => ({
  user_email: 'operador',
  modulos_permitidos: ['suporte-mapa'],
  permissoes_telas: [{ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false, ...extras }],
});

const REPOSICAO = [
  { id: 'r1', produto_id: 'p-ureia', produto_nome: 'Ureia', unidade: 'KG', local_estoque_id: 'l-galpao', local_nome: 'Galpão insumos', ponto_reposicao: '2000.0000', estoque_maximo: '5000.0000', saldo: '1500.0000', pede_reposicao: true, repor: '3500.0000' },
  { id: 'r2', produto_id: 'p-diesel', produto_nome: 'Diesel S10', unidade: 'L', local_estoque_id: 'l-tanque', local_nome: 'Tanque diesel sede', ponto_reposicao: '1000.0000', estoque_maximo: null, saldo: '4850.0000', pede_reposicao: false, repor: '0.0000' },
];

const RESERVAS = [
  {
    produto_id: 'p-glifosato', produto_nome: 'Glifosato', produto_codigo: null, unidade: 'L', saldo: '120.0000', reservado: '150.0000', disponivel: '-30.0000', falta: '30.0000', linhas_sem_conversao: 0, proxima_data: '2027-06-20',
    reservas: [
      { processo_area_id: 'pa1', area_nome: 'Talhão 3', modelo_processo_nome: 'Soja 26/27', etapa_id: 'et1', etapa_ordem: 2, tipo_atividade_nome: 'Dessecação', data_prevista: '2027-06-20', atrasada: false, reservado: '90.0000', sem_conversao: false },
      { processo_area_id: 'pa2', area_nome: 'Talhão 5', modelo_processo_nome: 'Soja 26/27', etapa_id: 'et2', etapa_ordem: 2, tipo_atividade_nome: 'Dessecação', data_prevista: '2027-06-10', atrasada: true, reservado: '60.0000', sem_conversao: false },
    ],
  },
  {
    produto_id: 'p-sal', produto_nome: 'Sal mineral', produto_codigo: null, unidade: 'KG', saldo: '2400.0000', reservado: '400.0000', disponivel: '2000.0000', falta: '0.0000', linhas_sem_conversao: 0, proxima_data: '2027-07-01',
    reservas: [{ processo_area_id: 'pa3', area_nome: 'Pasto 1', modelo_processo_nome: 'Cria', etapa_id: 'et3', etapa_ordem: 1, tipo_atividade_nome: 'Suplementação', data_prevista: '2027-07-01', atrasada: false, reservado: '400.0000', sem_conversao: false }],
  },
];

/** @type {{ chamadas: any[] }} */
let backend;
const matchMediaOriginal = window.matchMedia;

const rotear = async (/** @type {any} */ req) => {
  const { method, path, query, body } = req;
  if (path === '/estoque/reposicao' && method === 'GET') {
    const so = query.get('so_pedindo') === 'true';
    const items = REPOSICAO.filter((l) => (!so || l.pede_reposicao) && (!query.get('local_estoque_id') || l.local_estoque_id === query.get('local_estoque_id')));
    return { status: 200, body: { items, pedindo: REPOSICAO.filter((l) => l.pede_reposicao).length } };
  }
  if (path === '/estoque/reposicao' && method === 'PUT') return { status: 200, body: { ...REPOSICAO[0], ponto_reposicao: body.ponto_reposicao, estoque_maximo: body.estoque_maximo } };
  if (path === '/estoque/reservas' && method === 'GET') {
    return { status: 200, body: { empresa_id: 'emp-1', hoje: '2027-06-15', ate: null, items: RESERVAS, total: RESERVAS.length, faltando: 1 } };
  }
  if (path === '/estoque/entradas/opcoes/produtos' && method === 'GET') {
    return { status: 200, body: { itens: [{ id: 'p-ureia', nome: 'Ureia', codigo: null, unidade: 'KG', locais_estoque_ids: ['l-galpao'] }, { id: 'p-diesel', nome: 'Diesel S10', codigo: null, unidade: 'L', locais_estoque_ids: ['l-tanque'] }], has_more: false, next_cursor: null } };
  }
  if (path === '/estoque/entradas/opcoes/locais' && method === 'GET') {
    const todos = [{ id: 'l-galpao', nome: 'Galpão insumos' }, { id: 'l-tanque', nome: 'Tanque diesel sede' }];
    const so = query.get('produto_ids') ? (query.get('produto_ids') === 'p-ureia' ? [todos[0]] : []) : todos;
    return { status: 200, body: { itens: so, has_more: false, next_cursor: null } };
  }
  return rotearEstoque(req);
};

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  sessao.permissao = permissaoCom({ ajuste: true });
  backend = instalarBackendFake(rotear);
  window.matchMedia = /** @type {any} */ ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});

afterEach(() => {
  cleanup();
  window.matchMedia = matchMediaOriginal;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const montar = async () => {
  const { default: Pagina } = await import('@/pages/Estoque.jsx');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Toaster />
        <Pagina />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};
const abrirAba = async (id) => {
  await montar();
  fireEvent.click(await screen.findByTestId(`estoque-aba-${id}`));
};
const chamadas = (metodo, caminho) => backend.chamadas.filter((c) => c.method === metodo && c.path === caminho);

describe('D-PROD-580 — aba Reposição', () => {
  it('lista produto, depósito, ponto e máximo, com o aviso de quanto repor', async () => {
    await abrirAba('reposicao');
    const lista = await screen.findByTestId('reposicao-lista');
    expect(await within(lista).findByTestId('reposicao-linha-r1')).toBeTruthy();
    expect(within(lista).getByText('Ureia')).toBeTruthy();
    expect(within(lista).getByText('Diesel S10')).toBeTruthy();
    expect(within(lista).getByTestId('reposicao-pede-r1').textContent).toMatch(/repor 3\.500/);
    expect(within(lista).queryByTestId('reposicao-pede-r2')).toBeNull();
    expect(chamadas('GET', '/estoque/reposicao')[0].query).toMatchObject({ empresa_id: 'emp-1' });
  });

  it('tocar na linha abre o ponto travado no produto e no depósito; Salvar manda o PUT com os números', async () => {
    await abrirAba('reposicao');
    fireEvent.click(await screen.findByTestId('reposicao-abrir-r1'));
    const janela = await screen.findByTestId('janela-ponto-reposicao');
    const ponto = /** @type {HTMLInputElement} */ (within(janela).getByTestId('reposicao-ponto'));
    expect(ponto.value).toBe('2000');
    fireEvent.change(ponto, { target: { value: '2500' } });
    fireEvent.change(within(janela).getByTestId('reposicao-maximo'), { target: { value: '6000' } });
    await act(async () => fireEvent.click(within(janela).getByTestId('reposicao-salvar')));
    await waitFor(() => expect(chamadas('PUT', '/estoque/reposicao').length).toBe(1));
    expect(chamadas('PUT', '/estoque/reposicao')[0].body).toMatchObject({ empresa_id: 'emp-1', produto_id: 'p-ureia', local_estoque_id: 'l-galpao' });
    const corpo = chamadas('PUT', '/estoque/reposicao')[0].body;
    expect(Number(corpo.ponto_reposicao)).toBe(2500);
    expect(Number(corpo.estoque_maximo)).toBe(6000);
    await waitFor(() => expect(screen.queryByTestId('janela-ponto-reposicao')).toBeNull());
  });

  it('máximo menor que o ponto não sai do aparelho', async () => {
    await abrirAba('reposicao');
    fireEvent.click(await screen.findByTestId('reposicao-abrir-r1'));
    const janela = await screen.findByTestId('janela-ponto-reposicao');
    fireEvent.change(within(janela).getByTestId('reposicao-maximo'), { target: { value: '100' } });
    await act(async () => fireEvent.click(within(janela).getByTestId('reposicao-salvar')));
    expect(await within(janela).findByText('O máximo precisa ser maior que o ponto.')).toBeTruthy();
    expect(chamadas('PUT', '/estoque/reposicao').length).toBe(0);
  });

  it('o Novo ponto lista só os depósitos que têm o produto escolhido', async () => {
    await abrirAba('reposicao');
    await screen.findByTestId('reposicao-linha-r1');
    fireEvent.click(await screen.findByRole('button', { name: /Novo ponto/ }));
    const janela = await screen.findByTestId('janela-ponto-reposicao');
    await act(async () => fireEvent.click(within(janela).getByTestId('reposicao-produto')));
    // Espera a opção FORA do `act`: dentro dele, a busca desliga o ambiente de teste e qualquer redesenho vira aviso.
    const opcaoDaLista = await screen.findByRole('option', { name: /Ureia/ });
    await act(async () => fireEvent.click(opcaoDaLista));
    await act(async () => fireEvent.click(within(janela).getByTestId('reposicao-deposito')));
    expect(await screen.findByRole('option', { name: /Galpão insumos/ })).toBeTruthy();
    expect(screen.queryByRole('option', { name: /Tanque diesel sede/ })).toBeNull();
    const pedido = backend.chamadas.find((c) => c.path === '/estoque/entradas/opcoes/locais' && c.query.produto_ids);
    expect(pedido?.query).toMatchObject({ produto_ids: 'p-ureia', empresa_id: 'emp-1' });
  });

  it('sem a ação `ajuste`: só consulta (sem Novo ponto e sem abrir para editar)', async () => {
    sessao.permissao = permissaoCom({});
    await abrirAba('reposicao');
    await screen.findByTestId('reposicao-linha-r1');
    expect(screen.queryByRole('button', { name: /Novo ponto/ })).toBeNull();
    fireEvent.click(screen.getByTestId('reposicao-abrir-r1'));
    await act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    expect(screen.queryByTestId('janela-ponto-reposicao')).toBeNull();
  });
});

describe('D-PROD-580 — aba Reservas', () => {
  it('mostra disponível, saldo e reservado, e quanto vai faltar', async () => {
    await abrirAba('reservas');
    const lista = await screen.findByTestId('reservas-lista');
    const linha = await within(lista).findByText('Glifosato');
    expect(linha).toBeTruthy();
    expect(within(lista).getByText('Sal mineral')).toBeTruthy();
    const falta = within(lista).getAllByText(/Vai faltar/);
    expect(falta).toHaveLength(1);
    expect(falta[0].textContent).toMatch(/30/);
    expect(chamadas('GET', '/estoque/reservas')[0].query).toMatchObject({ empresa_id: 'emp-1' });
  });

  it('tocar no produto abre as etapas que reservam, com a atrasada marcada', async () => {
    await abrirAba('reservas');
    fireEvent.click(await screen.findByText('Glifosato'));
    const janela = await screen.findByTestId('janela-reservas-produto');
    expect(within(janela).getByText(/Talhão 3/)).toBeTruthy();
    expect(within(janela).getByText(/Talhão 5/)).toBeTruthy();
    expect(within(within(janela).getByTestId('reserva-et2')).getByText(/atrasada/i)).toBeTruthy();
    expect(within(within(janela).getByTestId('reserva-et1')).queryByText(/atrasada/i)).toBeNull();
  });
});
