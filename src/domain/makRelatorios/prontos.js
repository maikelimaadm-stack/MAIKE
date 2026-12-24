/** Relatórios prontos para começar (D-PROD-738). São pontos de partida: nada é guardado antes de a pessoa guardar ou publicar. */
import { t } from '@/lib/i18n';
import { aplicarNoRelatorio, conferirRelatorio, relatorioVazio } from '../../../compartilhado/plataforma/relatorios/index.js';

const dados = (/** @type {string} */ fonte, /** @type {any} */ periodo = null, /** @type {string|null} */ comparar = null) => [{ op: 'escolher_dados', fonte }, { op: 'definir_periodo', periodo, comparar }];
const maior = (/** @type {string} */ coluna) => ({ op: 'ordenar', por: [{ coluna, sentido: 'decresce' }] });
const desenho = (/** @type {string} */ tipo, /** @type {string[]} */ colunas) => ({ op: 'definir_grafico', grafico: { tipo, colunas } });
const soma = (/** @type {string} */ campo, /** @type {string} */ nome) => ({ id: `total_${campo}`, nome, conta: 'soma', campo });

/** @type {ReadonlyArray<{ id: string, nome: string, descricao: string, alteracoes: () => any[] }>} */
export const PRONTOS = Object.freeze([
  {
    id: 'combustivel', get nome() { return t('reports.prontoCombustivel', 'Combustível por máquina'); }, get descricao() { return t('reports.prontoCombustivelNota', 'Litros, custo e quanto mudou desde o período anterior.'); },
    alteracoes: () => [
      ...dados('patrimonio.abastecimentos', { tipo: 'mes_ate_hoje' }, 'periodo_anterior'), { op: 'agrupar', grupos: [{ campo: 'bem' }, { campo: 'unidade' }] },
      { op: 'definir_colunas', colunas: [soma('quantidade', t('reports.quantidade', 'Quantidade')), soma('custo', t('reports.custo', 'Custo')), { id: 'parte', percentual: 'total_custo' }, { id: 'antes', anterior: 'total_custo' }, { id: 'mudou', variacao: 'total_custo' }] },
      maior('total_custo'), desenho('colunas', ['total_custo']), { op: 'escolher_indicadores', ids: ['patrimonio.custo_combustivel', 'patrimonio.litros_por_hora', 'patrimonio.km_por_litro'] },
    ],
  },
  {
    id: 'combustivel-por-mes', get nome() { return t('reports.prontoCombustivelMes', 'Combustível mês a mês'); }, get descricao() { return t('reports.prontoCombustivelMesNota', 'O gasto de cada máquina no ano, com uma coluna para cada mês.'); },
    alteracoes: () => [
      ...dados('patrimonio.abastecimentos', { tipo: 'ano_ate_hoje' }), { op: 'agrupar', grupos: [{ campo: 'bem' }, { campo: 'data', por: 'mes' }] }, { op: 'definir_colunas', colunas: [soma('custo', t('reports.custo', 'Custo'))] },
      { op: 'cruzar', grupo: 'data_mes' }, maior('total_custo'),
    ],
  },
  {
    id: 'contas-da-semana', get nome() { return t('reports.prontoContas', 'Contas a pagar da semana'); }, get descricao() { return t('reports.prontoContasNota', 'O que vence nos próximos 7 dias, com o total.'); },
    alteracoes: () => [
      ...dados('financeiro.titulos', { tipo: 'proximos_dias', dias: 7 }), { op: 'definir_condicao', condicao: { e: [{ campo: 'direcao', op: 'igual', valor: 'PAGAR' }, { campo: 'situacao', op: 'em', valor: ['ABERTO', 'PARCIAL'] }] } },
      { op: 'definir_colunas', colunas: [{ id: 'vencimento', campo: 'vencimento' }, { id: 'parceiro', campo: 'parceiro' }, { id: 'descricao', campo: 'descricao' }, { id: 'saldo', campo: 'saldo', total: 'soma' }] }, { op: 'ordenar', por: [{ coluna: 'vencimento', sentido: 'cresce' }] },
    ],
  },
  {
    id: 'gastos-por-fornecedor', get nome() { return t('reports.prontoGastos', 'Gastos por fornecedor'); }, get descricao() { return t('reports.prontoGastosNota', 'O que foi pago no mês passado, do maior para o menor.'); },
    alteracoes: () => [
      ...dados('financeiro.baixas', { tipo: 'mes_anterior' }, 'periodo_anterior'), { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, { op: 'agrupar', grupos: [{ campo: 'parceiro' }] },
      { op: 'definir_colunas', colunas: [soma('valor', t('reports.valor', 'Valor')), { id: 'parte', percentual: 'total_valor' }, { id: 'antes', anterior: 'total_valor' }, { id: 'mudou', variacao: 'total_valor' }] }, maior('total_valor'), desenho('barras', ['total_valor']),
    ],
  },
  {
    id: 'gastos-por-natureza', get nome() { return t('reports.prontoNatureza', 'Gastos por natureza'); }, get descricao() { return t('reports.prontoNaturezaNota', 'Para onde foi o dinheiro no mês passado, pago ou não.'); },
    alteracoes: () => [
      ...dados('financeiro.por_natureza', { tipo: 'mes_anterior' }, 'periodo_anterior'), { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, { op: 'agrupar', grupos: [{ campo: 'natureza' }] },
      { op: 'definir_colunas', colunas: [soma('valor', t('reports.valor', 'Valor')), { id: 'parte', percentual: 'total_valor' }, { id: 'antes', anterior: 'total_valor' }, { id: 'mudou', variacao: 'total_valor' }] }, maior('total_valor'), desenho('barras', ['total_valor']),
    ],
  },
  {
    id: 'centro-de-custo-por-mes', get nome() { return t('reports.prontoCentroDeCusto', 'Centro de custo mês a mês'); }, get descricao() { return t('reports.prontoCentroDeCustoNota', 'O gasto de cada centro de custo no ano, com uma coluna por mês.'); },
    alteracoes: () => [
      ...dados('financeiro.por_natureza', { tipo: 'ano_ate_hoje' }), { op: 'definir_condicao', condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } }, { op: 'agrupar', grupos: [{ campo: 'centro_custo' }, { campo: 'emissao', por: 'mes' }] },
      { op: 'definir_colunas', colunas: [soma('valor', t('reports.valor', 'Valor'))] }, { op: 'cruzar', grupo: 'emissao_mes' }, maior('total_valor'),
    ],
  },
  {
    id: 'insumos-por-pasto', get nome() { return t('reports.prontoInsumos', 'Insumos por pasto'); }, get descricao() { return t('reports.prontoInsumosNota', 'O que as atividades gastaram de cada produto no ano, com subtotal por pasto.'); },
    alteracoes: () => [
      ...dados('atividades.produtos', { tipo: 'ano_ate_hoje' }), { op: 'agrupar', grupos: [{ campo: 'pasto' }, { campo: 'produto' }, { campo: 'unidade' }] },
      { op: 'definir_colunas', colunas: [soma('quantidade', t('reports.quantidade', 'Quantidade')), soma('custo', t('reports.custo', 'Custo'))] }, { op: 'mostrar', subtotais: true }, maior('total_custo'),
    ],
  },
  {
    id: 'pecas-por-maquina', get nome() { return t('reports.prontoPecas', 'Peças por máquina'); }, get descricao() { return t('reports.prontoPecasNota', 'O que cada máquina gastou de peças no ano, com subtotal.'); },
    alteracoes: () => [
      ...dados('patrimonio.pecas', { tipo: 'ano_ate_hoje' }), { op: 'agrupar', grupos: [{ campo: 'bem' }, { campo: 'produto' }] },
      { op: 'definir_colunas', colunas: [soma('custo', t('reports.custo', 'Custo'))] }, { op: 'mostrar', subtotais: true }, maior('total_custo'),
    ],
  },
  {
    id: 'saldo-por-deposito', get nome() { return t('reports.prontoSaldo', 'Estoque por depósito'); }, get descricao() { return t('reports.prontoSaldoNota', 'O valor e a quantidade de cada produto, com subtotal por depósito.'); },
    alteracoes: () => [
      ...dados('estoque.camadas'), { op: 'agrupar', grupos: [{ campo: 'local' }, { campo: 'produto' }, { campo: 'unidade' }] },
      { op: 'definir_colunas', colunas: [soma('quantidade', t('reports.quantidade', 'Quantidade')), soma('valor', t('reports.valor', 'Valor'))] }, { op: 'mostrar', subtotais: true }, maior('total_valor'), { op: 'escolher_indicadores', ids: ['estoque.valor'] },
    ],
  },
  {
    id: 'rebanho-por-pasto', get nome() { return t('reports.prontoRebanho', 'Rebanho por pasto e categoria'); }, get descricao() { return t('reports.prontoRebanhoNota', 'Quantas cabeças e quantas unidades animais em cada pasto, agora.'); },
    alteracoes: () => [
      ...dados('rebanho.grupos'), { op: 'agrupar', grupos: [{ campo: 'pasto' }, { campo: 'categoria' }] },
      { op: 'definir_colunas', colunas: [soma('cabecas', t('reports.cabecas', 'Cabeças')), soma('ua', t('reports.unidadesAnimais', 'Unidades animais'))] }, { op: 'mostrar', subtotais: true }, { op: 'ordenar', por: [{ coluna: 'pasto', sentido: 'cresce' }] },
    ],
  },
  {
    id: 'mortes-por-causa', get nome() { return t('reports.prontoMortes', 'Mortes por causa'); }, get descricao() { return t('reports.prontoMortesNota', 'O ano até hoje, por causa e categoria, com a mortalidade ao lado.'); },
    alteracoes: () => [
      ...dados('rebanho.acontecimentos', { tipo: 'ano_ate_hoje' }), { op: 'definir_condicao', condicao: { campo: 'tipo', op: 'igual', valor: 'MORTE' } }, { op: 'agrupar', grupos: [{ campo: 'causa' }, { campo: 'categoria_oficial' }] },
      { op: 'definir_colunas', colunas: [soma('cabecas', t('reports.cabecas', 'Cabeças')), { id: 'parte', percentual: 'total_cabecas' }] }, { op: 'mostrar', subtotais: true }, maior('total_cabecas'), { op: 'escolher_indicadores', ids: ['rebanho.mortes', 'rebanho.mortalidade'] },
    ],
  },
  {
    id: 'compras-de-animais', get nome() { return t('reports.prontoCompras', 'Compras de animais'); }, get descricao() { return t('reports.prontoComprasNota', 'O ano até hoje, por fornecedor: cabeças, custo e quanto saiu cada uma.'); },
    alteracoes: () => [
      ...dados('rebanho.entradas', { tipo: 'ano_ate_hoje' }), { op: 'definir_condicao', condicao: { campo: 'motivo', op: 'igual', valor: 'Compra' } }, { op: 'agrupar', grupos: [{ campo: 'fornecedor' }] },
      { op: 'definir_colunas', colunas: [
        soma('cabecas', t('reports.cabecas', 'Cabeças')), soma('custo', t('reports.custo', 'Custo')),
        { id: 'por_cabeca', nome: t('reports.custoPorCabeca', 'Custo por cabeça'), conta: 'media_ponderada', campo: 'custo_por_cabeca', peso: 'cabecas' },
      ] }, maior('total_custo'),
    ],
  },
  {
    id: 'tarefas-por-responsavel', get nome() { return t('reports.prontoTarefas', 'Tarefas por responsável'); }, get descricao() { return t('reports.prontoTarefasNota', 'Quantas estão em cada situação.'); },
    alteracoes: () => [...dados('tarefas.lancamentos'), { op: 'agrupar', grupos: [{ campo: 'responsavel' }, { campo: 'situacao' }] }, { op: 'definir_colunas', colunas: [{ id: 'quantos', conta: 'contagem' }] }, { op: 'mostrar', subtotais: true }, maior('quantos')],
  },
]);

/** @param {string} id @returns {any} o documento, ou nulo */
export const documentoPronto = (id) => {
  const p = PRONTOS.find((x) => x.id === id);
  if (!p) return null;
  const r = /** @type {any} */ (aplicarNoRelatorio({ ...relatorioVazio(p.nome), descricao: p.descricao }, p.alteracoes()));
  return r.ok ? r.definicao : null;
};
/** Só os que esta pessoa pode abrir. @param {any} existe */
export const prontosQueServem = (existe) => PRONTOS.filter((p) => conferirRelatorio(documentoPronto(p.id), { existe }).ok);
