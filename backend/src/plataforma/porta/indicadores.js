/**
 * Os indicadores oficiais do MAIKE. As definições ambíguas (UA por hectare, litros por hora, mortalidade, natalidade,
 * disponibilidade) seguem as escolhas registradas em DECISIONS.md, D-PROD-734. Custo por hectare, custo por arroba e
 * margens ainda não entram: dependem dos custos por atividade e da natureza classificada em custo direto ou fixo.
 */
/** @typedef {import('../indicadores/contratoIndicador.js').Indicador} Indicador */

const campo = (id) => ({ campo: id });
const n = (valor, grandeza) => (grandeza ? { valor, grandeza } : { valor });
const par = (id) => ({ parametro: id });
const op = (nome, ...args) => ({ op: nome, args });
const soma = (tabela, valor, onde) => ({ agregar: 'soma', tabela, valor: typeof valor === 'string' ? campo(valor) : valor, ...(onde ? { onde } : {}) });
/** Número cuja unidade a condição da tabela já garantiu (só litros, só hectares) → a medida. */
const em = (grandeza, conta) => ({ op: 'em_unidade', args: [conta], grandeza });
const contar = (tabela, onde) => ({ agregar: 'contagem', tabela, ...(onde ? { onde } : {}) });
const e = (...regras) => ({ e: regras });
const r = (id, operador, valor) => (valor === undefined ? { campo: id, op: operador } : { campo: id, op: operador, valor });

const ULTIMOS_12_MESES = Object.freeze({ tipo: 'ultimos_dias', dias: 365 });
const MES = Object.freeze({ tipo: 'mes_atual' });
/** 1 UA = 450 kg de peso vivo (`shared/pecuaria/unidadeAnimal.js`). */
const UA = op('dividir', soma('grupos', 'peso_total'), n('450', 'massa'));
/** Cabeças em média no período: cada entrada ou saída conta pelos dias que valeu dentro dele. */
const CABECAS_EM_MEDIA = op('dividir', soma('mov', op('multiplicar', campo('cabecas'), {
  op: 'se', condicao: r('data', 'menor', { expressao: par('de') }), args: [par('dias'), op('somar', op('dias_entre', campo('data'), par('ate')), n('1', 'dias'))],
})), par('dias'));
/** Vaca (fêmea com mais de 24 meses) na categoria oficial: é o que o cadastro diz da matriz. */
const MATRIZ = r('categoria_oficial', 'comeca_com', 'Vaca');

const HORAS_PARADAS = op('somar', op('se_vazio', soma('manut', 'horas_parada'), n('0')), op('se_vazio', soma('diario', 'horas_parada'), n('0')));
const DE_FROTA = r('natureza', 'em', ['MAQUINA', 'VEICULO']);
const consumoDe = (medida, metodo) => ({ fonte: 'patrimonio.consumo_por_maquina', onde: e(r('medida', 'igual', medida), r('metodo', 'igual', metodo)) });

/** @type {ReadonlyArray<Indicador>} */
export const INDICADORES = [
  // ── Rebanho e pastos ──
  {
    id: 'rebanho.cabecas', modulo: 'rebanho', nome: 'Cabeças no pasto', versao: 1, casas: 0,
    descricao: 'Soma das cabeças de todos os grupos, agora.',
    tabelas: { grupos: { fonte: 'rebanho.grupos' } }, formula: soma('grupos', 'cabecas'),
  },
  {
    id: 'rebanho.ua', unidade: 'UA', modulo: 'rebanho', nome: 'Unidades animais', versao: 1, casas: 2,
    descricao: 'Peso do rebanho ÷ 450 kg, agora. Grupo sem pesagem fica de fora e é avisado.',
    tabelas: { grupos: { fonte: 'rebanho.grupos' } }, formula: UA,
  },
  {
    id: 'rebanho.peso_medio', modulo: 'rebanho', nome: 'Peso médio por cabeça', versao: 1, casas: 1,
    descricao: 'Média do peso da última pesagem de cada grupo, pesada pelas cabeças.',
    tabelas: { grupos: { fonte: 'rebanho.grupos' } }, formula: { agregar: 'media_ponderada', tabela: 'grupos', valor: campo('peso_medio'), peso: campo('cabecas') },
  },
  {
    id: 'pastos.ua_por_hectare', unidade: 'UA/ha', modulo: 'pastos', nome: 'UA por hectare pastejado', versao: 1, casas: 2,
    descricao: 'Unidades animais nas pastagens ativas ÷ área pastejada delas. Gado em curral ou em lavoura não entra. Pasto sem área pastejada no cadastro conta pelo tamanho, como nas telas.',
    tabelas: { grupos: { fonte: 'rebanho.grupos', onde: e(r('pasto_ativo', 'igual', true), r('uso', 'igual', 'Pastagem')) }, areas: { fonte: 'pastos.areas', onde: e(r('ativo', 'igual', true), r('uso', 'igual', 'Pastagem')) } },
    formula: op('dividir', UA, soma('areas', { op: 'se', condicao: r('hectares_pastejados', 'maior', '0'), args: [campo('hectares_pastejados'), campo('hectares')] })),
  },
  {
    id: 'pastos.ua_por_hectare_total', unidade: 'UA/ha', modulo: 'pastos', nome: 'UA por hectare da área total', versao: 1, casas: 2,
    descricao: 'Unidades animais nas pastagens ativas ÷ tamanho delas. É informação à parte: a lotação oficial é a da área pastejada.',
    tabelas: { grupos: { fonte: 'rebanho.grupos', onde: e(r('pasto_ativo', 'igual', true), r('uso', 'igual', 'Pastagem')) }, areas: { fonte: 'pastos.areas', onde: e(r('ativo', 'igual', true), r('uso', 'igual', 'Pastagem')) } },
    formula: op('dividir', UA, soma('areas', 'hectares')),
  },
  {
    id: 'rebanho.mortes', modulo: 'rebanho', nome: 'Mortes', versao: 1, casas: 0, periodo: { padrao: ULTIMOS_12_MESES, ate_hoje: true },
    descricao: 'Cabeças baixadas por morte no período.',
    tabelas: { mov: { fonte: 'rebanho.movimentos', onde: r('tipo', 'igual', 'MORTE') } }, formula: op('negativo', soma('mov', 'cabecas')),
  },
  {
    id: 'rebanho.nascimentos', modulo: 'rebanho', nome: 'Nascimentos', versao: 1, casas: 0, periodo: { padrao: ULTIMOS_12_MESES, ate_hoje: true },
    descricao: 'Cabeças nascidas no período.',
    tabelas: { mov: { fonte: 'rebanho.movimentos', onde: r('tipo', 'igual', 'NASCIMENTO') } }, formula: soma('mov', 'cabecas'),
  },
  {
    id: 'rebanho.media', modulo: 'rebanho', nome: 'Rebanho médio', versao: 1, casas: 1, periodo: { padrao: ULTIMOS_12_MESES, ate_hoje: true },
    descricao: 'Média das cabeças no fim de cada dia do período. Se o rebanho começou a ser lançado depois do início, conta a partir do primeiro lançamento e avisa.',
    tabelas: { mov: { fonte: 'rebanho.por_dia', ler: 'ate_o_fim' } }, comeca_em: 'mov', formula: CABECAS_EM_MEDIA,
  },
  {
    id: 'rebanho.matrizes_media', modulo: 'rebanho', nome: 'Matrizes em média', versao: 1, casas: 1, periodo: { padrao: ULTIMOS_12_MESES, ate_hoje: true },
    descricao: 'Média das vacas (fêmeas com mais de 24 meses pela categoria) no fim de cada dia do período.',
    tabelas: { mov: { fonte: 'rebanho.por_dia', ler: 'ate_o_fim', onde: MATRIZ } }, comeca_em: 'mov', formula: CABECAS_EM_MEDIA,
  },
  {
    id: 'rebanho.mortalidade', unidade: '%', modulo: 'rebanho', nome: 'Mortalidade (%)', versao: 1, casas: 2, periodo: { padrao: ULTIMOS_12_MESES, ate_hoje: true },
    descricao: 'Mortes ÷ rebanho médio do período. O padrão são os últimos 12 meses.',
    tabelas: {}, usa: ['rebanho.mortes', 'rebanho.media'], formula: op('percentual', { indicador: 'rebanho.mortes' }, { indicador: 'rebanho.media' }),
  },
  {
    id: 'rebanho.natalidade', unidade: '%', modulo: 'rebanho', nome: 'Natalidade (%)', versao: 1, casas: 2, periodo: { padrao: ULTIMOS_12_MESES, ate_hoje: true },
    descricao: 'Nascidos ÷ média de matrizes do período. Sem vacas identificadas pela categoria, fica sem valor.',
    tabelas: {}, usa: ['rebanho.nascimentos', 'rebanho.matrizes_media'], formula: op('percentual', { indicador: 'rebanho.nascimentos' }, { indicador: 'rebanho.matrizes_media' }),
  },
  // ── Estoque ──
  {
    id: 'estoque.valor', modulo: 'estoque', nome: 'Valor em estoque', versao: 1, casas: 'moeda',
    descricao: 'Saldo de cada lote × o custo dele, agora. É a mesma conta do Saldo do Estoque.',
    tabelas: { lotes: { fonte: 'estoque.camadas' } }, formula: soma('lotes', campo('valor')),
  },
  {
    id: 'estoque.vencidos', modulo: 'estoque', nome: 'Lotes vencidos com saldo', versao: 1, casas: 0,
    descricao: 'Quantos lotes com saldo passaram da validade.',
    tabelas: { lotes: { fonte: 'estoque.camadas', onde: e(r('quantidade', 'maior', '0'), r('validade', 'menor', { hoje: true })) } }, formula: contar('lotes'),
  },
  {
    id: 'cadastros.abaixo_do_minimo', modulo: 'cadastros', nome: 'Produtos abaixo do estoque mínimo', versao: 1, casas: 0,
    descricao: 'Produtos ativos com estoque mínimo cadastrado e saldo menor que ele, como na tela de Produtos.',
    tabelas: { produtos: { fonte: 'cadastros.produtos', onde: e(r('ativo', 'igual', true), r('minimo', 'maior', '0'), r('saldo', 'menor', campo('minimo'))) } }, formula: contar('produtos'),
  },
  // ── Financeiro ──
  ...[['PAGAR', 'a_pagar', 'A pagar'], ['RECEBER', 'a_receber', 'A receber']].flatMap(([direcao, id, nome]) => /** @type {Indicador[]} */ ([
    {
      id: `financeiro.${id}`, modulo: 'financeiro', nome: `${nome} em aberto`, versao: 1, casas: 'moeda',
      descricao: 'O que falta liquidar das parcelas dos lançamentos confirmados, vencidas ou não.',
      tabelas: { titulos: { fonte: 'financeiro.titulos', ler: 'tudo', onde: e(r('direcao', 'igual', direcao), r('situacao', 'em', ['ABERTO', 'PARCIAL'])) } }, formula: soma('titulos', 'saldo'),
    },
    {
      id: `financeiro.${id}_vencido`, modulo: 'financeiro', nome: `${nome} vencido`, versao: 1, casas: 'moeda',
      descricao: 'O que falta liquidar das parcelas que venceram antes de hoje.',
      tabelas: { titulos: { fonte: 'financeiro.titulos', ler: 'tudo', onde: e(r('direcao', 'igual', direcao), r('situacao', 'em', ['ABERTO', 'PARCIAL']), r('vencimento', 'menor', { hoje: true })) } }, formula: soma('titulos', 'saldo'),
    },
    {
      id: `financeiro.${id}_no_periodo`, modulo: 'financeiro', nome: `${nome} no período`, versao: 1, casas: 'moeda', periodo: { padrao: MES },
      descricao: 'O que falta liquidar das parcelas que vencem no período.',
      tabelas: { titulos: { fonte: 'financeiro.titulos', onde: e(r('direcao', 'igual', direcao), r('situacao', 'em', ['ABERTO', 'PARCIAL'])) } }, formula: soma('titulos', 'saldo'),
    },
  ])),
  ...[['PAGAR', 'pago', 'Pago no período'], ['RECEBER', 'recebido', 'Recebido no período']].map(([direcao, id, nome]) => /** @type {Indicador} */ ({
    id: `financeiro.${id}`, modulo: 'financeiro', nome, versao: 1, casas: 'moeda', periodo: { padrao: MES, ate_hoje: true },
    descricao: 'Baixas registradas no período, pela data do pagamento. Baixa estornada não entra.',
    tabelas: { baixas: { fonte: 'financeiro.baixas', onde: r('direcao', 'igual', direcao) } }, formula: soma('baixas', 'valor'),
  })),
  // ── Máquinas ──
  {
    id: 'patrimonio.custo_combustivel', modulo: 'patrimonio', nome: 'Custo de combustível', versao: 1, casas: 'moeda', periodo: { padrao: MES, ate_hoje: true },
    descricao: 'Custo dos abastecimentos confirmados no período.',
    tabelas: { abast: { fonte: 'patrimonio.abastecimentos' } }, formula: soma('abast', 'custo'),
  },
  {
    id: 'patrimonio.litros_por_hora', modulo: 'patrimonio', nome: 'Litros por hora', versao: 1, casas: 2, periodo: { padrao: { tipo: 'ultimos_dias', dias: 90 }, ate_hoje: true },
    descricao: 'Litros ÷ horas das máquinas entre tanques cheios que terminaram no período. Se nenhuma teve dois tanques cheios, a conta usa as leituras dos abastecimentos e sai marcada como estimada.',
    tabelas: { cheios: consumoDe('LITROS_POR_HORA', 'TANQUE_CHEIO'), estimado: consumoDe('LITROS_POR_HORA', 'ESTIMADO') },
    formula: op('dividir', em('volume', soma('cheios', 'quantidade')), em('tempo', soma('cheios', 'uso'))),
    alternativa: op('dividir', em('volume', soma('estimado', 'quantidade')), em('tempo', soma('estimado', 'uso'))),
  },
  {
    id: 'patrimonio.km_por_litro', modulo: 'patrimonio', nome: 'Quilômetros por litro', versao: 1, casas: 2, periodo: { padrao: { tipo: 'ultimos_dias', dias: 90 }, ate_hoje: true },
    descricao: 'Quilômetros ÷ litros dos veículos entre tanques cheios que terminaram no período. Se nenhum teve dois tanques cheios, a conta usa as leituras dos abastecimentos e sai marcada como estimada.',
    tabelas: { cheios: consumoDe('KM_POR_LITRO', 'TANQUE_CHEIO'), estimado: consumoDe('KM_POR_LITRO', 'ESTIMADO') },
    formula: op('dividir', em('distancia', soma('cheios', 'uso')), em('volume', soma('cheios', 'quantidade'))),
    alternativa: op('dividir', em('distancia', soma('estimado', 'uso')), em('volume', soma('estimado', 'quantidade'))),
  },
  {
    id: 'patrimonio.horas_paradas', modulo: 'patrimonio', nome: 'Horas paradas em manutenção', versao: 1, casas: 1, periodo: { padrao: MES, ate_hoje: true },
    descricao: 'Horas paradas das manutenções lançadas no período, no cadastro do bem e no diário da máquina.',
    tabelas: { manut: { fonte: 'patrimonio.manutencoes' }, diario: { fonte: 'patrimonio.diario', onde: r('tipo', 'igual', 'manutencao') } },
    formula: HORAS_PARADAS,
  },
  {
    id: 'patrimonio.disponibilidade', unidade: '%', modulo: 'patrimonio', nome: 'Disponibilidade das máquinas (%)', versao: 1, casas: 1, periodo: { padrao: MES, ate_hoje: true },
    descricao: '(Horas possíveis − horas paradas em manutenção) ÷ horas possíveis. Possíveis = máquinas e veículos ativos × dias do período × horas por dia (8, se nada for dito).',
    tabelas: {
      bens: { fonte: 'patrimonio.bens', onde: e(r('ativo', 'igual', true), DE_FROTA) },
      manut: { fonte: 'patrimonio.manutencoes', onde: e(r('bem_ativo', 'igual', true), DE_FROTA) },
      diario: { fonte: 'patrimonio.diario', onde: e(r('tipo', 'igual', 'manutencao'), r('bem_ativo', 'igual', true), DE_FROTA) },
    },
    parametros: { horas_por_dia: { nome: 'Horas por dia', tipo: 'decimal', casas: 1, grandeza: { tempo: 1, dias: -1 }, padrao: '8', minimo: '1', maximo: '24' } },
    formula: op('maximo', n('0'), op('percentual', op('subtrair', op('multiplicar', contar('bens'), par('dias'), par('horas_por_dia')), HORAS_PARADAS), op('multiplicar', contar('bens'), par('dias'), par('horas_por_dia')))),
  },
  // ── Tarefas e atividades ──
  {
    id: 'tarefas.vencidas', modulo: 'tarefas', nome: 'Tarefas com prazo vencido', versao: 1, casas: 0,
    descricao: 'Tarefas não concluídas nem canceladas com o dia do prazo antes de hoje.',
    tabelas: { tarefas: { fonte: 'tarefas.lancamentos', onde: e(r('situacao', 'nao_em', ['Concluída', 'Cancelada']), r('prazo', 'menor', { hoje: true })) } }, formula: contar('tarefas'),
  },
  {
    id: 'atividades.area_trabalhada', modulo: 'atividades', nome: 'Área trabalhada', versao: 1, casas: 2, periodo: { padrao: MES, ate_hoje: true },
    descricao: 'Hectares feitos nas atividades medidas em hectare. O mesmo pasto trabalhado duas vezes conta duas vezes.',
    tabelas: { feitas: { fonte: 'atividades.lancamentos', onde: r('medido_em', 'igual', 'HA') } }, formula: em('area', soma('feitas', 'quantidade')),
  },
];
