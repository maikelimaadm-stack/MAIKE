/**
 * Modelo "Saída de madeira": o módulo e o aplicativo, só com dados. Nenhum código sabe que ele existe; tirar este arquivo
 * da lista não muda o comportamento de nada. A fazenda não é campo: todo registro já pertence à fazenda em que foi feito.
 */
import { congelar } from '../../constantes.js';

export const SAIDA_DE_MADEIRA = congelar({
  id: 'saida-de-madeira', nome: 'Saída de madeira', categoria: 'operacao', palavras: ['madeira', 'tora', 'toras'],
  descricao: 'Cada carga que sai: motorista, veículo, volume, valor, foto e posição, com aprovação acima de R$ 10.000.',
  pecas: [
    {
      chave: 'saidas',
      documento: {
        formato: 1, tipo: 'modulo', nome: 'Saída de madeira', nome_plural: 'Saídas de madeira', categoria: 'operacao', icone: 'gestao-rural',
        descricao: 'Registro das cargas de madeira que saem da fazenda.',
        titulo: ['c_numero', 'c_destino'],
        grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
        campos: [
          { id: 'c_numero', tipo: 'numero_automatico', rotulo: 'Número' },
          { id: 'c_data', tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje', filtro: true, ordenavel: true },
          { id: 'c_responsavel', tipo: 'vinculo', alvo: 'usuario', rotulo: 'Responsável', obrigatorio: true, padrao: 'usuario_atual' },
          { id: 'c_motorista', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Motorista', obrigatorio: true, pesquisa: true },
          { id: 'c_veiculo', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Veículo' },
          { id: 'c_placa', tipo: 'texto_curto', rotulo: 'Placa', somente_leitura: true, copiado_de: { vinculo: 'c_veiculo', dado: 'placa' } },
          { id: 'c_especie', tipo: 'lista', rotulo: 'Espécie', obrigatorio: true, filtro: true, opcoes: [{ id: 'o_teca', rotulo: 'Teca' }, { id: 'o_eucalipto', rotulo: 'Eucalipto' }, { id: 'o_pinus', rotulo: 'Pinus' }, { id: 'o_outra', rotulo: 'Outra' }] },
          { id: 'c_qual', tipo: 'texto_curto', rotulo: 'Qual espécie', obrigatorio: true, visivel_se: { campo: 'c_especie', op: 'igual', valor: 'o_outra' } },
          { id: 'c_quantidade', tipo: 'volume', rotulo: 'Quantidade (m³)', unidade: 'm³', casas: 3, obrigatorio: true, minimo: '0.001', ordenavel: true },
          { id: 'c_preco', tipo: 'monetario', rotulo: 'Valor por m³', obrigatorio: true, grupo_acesso: 'g_valores' },
          { id: 'c_total', tipo: 'formula', rotulo: 'Valor total', grandeza: 'dinheiro', grupo_acesso: 'g_valores', ordenavel: true, formula: { op: 'multiplicar', args: [{ campo: 'c_quantidade' }, { campo: 'c_preco' }] } },
          { id: 'c_destino', tipo: 'texto_curto', rotulo: 'Destino', obrigatorio: true, pesquisa: true },
          { id: 'c_foto', tipo: 'foto', rotulo: 'Fotografia da carga', limite: 3 },
          { id: 'c_posicao', tipo: 'gps', rotulo: 'Posição' },
          { id: 'c_obs', tipo: 'observacoes', rotulo: 'Observações' },
        ],
        telas: {
          formulario: { secoes: [
            { id: 's_carga', rotulo: 'Carga', grupos: [['c_numero', 'c_data'], ['c_especie', 'c_qual'], ['c_quantidade', 'c_destino']] },
            { id: 's_transporte', rotulo: 'Transporte', grupos: [['c_motorista', 'c_responsavel'], ['c_veiculo', 'c_placa']] },
            { id: 's_valores', rotulo: 'Valores', grupos: [['c_preco', 'c_total']] },
            { id: 's_registro', rotulo: 'Foto e posição', grupos: [['c_foto'], ['c_posicao'], ['c_obs']] },
          ] },
          listagem: {
            colunas: ['c_numero', 'c_data', 'c_motorista', 'c_veiculo', 'c_especie', 'c_quantidade', 'c_total', 'c_destino'].map((campo) => ({ campo })),
            ordem: { campo: 'c_data', direcao: 'desc' }, filtros_rapidos: ['c_data', 'c_especie', 'c_motorista'], totais: ['c_quantidade', 'c_total'],
          },
        },
        fluxo: { confirmacao: true, aprovacao: { quando: { campo: 'c_total', op: 'maior', valor: '10000' } } },
        regras: [{ id: 'r_grande', quando: { campo: 'c_quantidade', op: 'maior', valor: '60' }, entao: 'avisar', mensagem: 'Carga acima de 60 m³', campo: 'c_quantidade' }],
        integracoes: [{ id: 'i_receita', tipo: 'financeiro.receita', liga: { valor: { campo: 'c_total' }, data: { campo: 'c_data' }, descricao: { fixo: 'Venda de madeira' } } }],
        offline: { consultar: true, criar: true, editar: true, excluir: false, confirmar: false, anexos: true, gps: true, pesquisar: true, historico: true, dados: { recorte: 'empresa', dias: 90 }, sincronizar: 'automatica' },
      },
    },
    {
      chave: 'aplicativo',
      documento: {
        formato: 1, tipo: 'aplicativo', nome: 'Saída de madeira', descricao: 'Para lançar as cargas no local, com ou sem sinal.', icone: 'gestao-rural',
        itens: [{ id: 'a_saidas', modulo: 'modelo:saidas', rotulo: 'Saídas de madeira' }], tela_inicial: 'a_saidas',
        acoes_rapidas: [{ id: 'q_nova', item: 'a_saidas', acao: 'novo', rotulo: 'Nova saída' }],
        plataformas: ['web', 'android', 'ios'], funcionamento: 'offline',
      },
    },
  ],
});
