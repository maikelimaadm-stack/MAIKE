/** Fontes do Financeiro. Permissão: ver os Lançamentos financeiros. Sem banco, conciliação, DRE nem plano de contas. */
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
      { id: 'parceiro', nome: 'Parceiro', tipo: 'texto', caminho: 'operacao.parceiro_nome' },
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
      { id: 'parceiro', nome: 'Parceiro', tipo: 'texto', caminho: 'titulo.operacao.parceiro_nome' },
      { id: 'parceiro_id', nome: 'Parceiro (código interno)', tipo: 'texto', interno: true, alvo: 'parceiro', caminho: 'titulo.parceiro_id' },
      { id: 'lancamento', nome: 'Número do lançamento', tipo: 'texto', caminho: 'titulo.operacao.numero' },
      { id: 'moeda', nome: 'Moeda', tipo: 'texto', caminho: 'titulo.moeda' },
      { id: 'valor', nome: 'Valor', tipo: 'decimal', casas: 4, grandeza: 'dinheiro', unidade_de: 'moeda', caminho: 'valor' },
    ],
  },
];
