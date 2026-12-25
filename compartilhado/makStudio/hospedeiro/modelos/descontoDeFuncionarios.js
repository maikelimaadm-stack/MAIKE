/**
 * Modelo de desconto de funcionários (D-PROD-876): vale, falta, dano ou perda, e compra no nome da pessoa. Só dados.
 * Cada registro é o desconto de UM mês. A compra em três vezes são três registros, e é por isso que qualquer soma do mês
 * (a lista, o painel, o relatório) leva só a parcela daquele mês. Só anota: não lança no Financeiro nem em folha de pagamento.
 */
import { FILTRO, FOTOS, NUMERO, OBRIGATORIO, OBS, DATA, campo, modelo, opcoes, quando } from './pecas.js';

const VALORES = { grupo_acesso: 'g_valores' };
const E_FALTA = quando('tipo', 'igual', 'o_falta');
const PARCELADO = quando('parcelado', 'igual', true);
const valorDe = (/** @type {string} */ id) => ({ campo: `c_${id}` });
/** Cada parcela em centavos inteiros; o que sobra da divisão vai na última, e a soma delas dá o valor cheio. */
const PARCELA = { op: 'arredondar', casas: 2, args: [{ op: 'dividir', args: [valorDe('total'), valorDe('parcelas')] }] };
const ULTIMA = { op: 'subtrair', args: [valorDe('total'), { op: 'multiplicar', args: [PARCELA, { op: 'subtrair', args: [valorDe('parcelas'), { valor: '1' }] }] }] };

export const DESCONTO_DE_FUNCIONARIOS = modelo({
  id: 'desconto-de-funcionarios', nome: 'Desconto de funcionário', plural: 'Descontos de funcionários', icone: 'administracao', categoria: 'pessoas', novo: 'Novo desconto',
  palavras: ['desconto de funcionario', 'descontos de funcionario', 'desconto de funcionarios', 'descontos de funcionarios', 'desconto dos funcionarios', 'descontos dos funcionarios', 'desconto em folha', 'vale de funcionario', 'vales de funcionarios'],
  descricao: 'O vale, a falta, o dano e a compra no nome de cada funcionário, com parcelas, autorização e o total de cada um no mês.',
  titulo: 'pessoa tipo', grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
  campos: [
    NUMERO, campo('vinculo', 'pessoa', 'Funcionário', { alvo: 'parceiro', obrigatorio: true, pesquisa: true, ajuda: 'A lista vem de Parceiros. Quem não aparece precisa ser cadastrado lá.' }),
    campo('lista', 'tipo', 'O que é', { ...OBRIGATORIO, ...FILTRO, ...opcoes('Vale|azul', 'Falta|amarelo', 'Dano|vermelho', 'Compra|verde', 'Outro|cinza'), ajuda: 'Vale inclui adiantamento; dano inclui perda; compra é a feita no nome do funcionário.' }),
    { ...DATA, rotulo: 'Descontar em', ajuda: 'Vale o mês deste dia. Para descontar noutro mês, ponha o dia 1º dele.' },
    campo('texto_curto', 'motivo', 'Do que se trata', { pesquisa: true, obrigatorio_se: quando('tipo', 'em', ['o_dano', 'o_compra', 'o_outro']) }),
    campo('data', 'dia', 'Dia da falta', { visivel_se: E_FALTA }), campo('quantidade', 'dias', 'Dias de falta', { casas: 1, minimo: '0.5', visivel_se: E_FALTA, relatorio: false, ajuda: 'Meio dia é 0,5.' }),
    // Só a parcela do mês entra em relatório e painel: o valor cheio, repetido em cada parcela, somaria a mais.
    campo('monetario', 'total', 'Valor total', { ...VALORES, obrigatorio: true, minimo: '0.01', relatorio: false }),
    campo('sim_nao', 'parcelado', 'Em parcelas', { visivel_se: quando('tipo', 'diferente', 'o_falta') }),
    campo('inteiro', 'parcela', 'Parcela', { obrigatorio: true, padrao: '1', minimo: '1', visivel_se: PARCELADO, relatorio: false }),
    campo('inteiro', 'parcelas', 'De quantas', { obrigatorio: true, minimo: '2', maximo: '60', visivel_se: PARCELADO, relatorio: false, ajuda: 'Salve a primeira e use Duplicar para as outras: mude a parcela e o mês.' }),
    campo('formula', 'valor', 'Valor do desconto', {
      ...VALORES, ajuda: 'É o que sai neste mês.', grandeza: 'dinheiro', casas: 2, ordenavel: true,
      formula: { op: 'se', condicao: PARCELADO, args: [{ op: 'se', condicao: quando('parcela', 'igual', '=parcelas'), args: [ULTIMA, PARCELA] }, valorDe('total')] },
    }),
    campo('sim_nao', 'autorizado', 'Autorizou por escrito', { filtro: true }),
    campo('situacao', 'etapa', 'Etapa', { ...FILTRO, ...opcoes('A descontar|amarelo', 'Descontado|verde') }),
    campo('assinatura', 'assinatura', 'Assinatura do funcionário'),
    // O papel mostra o valor: quem não pode ver um não pode ver o outro.
    { ...FOTOS, ...VALORES, rotulo: 'Foto do vale, da nota ou da autorização', limite: 3 }, OBS,
  ],
  secoes: { Desconto: 'numero data|pessoa|tipo motivo|dia dias|total parcelado|parcela parcelas|valor|autorizado etapa', 'Assinatura e papel': 'assinatura|fotos|obs' },
  // Parcela e etapa ficam no registro, no filtro e no quadro: com elas na lista, a linha do celular trocava o valor por números soltos.
  colunas: 'data pessoa tipo valor motivo autorizado', filtros: 'pessoa data tipo etapa', totais: 'valor', lista: { agrupar: 'c_pessoa' },
  // Sem etapa que encerra: quem marcou "Descontado" por engano pode voltar.
  fluxo: { etapas: { campo: 'c_etapa', inicial: 'o_a_descontar', fim: [] } },
  regras: [
    ['recusar', quando('parcela', 'maior', '=parcelas'), 'A parcela não pode passar do número de vezes'],
    ['avisar', quando('parcela', 'maior', '1'), 'Confira "Descontar em": precisa ser o mês desta parcela', 'c_data'],
    ['avisar', { e: [quando('tipo', 'em', ['o_vale', 'o_compra', 'o_outro']), quando('autorizado', 'diferente', true)] }, 'A lei pede que o funcionário autorize o desconto antes. Confira com o contador', 'c_autorizado'],
    ['avisar', quando('tipo', 'igual', 'o_dano'), 'Dano só se desconta se isso foi combinado antes ou se houve intenção. Confira com o contador', 'c_autorizado'],
  ],
});
