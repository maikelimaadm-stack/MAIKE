/**
 * Fontes do Financeiro. Permissão: ver os Lançamentos financeiros. Sem banco, conciliação, DRE nem plano de contas.
 * Parceiro, produto e depósito vão pelo nome de hoje (D-PROD-861): mudar o nome não divide o total em dois.
 */
import { lerRateios } from '../rateiosFinanceiros.js';

const VER = /** @type {Array<[string, string]>} */ ([['LANCAMENTOS_FINANCEIROS', 'visualizar']]);
const DIRECOES = Object.freeze(['PAGAR', 'RECEBER']);

export const FONTES_FINANCEIRO = [
  {
    id: 'financeiro.titulos', modulo: 'financeiro', nome: 'Contas a pagar e a receber', versao: 1, natureza: 'fato', data: 'vencimento',
    descricao: 'Parcelas dos lançamentos confirmados, pelo vencimento. Rascunho, cancelado e excluído não entram.',
    modelo: 'TituloFinanceiro', abre: { tipo: 'OperacaoFinanceira', id: 'operacao_id', numero: 'operacao.numero' }, exige: VER,
    filtro_base: { status: { in: ['ABERTO', 'PARCIAL', 'QUITADO'] }, operacao: { is: { status: 'CONFIRMADO', excluido_em: null, retificado_em: null } } },
    campos: [
      { id: 'vencimento', nome: 'Vencimento', tipo: 'data', adiante: true, caminho: 'vencimento' },
      { id: 'direcao', nome: 'Pagar ou receber', tipo: 'opcao', opcoes: DIRECOES, caminho: 'direcao' },
      { id: 'situacao', nome: 'Situação', tipo: 'opcao', opcoes: ['ABERTO', 'PARCIAL', 'QUITADO'], caminho: 'status' },
      { id: 'lancamento', nome: 'Número do lançamento', tipo: 'texto', caminho: 'operacao.numero' },
      { id: 'parceiro', nome: 'Parceiro', tipo: 'texto', caminho: 'operacao.parceiro.nome' },
      { id: 'parceiro_id', nome: 'Parceiro (código interno)', tipo: 'texto', interno: true, alvo: 'parceiro', caminho: 'parceiro_id' },
      { id: 'descricao', nome: 'Descrição', tipo: 'texto', caminho: 'operacao.descricao' },
      { id: 'documento', nome: 'Documento', tipo: 'texto', caminho: 'operacao.documento_referencia' },
      { id: 'emissao', nome: 'Emissão', tipo: 'data', caminho: 'operacao.data_emissao' },
      { id: 'parcela', nome: 'Parcela', tipo: 'inteiro', caminho: 'numero_parcela' },
      { id: 'moeda', nome: 'Moeda', tipo: 'texto', caminho: 'moeda' },
      { id: 'valor', nome: 'Valor', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda', caminho: 'valor' },
      { id: 'liquidado', nome: 'Já pago ou recebido', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda', caminho: 'valor_liquidado' },
      {
        id: 'saldo', nome: 'Falta pagar ou receber', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda',
        conta: { op: 'subtrair', args: [{ campo: 'valor' }, { campo: 'liquidado' }] },
      },
    ],
  },
  {
    id: 'financeiro.baixas', modulo: 'financeiro', nome: 'Pagamentos e recebimentos', versao: 1, natureza: 'fato', data: 'data',
    descricao: 'Baixas registradas nos títulos, pela data do pagamento. Baixa estornada não entra.',
    modelo: 'LiquidacaoFinanceira', abre: { tipo: 'OperacaoFinanceira', id: 'titulo.operacao_id', numero: 'titulo.operacao.numero' }, exige: VER,
    filtro_base: { estornos: { none: {} }, titulo: { is: { operacao: { is: { status: 'CONFIRMADO', excluido_em: null, retificado_em: null } } } } },
    campos: [
      { id: 'data', nome: 'Data', tipo: 'data', caminho: 'data' },
      { id: 'direcao', nome: 'Pagamento ou recebimento', tipo: 'opcao', opcoes: DIRECOES, caminho: 'titulo.direcao' },
      { id: 'forma', nome: 'Forma', tipo: 'texto', caminho: 'metodo' },
      { id: 'parceiro', nome: 'Parceiro', tipo: 'texto', caminho: 'titulo.operacao.parceiro.nome' },
      { id: 'parceiro_id', nome: 'Parceiro (código interno)', tipo: 'texto', interno: true, alvo: 'parceiro', caminho: 'titulo.parceiro_id' },
      { id: 'lancamento', nome: 'Número do lançamento', tipo: 'texto', caminho: 'titulo.operacao.numero' },
      { id: 'moeda', nome: 'Moeda', tipo: 'texto', caminho: 'titulo.moeda' },
      { id: 'valor', nome: 'Valor', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda', caminho: 'valor' },
    ],
  },
  {
    id: 'financeiro.itens', modulo: 'financeiro', nome: 'Itens comprados e vendidos', versao: 1, natureza: 'fato', data: 'emissao',
    descricao: 'Cada produto ou serviço dos lançamentos confirmados, com quantidade, preço e valor já com desconto, acréscimo e as despesas cobradas no documento. Pela data de emissão.',
    modelo: 'OperacaoFinanceiraItem', abre: { tipo: 'OperacaoFinanceira', id: 'operacao_id', numero: 'operacao.numero' }, exige: VER,
    filtro_base: { operacao: { is: { status: 'CONFIRMADO', excluido_em: null, retificado_em: null } } },
    campos: [
      { id: 'emissao', nome: 'Emissão', tipo: 'data', caminho: 'operacao.data_emissao' },
      { id: 'direcao', nome: 'Compra ou venda', tipo: 'opcao', opcoes: ['COMPRA', 'VENDA'], converte: { valores: { PAGAR: 'COMPRA', RECEBER: 'VENDA' }, outros: 'VENDA' }, caminho: 'operacao.direcao' },
      { id: 'produto_id', nome: 'Produto (código interno)', tipo: 'texto', cadastro: 'produto', caminho: 'produto_id' },
      { id: 'item', nome: 'Produto ou serviço', tipo: 'texto', caminho: 'produto.nome_produto', senao: 'descricao' },
      { id: 'parceiro', nome: 'Parceiro', tipo: 'texto', caminho: 'operacao.parceiro.nome' },
      { id: 'lancamento', nome: 'Número do lançamento', tipo: 'texto', caminho: 'operacao.numero' },
      { id: 'documento', nome: 'Documento', tipo: 'texto', caminho: 'operacao.documento_referencia' },
      { id: 'local', nome: 'Depósito', tipo: 'texto', caminho: 'localEstoque.nome' },
      { id: 'quantidade', nome: 'Quantidade', tipo: 'decimal', casas: 4, unidade_de: 'unidade', caminho: 'quantidade' },
      { id: 'unidade', nome: 'Unidade', tipo: 'texto', caminho: 'unidade' },
      { id: 'moeda', nome: 'Moeda', tipo: 'texto', caminho: 'operacao.moeda' },
      { id: 'valor_unitario', nome: 'Preço unitário', tipo: 'decimal', casas: 6, grandeza: 'dinheiro', unidade_de: 'moeda', pesa: 'quantidade', caminho: 'valor_unitario' },
      { id: 'valor', nome: 'Valor', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda', caminho: 'valor_liquido' },
    ],
  },
  {
    id: 'financeiro.por_natureza', modulo: 'financeiro', nome: 'Gastos e receitas por natureza', versao: 1, natureza: 'fato', data: 'emissao',
    descricao: 'Os lançamentos confirmados, divididos por natureza, centro de custo e centro de resultado. Pela data de emissão, pago ou não.',
    ler: lerRateios, por_registro: true, registro: 'OperacaoFinanceira', chave: ['parte_id'], exige: VER,
    campos: [
      { id: 'emissao', nome: 'Emissão', tipo: 'data' },
      { id: 'direcao', nome: 'Gasto ou receita', tipo: 'opcao', opcoes: ['GASTO', 'RECEITA'] },
      { id: 'natureza', nome: 'Natureza', tipo: 'texto' },
      { id: 'grupo', nome: 'Natureza, 1º nível', tipo: 'texto' },
      { id: 'subgrupo', nome: 'Natureza, 2º nível', tipo: 'texto' },
      { id: 'centro_custo', nome: 'Centro de custo', tipo: 'texto' },
      { id: 'centro_resultado', nome: 'Centro de resultado', tipo: 'texto' },
      { id: 'parceiro', nome: 'Parceiro', tipo: 'texto' },
      { id: 'item', nome: 'Produto ou serviço (quando dividido por item)', tipo: 'texto' },
      { id: 'lancamento', nome: 'Número do lançamento', tipo: 'texto' },
      { id: 'descricao', nome: 'Descrição', tipo: 'texto' },
      { id: 'moeda', nome: 'Moeda', tipo: 'texto' },
      { id: 'valor', nome: 'Valor', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda' },
      { id: 'parte_id', nome: 'Parte (código interno)', tipo: 'texto', interno: true },
    ],
  },
];
