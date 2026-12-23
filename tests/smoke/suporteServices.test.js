/**
 * Services de suporte e administração (P1.4).
 *
 * O foco é o **contrato** que saiu das telas: numeração, unicidade, guarda de
 * exclusão por código, resultado parcial explícito, propagação de rename e
 * leitura decimal em pt-BR. Interface não é montada aqui.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ApiError, API_ERROR_CODES, hasApiErrorCode } from '@/apis/_core/ApiError';

const produtos = {
  listProdutos: vi.fn(),
  listProdutosPage: vi.fn(),
  filterProdutos: vi.fn(),
  createProduto: vi.fn(),
  updateProduto: vi.fn(),
  deleteProduto: vi.fn(),
  sincronizarReferenciasProduto: vi.fn(),
};
const marcas = {
  listMarcas: vi.fn(),
  listMarcasPage: vi.fn(),
  createMarca: vi.fn(),
  updateMarca: vi.fn(),
  deleteMarca: vi.fn(),
};
const unidades = {
  listUnidades: vi.fn(), createUnidade: vi.fn(), updateUnidade: vi.fn(),
  deleteUnidade: vi.fn(), listProdutosVinculados: vi.fn(),
};
const estoque = {
  listLocais: vi.fn(), createLocal: vi.fn(), updateLocal: vi.fn(), deleteLocal: vi.fn(),
  listTodasMovimentacoes: vi.fn(), listLotesNota: vi.fn(),
};
const mapa = {
  listPontosSuplementacao: vi.fn(), updatePontoSuplementacao: vi.fn(),
  listPontos: vi.fn(), updatePonto: vi.fn(),
  listIcones: vi.fn(), createIcone: vi.fn(), updateIcone: vi.fn(),
};
const tarefas = {
  listGrupos: vi.fn(), listTipos: vi.fn(), listLancamentos: vi.fn(),
  createGrupo: vi.fn(), updateGrupo: vi.fn(), deleteGrupo: vi.fn(),
  createTipo: vi.fn(), updateTipo: vi.fn(), deleteTipo: vi.fn(),
  // ATIVIDADES-A: tipos de atividade.
  listTiposAtividade: vi.fn(), createTipoAtividade: vi.fn(), updateTipoAtividade: vi.fn(), deleteTipoAtividade: vi.fn(),
  // ATIVIDADES-B: modelos de processo.
  listModelosProcesso: vi.fn(), createModeloProcesso: vi.fn(), updateModeloProcesso: vi.fn(), deleteModeloProcesso: vi.fn(),
  // ATIVIDADES-C: processos na área.
  listProcessosArea: vi.fn(), createProcessosArea: vi.fn(), updateProcessoArea: vi.fn(), cancelarProcessoArea: vi.fn(),
  deleteProcessoArea: vi.fn(),
  sincronizarReferenciasTarefa: vi.fn(),
};
const session = {
  getCurrentUser: vi.fn(), listUsuarios: vi.fn(), listPermissoes: vi.fn(),
  updateUsuario: vi.fn(), createPermissao: vi.fn(), updatePermissao: vi.fn(), deletePermissao: vi.fn(),
  getAppPublicSettings: vi.fn(),
  getCapacidadesDeSessao: vi.fn(() => ({ updateMe: false })),
  verificarSessao: vi.fn(),
  // Sessão nativa (P4.0). `logout` e `redirectToLogin` da Base44 saíram da
  // superfície do módulo: a autenticação do aplicativo é própria.
  loginNativo: vi.fn(), restaurarSessaoNativa: vi.fn(), logoutNativo: vi.fn(),
  obterContextoNativo: vi.fn(), temSessaoNativaLocal: vi.fn(),
  RAZOES_DE_SESSAO: Object.freeze({
    AUTH_REQUIRED: 'auth_required',
    USER_NOT_REGISTERED: 'user_not_registered',
    UNKNOWN: 'unknown',
  }),
};
const categorias = { listCategorias: vi.fn() };
const arquivos = { uploadArquivo: vi.fn() };
const rebanho = { listManejosTecnicos: vi.fn() };

vi.mock('@/apis/produtos', () => produtos);
vi.mock('@/apis/marcas', () => marcas);
vi.mock('@/apis/unidades-medida', () => unidades);
vi.mock('@/apis/estoque', () => estoque);
vi.mock('@/apis/mapa', () => mapa);
vi.mock('@/apis/tarefas', () => tarefas);
vi.mock('@/apis/session', () => session);
vi.mock('@/apis/categorias', () => categorias);
vi.mock('@/apis/arquivos', () => arquivos);
vi.mock('@/apis/rebanho', () => rebanho);

const produtoSvc = await import('@/services/produtoService');
const marcaSvc = await import('@/services/marcaService');
const unidadeSvc = await import('@/services/unidadeMedidaService');
const localSvc = await import('@/services/localEstoqueService');
const tarefaSvc = await import('@/services/tarefaCadastroService');
const sessionSvc = await import('@/services/sessionService');
const iconeSvc = await import('@/services/configuracaoIconeService');
const arquivoSvc = await import('@/services/arquivoService');
const csv = await import('@/domain/produtos/csvProduto');
const { parseDecimalPtBR, parseInteiroPtBR } = await import('@/domain/numeroPtBR');
const EMPRESA = 'emp-1';

beforeEach(() => {
  vi.clearAllMocks();
  for (const grupo of [produtos, marcas, unidades, estoque, mapa, tarefas, session, categorias, rebanho]) {
    for (const fn of Object.values(grupo)) {
      if (typeof fn?.mockResolvedValue === 'function') fn.mockResolvedValue([]);
    }
  }
  session.getCapacidadesDeSessao.mockReturnValue({ updateMe: false });
  localStorage.clear();
});

// ── Produtos ──────────────────────────────────────────────────────────────

describe('PR — produtos', () => {
  it('PR1 — nome duplicado na mesma empresa reprova por código', async () => {
    const existentes = [{ id: 'p1', empresa_id: EMPRESA, nome_produto: 'MILHO' }];
    await expect(
      produtoSvc.criarProduto({ dados: { nome_produto: ' milho ' }, empresaId: EMPRESA, produtos: existentes })
    ).rejects.toSatisfy((erro) => hasApiErrorCode(erro, API_ERROR_CODES.PRODUTO_NAME_CONFLICT));
    expect(produtos.createProduto).not.toHaveBeenCalled();
  });

  it('PR2 — nome igual em outra empresa não conflita', async () => {
    const existentes = [{ id: 'p1', empresa_id: 'outra', nome_produto: 'MILHO' }];
    produtos.listProdutos.mockResolvedValue([]);
    produtos.createProduto.mockResolvedValue({ id: 'novo' });
    await produtoSvc.criarProduto({ dados: { nome_produto: 'MILHO' }, empresaId: EMPRESA, produtos: existentes });
    expect(produtos.createProduto).toHaveBeenCalled();
  });

  it('PR3 — numeração é max + 1 e descarta timestamps acidentais', async () => {
    produtos.listProdutos.mockResolvedValue([
      { numero_produto: '7' }, { numero_produto: '12' }, { numero_produto: '1755000000000' },
    ]);
    expect(await produtoSvc.proximoNumeroDeProduto()).toBe(13);
  });

  it('PR4 — empresa entra no payload; numeração fica no backend nativo (P5.2)', async () => {
    produtos.createProduto.mockResolvedValue({ id: 'novo' });
    await produtoSvc.criarProduto({ dados: { nome_produto: 'SAL' }, empresaId: EMPRESA, produtos: [] });
    expect(produtos.createProduto).toHaveBeenCalledWith(
      expect.objectContaining({ empresa_id: EMPRESA, nome_produto: 'SAL' })
    );
    expect(produtos.createProduto.mock.calls[0][0].numero_produto).toBeUndefined();
  });

  it('PR5 — update sincroniza as referências denormalizadas', async () => {
    produtos.updateProduto.mockResolvedValue({ id: 'p1', nome_produto: 'MILHO NOVO' });
    await produtoSvc.atualizarProduto({
      id: 'p1', dados: { nome_produto: 'MILHO NOVO' }, oldData: { nome_produto: 'MILHO' },
      empresaId: EMPRESA, produtos: [],
    });
    expect(produtos.sincronizarReferenciasProduto).toHaveBeenCalledWith({
      data: { id: 'p1', nome_produto: 'MILHO NOVO' },
      oldData: { nome_produto: 'MILHO' },
    });
  });

  it('PR6 — exclusão repassa erro PRODUTO_DELETE_BLOCKED do backend', async () => {
    const bloqueio = new ApiError(API_ERROR_CODES.PRODUTO_DELETE_BLOCKED, {
      operation: 'deleteProduto',
      resource: 'Produto',
      details: { quantidade: 2 },
    });
    produtos.deleteProduto.mockRejectedValue(bloqueio);
    await expect(produtoSvc.excluirProduto('p1')).rejects.toSatisfy(
      (erro) => hasApiErrorCode(erro, API_ERROR_CODES.PRODUTO_DELETE_BLOCKED) && erro.details.quantidade === 2,
    );
  });

  it('PR7 — exclusão bem-sucedida delega ao DELETE nativo', async () => {
    produtos.deleteProduto.mockResolvedValue(undefined);
    await produtoSvc.excluirProduto('p1');
    expect(produtos.deleteProduto).toHaveBeenCalledWith('p1');
  });

  it('PR8 — payload nunca leva estoque_atual (D-PROD-161): nem no cadastro novo, nem na edição, nem vindo do formulário', () => {
    const base = { nome_produto: 'sal', codigo_interno: 'a1', unidade_medida: 'kg', ativo: true };
    expect(produtoSvc.normalizarProduto(base)).not.toHaveProperty('estoque_atual');
    expect(produtoSvc.normalizarProduto(base, { isEditing: true })).not.toHaveProperty('estoque_atual');
    // a edição espalha o registro lido (com o cache) no estado do formulário: o cache não volta
    expect(produtoSvc.normalizarProduto({ ...base, estoque_atual: 250 }, { isEditing: true })).not.toHaveProperty('estoque_atual');
    expect(produtoSvc.normalizarProduto({ ...base, estoque_atual: 250 })).not.toHaveProperty('estoque_atual');
  });

  it('PR9 — payload sobe em maiúsculas e lê vírgula decimal', () => {
    const payload = produtoSvc.normalizarProduto({
      nome_produto: ' milho ', codigo_interno: 'mi1', unidade_medida: 'kg',
      preco_custo: '12,50', percentual_consumo_pv: '0,8',
      unidade_principal_estoque: 'SACO', peso_por_saco_kg: '30,5',
    });
    expect(payload.nome_produto).toBe('MILHO');
    // D-PROD-288: preço, consumo, código interno e peso por saco saíram da tela e não vão no payload (o saco é uma
    // unidade de conversão; o consumo, da Formulação).
    expect(payload.preco_custo).toBeUndefined();
    expect(payload.percentual_consumo_pv).toBeUndefined();
    expect(payload.peso_por_saco_kg).toBeUndefined();
    expect(payload.codigo_interno).toBeUndefined();
    expect(payload.unidade_principal_estoque).toBe('SACO');
  });

  it('PR9b (D-PROD-288) — as linhas de Unidades viram unidades_conversao (vazias saem; fator com vírgula)', () => {
    const payload = produtoSvc.normalizarProduto({
      nome_produto: 'sal', unidades_conversao: [
        { sigla: ' saco ', operacao: 'MULTIPLICA', fator: '25', uso_compra: true, uso_venda: false },
        { sigla: 'g', operacao: 'DIVIDE', fator: '1000' },
        { sigla: '', fator: '' },
      ],
    });
    expect(payload.unidades_conversao).toEqual([
      { sigla: 'SACO', operacao: 'MULTIPLICA', fator: 25, uso_compra: true, uso_venda: false, ativa: true, ordem: 1 },
      { sigla: 'G', operacao: 'DIVIDE', fator: 1000, uso_compra: true, uso_venda: true, ativa: true, ordem: 2 },
    ]);
    expect(produtoSvc.normalizarProduto({ nome_produto: 'x' }).unidades_conversao).toBeUndefined();
  });

  it('PR10 — peso por saco só entra quando a unidade principal é SACO', () => {
    const payload = produtoSvc.normalizarProduto({ unidade_principal_estoque: 'KG', peso_por_saco_kg: '30' });
    expect(payload.peso_por_saco_kg).toBeUndefined();
    expect(payload.unidade_principal_estoque).toBe('KG');
  });

  it('PR11 — fontes do formulário vêm de um catálogo fechado de quatro listas', async () => {
    categorias.listCategorias.mockResolvedValue([{ id: 'c1' }]);
    unidades.listUnidades.mockResolvedValue([{ id: 'u1' }]);
    estoque.listLocais.mockResolvedValue([{ id: 'l1' }]);
    marcas.listMarcasPage.mockResolvedValue({
      items: [{ id: 'm1', empresa_id: EMPRESA, ativo: true }],
      next_cursor: null,
      has_more: false,
      total: 1,
      limit: 500,
    });

    const fontes = await produtoSvc.carregarFontesDoFormulario(EMPRESA);
    expect(Object.keys(fontes).sort()).toEqual(['categorias', 'locais', 'marcas', 'unidades']);
    expect(fontes.marcas).toHaveLength(1);
  });

  it('PR12 — importação é best-effort com resultado explícito', async () => {
    produtos.createProduto
      .mockResolvedValueOnce({ id: 'a' })
      .mockRejectedValueOnce(new Error('falhou'))
      .mockResolvedValueOnce({ id: 'c' });

    const progresso = [];
    const r = await produtoSvc.importarProdutos([{}, {}, {}], (p) => progresso.push(p.atual));
    expect(r).toMatchObject({ importados: 2, falhas: 1, total: 3 });
    expect(r.recusados).toEqual([{ indice: 1, erro: expect.any(String) }]);
    expect(progresso).toEqual([1, 2, 3]);
  });
});

// ── CSV puro ──────────────────────────────────────────────────────────────

describe('CSV — importação e exportação de produtos', () => {
  const CABECALHO = 'Nome;Código;Cód Barras;Categoria;Descrição;UN;Custo;Venda;Estoque;Mínimo;Obs';

  it('CSV1 — vírgula decimal é lida corretamente', () => {
    const { validos } = csv.parseCsvDeProdutos(
      `${CABECALHO}\nMILHO;M1;789;RAÇÃO;desc;KG;10,50;15,00;0;10,5;obs`,
      { empresaId: EMPRESA },
    );
    expect(validos).toHaveLength(1);
    expect(validos[0].preco_custo).toBe(10.5);
    expect(validos[0].preco_venda).toBe(15);
    expect(validos[0].estoque_minimo).toBe(10.5);
    expect(validos[0].numero_produto).toBeUndefined();
    expect(validos[0].empresa_id).toBe(EMPRESA);
  });

  it('CSV2 — linha sem nome vira erro', () => {
    const { validos, erros } = csv.parseCsvDeProdutos(
      `${CABECALHO}\n;;;;;;;;;;\nSAL;S1;;;;KG;1;2;;4;`,
      { empresaId: EMPRESA },
    );
    expect(erros).toHaveLength(1);
    expect(erros[0].linha).toBe(2);
    expect(validos).toHaveLength(1);
    expect(validos[0].nome_produto).toBe('SAL');
  });

  it('CSV6 — Estoque ≠ 0 vira erro explícito de linha (D-PROD-161): o saldo entra por Entradas/Movimentações', () => {
    const { validos, erros } = csv.parseCsvDeProdutos(
      `${CABECALHO}\nMILHO;M1;789;RAÇÃO;desc;KG;10,50;15,00;100;10;obs\nSAL;S1;;;;KG;1;2;3;4;\nUREIA;U1;;;;KG;1;2;0,5;;\nFARELO;F1;;;;KG;1;2;-2;;\nCAL;C1;;;;KG;1;2;abc;;`,
      { empresaId: EMPRESA },
    );
    expect(validos).toEqual([]);
    expect(erros.map((e) => e.linha)).toEqual([2, 3, 4, 5, 6]);
    for (const erro of erros) {
      expect(erro.erro).toBe(csv.MENSAGEM_ESTOQUE_NAO_IMPORTADO);
      expect(erro.erro).toMatch(/Estoque não é importado pelo Cadastro de Produtos/);
      expect(erro.erro).toMatch(/Entradas\/Movimentações/);
      expect(erro.erro).toMatch(/use 0 ou deixe vazio/);
    }
    expect(erros[0].dados).toBe('MILHO;M1;789;RAÇÃO;desc;KG;10,50;15,00;100;10;obs');
  });

  it('CSV7 — Estoque vazio, 0 ou 0,00 → linha válida SEM estoque_atual', () => {
    const { validos, erros } = csv.parseCsvDeProdutos(
      `${CABECALHO}\nA;;;;;;;;;;\nB;;;;;;;;0;;\nC;;;;;;;;0,00;;\nD;;;;;;;;  ;;\nE;;;;;;;;0.0;;`,
      { empresaId: EMPRESA },
    );
    expect(erros).toEqual([]);
    expect(validos.map((p) => p.nome_produto)).toEqual(['A', 'B', 'C', 'D', 'E']);
    for (const produto of validos) expect(produto).not.toHaveProperty('estoque_atual');
  });

  it('CSV8 — o template ensina Estoque 0; a exportação continua mostrando o saldo (só leitura)', () => {
    const [cabecalho, exemplo] = csv.montarTemplateCsv().split('\n');
    const estoque = cabecalho.split(';').indexOf('Estoque');
    expect(exemplo.split(';')[estoque]).toBe('0');
    // o template reimportado é válido
    const { validos, erros } = csv.parseCsvDeProdutos(csv.montarTemplateCsv(), { empresaId: EMPRESA });
    expect([validos.length, erros.length]).toEqual([1, 0]);
    const exportado = csv.montarCsvDeProdutos([{ nome_produto: 'SAL', unidade_medida: 'KG', estoque_atual: 42.5 }]);
    // no formato da empresa, como a importação lê (o "1.125" com ponto voltaria como 1125)
    expect(exportado.split('\n')[1].split(';')[8]).toBe('42,5');
  });

  it('CSV3 — não atribui numero_produto no parse (SSOT backend)', () => {
    const { validos } = csv.parseCsvDeProdutos(
      `${CABECALHO}\nA;;;;;;;;;;\nB;;;;;;;;;;`,
      { empresaId: EMPRESA },
    );
    expect(validos).toHaveLength(2);
    expect(validos.every((p) => p.numero_produto === undefined)).toBe(true);
  });

  it('CSV4 — arquivo só com cabeçalho não produz nada', () => {
    expect(csv.parseCsvDeProdutos(CABECALHO, { empresaId: EMPRESA })).toEqual({
      validos: [],
      origens: [],
      erros: [],
    });
  });

  it('CSV9 — a planilha exportada volta igual com ponto e vírgula, aspas e quebra de linha no texto', () => {
    const produtos = [
      { nome_produto: 'RAÇÃO', codigo_interno: 'R1', descricao: 'GRÃO; MOÍDO', unidade_medida: 'KG', preco_custo: 2.5, estoque_minimo: 10, observacoes: 'LINHA 1\nLINHA 2' },
      { nome_produto: 'CANO 3/4"', descricao: '"AZUL"; 6 M', unidade_medida: 'UN', preco_custo: 30 },
    ];
    const { validos, erros, origens } = csv.parseCsvDeProdutos(csv.montarCsvDeProdutos(produtos).replace(/\n(?=CANO)/, '\r\n'), { empresaId: EMPRESA });
    expect(erros).toEqual([]);
    expect(validos).toMatchObject(produtos);
    expect(origens.map((o) => o.linha)).toEqual([2, 3]);
  });

  it('CSV10 — a planilha de erros mantém as colunas no lugar; aspa nunca fechada vira erro da linha', () => {
    const { erros } = csv.parseCsvDeProdutos(`${CABECALHO}\n;C1;;;"GRÃO; MOÍDO";KG;1;2;0;0;\nSAL;;;;"ABERTA;KG;;;;;`, { empresaId: EMPRESA });
    expect(erros.map((e) => e.linha)).toEqual([2, 3]);
    expect(csv.montarCsvDeErros(erros).split('\n')[1]).toBe('2;Nome obrigatório;;C1;;;"GRÃO; MOÍDO";KG;1;2;0;0;');
  });

  it('CSV5 — template e exportação preservam BOM e separador', () => {
    expect(csv.montarTemplateCsv().split('\n')[0]).toBe(CABECALHO);
    expect(csv.BOM_UTF8.charCodeAt(0)).toBe(0xfeff);
    const exportado = csv.montarCsvDeProdutos([{ nome_produto: 'A;B', unidade_medida: 'KG' }]);
    expect(exportado).toContain('"A;B"');
  });
});

// ── Marcas ────────────────────────────────────────────────────────────────

describe('MA — marcas', () => {
  it('MA1 — listagem da empresa via página keyset', async () => {
    marcas.listMarcasPage.mockResolvedValue({
      items: [{ id: 'a', empresa_id: EMPRESA }],
      next_cursor: null,
      has_more: false,
      total: 1,
      limit: 500,
    });
    expect(await marcaSvc.listarMarcasDaEmpresa(EMPRESA)).toEqual([{ id: 'a', empresa_id: EMPRESA }]);
    expect(marcas.listMarcasPage).toHaveBeenCalledWith(
      expect.objectContaining({ empresa_id: EMPRESA, limit: 500 }),
    );
  });

  it('MA2 — nome duplicado reprova por código', async () => {
    await expect(
      marcaSvc.criarMarca({ dados: { nome: ' nelore ' }, empresaId: EMPRESA, marcasDaEmpresa: [{ id: 'x', nome: 'NELORE' }] })
    ).rejects.toSatisfy((erro) => hasApiErrorCode(erro, API_ERROR_CODES.MARCA_NAME_CONFLICT));
  });

  it('MA3 — criação delega numeração ao backend (sem numero_marca no cliente)', async () => {
    marcas.createMarca.mockResolvedValue({ id: 'nova', numero_marca: '10' });
    await marcaSvc.criarMarca({ dados: { nome: 'ANGUS' }, empresaId: EMPRESA, marcasDaEmpresa: [] });
    expect(marcas.createMarca).toHaveBeenCalledWith(
      expect.objectContaining({ empresa_id: EMPRESA, nome: 'ANGUS' })
    );
    expect(marcas.createMarca.mock.calls[0][0]).not.toHaveProperty('numero_marca');
  });

  it('MA4 — exclusão múltipla devolve o que saiu e o que falhou', async () => {
    marcas.deleteMarca.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('x'));
    const r = await marcaSvc.excluirMarcas(['a', 'b']);
    expect(r.excluidas).toEqual(['a']);
    expect(r.falhas).toHaveLength(1);
  });
});

// ── Unidades de medida ────────────────────────────────────────────────────

describe('UM — unidades de medida', () => {
  it('UM1 — criação delega numeração ao backend nativo', async () => {
    unidades.createUnidade.mockResolvedValue({ id: 'u', numero_unidade: '6' });
    await unidadeSvc.criarUnidade({ sigla: 'KG', descricao: 'Quilo' });
    expect(unidades.createUnidade).toHaveBeenCalledWith({ sigla: 'KG', descricao: 'Quilo' });
    expect(unidades.createUnidade.mock.calls[0][0]).not.toHaveProperty('numero_unidade');
  });

  it('UM2 — legado sem numero_unidade reporta falha (numeração só na criação nativa)', async () => {
    const r = await unidadeSvc.numerarUnidadesSemNumero([{ id: 'a' }, { id: 'b', numero_unidade: '1' }]);
    expect(r.numeradas).toEqual([]);
    expect(r.falhas).toEqual(['a']);
    expect(unidades.updateUnidade).not.toHaveBeenCalled();
  });

  it('UM3 — produto que usa a sigla bloqueia a exclusão', async () => {
    unidades.listProdutosVinculados.mockResolvedValue([{ id: 'p1', unidade_medida: 'kg' }]);
    await expect(
      unidadeSvc.excluirUnidade('u1', { unidades: [{ id: 'u1', sigla: 'KG' }] })
    ).rejects.toSatisfy((erro) => hasApiErrorCode(erro, API_ERROR_CODES.UNIDADE_MEDIDA_DELETE_BLOCKED));
    expect(unidades.deleteUnidade).not.toHaveBeenCalled();
  });

  it('UM4 — as três dependências da tabela são consultadas', async () => {
    await unidadeSvc.excluirUnidade('u1', { unidades: [{ id: 'u1', sigla: 'KG' }] });
    expect(unidades.listProdutosVinculados).toHaveBeenCalled();
    expect(estoque.listTodasMovimentacoes).toHaveBeenCalled();
    expect(rebanho.listManejosTecnicos).toHaveBeenCalled();
    expect(unidades.deleteUnidade).toHaveBeenCalledWith('u1');
  });

  it('UM5 — exclusão múltipla devolve bloqueados com código', async () => {
    unidades.listProdutosVinculados.mockResolvedValue([{ unidade_medida: 'kg' }]);
    const r = await unidadeSvc.excluirUnidades(['u1', 'u2'], {
      unidades: [{ id: 'u1', sigla: 'KG' }, { id: 'u2', sigla: 'L' }],
    });
    expect(r.excluidas).toEqual(['u2']);
    expect(r.bloqueadas[0].code).toBe(API_ERROR_CODES.UNIDADE_MEDIDA_DELETE_BLOCKED);
  });
});

// ── Locais de estoque ─────────────────────────────────────────────────────

describe('LE — locais de estoque', () => {
  it('LE1 — criação repassa payload; numeração fica no backend nativo (P5.2)', async () => {
    estoque.createLocal.mockResolvedValue({ id: 'l' });
    await localSvc.criarLocal({ nome: 'GALPÃO' });
    expect(estoque.createLocal).toHaveBeenCalledWith({ nome: 'GALPÃO' });
  });

  it('LE2 — rename propaga para depósito, ponto de referência e cochos', async () => {
    const deposito = { id: 'd1', local_estoque_id: 'l1', categoria_ponto: 'DEPOSITO', coordenadas: { lat: 1, lng: 2 } };
    mapa.listPontosSuplementacao.mockResolvedValue([
      deposito,
      { id: 'c1', deposito_origem_id: 'd1' },
      { id: 'c2', deposito_origem_id: 'd1' },
    ]);
    mapa.listPontos.mockResolvedValue([{ id: 'r1', coordenadas: { lat: 1, lng: 2 } }]);
    estoque.updateLocal.mockResolvedValue({ id: 'l1', nome: 'NOVO' });

    const r = await localSvc.atualizarLocal({
      id: 'l1', dados: { nome: 'NOVO' }, locais: [{ id: 'l1', nome: 'VELHO' }],
    });

    expect(mapa.updatePontoSuplementacao).toHaveBeenCalledWith('d1', { nome_ponto: 'NOVO', local_estoque_nome: 'NOVO' });
    expect(mapa.updatePonto).toHaveBeenCalledWith('r1', { nome: 'NOVO' });
    expect(mapa.updatePontoSuplementacao).toHaveBeenCalledWith('c1', { deposito_origem_nome: 'NOVO' });
    expect(r.etapas).toEqual(['local', 'deposito', 'ponto_referencia', 'cochos:2']);
  });

  it('LE3 — sem mudança de nome, nada é propagado', async () => {
    estoque.updateLocal.mockResolvedValue({ id: 'l1' });
    await localSvc.atualizarLocal({ id: 'l1', dados: { capacidade: '10' }, locais: [{ id: 'l1', nome: 'VELHO' }] });
    expect(mapa.listPontosSuplementacao).not.toHaveBeenCalled();
  });

  /**
   * LE-P1 a LE-P6 (P1.4-R1).
   *
   * A P1.4 afirmava devolver as etapas concluídas, mas gravava `['local']` em
   * qualquer falha — mesmo com depósito e ponto de referência já atualizados. O
   * teste antigo provava só que `local` aparecia, que é o mínimo que sempre
   * apareceria. Agora o rastro é verificado etapa a etapa.
   */
  const renomear = () =>
    localSvc.atualizarLocal({ id: 'l1', dados: { nome: 'NOVO' }, locais: [{ id: 'l1', nome: 'VELHO' }] });

  const etapasDoErro = async () => {
    try {
      await renomear();
      throw new Error('esperava erro parcial');
    } catch (erro) {
      expect(hasApiErrorCode(erro, API_ERROR_CODES.LOCAL_ESTOQUE_PARTIAL_OPERATION)).toBe(true);
      return erro.details.etapas;
    }
  };

  const DEPOSITO = { id: 'd1', local_estoque_id: 'l1', categoria_ponto: 'DEPOSITO', coordenadas: { lat: 1, lng: 2 } };

  it('LE-P1 — falha antes do depósito registra apenas local', async () => {
    estoque.updateLocal.mockResolvedValue({ id: 'l1' });
    mapa.listPontosSuplementacao.mockRejectedValue(new Error('rede'));

    expect(await etapasDoErro()).toEqual(['local']);
  });

  it('LE-P2 — falha depois do depósito registra local e deposito', async () => {
    estoque.updateLocal.mockResolvedValue({ id: 'l1' });
    mapa.listPontosSuplementacao.mockResolvedValue([DEPOSITO]);
    mapa.updatePontoSuplementacao.mockResolvedValue({});
    mapa.listPontos.mockRejectedValue(new Error('rede'));

    expect(await etapasDoErro()).toEqual(['local', 'deposito']);
  });

  it('LE-P3 — falha depois do ponto de referência registra as três etapas', async () => {
    estoque.updateLocal.mockResolvedValue({ id: 'l1' });
    mapa.listPontosSuplementacao.mockResolvedValue([DEPOSITO, { id: 'c1', deposito_origem_id: 'd1' }]);
    mapa.listPontos.mockResolvedValue([{ id: 'r1', coordenadas: { lat: 1, lng: 2 } }]);
    mapa.updatePonto.mockResolvedValue({});
    // O depósito passa; o primeiro cocho falha.
    mapa.updatePontoSuplementacao
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error('rede'));

    expect(await etapasDoErro()).toEqual(['local', 'deposito', 'ponto_referencia']);
  });

  it('LE-P4 — falha no segundo cocho registra somente o primeiro como concluído', async () => {
    estoque.updateLocal.mockResolvedValue({ id: 'l1' });
    mapa.listPontosSuplementacao.mockResolvedValue([
      DEPOSITO,
      { id: 'c1', deposito_origem_id: 'd1' },
      { id: 'c2', deposito_origem_id: 'd1' },
      { id: 'c3', deposito_origem_id: 'd1' },
    ]);
    mapa.listPontos.mockResolvedValue([{ id: 'r1', coordenadas: { lat: 1, lng: 2 } }]);
    mapa.updatePonto.mockResolvedValue({});
    mapa.updatePontoSuplementacao
      .mockResolvedValueOnce({}) // depósito
      .mockResolvedValueOnce({}) // cocho 1
      .mockRejectedValueOnce(new Error('rede')); // cocho 2

    const etapas = await etapasDoErro();
    expect(etapas).toEqual(['local', 'deposito', 'ponto_referencia', 'cochos:1']);
    // O rastro não pode afirmar que os três cochos terminaram.
    expect(etapas).not.toContain('cochos:3');
  });

  it('LE-P5 — sucesso completo preserva todas as etapas, incluindo local', async () => {
    mapa.listPontosSuplementacao.mockResolvedValue([
      DEPOSITO,
      { id: 'c1', deposito_origem_id: 'd1' },
      { id: 'c2', deposito_origem_id: 'd1' },
    ]);
    mapa.listPontos.mockResolvedValue([{ id: 'r1', coordenadas: { lat: 1, lng: 2 } }]);
    estoque.updateLocal.mockResolvedValue({ id: 'l1', nome: 'NOVO' });

    const r = await renomear();
    expect(r.etapas).toEqual(['local', 'deposito', 'ponto_referencia', 'cochos:2']);
  });

  it('LE-P6 — erro parcial não é sucesso: a operação rejeita, então a tela não festeja', async () => {
    estoque.updateLocal.mockResolvedValue({ id: 'l1' });
    mapa.listPontosSuplementacao.mockResolvedValue([DEPOSITO]);
    mapa.updatePontoSuplementacao.mockRejectedValue(new Error('rede'));

    await expect(renomear()).rejects.toSatisfy(
      (erro) => hasApiErrorCode(erro, API_ERROR_CODES.LOCAL_ESTOQUE_PARTIAL_OPERATION)
    );
    // A causa crua fica em `cause`, que não é enumerável e nunca é exibida.
    await renomear().catch((erro) => {
      expect(Object.keys(erro)).not.toContain('cause');
      expect(erro.message).toBe('A operação foi concluída apenas em parte. Confira os dados antes de repetir.');
    });
  });

  it('LE5 — as quatro travas de exclusão bloqueiam', async () => {
    const casos = [
      ['deposito_do_mapa', { pontos: [{ local_estoque_id: 'l1', categoria_ponto: 'DEPOSITO' }] }],
      ['produtos_vinculados', { prods: [{ local_estoque: 'GALPÃO' }] }],
      ['movimentacoes_vinculadas', { movs: [{ local_estoque_origem: 'l1' }] }],
      ['saldo_em_estoque', { lotes: [{ local_estoque_id: 'l1', quantidade_disponivel: 5 }] }],
    ];

    for (const [motivo, dados] of casos) {
      vi.clearAllMocks();
      produtos.listProdutos.mockResolvedValue(dados.prods || []);
      estoque.listTodasMovimentacoes.mockResolvedValue(dados.movs || []);
      estoque.listLotesNota.mockResolvedValue(dados.lotes || []);
      mapa.listPontosSuplementacao.mockResolvedValue(dados.pontos || []);

      const r = await localSvc.excluirLocais(['l1'], { locais: [{ id: 'l1', nome: 'GALPÃO' }] });
      expect(r.excluidos, motivo).toEqual([]);
      expect(r.bloqueados[0].motivo, motivo).toBe(motivo);
      expect(r.bloqueados[0].code, motivo).toBe(API_ERROR_CODES.LOCAL_ESTOQUE_DELETE_BLOCKED);
      expect(estoque.deleteLocal, motivo).not.toHaveBeenCalled();
    }
  });

  it('LE6 — sem vínculo, exclui', async () => {
    const r = await localSvc.excluirLocais(['l1'], { locais: [{ id: 'l1', nome: 'GALPÃO' }] });
    expect(r.excluidos).toEqual(['l1']);
    expect(estoque.deleteLocal).toHaveBeenCalledWith('l1');
  });
});

// ── Tarefas ───────────────────────────────────────────────────────────────

describe('TA — grupos e tipos de tarefa', () => {
  it('TA1 — update propaga referências com nome de entidade fechado', async () => {
    tarefas.updateGrupo.mockResolvedValue({ id: 'g1', nome_grupo: 'NOVO' });
    await tarefaSvc.atualizarGrupo({ id: 'g1', dados: { nome_grupo: 'NOVO' }, oldData: { nome_grupo: 'VELHO' } });
    expect(tarefas.sincronizarReferenciasTarefa).toHaveBeenCalledWith({
      entidade: 'GrupoAtividade', data: { id: 'g1', nome_grupo: 'NOVO' }, oldData: { nome_grupo: 'VELHO' },
    });
  });

  it('TA2 — grupo com tipo vinculado é bloqueado, e o resultado é parcial', async () => {
    tarefas.listTipos.mockResolvedValue([{ id: 't1', grupo_atividade_id: 'g1' }]);
    const r = await tarefaSvc.excluirGrupos(['g1', 'g2'], { grupos: [{ id: 'g1' }, { id: 'g2' }] });
    expect(r.excluidos).toEqual(['g2']);
    expect(r.bloqueados[0]).toEqual({ id: 'g1', code: API_ERROR_CODES.GRUPO_ATIVIDADE_DELETE_BLOCKED });
    expect(tarefas.deleteGrupo).toHaveBeenCalledTimes(1);
  });

  it('TA3 — tipo com lançamento vinculado é bloqueado', async () => {
    tarefas.listLancamentos.mockResolvedValue([{ id: 'l1', tipo_tarefa_id: 't1' }]);
    const r = await tarefaSvc.excluirTipos(['t1'], { tipos: [{ id: 't1' }] });
    expect(r.excluidos).toEqual([]);
    expect(r.bloqueados[0].code).toBe(API_ERROR_CODES.TIPO_TAREFA_DELETE_BLOCKED);
  });

  it('TA4 — ATIVIDADES-A: grupo com tipo de atividade é bloqueado', async () => {
    tarefas.listTiposAtividade.mockResolvedValue([{ id: 'ta1', grupo_atividade_id: 'g1' }]);
    const r = await tarefaSvc.excluirGrupos(['g1'], { grupos: [{ id: 'g1' }] });
    expect(r.excluidos).toEqual([]);
    expect(r.bloqueados[0].code).toBe(API_ERROR_CODES.GRUPO_ATIVIDADE_DELETE_BLOCKED);
  });

  it('TA5 — ATIVIDADES-A: tipo de atividade ligado a tipo de tarefa é bloqueado; o resto sai, sem sincronizar referências', async () => {
    tarefas.listTipos.mockResolvedValue([{ id: 't1', tipo_atividade_id: 'ta1' }]);
    const r = await tarefaSvc.excluirTiposAtividade(['ta1', 'ta2'], { tiposAtividade: [{ id: 'ta1' }, { id: 'ta2' }] });
    expect(r.excluidos).toEqual(['ta2']);
    expect(r.bloqueados[0]).toEqual({ id: 'ta1', code: API_ERROR_CODES.TIPO_ATIVIDADE_DELETE_BLOCKED });
    expect(tarefas.deleteTipoAtividade).toHaveBeenCalledTimes(1);
    await tarefaSvc.atualizarTipoAtividade({ id: 'ta2', dados: { nome: 'ROÇADA' } });
    expect(tarefas.updateTipoAtividade).toHaveBeenCalledWith('ta2', { nome: 'ROÇADA' });
    expect(tarefas.sincronizarReferenciasTarefa).not.toHaveBeenCalled();
  });

  it('TA6 — ATIVIDADES-B: modelo de processo sai sem conferir dependências (as etapas vão junto); a falha do servidor fica com o código', async () => {
    tarefas.deleteModeloProcesso.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new ApiError(API_ERROR_CODES.MODELO_PROCESSO_NOT_FOUND));
    const r = await tarefaSvc.excluirModelosProcesso(['mp1', 'mp2'], { modelosProcesso: [{ id: 'mp1' }, { id: 'mp2' }] });
    expect(r.excluidos).toEqual(['mp1']);
    expect(r.bloqueados).toEqual([{ id: 'mp2', code: API_ERROR_CODES.MODELO_PROCESSO_NOT_FOUND }]);
    expect(tarefas.listTipos).not.toHaveBeenCalled();
    await tarefaSvc.atualizarModeloProcesso({ id: 'mp1', dados: { nome: 'REFORMA' } });
    expect(tarefas.updateModeloProcesso).toHaveBeenCalledWith('mp1', { nome: 'REFORMA' });
  });

  it('TA7 — ATIVIDADES-C: processo sai sem conferir dependências; editar, cancelar e listar vão à porta com a fazenda', async () => {
    tarefas.deleteProcessoArea.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new ApiError(API_ERROR_CODES.PROCESSO_AREA_NOT_FOUND));
    const r = await tarefaSvc.excluirProcessosArea(['pa1', 'pa2'], { processos: [{ id: 'pa1' }, { id: 'pa2' }] });
    expect(r.excluidos).toEqual(['pa1']);
    expect(r.bloqueados).toEqual([{ id: 'pa2', code: API_ERROR_CODES.PROCESSO_AREA_NOT_FOUND }]);
    await tarefaSvc.listarProcessosArea(EMPRESA);
    expect(tarefas.listProcessosArea).toHaveBeenCalledWith(EMPRESA);
    await tarefaSvc.atualizarProcessoArea({ id: 'pa1', dados: { data_inicio: '2027-01-05' } });
    expect(tarefas.updateProcessoArea).toHaveBeenCalledWith('pa1', { data_inicio: '2027-01-05' });
    await tarefaSvc.cancelarProcesso({ id: 'pa1', motivo: 'CHUVA' });
    expect(tarefas.cancelarProcessoArea).toHaveBeenCalledWith('pa1', 'CHUVA');
  });

});

// ── Sessão, permissões e ícones ───────────────────────────────────────────

describe('SE — sessão e permissões', () => {
  it('SE1 — usuário online é persistido para uso offline', async () => {
    session.getCurrentUser.mockResolvedValue({ email: 'a@b.c' });
    expect(await sessionSvc.getCurrentUser()).toEqual({ email: 'a@b.c' });
    expect(JSON.parse(localStorage.getItem('offline_current_user'))).toEqual({ email: 'a@b.c' });
  });

  it('SE2 — falha cai no último usuário conhecido', async () => {
    localStorage.setItem('offline_current_user', JSON.stringify({ email: 'cache@local' }));
    session.getCurrentUser.mockRejectedValue(new Error('sem rede'));
    expect(await sessionSvc.getCurrentUser()).toEqual({ email: 'cache@local' });
  });

  /**
   * A classificação saiu daqui na P1.4-R1: o service recebe o veredito pronto da
   * API e não inspeciona `status` nem `cause` de erro nenhum. O que resta de
   * política local é persistir o usuário para uso offline — e **não** cair no
   * cache quando a sessão falha.
   */
  it('SE3 — verificarAutenticacao repassa o veredito e não cai no cache', async () => {
    localStorage.setItem('offline_current_user', JSON.stringify({ email: 'cache@local' }));
    session.verificarSessao.mockResolvedValue({ autenticado: false, usuario: null, precisaAutenticar: true });

    expect(await sessionSvc.verificarAutenticacao()).toEqual({
      autenticado: false, usuario: null, precisaAutenticar: true,
    });
    // O cache continua lá, mas não foi usado para fingir sessão.
    expect(JSON.parse(localStorage.getItem('offline_current_user'))).toEqual({ email: 'cache@local' });
  });

  it('SE4 — veredito sem pedido de login é repassado como veio', async () => {
    session.verificarSessao.mockResolvedValue({ autenticado: false, usuario: null, precisaAutenticar: false });
    expect((await sessionSvc.verificarAutenticacao()).precisaAutenticar).toBe(false);
    expect(session.getCurrentUser).not.toHaveBeenCalled();
  });

  it('SE4b — sessão válida persiste o usuário para uso offline', async () => {
    session.verificarSessao.mockResolvedValue({
      autenticado: true, usuario: { email: 'a@b.c' }, precisaAutenticar: false,
    });
    await sessionSvc.verificarAutenticacao();
    expect(JSON.parse(localStorage.getItem('offline_current_user'))).toEqual({ email: 'a@b.c' });
  });

  it('SE5 — logout encerra a sessão NATIVA e limpa o usuário offline', () => {
    // Reescrito na P4.0. Antes, este caso exigia `encerrarSessao(url)` chamando
    // o logout da Base44 com URL de retorno. Esse caminho não existe mais: quem
    // encerra a sessão do usuário é a camada nativa, e o token do SDK **não
    // deve** ser descartado — ele chega uma única vez pela query string, e
    // limpá-lo deixaria o próximo login com sessão MAIKE válida e provider de
    // dados morto.
    localStorage.setItem('offline_current_user', JSON.stringify({ email: 'a@b.c' }));

    sessionSvc.sairDaSessaoNativa();

    expect(session.logoutNativo).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('offline_current_user')).toBe(null);
  });

  it('SE6 — admin só pelo papel da fazenda vindo do servidor; is_admin não é autoridade (D-PROD-77)', () => {
    expect(sessionSvc.ehAdministrador({ administrador_fazenda: true })).toBe(true);
    expect(sessionSvc.ehAdministrador({ administrador_fazenda: false }, { is_admin: true })).toBe(false);
    expect(sessionSvc.ehAdministrador({ role: 'admin' })).toBe(false);
    expect(sessionSvc.ehAdministrador(null)).toBe(false);
  });

  it('SE7 — permissão nova carrega os cinco campos e o nome do usuário', async () => {
    session.createPermissao.mockResolvedValue({ id: 'perm' });
    await sessionSvc.salvarPermissao({
      dados: {
        user_email: 'a@b.c', modulos_permitidos: ['mapa'], permissoes_telas: ['x'],
        mobile_menu_ids: ['m'], is_admin: true, mapa_geral_permissoes: { editar: true },
      },
      permissoes: [], usuarios: [{ id: 'u1', email: 'a@b.c' }],
      userNome: 'ANA', nomeAtualUsuario: 'ANTIGA',
    });

    expect(session.updateUsuario).toHaveBeenCalledWith('u1', { nome: 'ANA' });
    expect(session.createPermissao).toHaveBeenCalledWith({
      user_email: 'a@b.c', user_nome: 'ANA', modulos_permitidos: ['mapa'], permissoes_telas: ['x'],
      mobile_menu_ids: ['m'], is_admin: true, mapa_geral_permissoes: { editar: true },
    });
  });

  it('SE8 — permissão existente é atualizada, não duplicada', async () => {
    session.updatePermissao.mockResolvedValue({ id: 'p1' });
    await sessionSvc.salvarPermissao({
      dados: { user_email: 'a@b.c' }, permissoes: [{ id: 'p1', user_email: 'a@b.c' }],
      usuarios: [], userNome: 'ANA', nomeAtualUsuario: 'ANA',
    });
    expect(session.updatePermissao).toHaveBeenCalledWith('p1', expect.objectContaining({ user_nome: 'ANA' }));
    expect(session.createPermissao).not.toHaveBeenCalled();
    expect(session.updateUsuario).not.toHaveBeenCalled();
  });

  it('SE9 — remover a própria permissão é bloqueado por código', async () => {
    await expect(
      sessionSvc.removerPermissao({
        userEmail: 'eu@x.com', permissoes: [{ id: 'p1', user_email: 'eu@x.com' }], emailDoUsuarioAtual: 'eu@x.com',
      })
    ).rejects.toSatisfy((erro) => hasApiErrorCode(erro, API_ERROR_CODES.PERMISSAO_SELF_DELETE_BLOCKED));
    expect(session.deletePermissao).not.toHaveBeenCalled();
  });

  it('SE10 — remover permissão de outro usuário funciona', async () => {
    const r = await sessionSvc.removerPermissao({
      userEmail: 'outro@x.com', permissoes: [{ id: 'p2', user_email: 'outro@x.com' }], emailDoUsuarioAtual: 'eu@x.com',
    });
    expect(r).toEqual({ removida: true });
    expect(session.deletePermissao).toHaveBeenCalledWith('p2');
  });
});

describe('IC/AR — ícones e upload', () => {
  it('IC1 — a listagem esconde inativos e a exclusão é lógica', async () => {
    mapa.listIcones.mockResolvedValue([{ id: 'a', ativo: true }, { id: 'b', ativo: false }, { id: 'c' }]);
    expect((await iconeSvc.listarIconesAtivos()).map((i) => i.id)).toEqual(['a', 'c']);

    await iconeSvc.desativarIcone('a');
    expect(mapa.updateIcone).toHaveBeenCalledWith('a', { ativo: false });
  });

  it('IC2 — criar marca o ícone como ativo e preserva a query key', async () => {
    await iconeSvc.criarIcone({ tipo_entidade: 'LOTE' });
    expect(mapa.createIcone).toHaveBeenCalledWith({ tipo_entidade: 'LOTE', ativo: true });
    expect(iconeSvc.ICONES_QUERY_KEY).toEqual(['configuracao-icones-global']);
    expect(iconeSvc.CATEGORIA_MISTO).toBe('MISTO');
  });

  it('AR1 — upload devolve a URL', async () => {
    arquivos.uploadArquivo.mockResolvedValue({ file_url: 'https://x/y.png' });
    expect(await arquivoSvc.enviarArquivo(new Blob(['x']))).toBe('https://x/y.png');
  });

  it('AR2 — upload sem file_url é falha, mesmo sem erro do provider', async () => {
    arquivos.uploadArquivo.mockResolvedValue({});
    await expect(arquivoSvc.enviarArquivo(new Blob(['x']))).rejects.toSatisfy(
      (erro) => hasApiErrorCode(erro, API_ERROR_CODES.OPERATION_FAILED)
    );
  });

  it('AR3 — sem arquivo, argumento inválido', async () => {
    await expect(arquivoSvc.enviarArquivo(null)).rejects.toSatisfy(
      (erro) => hasApiErrorCode(erro, API_ERROR_CODES.INVALID_ARGUMENT)
    );
    expect(arquivos.uploadArquivo).not.toHaveBeenCalled();
  });
});

// ── DBT-25 ────────────────────────────────────────────────────────────────

describe('DEC — leitura de decimal pt-BR (DBT-25)', () => {
  it('DEC1 — vírgula e ponto valem como separador decimal', () => {
    expect(parseDecimalPtBR('12,5')).toBe(12.5);
    expect(parseDecimalPtBR('12.5')).toBe(12.5);
    expect(parseDecimalPtBR(12.5)).toBe(12.5);
  });

  it('DEC2 — com vírgula presente, o ponto é separador de milhar', () => {
    expect(parseDecimalPtBR('1.234,56')).toBe(1234.56);
    expect(parseDecimalPtBR('1.234.567,89')).toBe(1234567.89);
  });

  it('DEC3 — campo opcional em branco vira null, nunca NaN', () => {
    for (const vazio of ['', '   ', null, undefined]) {
      expect(parseDecimalPtBR(vazio)).toBe(null);
    }
    expect(parseDecimalPtBR('abc')).toBe(null);
    expect(Number.isNaN(parseDecimalPtBR('abc'))).toBe(false);
  });

  it('DEC4 — inteiro trunca depois de ler', () => {
    expect(parseInteiroPtBR('12,9')).toBe(12);
    expect(parseInteiroPtBR('1.200,0')).toBe(1200);
    expect(parseInteiroPtBR('')).toBe(null);
  });
});
