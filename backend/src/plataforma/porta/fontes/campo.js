/** Fontes do rebanho, dos pastos, das tarefas e das atividades. */
import { lerAcontecimentosDoRebanho } from '../rebanhoAcontecimentos.js';
import { lerRebanhoPorDia } from '../rebanhoPorDia.js';

const MAPA = /** @type {Array<[string, string]>} */ ([['MAPA_GERAL', 'visualizar'], ['LOTES', 'visualizar']]);
const PASTOS = /** @type {Array<[string, string]>} */ ([['MAPA_CADASTRO', 'visualizar'], ['MAPA_GERAL', 'visualizar']]);
/** 1 UA = 450 kg de peso vivo: a regra única do sistema (`shared/pecuaria/unidadeAnimal.js`). */
const KG_POR_UA = '450';
const TIPOS_DO_REBANHO = Object.freeze(['SALDO_ABERTURA', 'ENTRADA', 'TRANSFERENCIA', 'MORTE', 'ABATE', 'NASCIMENTO', 'PESAGEM', 'MUDANCA_CATEGORIA', 'JUNCAO']);

export const FONTES_CAMPO = [
  {
    id: 'rebanho.grupos', modulo: 'rebanho', nome: 'Rebanho nos pastos', versao: 1, natureza: 'retrato',
    descricao: 'Os grupos de animais de agora, em cada pasto, com categoria, cabeças e o peso da última pesagem gravada.',
    modelo: 'PosicaoRebanho', exige: MAPA, filtro_base: { quantidade_cabecas: { gt: 0 } },
    campos: [
      { id: 'pasto_id', nome: 'Pasto (código interno)', tipo: 'texto', caminho: 'area_id' },
      { id: 'pasto', nome: 'Pasto', tipo: 'texto', caminho: 'area.nome' },
      { id: 'setor', nome: 'Setor', tipo: 'texto', caminho: 'area.setor_nome' },
      { id: 'uso', nome: 'Uso do pasto', tipo: 'texto', caminho: 'area.tipo_cultura' },
      { id: 'pasto_ativo', nome: 'Pasto ativo', tipo: 'booleano', caminho: 'area.ativo' },
      { id: 'grupo', nome: 'Grupo', tipo: 'texto', caminho: 'nome' },
      { id: 'categoria', nome: 'Categoria', tipo: 'texto', caminho: 'categoria_manejo_nome' },
      { id: 'categoria_oficial', nome: 'Categoria oficial', tipo: 'texto', caminho: 'categoria' },
      { id: 'sexo', nome: 'Sexo', tipo: 'texto', caminho: 'sexo' },
      { id: 'cabecas', nome: 'Cabeças', tipo: 'inteiro', grandeza: 'cabecas', caminho: 'quantidade_cabecas' },
      { id: 'peso_medio', nome: 'Peso médio (última pesagem)', tipo: 'decimal', casas: 4, grandeza: { massa: 1, cabecas: -1 }, caminho: 'peso_medio_kg' },
      {
        id: 'peso_total', nome: 'Peso total', tipo: 'decimal', casas: 4, grandeza: 'massa',
        conta: { op: 'multiplicar', args: [{ campo: 'cabecas' }, { campo: 'peso_medio' }] },
      },
      {
        id: 'ua', nome: 'Unidades animais (UA)', tipo: 'decimal', casas: 4,
        conta: { op: 'dividir', args: [{ op: 'multiplicar', args: [{ campo: 'cabecas' }, { campo: 'peso_medio' }] }, { valor: KG_POR_UA, grandeza: 'massa' }] },
      },
    ],
  },
  {
    id: 'rebanho.movimentos', modulo: 'rebanho', nome: 'Movimentos do rebanho', versao: 1, natureza: 'fato', data: 'data',
    descricao: 'Cabeças que entraram (+) ou saíram (−) de cada pasto, por tipo de movimento. A transferência aparece nos dois pastos e soma zero.',
    modelo: 'PartidaRebanho', exige: MAPA, filtro_base: { ativa: true, evento: { is: { situacao: 'ativo' } } },
    campos: [
      { id: 'data', nome: 'Data', tipo: 'data', caminho: 'data_operacional' },
      {
        id: 'tipo', nome: 'Movimento', tipo: 'opcao', caminho: 'evento.tipo',
        opcoes: TIPOS_DO_REBANHO,
      },
      { id: 'pasto', nome: 'Pasto', tipo: 'texto', caminho: 'posicao.area.nome' },
      { id: 'categoria', nome: 'Categoria', tipo: 'texto', caminho: 'posicao.categoria_manejo_nome' },
      { id: 'categoria_oficial', nome: 'Categoria oficial', tipo: 'texto', caminho: 'posicao.categoria' },
      { id: 'cabecas', nome: 'Cabeças (+/−)', tipo: 'inteiro', grandeza: 'cabecas', caminho: 'delta' },
    ],
  },
  {
    id: 'rebanho.acontecimentos', modulo: 'rebanho', nome: 'Acontecimentos do rebanho', versao: 1, natureza: 'fato', data: 'data',
    descricao: 'Cada morte, abate, nascimento, pesagem, mudança de categoria, transferência e entrada, por grupo de animais. A transferência aparece duas vezes: saiu de um pasto e entrou no outro.',
    ler: lerAcontecimentosDoRebanho, por_registro: true, registro: 'EventoRebanho', chave: ['evento_id', 'grupo_id', 'causa', 'destino'], exige: MAPA,
    campos: [
      { id: 'data', nome: 'Data', tipo: 'data' },
      { id: 'tipo', nome: 'O que aconteceu', tipo: 'opcao', opcoes: TIPOS_DO_REBANHO },
      { id: 'pasto', nome: 'Pasto', tipo: 'texto' },
      { id: 'setor', nome: 'Setor', tipo: 'texto' },
      { id: 'categoria', nome: 'Categoria', tipo: 'texto' },
      { id: 'categoria_oficial', nome: 'Categoria oficial', tipo: 'texto' },
      { id: 'sexo', nome: 'Sexo', tipo: 'texto' },
      { id: 'cabecas', nome: 'Cabeças', tipo: 'inteiro', grandeza: 'cabecas' },
      { id: 'sentido', nome: 'Entrou ou saiu', tipo: 'opcao', opcoes: ['ENTROU', 'SAIU'] },
      { id: 'peso_medio', nome: 'Peso médio do grupo', tipo: 'decimal', casas: 4, grandeza: { massa: 1, cabecas: -1 } },
      { id: 'causa', nome: 'Causa da morte', tipo: 'texto' },
      { id: 'destino', nome: 'Destino do abate', tipo: 'texto' },
      { id: 'evento_id', nome: 'Acontecimento (código interno)', tipo: 'texto', interno: true },
      { id: 'grupo_id', nome: 'Grupo (código interno)', tipo: 'texto', interno: true },
    ],
  },
  {
    id: 'rebanho.por_dia', modulo: 'rebanho', nome: 'Mudança do rebanho por dia', versao: 1, natureza: 'fato', data: 'data',
    descricao: 'Quantas cabeças entraram (+) ou saíram (−) da fazenda em cada dia, por categoria. Transferência entre pastos não aparece.',
    ler: lerRebanhoPorDia, exige: MAPA,
    campos: [
      { id: 'data', nome: 'Data', tipo: 'data' },
      { id: 'categoria_oficial', nome: 'Categoria oficial', tipo: 'texto' },
      { id: 'cabecas', nome: 'Cabeças (+/−)', tipo: 'inteiro', grandeza: 'cabecas' },
    ],
  },
  {
    id: 'pastos.areas', modulo: 'pastos', nome: 'Pastos e áreas', versao: 1, natureza: 'cadastro',
    descricao: 'As áreas cadastradas, com setor, uso, tamanho e capacidade.',
    modelo: 'AreaPastagem', exige: PASTOS,
    campos: [
      { id: 'nome', nome: 'Pasto', tipo: 'texto', caminho: 'nome' },
      { id: 'setor', nome: 'Setor', tipo: 'texto', caminho: 'setor_nome' },
      { id: 'uso', nome: 'Uso', tipo: 'texto', caminho: 'tipo_cultura' },
      { id: 'capim', nome: 'Capim', tipo: 'texto', caminho: 'tipo_pastagem' },
      { id: 'hectares', nome: 'Tamanho', tipo: 'decimal', casas: 4, grandeza: 'area', caminho: 'tamanho_hectares' },
      { id: 'hectares_pastejados', nome: 'Área pastejada', tipo: 'decimal', casas: 4, grandeza: 'area', caminho: 'area_pastejada' },
      { id: 'cabecas', nome: 'Cabeças agora', tipo: 'inteiro', grandeza: 'cabecas', caminho: 'quantidade_atual' },
      { id: 'ativo', nome: 'Ativo', tipo: 'booleano', caminho: 'ativo' },
    ],
  },
  {
    id: 'tarefas.lancamentos', modulo: 'tarefas', nome: 'Tarefas', versao: 1, natureza: 'cadastro',
    descricao: 'As tarefas lançadas, com prazo, situação e responsável.',
    modelo: 'LancamentoTarefa', exige: [['GESTAO_TAREFAS', 'visualizar']],
    campos: [
      { id: 'titulo', nome: 'Tarefa', tipo: 'texto', caminho: 'titulo' },
      { id: 'tipo', nome: 'Tipo', tipo: 'texto', caminho: 'tipo_tarefa_nome' },
      { id: 'prioridade', nome: 'Prioridade', tipo: 'opcao', opcoes: ['Baixa', 'Média', 'Alta', 'Urgente'], caminho: 'prioridade' },
      { id: 'situacao', nome: 'Situação', tipo: 'opcao', opcoes: ['Pendente', 'Em Andamento', 'Pausada', 'Concluída', 'Cancelada'], caminho: 'status' },
      { id: 'pedido', nome: 'Pedida em', tipo: 'data', caminho: 'data_pedido' },
      { id: 'prazo', nome: 'Prazo', tipo: 'data', adiante: true, caminho: 'data_prevista' },
      { id: 'conclusao', nome: 'Concluída em', tipo: 'data', caminho: 'data_conclusao' },
      { id: 'pasto', nome: 'Pasto', tipo: 'texto', caminho: 'area_nome' },
      { id: 'responsavel', nome: 'Responsável', tipo: 'texto', caminho: 'responsavel' },
    ],
  },
  {
    id: 'atividades.lancamentos', modulo: 'atividades', nome: 'Atividades no pasto', versao: 1, natureza: 'fato', data: 'data',
    descricao: 'Os lançamentos de atividade (roçada, adubação, reforma…), com a quantidade feita. Lançamento excluído não entra.',
    modelo: 'ApontamentoAtividade', exige: [['LANCAR_ATIVIDADE', 'visualizar']], filtro_base: { excluido_em: null },
    campos: [
      { id: 'data', nome: 'Data', tipo: 'data', caminho: 'data' },
      { id: 'atividade', nome: 'Atividade', tipo: 'texto', caminho: 'tipo_atividade_nome', senao: 'etapa.tipo_atividade_nome' },
      { id: 'pasto', nome: 'Pasto', tipo: 'texto', caminho: 'area_nome', senao: 'etapa.processo.area_nome' },
      { id: 'operador', nome: 'Operador', tipo: 'texto', caminho: 'operador_nome' },
      { id: 'centro_custo', nome: 'Centro de custo (só no lançamento sem pasto)', tipo: 'texto', caminho: 'centro_custo_nome' },
      { id: 'quantidade', nome: 'Quantidade feita', tipo: 'decimal', casas: 4, unidade_de: 'medido_em', caminho: 'quantidade' },
      { id: 'medido_em', nome: 'Medido em', tipo: 'texto', caminho: 'medido_em' },
    ],
  },
];
