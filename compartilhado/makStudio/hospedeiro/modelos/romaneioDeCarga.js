/**
 * Modelo "Romaneio de carga": o módulo e o aplicativo, só com dados. O que mostra o que uma lista de itens faz: cada produto
 * com quantidade, unidade e preço, o valor calculado no próprio item, e os totais da carga.
 */
import { congelar } from '../../constantes.js';

const UNIDADES = [['o_sc', 'Saca'], ['o_kg', 'kg'], ['o_t', 'Tonelada'], ['o_un', 'Unidade'], ['o_cx', 'Caixa'], ['o_l', 'Litro'], ['o_m3', 'm³']];

export const ROMANEIO_DE_CARGA = congelar({
  id: 'romaneio-de-carga', nome: 'Romaneio de carga', categoria: 'operacao', palavras: ['romaneio', 'romaneios'],
  descricao: 'O que vai em cada carga: vários produtos com quantidade, unidade e preço, o valor de cada um e o total.',
  pecas: [
    {
      chave: 'romaneios',
      documento: {
        formato: 1, tipo: 'modulo', nome: 'Romaneio de carga', nome_plural: 'Romaneios de carga', categoria: 'operacao', icone: 'gestao-rural',
        descricao: 'Os produtos de cada carga, com o total.',
        titulo: ['c_numero', 'c_destino'],
        campos: [
          { id: 'c_numero', tipo: 'numero_automatico', rotulo: 'Número' },
          { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje', filtro: true, ordenavel: true },
          { id: 'c_destino', tipo: 'texto_curto', rotulo: 'Destino', obrigatorio: true, pesquisa: true },
          { id: 'c_motorista', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Motorista', pesquisa: true },
          { id: 'c_veiculo', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Veículo' },
          { id: 'c_placa', tipo: 'texto_curto', rotulo: 'Placa', somente_leitura: true, copiado_de: { vinculo: 'c_veiculo', dado: 'placa' } },
          {
            id: 'c_itens', tipo: 'subtabela', rotulo: 'Produtos', obrigatorio: true,
            campos: [
              { id: 'i_produto', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', obrigatorio: true },
              { id: 'i_quantidade', tipo: 'quantidade', rotulo: 'Quantidade', obrigatorio: true, casas: 2, minimo: '0.01' },
              { id: 'i_unidade', tipo: 'lista', rotulo: 'Unidade', obrigatorio: true, opcoes: UNIDADES.map(([id, rotulo]) => ({ id, rotulo })) },
              { id: 'i_preco', tipo: 'monetario', rotulo: 'Preço' },
              { id: 'i_valor', tipo: 'formula', rotulo: 'Valor', grandeza: 'dinheiro', casas: 2, formula: { op: 'multiplicar', args: [{ campo: 'i_quantidade' }, { campo: 'i_preco' }] } },
            ],
          },
          { id: 'c_quantos', tipo: 'totalizador', rotulo: 'Quantidade de produtos', casas: 0, total: { itens: 'c_itens', operacao: 'contagem' } },
          { id: 'c_total', tipo: 'totalizador', rotulo: 'Valor da carga', grandeza: 'dinheiro', casas: 2, ordenavel: true, total: { itens: 'c_itens', campo: 'i_valor', operacao: 'soma' } },
          { id: 'c_foto', tipo: 'foto', rotulo: 'Fotografia da carga', limite: 3 },
          { id: 'c_assinatura', tipo: 'assinatura', rotulo: 'Assinatura do motorista' },
          { id: 'c_obs', tipo: 'observacoes', rotulo: 'Observações' },
        ],
        telas: {
          formulario: { secoes: [
            { id: 's_carga', rotulo: 'Carga', grupos: [['c_numero', 'c_data'], ['c_destino', 'c_motorista'], ['c_veiculo', 'c_placa']] },
            { id: 's_produtos', rotulo: 'Produtos', grupos: [['c_itens'], ['c_quantos', 'c_total']] },
            { id: 's_registro', rotulo: 'Foto e assinatura', grupos: [['c_foto'], ['c_assinatura'], ['c_obs']] },
          ] },
          listagem: {
            colunas: ['c_numero', 'c_data', 'c_destino', 'c_motorista', 'c_veiculo', 'c_quantos', 'c_total'].map((campo) => ({ campo })),
            ordem: { campo: 'c_data', direcao: 'desc' }, filtros_rapidos: ['c_data', 'c_motorista'], totais: ['c_total'],
          },
        },
        fluxo: { confirmacao: true },
        offline: { consultar: true, criar: true, editar: true, excluir: false, confirmar: false, anexos: true, pesquisar: true, dados: { recorte: 'empresa', dias: 90 }, sincronizar: 'automatica' },
      },
    },
    {
      chave: 'aplicativo',
      documento: {
        formato: 1, tipo: 'aplicativo', nome: 'Romaneio de carga', descricao: 'Para montar a carga no local, com ou sem sinal.', icone: 'gestao-rural',
        itens: [{ id: 'a_romaneios', modulo: 'modelo:romaneios', rotulo: 'Romaneios de carga' }], tela_inicial: 'a_romaneios',
        acoes_rapidas: [{ id: 'q_novo', item: 'a_romaneios', acao: 'novo', rotulo: 'Novo romaneio' }],
        plataformas: ['web', 'android', 'ios'], funcionamento: 'offline',
      },
    },
  ],
});
