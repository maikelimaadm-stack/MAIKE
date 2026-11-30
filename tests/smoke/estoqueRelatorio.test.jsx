/**
 * D-PROD-386 — aba "Relatório" do Estoque montada de verdade (página, service, API, porta e nativeHttpClient reais
 * sobre um backend falso). Mocks só da borda: sessão e permissão.
 *
 *  - a aba Relatório chama GET /estoque/relatorio/estoque-atual só com a fazenda;
 *  - a folha mostra o cabeçalho da empresa (logo, apelido como título, nome e local), as categorias com o subtotal,
 *    as colunas Cód., Produto, Un., Saldo, Custo médio (R$) e Valor (R$) e o total geral;
 *  - sem filtros, sem números do topo, sem gráfico e sem a coluna de situação (desenho aprovado);
 *  - "Imprimir" e "Salvar PDF" abrem a impressão; "Excel" baixa a planilha com produtos, subtotais e total;
 *  - fazenda sem estoque e erro do servidor têm mensagem própria;
 *  - no celular (390 px) a folha não cria rolagem lateral (nada de largura fixa ou nowrap fora dos números).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { rotearEstoque } from './fixtures/estoqueConsultaFake.js';
import { linhasDaPlanilha, cabecalhoDaEmpresa, formatarSaldo, formatarValor } from '@/lib/estoqueRelatorioRegras';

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
  categorias: [
    { categoria: 'Adjuvantes', produtos: 1, valor: '2060.0000', itens: [{ produto_id: 'p8', codigo: '008', nome: 'LI 700', unidade: 'LT', saldo: '50.0000', custo_medio: '41.2000', valor: '2060.0000' }] },
    {
      categoria: 'Suplementos minerais',
      produtos: 2,
      valor: '16529.0000',
      itens: [
        { produto_id: 'p1', codigo: '001', nome: 'Fortusais Engorda Prime', unidade: 'KG', saldo: '4250.0000', custo_medio: '3.1800', valor: '13515.0000' },
        { produto_id: 'p2', codigo: '002', nome: 'Proteinado Águas 40', unidade: 'KG', saldo: '1100.0000', custo_medio: '2.7400', valor: '3014.0000' },
      ],
    },
  ],
  total: { categorias: 2, produtos: 3, valor: '18589.0000' },
};

/** @type {{ chamadas: any[] }} */
let backend;
let resposta = /** @type {{ status: number, body: any }} */ ({ status: 200, body: RELATORIO });
const matchMediaOriginal = window.matchMedia;
const celular = (ligado) => {
  window.matchMedia = /** @type {any} */ ((q) => ({ matches: ligado && /max-width:\s*639px/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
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
  sessao.permissao = {
    user_email: 'operador',
    modulos_permitidos: ['suporte-mapa'],
    permissoes_telas: [{ modulo_id: 'suporte-mapa', tela_id: 'sup-estoque', visualizar: true, novo: false, salvar: false, editar: false, excluir: false, importar: false, exportar: false }],
  };
  resposta = { status: 200, body: RELATORIO };
  backend = instalarBackendFake(async (req) => (req.path === '/estoque/relatorio/estoque-atual' && req.method === 'GET' ? resposta : rotearEstoque(req)));
  celular(false);
});

afterEach(() => {
  cleanup();
  window.matchMedia = matchMediaOriginal;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const abrirRelatorio = async () => {
  const { default: Pagina } = await import('@/pages/Estoque.jsx');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Pagina />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByTestId('estoque-aba-relatorio'));
  return screen.findByTestId('relatorio-folha');
};
const chamadasDe = (caminho) => backend.chamadas.filter((c) => c.method === 'GET' && c.path === caminho);

describe('D-PROD-386 — aba Relatório do Estoque', () => {
  it('a aba chama o relatório só com a fazenda e mostra cabeçalho, categorias com subtotal, colunas e total geral', async () => {
    const folha = await abrirRelatorio();
    expect(chamadasDe('/estoque/relatorio/estoque-atual')[0].query).toEqual({ empresa_id: 'emp-1' });
    expect(screen.getByTestId('estoque-aba-relatorio').getAttribute('aria-selected')).toBe('true');

    // Cabeçalho do MAKGESTÃO: NOME em destaque, a fazenda e o endereço com cidade e UF; sem "por" quem emitiu.
    expect(within(folha).getByTestId('relatorio-empresa').textContent).toBe('ZIGOMAR FERREIRA FRANCO FILHO');
    expect(within(folha).getByTestId('relatorio-fazenda').textContent).toBe('FAZENDA KAIMAN I');
    expect(within(folha).getByTestId('relatorio-endereco').textContent).toBe('GLEBA RICARDO FRANCO SN - ZONA RURAL, VILA BELA DA SST. TRINDADE-MT');
    expect(folha.querySelector('.er-emissao').textContent).not.toMatch(/\bpor\b/);
    expect(within(folha).getByTestId('relatorio-logo').getAttribute('src')).toBe(RELATORIO.empresa.logotipo_url);
    // O nome do relatório fica DENTRO do cabeçalho, embaixo do logo (como na foto do MAKGESTÃO).
    expect(within(folha).getByRole('heading', { name: 'Estoque atual' }).closest('header')).toBeTruthy();

    const secoes = within(folha).getAllByTestId('relatorio-categoria');
    expect(secoes.map((s) => within(s).getByRole('heading').textContent)).toEqual(['Adjuvantes1 produto', 'Suplementos minerais2 produtos']);
    expect(within(secoes[1]).getByTestId('relatorio-subtotal').textContent).toMatch(/R\$\s16\.529,00/);
    expect(within(secoes[0]).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Cód.', 'Produto', 'Un.', 'Saldo', 'Custo médio (R$)', 'Valor (R$)']);
    const linha = within(secoes[1]).getAllByTestId('relatorio-linha')[0];
    expect(within(linha).getAllByRole('cell').map((c) => c.textContent)).toEqual(['001', 'Fortusais Engorda Prime', 'KG', '4.250', '3,18', '13.515,00']);
    expect(within(within(secoes[0]).getByTestId('relatorio-linha')).getAllByRole('cell')[2].textContent).toBe('LT');

    const total = within(folha).getByTestId('relatorio-total');
    expect(total.textContent).toMatch(/Total geral/);
    expect(total.textContent).toMatch(/2 categorias · 3 produtos/);
    expect(total.textContent).toMatch(/R\$\s18\.589,00/);
  });

  it('desenho aprovado: sem filtros, sem números do topo, sem gráfico e sem a coluna de situação', async () => {
    const folha = await abrirRelatorio();
    expect(within(folha).queryByText(/Situação|Em estoque|Abaixo do mínimo|Valor em estoque|Depósito/)).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(folha.querySelector('svg, canvas')).toBeNull();
  });

  it('"Imprimir" e "Salvar PDF" abrem a impressão do navegador', async () => {
    await abrirRelatorio();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    fireEvent.click(screen.getByTestId('relatorio-imprimir'));
    fireEvent.click(screen.getByTestId('relatorio-pdf'));
    expect(print).toHaveBeenCalledTimes(2);
  });

  it('"Excel" baixa a planilha com cada produto, o subtotal de cada categoria e o total geral', async () => {
    await abrirRelatorio();
    const criados = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      criados.push(b);
      return 'blob:x';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clique = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByTestId('relatorio-excel'));
    expect(clique).toHaveBeenCalledTimes(1);
    const texto = await new Promise((ok) => {
      const leitor = new FileReader();
      leitor.onload = () => ok(String(leitor.result));
      leitor.readAsText(criados[0]);
    });
    const linhas = texto.replace(/^﻿/, '').split('\n');
    expect(linhas[0]).toBe('"Categoria";"Código";"Produto";"Un.";"Saldo";"Custo médio (R$)";"Valor (R$)"');
    expect(linhas).toContain('"Suplementos minerais";"001";"Fortusais Engorda Prime";"KG";"4.250";"3,18";"13.515,00"');
    expect(linhas).toContain('"Suplementos minerais";"";"Subtotal Suplementos minerais";"";"";"";"16.529,00"');
    expect(linhas[linhas.length - 1]).toBe('"";"";"Total geral (3 produtos)";"";"";"";"18.589,00"');
  });

  it('fazenda sem estoque: diz que não há produto com saldo; o total fica zero', async () => {
    resposta = { status: 200, body: { ...RELATORIO, categorias: [], total: { categorias: 0, produtos: 0, valor: '0.0000' } } };
    const folha = await abrirRelatorio();
    expect(within(folha).getByTestId('relatorio-vazio').textContent).toBe('Nenhum produto com saldo nesta fazenda.');
    expect(within(folha).getByTestId('relatorio-total').textContent).toMatch(/R\$\s0,00/);
  });

  it('erro do servidor: mensagem no lugar da folha e botões desligados', async () => {
    resposta = { status: 500, body: { code: 'INTERNAL_ERROR', message: 'x' } };
    const { default: Pagina } = await import('@/pages/Estoque.jsx');
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <Pagina />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByTestId('estoque-aba-relatorio'));
    expect(await screen.findByTestId('relatorio-erro')).toBeTruthy();
    expect(screen.queryByTestId('relatorio-folha')).toBeNull();
    expect(screen.getByTestId('relatorio-imprimir').hasAttribute('disabled')).toBe(true);
    expect(screen.getByTestId('relatorio-excel').hasAttribute('disabled')).toBe(true);
  });

  it('no celular (390 px) a folha não força rolagem lateral: nenhuma largura fixa nem nowrap fora dos números', async () => {
    celular(true);
    const folha = await abrirRelatorio();
    for (const el of [folha, ...folha.querySelectorAll('*')]) {
      const cls = String(el.getAttribute('class') ?? '');
      expect(cls, cls).not.toMatch(/(^|\s)(whitespace-nowrap|overflow-x-auto|w-screen)(\s|$)|min-w-\[|(^|\s)w-\[\d{3,}px\]/);
    }
    expect(folha.querySelector('.scroll, [style*="min-width"]')).toBeNull();
  });
});

describe('D-PROD-386 — regras do relatório', () => {
  it('números no padrão brasileiro e o cabeçalho da empresa', () => {
    expect(formatarSaldo('4250.0000')).toBe('4.250');
    expect(formatarSaldo('6.5000')).toBe('6,5');
    expect(formatarValor('13515')).toBe('13.515,00');
    expect(formatarValor(null)).toBe('0,00');
    expect(cabecalhoDaEmpresa({ nome: 'Zigomar', apelido: 'KAIMAN', endereco: 'Gleba SN', cidade: 'Cuiabá', estado: 'MT' })).toEqual({ titulo: 'ZIGOMAR', fazenda: 'KAIMAN', endereco: 'Gleba SN, Cuiabá-MT' });
    expect(cabecalhoDaEmpresa({ nome: 'Só nome', apelido: '', estado: 'MT' })).toEqual({ titulo: 'SÓ NOME', fazenda: '', endereco: 'MT' });
    expect(cabecalhoDaEmpresa({ nome: '', apelido: 'Kaiman' })).toEqual({ titulo: 'KAIMAN', fazenda: '', endereco: '' });
    expect(cabecalhoDaEmpresa(null)).toEqual({ titulo: 'EMPRESA', fazenda: '', endereco: '' });
  });

  it('planilha: produtos, subtotal por categoria e total geral', () => {
    const linhas = linhasDaPlanilha(RELATORIO);
    expect(linhas).toHaveLength(3 + 2 + 1);
    expect(linhas[1]).toEqual({ categoria: 'Adjuvantes', codigo: '', produto: 'Subtotal Adjuvantes', unidade: '', saldo: '', custo_medio: '', valor: '2.060,00' });
    expect(linhas[5].produto).toBe('Total geral (3 produtos)');
  });
});
