/**
 * D-PROD-388 — o "Imprimir" (Mais opções) da aba Saldo imprime a folha "Estoque atual" com os filtros da tabela, e o
 * cartão do Saldo traz as informações do "Cartão 3". Página, service, API, porta e nativeHttpClient reais sobre um
 * backend falso; mocks só da borda (sessão e permissão).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Toaster } from 'sonner';
import { API_FAKE, escolherOpcao, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { rotearEstoque } from './fixtures/estoqueConsultaFake.js';
import { cabecalhoDaEmpresa, formatarPercentual, formatarSaldo, formatarValor, textoDosFiltros } from '@/lib/estoqueRelatorioRegras';

const sessao = vi.hoisted(() => ({ permissao: /** @type {any} */ (null), clienteId: 'cli-1' }));

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: sessao.clienteId, user: { id: 'u1' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  ...(await importOriginal()),
  getCurrentUser: vi.fn(async () => ({ login: 'operador', cliente_id: sessao.clienteId })),
  carregarPermissaoEfetiva: vi.fn(() => Promise.resolve(sessao.permissao)),
}));

const RELATORIO = {
  empresa: { nome: 'ZIGOMAR FERREIRA FRANCO FILHO', apelido: 'FAZENDA KAIMAN I', endereco: 'GLEBA RICARDO FRANCO SN - ZONA RURAL', cidade: 'VILA BELA DA SST. TRINDADE', estado: 'MT', logotipo_url: 'data:image/png;base64,iVBORw0KGgo=' },
  gerado_em: '2026-11-30T13:42:00.000Z',
  filtros: { deposito: null, busca: null, somente_com_saldo: true },
  categorias: [
    { categoria: 'Insumos agrícolas', produtos: 1, valor: '2060.0000', itens: [{ produto_id: 'p8', subcategoria: 'Adjuvantes', codigo: '008', nome: 'LI 700', unidade: 'LT', saldo: '50.0000', custo_medio: '41.2000', valor: '2060.0000' }] },
    {
      categoria: 'Nutrição animal',
      produtos: 2,
      valor: '16529.0000',
      itens: [
        { produto_id: 'p1', subcategoria: 'Suplementos minerais', codigo: '001', nome: 'Fortusais Engorda Prime', unidade: 'KG', saldo: '4250.0000', custo_medio: '3.1800', valor: '13515.0000' },
        { produto_id: 'p2', subcategoria: null, codigo: '002', nome: 'Proteinado Águas 40', unidade: 'KG', saldo: '0.0000', custo_medio: null, valor: '3014.0000' },
      ],
    },
  ],
  total: { categorias: 2, produtos: 3, valor: '18589.0000' },
};

/** @type {{ chamadas: any[] }} */
let backend;
let resposta = /** @type {{ status: number, body: any }} */ ({ status: 200, body: RELATORIO });

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  sessao.permissao = {
    user_email: 'operador',
    modulos_permitidos: ['suporte-mapa'],
    permissoes_telas: [{ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false }],
  };
  resposta = { status: 200, body: RELATORIO };
  backend = instalarBackendFake(async (req) => (req.path === '/estoque/relatorio/estoque-atual' && req.method === 'GET' ? resposta : rotearEstoque(req)));
  window.matchMedia = /** @type {any} */ ((q) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
});

const matchMediaOriginal = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = matchMediaOriginal;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const montar = async () => {
  const { default: Pagina } = await import('@/pages/Estoque.jsx');
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>
        <Toaster />
        <Pagina />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByText('Diesel S10');
};
const pedirImpressao = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Mais opções' }));
  const item = await screen.findByText('Imprimir');
  await act(async () => {
    fireEvent.click(item);
  });
};
const chamadasDe = (caminho) => backend.chamadas.filter((c) => c.method === 'GET' && c.path === caminho);

describe('D-PROD-388 — "Imprimir" da aba Saldo imprime o relatório Estoque atual', () => {
  it('não há aba Relatório; "Imprimir" busca o relatório da fazenda, monta a folha e abre a impressão; ao fechar, a folha some', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    await montar();
    expect(screen.queryByRole('tab', { name: 'Relatório' })).toBeNull();
    await pedirImpressao();
    const folha = await screen.findByTestId('relatorio-folha');
    expect(chamadasDe('/estoque/relatorio/estoque-atual')[0].query).toEqual({ empresa_id: 'emp-1' });
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    expect(folha.closest('.er-print-root')?.parentElement).toBe(document.body);
    await act(async () => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(screen.queryByTestId('relatorio-folha')).toBeNull();
  });

  it('a folha: cabeçalho da empresa, categoria principal em cima com subtotal, subcategoria na frente do produto, resumo por categoria e total', async () => {
    vi.spyOn(window, 'print').mockImplementation(() => {});
    await montar();
    await pedirImpressao();
    const folha = await screen.findByTestId('relatorio-folha');
    expect(within(folha).getByTestId('relatorio-empresa').textContent).toBe('ZIGOMAR FERREIRA FRANCO FILHO');
    expect(within(folha).getByTestId('relatorio-fazenda').textContent).toBe('FAZENDA KAIMAN I');
    expect(within(folha).getByTestId('relatorio-endereco').textContent).toBe('GLEBA RICARDO FRANCO SN - ZONA RURAL, VILA BELA DA SST. TRINDADE-MT');
    expect(within(folha).getByTestId('relatorio-logo').getAttribute('src')).toBe(RELATORIO.empresa.logotipo_url);
    expect(within(folha).getByRole('heading', { name: 'Estoque atual' }).closest('header')).toBeTruthy();
    expect(folha.querySelector('.er-emissao').textContent).not.toMatch(/\bpor\b/);
    expect(within(folha).queryByTestId('relatorio-filtros')).toBeNull();

    const secoes = within(folha).getAllByTestId('relatorio-categoria');
    expect(secoes.map((s) => within(s).getByRole('heading').textContent)).toEqual(['Insumos agrícolas1 produto', 'Nutrição animal2 produtos']);
    expect(within(secoes[1]).getByTestId('relatorio-subtotal').textContent).toMatch(/R\$\s16\.529,00/);
    expect(within(secoes[0]).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Subcategoria', 'Cód.', 'Produto', 'Un.', 'Saldo', 'Custo médio (R$)', 'Valor (R$)']);
    const linhas = within(secoes[1]).getAllByTestId('relatorio-linha');
    expect(within(linhas[0]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Suplementos minerais', '001', 'Fortusais Engorda Prime', 'KG', '4.250', '3,18', '13.515,00']);
    // Sem subcategoria e sem saldo: as células ficam vazias (nada de "null" nem divisão por zero).
    expect(within(linhas[1]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['', '002', 'Proteinado Águas 40', 'KG', '0', '', '3.014,00']);

    const resumo = within(folha).getByTestId('relatorio-resumo');
    expect(within(resumo).getAllByTestId('relatorio-resumo-linha').map((l) => within(l).getAllByRole('cell').map((c) => c.textContent))).toEqual([
      ['Insumos agrícolas', '1', '2.060,00', '11,1%'],
      ['Nutrição animal', '2', '16.529,00', '88,9%'],
    ]);
    const total = within(folha).getByTestId('relatorio-total');
    expect(total.textContent).toMatch(/2 categorias · 3 produtos/);
    expect(total.textContent).toMatch(/R\$\s18\.589,00/);
  });

  it('imprime de acordo com os filtros da tabela: depósito e "com e sem saldo" vão na consulta e aparecem na folha', async () => {
    vi.spyOn(window, 'print').mockImplementation(() => {});
    resposta = { status: 200, body: { ...RELATORIO, filtros: { deposito: 'Tanque diesel sede', busca: null, somente_com_saldo: false } } };
    await montar();
    await escolherOpcao(await screen.findByRole('combobox', { name: 'Filtrar por depósito' }), 'Tanque diesel sede');
    await waitFor(() => expect(chamadasDe('/estoque/saldo').some((c) => c.query.local_estoque_id === 'l-tanque')).toBe(true));
    await escolherOpcao(await screen.findByRole('combobox', { name: 'Filtrar por saldo' }), /Com e sem saldo/);
    await waitFor(() => expect(chamadasDe('/estoque/saldo').some((c) => c.query.somente_com_saldo === 'false')).toBe(true));
    await pedirImpressao();
    const folha = await screen.findByTestId('relatorio-folha');
    expect(chamadasDe('/estoque/relatorio/estoque-atual')[0].query).toEqual({ empresa_id: 'emp-1', local_estoque_id: 'l-tanque', somente_com_saldo: 'false' });
    expect(within(folha).getByTestId('relatorio-filtros').textContent).toBe('Depósito: Tanque diesel sede · Com e sem saldo');
  });

  it('erro do servidor: avisa e não abre a impressão', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    resposta = { status: 500, body: { code: 'INTERNAL_ERROR', message: 'x' } };
    await montar();
    await pedirImpressao();
    await waitFor(() => expect(document.querySelector('[data-sonner-toast]')).toBeTruthy());
    expect(screen.queryByTestId('relatorio-folha')).toBeNull();
    expect(print).not.toHaveBeenCalled();
  });

  it('sem produto com os filtros: a folha diz isso e o total fica zero', async () => {
    vi.spyOn(window, 'print').mockImplementation(() => {});
    resposta = { status: 200, body: { ...RELATORIO, categorias: [], total: { categorias: 0, produtos: 0, valor: '0.0000' } } };
    await montar();
    await pedirImpressao();
    const folha = await screen.findByTestId('relatorio-folha');
    expect(within(folha).getByTestId('relatorio-vazio').textContent).toBe('Nenhum produto com estes filtros.');
    expect(within(folha).queryByTestId('relatorio-resumo')).toBeNull();
    expect(within(folha).getByTestId('relatorio-total').textContent).toMatch(/R\$\s0,00/);
  });
});

describe('D-PROD-388 — cartão do Saldo com as informações do "Cartão 3"', () => {
  it('os campos do cartão são produto, quantidade, custo médio, valor e depósito; a quantidade vem em destaque', async () => {
    const { SALDO_ESTOQUE_CAMPOS_CARD } = await import('@/components/estoque/TabelaSaldoEstoque');
    expect(SALDO_ESTOQUE_CAMPOS_CARD).toEqual(['produto', 'quantidade', 'custo', 'valor', 'deposito']);
    await montar();
    expect(screen.getAllByTestId('saldo-quantidade').map((e) => e.textContent)).toContain('4.850 L');
  });
});

describe('D-PROD-394 — cartão do Saldo no desenho do "Cartão 1"', () => {
  it('produto e quantidade em verde; depósito e valor; custo médio; sem dado, travessão', async () => {
    const { corpoDoCartaoSaldo } = await import('@/components/estoque/TabelaSaldoEstoque');
    const { render: desenhar } = await import('@testing-library/react');
    const { getByTestId, unmount } = desenhar(corpoDoCartaoSaldo({ produto_nome: 'Diesel S10', local_estoque_nome: 'Tanque', quantidade: '3820.0000', unidade: 'L', custo_medio: '5.9200', valor: '22614.4000' }));
    const linhas = [...getByTestId('saldo-cartao').children].map((l) => [...l.children].map((c) => c.textContent));
    expect(linhas[0]).toEqual(['Diesel S10', '3.820 L']);
    expect(linhas[1][0]).toBe('Tanque');
    expect(linhas[1][1]).toMatch(/R\$\s22\.614,40/);
    expect(linhas[2][0]).toBe('Custo médio');
    expect(linhas[2][1]).toMatch(/5,92/);
    unmount();
    const vazio = desenhar(corpoDoCartaoSaldo({ produto_nome: 'Vacina', local_estoque_nome: 'Farmácia', quantidade: '0.0000', unidade: 'UN', custo_medio: null, valor: '0.0000' }));
    expect([...vazio.getByTestId('saldo-cartao').children][2].children[1].textContent).toBe('–');
  });
});

describe('D-PROD-394 — cartões do Saldo divididos por categoria', () => {
  const L = (nome, categoria, subcategoria, valor) => ({ produto_nome: nome, categoria, subcategoria, local_estoque_nome: 'Galpão', quantidade: '1.0000', unidade: 'L', custo_medio: valor, valor });
  it('ordem: categoria principal primeiro, "Sem categoria" por último; título com subtotal e total no topo', async () => {
    const { compararSaldoEmCartoes, separadorDosCartoesSaldo, corpoDoCartaoSaldo } = await import('@/components/estoque/TabelaSaldoEstoque');
    const { render: desenhar } = await import('@testing-library/react');
    const linhas = [L('Ureia', 'Nutrição animal', 'Suplementos', '600.0000'), L('LI 700', null, null, '2060.0000'), L('Glifosato', 'Insumos agrícolas', 'Herbicidas', '100.0000'), L('2,4-D', 'Insumos agrícolas', 'Herbicidas', '50.5000')];
    const ordenadas = [...linhas].sort((a, b) => compararSaldoEmCartoes(a, b, 'produto'));
    expect(ordenadas.map((l) => l.produto_nome)).toEqual(['2,4-D', 'Glifosato', 'Ureia', 'LI 700']);
    const sep = separadorDosCartoesSaldo(ordenadas, true);
    expect(sep(ordenadas[1], ordenadas[0])).toBeNull();
    const topo = desenhar(<div>{sep(ordenadas[0], null)}</div>);
    expect(topo.getByTestId('saldo-cartoes-total').textContent).toMatch(/Valor em estoque · 4 itens.*2\.810,50/);
    expect(topo.getByTestId('saldo-cartoes-categoria').textContent).toMatch(/Insumos agrícolas.*150,50/);
    topo.unmount();
    const ultimo = desenhar(<div>{sep(ordenadas[3], ordenadas[2])}</div>);
    expect(ultimo.queryByTestId('saldo-cartoes-total')).toBeNull();
    expect(ultimo.getByTestId('saldo-cartoes-categoria').textContent).toMatch(/Sem categoria.*2\.060,00/);
    ultimo.unmount();
    // Com mais páginas por carregar: só o nome da categoria, sem valores.
    const parcial = desenhar(<div>{separadorDosCartoesSaldo(ordenadas, false)(ordenadas[0], null)}</div>);
    expect(parcial.queryByTestId('saldo-cartoes-total')).toBeNull();
    expect(parcial.getByTestId('saldo-cartoes-categoria').textContent).toBe('Insumos agrícolas');
    parcial.unmount();
    // A subcategoria vai na frente do depósito.
    const cartao = desenhar(corpoDoCartaoSaldo(ordenadas[0]));
    expect([...cartao.getByTestId('saldo-cartao').children][1].children[0].textContent).toBe('Herbicidas · Galpão');
  });
});

describe('D-PROD-395 — cartão do Saldo não abre com dois toques', () => {
  it('nos cartões, dois cliques e Enter não chamam o abrir; na tabela, dois cliques abrem', async () => {
    const { default: TabelaSaldoEstoque } = await import('@/components/estoque/TabelaSaldoEstoque');
    const { render: desenhar, fireEvent: disparar } = await import('@testing-library/react');
    const rows = [{ id: 'p1:l1', produto_nome: 'Diesel S10', categoria: 'Combustíveis', subcategoria: null, local_estoque_nome: 'Tanque', quantidade: '10.0000', unidade: 'L', custo_medio: '5.0000', valor: '50.0000' }];
    const onOpen = vi.fn();
    const base = { rows, onOpen, renderAcoesDaLinha: () => null, matchesSearch: () => true, setShowConfigColunas: () => {}, cardFields: ['produto'], cardsPerRow: 1 };
    const cartoes = desenhar(<TabelaSaldoEstoque {...base} viewMode="cards" />);
    const cartao = cartoes.getByTestId('b1-card');
    disparar.doubleClick(cartao);
    disparar.keyDown(cartao, { key: 'Enter' });
    expect(onOpen).not.toHaveBeenCalled();
    cartoes.unmount();
    const tabela = desenhar(<TabelaSaldoEstoque {...base} viewMode="table" />);
    disparar.doubleClick(tabela.getByText('Diesel S10').closest('tr'));
    expect(onOpen).toHaveBeenCalledTimes(1);
    tabela.unmount();
  });
});

describe('D-PROD-386/388 — regras do relatório', () => {
  it('números no padrão brasileiro, porcentagem, filtros e o cabeçalho da empresa', () => {
    expect(formatarSaldo('4250.0000')).toBe('4.250');
    expect(formatarSaldo('6.5000')).toBe('6,5');
    expect(formatarValor('13515')).toBe('13.515,00');
    expect(formatarValor(null)).toBe('0,00');
    expect(formatarPercentual('22614.4', '46554.4')).toBe('48,6%');
    expect(formatarPercentual('10', '0')).toBe('0,0%');
    expect(textoDosFiltros({ deposito: 'Galpão', busca: 'sal', somente_com_saldo: false })).toBe('Depósito: Galpão · Busca: sal · Com e sem saldo');
    expect(textoDosFiltros({ deposito: null, busca: null, somente_com_saldo: true })).toBe('');
    expect(cabecalhoDaEmpresa({ nome: 'Zigomar', apelido: 'KAIMAN', endereco: 'Gleba SN', cidade: 'Cuiabá', estado: 'MT' })).toEqual({ titulo: 'ZIGOMAR', fazenda: 'KAIMAN', endereco: 'Gleba SN, Cuiabá-MT' });
    expect(cabecalhoDaEmpresa(null)).toEqual({ titulo: 'EMPRESA', fazenda: '', endereco: '' });
  });
});
