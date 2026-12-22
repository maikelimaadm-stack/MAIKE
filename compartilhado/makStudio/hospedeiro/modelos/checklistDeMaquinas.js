/**
 * Modelo "Checklist de máquinas": o módulo e o aplicativo, só com dados. As verificações já vêm escritas no registro novo;
 * a pessoa marca cada uma, tira, muda ou acrescenta. Item errado conta como problema e pede uma tarefa de manutenção.
 */
import { congelar } from '../../constantes.js';

const VERIFICACOES = [
  ['v_oleo', 'Nível de óleo do motor'], ['v_agua', 'Água do radiador'], ['v_combustivel', 'Combustível'], ['v_pneus', 'Pneus ou esteiras'], ['v_freios', 'Freios'],
  ['v_luzes', 'Luzes e sinal sonoro'], ['v_vazamento', 'Sem vazamentos'], ['v_seguranca', 'Extintor e cinto de segurança'],
];

export const CHECKLIST_DE_MAQUINAS = congelar({
  id: 'checklist-de-maquinas', nome: 'Checklist de máquinas', categoria: 'maquinas', palavras: ['checklist', 'inspecao', 'vistoria'],
  descricao: 'A conferência da máquina antes do trabalho: horímetro, lista de verificações, fotos e o que precisa de manutenção.',
  pecas: [
    {
      chave: 'checklists',
      documento: {
        formato: 1, tipo: 'modulo', nome: 'Checklist de máquina', nome_plural: 'Checklists de máquinas', categoria: 'maquinas', icone: 'patrimonio',
        descricao: 'Conferência da máquina antes do trabalho.',
        titulo: ['c_maquina', 'c_quando'],
        campos: [
          { id: 'c_numero', tipo: 'numero_automatico', rotulo: 'Número' },
          { id: 'c_quando', tipo: 'data', rotulo: 'Data', obrigatorio: true, padrao: 'hoje', filtro: true, ordenavel: true },
          { id: 'c_maquina', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina', obrigatorio: true, pesquisa: true },
          { id: 'c_operador', tipo: 'vinculo', alvo: 'usuario', rotulo: 'Operador', obrigatorio: true, padrao: 'usuario_atual' },
          { id: 'c_horimetro', tipo: 'horimetro', rotulo: 'Horímetro', obrigatorio: true, ordenavel: true },
          {
            id: 'c_itens', tipo: 'subtabela', rotulo: 'Verificações', obrigatorio: true,
            padrao: VERIFICACOES.map(([linha_id, i_item]) => ({ linha_id, valores: { i_item } })),
            campos: [
              { id: 'i_item', tipo: 'texto_curto', rotulo: 'Item', obrigatorio: true },
              { id: 'i_ok', tipo: 'sim_nao', rotulo: 'Está certo', obrigatorio: true },
              { id: 'i_problema', tipo: 'texto_curto', rotulo: 'Qual o problema', obrigatorio: true, visivel_se: { campo: 'i_ok', op: 'igual', valor: false } },
            ],
          },
          { id: 'c_problemas', tipo: 'formula', rotulo: 'Problemas', casas: 0, filtro: true, formula: { agregar: 'contagem', tabela: 'c_itens', onde: { campo: 'i_ok', op: 'igual', valor: false } } },
          { id: 'c_manutencao', tipo: 'texto_longo', rotulo: 'O que precisa de manutenção', obrigatorio: true, visivel_se: { campo: 'c_problemas', op: 'maior', valor: '0' } },
          { id: 'c_fotos', tipo: 'foto', rotulo: 'Fotografias', limite: 6 },
          { id: 'c_obs', tipo: 'observacoes', rotulo: 'Observações' },
        ],
        telas: {
          formulario: { secoes: [
            { id: 's_maquina', rotulo: 'Máquina', grupos: [['c_numero', 'c_quando'], ['c_maquina', 'c_horimetro'], ['c_operador']] },
            { id: 's_verificacoes', rotulo: 'Verificações', grupos: [['c_itens'], ['c_problemas'], ['c_manutencao']] },
            { id: 's_registro', rotulo: 'Fotos e observações', grupos: [['c_fotos'], ['c_obs']] },
          ] },
          listagem: {
            colunas: ['c_numero', 'c_quando', 'c_maquina', 'c_operador', 'c_horimetro', 'c_problemas'].map((campo) => ({ campo })),
            ordem: { campo: 'c_quando', direcao: 'desc' }, filtros_rapidos: ['c_quando', 'c_maquina', 'c_problemas'],
          },
        },
        fluxo: { confirmacao: true },
        regras: [{ id: 'r_problema', quando: { campo: 'c_problemas', op: 'maior', valor: '0' }, entao: 'avisar', mensagem: 'A máquina tem problema anotado; confira antes de usar', campo: 'c_problemas' }],
        integracoes: [{ id: 'i_manutencao', tipo: 'manutencao.tarefa', quando: { campo: 'c_problemas', op: 'maior', valor: '0' }, liga: { maquina: { campo: 'c_maquina' }, descricao: { campo: 'c_manutencao' }, data: { campo: 'c_quando' } } }],
        offline: { consultar: true, criar: true, editar: true, excluir: false, confirmar: false, anexos: true, pesquisar: true, dados: { recorte: 'empresa', dias: 30 }, sincronizar: 'automatica' },
      },
    },
    {
      chave: 'aplicativo',
      documento: {
        formato: 1, tipo: 'aplicativo', nome: 'Checklist de máquinas', descricao: 'Para o operador conferir a máquina antes do trabalho.', icone: 'patrimonio',
        itens: [{ id: 'a_checklists', modulo: 'modelo:checklists', rotulo: 'Checklists' }, { id: 'a_maquinas', tela: 'BensPatrimoniais' }], tela_inicial: 'a_checklists',
        acoes_rapidas: [{ id: 'q_novo', item: 'a_checklists', acao: 'novo', rotulo: 'Novo checklist' }],
        plataformas: ['web', 'android', 'ios'], funcionamento: 'hibrido',
      },
    },
  ],
});
