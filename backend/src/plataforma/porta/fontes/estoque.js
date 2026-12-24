/** Fontes do Estoque. Permissão: a consulta do Estoque (`sup-estoque`). */
import { lerReposicao } from '../../../modules/estoqueConsulta/estoqueReposicao.js';

const VER = /** @type {Array<[string, string]>} */ ([['ESTOQUE', 'visualizar']]);

/** Só o que está valendo: sai o movimento excluído ('Estornada') e o lançamento interno que o desfez ('estorno_*'). */
const VALENDO = Object.freeze({ status: 'Ativa', OR: [{ tipo_detalhado: null }, { NOT: { tipo_detalhado: { startsWith: 'estorno_' } } }] });

/** O estoque é guardado em quilo ou em litro: produto em saco tem o saldo em quilo (a regra única de `unidadeEstoqueEfetiva`). */
export const UNIDADE_DO_ESTOQUE = Object.freeze({ valores: Object.freeze({ L: 'L' }), outros: 'KG' });

export const FONTES_ESTOQUE = [
  {
    id: 'estoque.movimentos', modulo: 'estoque', nome: 'Movimentos do estoque', versao: 1, natureza: 'fato', data: 'data',
    descricao: 'Entradas e saídas do estoque que estão valendo, por produto e depósito. Movimento excluído e o estorno dele não entram.',
    modelo: 'MovimentacaoEstoque', abre: { numero: 'numero_movimentacao' }, exige: VER, filtro_base: VALENDO,
    campos: [
      { id: 'data', nome: 'Data', tipo: 'data', caminho: 'data_movimentacao' },
      { id: 'tipo', nome: 'Entrada ou saída', tipo: 'opcao', opcoes: ['Entrada', 'Saída'], caminho: 'tipo_movimentacao' },
      { id: 'origem', nome: 'Origem', tipo: 'texto', caminho: 'origem_sistema' },
      { id: 'detalhe', nome: 'Detalhe do tipo', tipo: 'texto', caminho: 'tipo_detalhado' },
      { id: 'motivo', nome: 'Motivo', tipo: 'texto', caminho: 'motivo_movimentacao' },
      { id: 'documento', nome: 'Documento', tipo: 'texto', caminho: 'numero_documento' },
      { id: 'produto_id', nome: 'Produto (código interno)', tipo: 'texto', cadastro: 'produto', caminho: 'produto_id' },
      { id: 'produto', nome: 'Produto', tipo: 'texto', caminho: 'produto_nome' },
      { id: 'categoria', nome: 'Categoria do produto', tipo: 'texto', caminho: 'produto_categoria' },
      { id: 'quantidade', nome: 'Quantidade', tipo: 'decimal', casas: 4, unidade_de: 'unidade', caminho: 'quantidade' },
      { id: 'unidade', nome: 'Unidade', tipo: 'texto', caminho: 'unidade_medida' },
      { id: 'valor', nome: 'Valor', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', caminho: 'valor_total' },
      { id: 'fornecedor', nome: 'Fornecedor', tipo: 'texto', caminho: 'fornecedor_nome' },
      { id: 'area', nome: 'Pasto', tipo: 'texto', caminho: 'area_vinculada_nome' },
      { id: 'centro_custo', nome: 'Centro de custo', tipo: 'texto', caminho: 'centro_custo_nome' },
    ],
  },
  {
    id: 'estoque.camadas', modulo: 'estoque', nome: 'Saldo do estoque por lote', versao: 1, natureza: 'retrato',
    descricao: 'O que há agora em cada depósito, por produto e lote, com o custo de cada lote. É a mesma base do Saldo do Estoque.',
    modelo: 'EstoqueLoteNota', abre: { tipo: 'MovimentacaoEstoque', id: 'movimentacao_entrada_id' }, exige: VER, filtro_base: { status: { in: ['Disponivel', 'Esgotado'] }, quantidade_disponivel: { not: 0 } },
    campos: [
      { id: 'produto_id', nome: 'Produto (código interno)', tipo: 'texto', cadastro: 'produto', caminho: 'produto_id' },
      { id: 'produto', nome: 'Produto', tipo: 'texto', caminho: 'produto_nome' },
      { id: 'categoria', nome: 'Categoria do produto', tipo: 'texto', busca: { modelo: 'Produto', por: 'produto_id', caminho: 'categoria' } },
      { id: 'local_id', nome: 'Depósito (código interno)', tipo: 'texto', cadastro: 'local_estoque', caminho: 'local_estoque_id' },
      { id: 'local', nome: 'Depósito', tipo: 'texto', caminho: 'local_estoque_nome' },
      { id: 'lote', nome: 'Lote do fabricante', tipo: 'texto', caminho: 'lote_fabricante' },
      { id: 'validade', nome: 'Validade', tipo: 'data', adiante: true, caminho: 'data_validade' },
      { id: 'documento', nome: 'Documento', tipo: 'texto', caminho: 'numero_documento' },
      { id: 'quantidade', nome: 'Saldo', tipo: 'decimal', casas: 4, unidade_de: 'unidade', caminho: 'quantidade_disponivel' },
      { id: 'unidade', nome: 'Unidade', tipo: 'opcao', opcoes: ['KG', 'L'], converte: UNIDADE_DO_ESTOQUE, busca: { modelo: 'Produto', por: 'produto_id', caminho: 'unidade_principal_estoque' } },
      { id: 'custo_unitario', nome: 'Custo unitário', tipo: 'decimal', casas: 8, grandeza: 'dinheiro', caminho: 'custo_unitario' },
      {
        id: 'valor', nome: 'Valor em estoque', tipo: 'decimal', casas: 4, grandeza: 'dinheiro',
        conta: { op: 'multiplicar', args: [{ campo: 'quantidade' }, { campo: 'custo_unitario' }] },
      },
    ],
  },
  {
    id: 'estoque.reposicao', modulo: 'estoque', nome: 'Ponto de reposição por depósito', versao: 1, natureza: 'retrato',
    descricao: 'Os produtos com ponto de reposição, em cada depósito, com o saldo de agora e quanto falta repor.',
    exige: VER, chave: ['produto_id', 'local_id'],
    ler: async ({ tx, clienteId, empresaId, recorte, limite }) => (await lerReposicao(tx, { clienteId, empresaId, produtoId: recorte.produto_id, localId: recorte.local_id, limite })).map((l) => ({
      produto_id: l.produto_id, produto: l.produto_nome, local_id: l.local_estoque_id, local: l.local_nome, unidade: UNIDADE_DO_ESTOQUE.valores[l.unidade] ?? UNIDADE_DO_ESTOQUE.outros,
      saldo: l.saldo, ponto: l.ponto_reposicao, maximo: l.estoque_maximo, repor: l.repor, pede_reposicao: l.pede_reposicao,
    })),
    campos: [
      { id: 'produto_id', nome: 'Produto (código interno)', tipo: 'texto', cadastro: 'produto' },
      { id: 'produto', nome: 'Produto', tipo: 'texto' },
      { id: 'local_id', nome: 'Depósito (código interno)', tipo: 'texto', cadastro: 'local_estoque' },
      { id: 'local', nome: 'Depósito', tipo: 'texto' },
      { id: 'unidade', nome: 'Unidade', tipo: 'opcao', opcoes: ['KG', 'L'] },
      { id: 'saldo', nome: 'Saldo', tipo: 'decimal', casas: 4, unidade_de: 'unidade' },
      { id: 'ponto', nome: 'Ponto de reposição', tipo: 'decimal', casas: 4, unidade_de: 'unidade' },
      { id: 'maximo', nome: 'Estoque máximo', tipo: 'decimal', casas: 4, unidade_de: 'unidade' },
      { id: 'repor', nome: 'Quanto repor', tipo: 'decimal', casas: 4, unidade_de: 'unidade' },
      { id: 'pede_reposicao', nome: 'Pede reposição', tipo: 'booleano' },
    ],
  },
];
