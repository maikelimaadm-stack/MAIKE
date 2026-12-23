/**
 * D-PROD-567 — correções de configuração do Estoque (auditoria do iPhone, relatório 04):
 *  1. Saldo em cartões: o ⚡ da linha ("Ver movimentos", "Ver lotes e validade") aparece também nos cartões;
 *  3. Novo movimento → Motivos: o ✓ da barra volta ao movimento; o ✕ volta ao movimento em Motivos e, com algo
 *     preenchido, pergunta "Descartar lançamento?" antes de fechar;
 *  5. transferência: os lotes recebem a unidade de ESTOQUE do produto (nunca um "KG" fixo);
 *  6. quantidade manual do lote: o ponto decimal não some ("1.5" e "1,5" → "1,5");
 *  7. depósitos do produto filtrados no SERVIDOR (`produto_ids` + `empresa_id`), com a frase certa na lista vazia;
 * 11. atalhos do período no dia da fazenda;
 * 12. Categorias em cartões: as subcategorias aparecem;
 * 13. Produtos: estoque com até 4 casas, na unidade de estoque, alerta só abaixo de um mínimo > 0, sem preços;
 * 14. filtros de Movimentos: todas as páginas (não só os 100 primeiros);
 * 15. depois de lançar/excluir: Estoque, Produtos e opções dos seletores ficam velhos.
 */
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  locaisEntrada: vi.fn(),
  produtosEstoque: vi.fn(),
  locaisEstoque: vi.fn(),
  confirmar: vi.fn(),
}));

vi.mock('@/apis/estoque-entradas', async (importOriginal) => ({
  ...(await importOriginal()),
  listOpcoesLocaisEntrada: api.locaisEntrada,
}));
vi.mock('@/apis/estoque-consulta', async (importOriginal) => ({
  ...(await importOriginal()),
  listOpcoesProdutosEstoque: api.produtosEstoque,
  listOpcoesLocaisEstoque: api.locaisEstoque,
}));
vi.mock('@/lib/maikeConfirmar', async (importOriginal) => ({
  ...(await importOriginal()),
  confirmar: api.confirmar,
}));
vi.mock('@/hooks/useEmpresaSelecionadaId', () => ({ useEmpresaSelecionadaId: () => 'emp-1' }));
vi.mock('@/services/estoqueSaidasService', async (importOriginal) => ({
  ...(await importOriginal()),
  listarMotivosSaida: vi.fn(async () => [{ id: 'ms-perda', nome: 'Perda', ativo: true }]),
}));

const ler = (arquivo) => fs.readFileSync(path.resolve(process.cwd(), arquivo), 'utf8');
const comConsulta = (no) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{no}</QueryClientProvider>);

beforeEach(() => {
  api.locaisEntrada.mockReset();
  api.produtosEstoque.mockReset();
  api.locaisEstoque.mockReset();
  api.confirmar.mockReset();
});
afterEach(() => cleanup());

describe('item 1 — Saldo em cartões leva o ⚡ da linha', () => {
  it('nos cartões o ⚡ aparece (com as ações) e dois toques continuam sem abrir (D-PROD-397)', async () => {
    const { default: TabelaSaldoEstoque } = await import('@/components/estoque/TabelaSaldoEstoque');
    const rows = [{ id: 'p1:l1', produto_nome: 'Diesel S10', categoria: 'Combustíveis', subcategoria: null, local_estoque_nome: 'Tanque', quantidade: '10.0000', unidade: 'L', custo_medio: '5.0000', valor: '50.0000' }];
    const onOpen = vi.fn();
    const acoes = vi.fn((linha) => <button type="button" data-testid={`acoes-${linha.id}`}>Ações</button>);
    const r = render(<TabelaSaldoEstoque rows={rows} onOpen={onOpen} renderAcoesDaLinha={acoes} matchesSearch={() => true} setShowConfigColunas={() => {}} cardFields={['produto']} cardsPerRow={1} viewMode="cards" />);
    expect(r.getByTestId('acoes-p1:l1')).toBeTruthy();
    fireEvent.doubleClick(r.getByTestId('b1-card'));
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe('item 3 — Novo movimento: Motivos e o ✕ da barra', () => {
  const montar = async () => {
    const { default: Tela, FORMULARIO_NOVO_MOVIMENTO_ID } = await import('@/components/estoque/TelaNovoMovimentoEstoque');
    const onFechar = vi.fn();
    const pedido = { current: /** @type {null | (() => void)} */ (null) };
    comConsulta(
      <>
        <Tela empresaId="emp-1" hoje="2026-12-12" podeEntrada={false} podeSaida onFechar={onFechar} onLancado={() => {}} pedidoDeFecharRef={pedido} />
        {/* o ✓ da barra: submit do formulário pelo id */}
        <button type="submit" form={FORMULARIO_NOVO_MOVIMENTO_ID} data-testid="barra-salvar">✓</button>
      </>,
    );
    await screen.findByTestId('saida-gerenciar-motivos');
    return { onFechar, pedido };
  };

  it('em Motivos, o ✓ da barra volta ao movimento (o formulário do id existe) e o ✕ também, sem fechar', async () => {
    const { onFechar, pedido } = await montar();
    fireEvent.click(screen.getByTestId('saida-gerenciar-motivos'));
    await screen.findByTestId('motivos-saida');
    expect(screen.getByTestId('motivos-volta-ao-movimento')).toBeTruthy();
    fireEvent.click(screen.getByTestId('barra-salvar'));
    expect(await screen.findByTestId('saida-observacao')).toBeTruthy();
    expect(screen.queryByTestId('motivos-saida')).toBeNull();

    fireEvent.click(screen.getByTestId('saida-gerenciar-motivos'));
    await screen.findByTestId('motivos-saida');
    await act(async () => pedido.current?.());
    expect(await screen.findByTestId('saida-observacao')).toBeTruthy();
    expect(onFechar).not.toHaveBeenCalled();
    expect(api.confirmar).not.toHaveBeenCalled();
  });

  it('sem nada preenchido, o ✕ fecha direto; preenchido, pergunta e só fecha se a pessoa descartar', async () => {
    const { onFechar, pedido } = await montar();
    await act(async () => pedido.current?.());
    expect(api.confirmar).not.toHaveBeenCalled();
    expect(onFechar).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByTestId('saida-observacao'), { target: { value: 'sacos rasgados' } });
    api.confirmar.mockResolvedValueOnce(false);
    await act(async () => pedido.current?.());
    expect(api.confirmar).toHaveBeenCalledTimes(1);
    expect(api.confirmar.mock.calls[0][0]).toMatchObject({ titulo: 'Descartar lançamento?', perigo: true });
    expect(onFechar).toHaveBeenCalledTimes(1);

    api.confirmar.mockResolvedValueOnce(true);
    await act(async () => pedido.current?.());
    expect(onFechar).toHaveBeenCalledTimes(2);
  });

  it('a página liga o ✕ da barra ao "fechar com cuidado" da tela', () => {
    const fonte = ler('src/components/estoque/MovimentosEstoque.jsx');
    expect(fonte).toMatch(/cancelForm: cancelarTela/);
    expect(fonte).toMatch(/pedidoDeFecharRef=\{pedidoDeFecharTela\}/);
  });
});

describe('item 5 — transferência: lotes na unidade de estoque', () => {
  it('a linha dos lotes não fixa "KG"; com a unidade de estoque não há conversão dobrada', async () => {
    const fonte = ler('src/components/estoque/TelaNovoMovimentoEstoque.jsx');
    expect(fonte).not.toMatch(/deposito: transf\.origem, unidade: "KG"/);
    expect(fonte).toMatch(/deposito: transf\.origem, unidade: sigla,/);
    const { quantidadeDeEstoque } = await import('@/lib/estoqueLotesRegras');
    const produto = { unidade_estoque: 'SC', unidades_conversao: [{ sigla: 'KG', fator: '25', operacao: 'MULTIPLICA', ativa: true }] };
    expect(quantidadeDeEstoque({ produto, unidade: 'SC', quantidade: '2' })).toBe(2);
    expect(quantidadeDeEstoque({ produto, unidade: 'KG', quantidade: '2' })).toBe(50);
  });
});

describe('item 6 — quantidade manual do lote', () => {
  it('ponto ou vírgula decimal viram vírgula; milhar com vírgula ou com vários pontos sai', async () => {
    const { textoDaQuantidadeDoLote } = await import('@/lib/estoqueLotesRegras');
    expect(textoDaQuantidadeDoLote('1.5')).toBe('1,5');
    expect(textoDaQuantidadeDoLote('1,5')).toBe('1,5');
    expect(textoDaQuantidadeDoLote('1.')).toBe('1,');
    expect(textoDaQuantidadeDoLote('1.234,5')).toBe('1234,5');
    expect(textoDaQuantidadeDoLote('1.234.567')).toBe('1234567');
    expect(textoDaQuantidadeDoLote('12a3')).toBe('123');
    expect(textoDaQuantidadeDoLote('')).toBe('');
    expect(ler('src/components/estoque/CampoLotes.jsx')).toMatch(/<EntradaDecimal[\s\S]*?onMudar=\{\(v\) => mudarQtd\(l\.id, v\)\}/); // o filtro mora no campo (`soDecimal`)
  });
});

describe('item 7 — depósitos do produto filtrados no servidor', () => {
  const PAGINA = { itens: [{ id: 'l1', nome: 'Galpão' }], has_more: false, next_cursor: null };

  it('saída/ajuste: com a fazenda, manda produto_ids e empresa_id e não refiltra a página', async () => {
    api.locaisEntrada.mockResolvedValue(PAGINA);
    const { listarDepositosDaSaida } = await import('@/services/estoqueEntradasService');
    // o produto em cache ainda não sabe do depósito novo: o servidor sabe (o filtro é dele).
    const r = await listarDepositosDaSaida({ id: 'p1', locais_estoque_ids: [] }, { q: 'gal', cursor: null, limit: 50, empresaId: 'emp-1' });
    expect(api.locaisEntrada).toHaveBeenCalledWith({ q: 'gal', cursor: undefined, limit: 50, empresa_id: 'emp-1', produto_ids: 'p1' });
    expect(r.itens).toEqual(PAGINA.itens);
  });

  it('sem produto, nenhuma opção e sem "Carregar mais"; origem da transferência com vários produtos', async () => {
    api.locaisEntrada.mockResolvedValue(PAGINA);
    const { listarDepositosDaSaida, listarOrigensDaTransferencia } = await import('@/services/estoqueEntradasService');
    expect(await listarDepositosDaSaida(null, { empresaId: 'emp-1' })).toEqual({ itens: [], has_more: false, next_cursor: null });
    expect(api.locaisEntrada).not.toHaveBeenCalled();
    await listarOrigensDaTransferencia([{ id: 'p1' }, null, { id: 'p2' }, { id: 'p1' }], { limit: 50, empresaId: 'emp-1' });
    expect(api.locaisEntrada).toHaveBeenLastCalledWith(expect.objectContaining({ empresa_id: 'emp-1', produto_ids: 'p1,p2' }));
    await listarOrigensDaTransferencia([null], { limit: 50, empresaId: 'emp-1' });
    expect(api.locaisEntrada.mock.calls.at(-1)[0]).not.toHaveProperty('produto_ids');
  });

  it('as telas passam a fazenda e a frase da lista vazia; o servidor filtra por registro de todos os produtos', () => {
    const tela = ler('src/components/estoque/TelaNovoMovimentoEstoque.jsx');
    expect(tela).toMatch(/listarDepositosDaSaida\(linha\.produto, \{ q, cursor, limit, empresaId \}\)/);
    expect(tela).toMatch(/listarOrigensDaTransferencia\(transf\.itens\.map\(\(l\) => l\.produto\), \{ q, cursor, limit, empresaId \}\)/);
    expect(ler('src/components/estoque/CamposAjusteEstoque.jsx')).toMatch(/listarDepositosDaSaida\(linha\.produto, \{ q, cursor, limit, empresaId \}\)/);
    expect(ler('src/services/estoqueEntradasService.js')).toMatch(/Este produto ainda não tem registro em nenhum depósito\./);
    const servico = ler('backend/src/modules/estoqueEntradas/entradaEstoqueService.js');
    expect(servico).toMatch(/locaisComRegistroPorProduto\(prisma, auth\.clienteId, empresaId, produtoIds\)/);
    expect(servico).toMatch(/filtros\.push\(\{ id: \{ in: \[\.\.\.\(comTodos \?\? \[\]\)\] \} \}\)/);
    expect(ler('backend/src/modules/estoqueEntradas/entradaEstoqueRoutes.js')).toMatch(/produto_ids: \{ type: 'string'/);
  });

  it('o seletor paginado mostra a frase pedida quando a lista vem vazia', async () => {
    const { default: SeletorPaginadoGestao } = await import('@/components/financeiroGestao/SeletorPaginadoGestao');
    comConsulta(
      <SeletorPaginadoGestao rotulo="Local de estoque" testId="dep" chave={['t567']} buscar={async () => ({ itens: [], has_more: false, next_cursor: null })} value={null} onChange={() => {}} textoSemOpcoes="Este produto ainda não tem registro em nenhum depósito." />,
    );
    fireEvent.click(screen.getByTestId('dep'));
    expect(await screen.findByText('Este produto ainda não tem registro em nenhum depósito.')).toBeTruthy();
  });
});

describe('item 11 — atalhos do período no dia da fazenda', () => {
  it('Hoje, 7 dias, Este mês e Mês passado contam do dia dado (texto), inclusive na virada do ano', async () => {
    const { periodoDoAtalho } = await import('@/lib/periodoDosAtalhos');
    expect(periodoDoAtalho('hoje', '2026-12-12')).toEqual({ de: '2026-12-12', ate: '2026-12-12' });
    expect(periodoDoAtalho('7d', '2026-03-03')).toEqual({ de: '2026-02-25', ate: '2026-03-03' });
    expect(periodoDoAtalho('mes', '2026-12-12')).toEqual({ de: '2026-12-01', ate: '2026-12-12' });
    expect(periodoDoAtalho('mesPassado', '2026-01-15')).toEqual({ de: '2025-12-01', ate: '2025-12-31' });
    expect(periodoDoAtalho('mesPassado', '2024-03-31')).toEqual({ de: '2024-02-01', ate: '2024-02-29' });
  });

  it('a janela do período usa o "hoje" do filtro e Movimentos passa o dia da fazenda', async () => {
    const { JanelaDoPeriodo } = await import('@/components/cadastro/base1/FiltrosRapidos');
    const onAplicar = vi.fn();
    render(<JanelaDoPeriodo filtro={{ id: 'periodo', tipo: 'periodo', rotulo: 'Data', nome: 'Data', de: '', ate: '', onChange: () => {}, testId: 'f', hoje: '2026-01-01' }} onAplicar={onAplicar} onCancelar={() => {}} />);
    fireEvent.click(screen.getByText('Mês passado'));
    // D-PROD-568: o campo é o B1DatePicker (mostra dd/mm/aaaa; o filtro continua AAAA-MM-DD).
    expect(screen.getByTestId('f-de').value).toBe('01/12/2025');
    expect(screen.getByTestId('f-ate').value).toBe('31/12/2025');
    fireEvent.click(screen.getByText('Hoje'));
    expect(screen.getByTestId('f-de').value).toBe('01/01/2026');
    expect(ler('src/components/cadastro/base1/FiltrosRapidos.jsx')).not.toMatch(/const hoje = new Date\(\)/);
    expect(ler('src/components/estoque/MovimentosEstoque.jsx')).toMatch(/testId: "estoque-filtro-data",[\s\S]{0,120}hoje,/);
  });
});

describe('item 12 — Categorias de produto em cartões', () => {
  it('nos cartões as subcategorias aparecem logo depois da mãe; na tabela começam recolhidas', async () => {
    const { default: TabelaCategoriasProduto } = await import('@/components/categorias-produto/TabelaCategoriasProduto');
    const categorias = [
      { id: 'c1', nome: 'Nutrição', ativo: true, ordem: 1, categoria_pai_id: null },
      { id: 'c2', nome: 'Minerais', ativo: true, ordem: 1, categoria_pai_id: 'c1' },
      { id: 'c3', nome: 'Defensivos', ativo: true, ordem: 2, categoria_pai_id: null },
    ];
    const base = { categorias, setShowConfigColunas: () => {}, cardFields: ['nome'], cardsPerRow: 1 };
    const cartoes = render(<TabelaCategoriasProduto {...base} viewMode="cards" />);
    expect(cartoes.getAllByTestId('b1-card')).toHaveLength(3);
    expect(within(cartoes.container).getByText('Minerais')).toBeTruthy();
    cartoes.unmount();
    const tabela = render(<TabelaCategoriasProduto {...base} viewMode="table" />);
    expect(tabela.queryByText('Minerais')).toBeNull();
    fireEvent.click(tabela.getByLabelText('Mostrar subcategorias'));
    expect(tabela.getByText('Minerais')).toBeTruthy();
  });
});

describe('item 13 — Produtos: estoque e mínimo', () => {
  it('até 4 casas, unidade de estoque e alerta só abaixo de um mínimo > 0', async () => {
    const { estoqueAbaixoDoMinimo, formatarEstoqueDoProduto, unidadeDeEstoqueDoProduto } = await import('@/lib/produtoEstoqueExibicao');
    expect(formatarEstoqueDoProduto(1.2345)).toBe('1,2345');
    expect(formatarEstoqueDoProduto(1234.5)).toBe('1.234,50');
    expect(formatarEstoqueDoProduto(null)).toBe('0,00');
    expect(unidadeDeEstoqueDoProduto({ unidade_estoque: 'SC', unidade_medida: 'KG' })).toBe('SC');
    expect(unidadeDeEstoqueDoProduto({ unidade_estoque: 'KG', unidade_medida: 'SC', unidade_principal_estoque: 'SACO' })).toBe('kg');
    expect(unidadeDeEstoqueDoProduto({ unidade_medida: 'KG', unidade_principal_estoque: 'L' })).toBe('L');
    expect(estoqueAbaixoDoMinimo({ estoque_atual: 0, estoque_minimo: 0 })).toBe(false);
    expect(estoqueAbaixoDoMinimo({ estoque_atual: 10, estoque_minimo: 10 })).toBe(false);
    expect(estoqueAbaixoDoMinimo({ estoque_atual: 9.5, estoque_minimo: 10 })).toBe(true);
  });

  it('os preços antigos saem da lista por padrão, do cartão e da Ficha', async () => {
    const { PRODUTOS_COLUNAS } = await import('@/components/produtos/TabelaProdutos');
    const padrao = PRODUTOS_COLUNAS.filter((c) => c.default).map((c) => c.id);
    expect(padrao).not.toContain('preco_custo');
    expect(padrao).not.toContain('preco_venda');
    expect(padrao).not.toContain('local');
    expect(ler('src/components/produtos/TabelaProdutos.jsx')).not.toMatch(/Custo\\u00A0R\$/);
    const { default: FichaProduto } = await import('@/components/produtos/FichaProduto');
    comConsulta(<FichaProduto produto={{ id: 'p1', nome_produto: 'X', unidade_medida: 'SC', unidade_estoque: 'SC', estoque_atual: 1.2345, estoque_minimo: 0, preco_custo: 1, preco_venda: 2 }} open onClose={() => {}} empresa={{ id: 'emp-1', nome: 'FAZENDA' }} />);
    expect(screen.getByText('1,2345 SC')).toBeTruthy();
    expect(screen.queryByText(/Preço de Custo|Preço de Venda|Margem de Lucro/)).toBeNull();
    expect(screen.queryByText(/abaixo do mínimo/)).toBeNull();
  });
});

describe('item 14 — filtros de Movimentos sem o teto de 100', () => {
  it('produtos e depósitos seguem o next_cursor até a última página', async () => {
    const pagina = (ids, proximo) => ({ itens: ids.map((id) => ({ id, nome: id.toUpperCase(), locais_estoque_ids: [] })), has_more: Boolean(proximo), next_cursor: proximo });
    api.produtosEstoque.mockResolvedValueOnce(pagina(['p1', 'p2'], 'c1')).mockResolvedValueOnce(pagina(['p3'], null));
    api.locaisEstoque.mockResolvedValueOnce(pagina(['l1'], 'k1')).mockResolvedValueOnce(pagina(['l2'], 'k2')).mockResolvedValueOnce(pagina(['l3'], null));
    const { listarProdutosDoFiltro, listarDepositosDoFiltro } = await import('@/services/estoqueConsultaService');
    expect((await listarProdutosDoFiltro('emp-1')).map((p) => p.id)).toEqual(['p1', 'p2', 'p3']);
    expect(api.produtosEstoque).toHaveBeenNthCalledWith(2, { empresa_id: 'emp-1', limit: 100, cursor: 'c1' });
    expect((await listarDepositosDoFiltro()).map((d) => d.id)).toEqual(['l1', 'l2', 'l3']);
    expect(api.locaisEstoque).toHaveBeenCalledTimes(3);
  });
});

describe('item 15 — o que fica velho depois de lançar ou excluir', () => {
  it('invalidarEstoque marca Estoque, Produtos, seletores, saldos da Central e o Mapa; as telas usam a função (D-PROD-645)', async () => {
    const { invalidarEstoque, ehConsultaDeEstoque } = await import('@/lib/invalidarEstoque');
    const queryClient = { invalidateQueries: vi.fn(async () => undefined) };
    await invalidarEstoque(queryClient);
    const { predicate } = queryClient.invalidateQueries.mock.calls[0][0];
    const velhas = [
      ['estoque', 'saldo', 'emp-1'], ['estoque', 'lotes-disponiveis', 'p1'], ['produtos'],
      ['lancamentos-financeiros-gestao', 'opcoes', 'produtos'], ['lancamentos-financeiros-gestao', 'saldos', 'emp-1', 'p1'],
      ['saldo-deposito', 'x'], ['mapa-cache', 'estoqueLotes', 'emp-1'],
    ];
    for (const queryKey of velhas) expect(predicate({ queryKey }), JSON.stringify(queryKey)).toBe(true);
    for (const queryKey of [['lancamentos-financeiros-gestao', 'lista'], ['mapa-cache', 'pastos'], ['bens-patrimoniais']]) {
      expect(ehConsultaDeEstoque(queryKey), JSON.stringify(queryKey)).toBe(false);
    }
    for (const arquivo of ['MovimentosEstoque', 'JanelaEntradaEstoque', 'JanelaSaidaEstoque', 'JanelaAjusteEstoque']) {
      const fonte = ler(`src/components/estoque/${arquivo}.jsx`);
      expect(fonte, arquivo).toMatch(/invalidarEstoque\(queryClient, empresaId\)/);
      expect(fonte, arquivo).not.toMatch(/invalidateQueries\(\{ queryKey: \["estoque"\] \}\)/);
    }
    for (const arquivo of ['src/components/financeiroGestao/LancamentosFinanceirosTela.jsx', 'src/hooks/useFluxoAbastecimento.js']) {
      const fonte = ler(arquivo);
      expect(fonte, arquivo).toMatch(/invalidarEstoque\(queryClient, emp\)/);
      expect(fonte, arquivo).not.toMatch(/const ehConsultaDeEstoque/);
    }
  });
});
