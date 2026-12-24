/** Relatórios na tela (D-PROD-738): os nomes curtos das contas, das situações, das comparações e das áreas dos indicadores. */
import { t } from '@/lib/i18n';
import { nomeDoPeriodo } from '@/domain/makAutomacoes/palavras';
import { diaNaTela } from '@/lib/regional/formato';

/** Quem abre: `so_eu` = guardado por ela; `teste` = publicado só para quem testa; `fora` = tirado de uso. @typedef {'todos'|'teste'|'so_eu'|'rascunho'|'fora'} SituacaoDoRelatorio */
export const ROTULO_DA_SITUACAO = Object.freeze({
  get todos() { return t('reports.todos', 'Todos'); }, get teste() { return t('reports.emTeste', 'Em teste'); }, get so_eu() { return t('reports.soEu', 'Só eu'); },
  get rascunho() { return t('reports.faltaGuardar', 'Falta guardar'); }, get fora() { return t('reports.foraDeUso', 'Fora de uso'); },
});

const CONTAS = Object.freeze(/** @type {Record<string, () => string>} */ ({
  soma: () => t('reports.contaSoma', 'Soma'), media: () => t('reports.contaMedia', 'Média'), minimo: () => t('reports.contaMenor', 'Menor'), maximo: () => t('reports.contaMaior', 'Maior'),
  contagem: () => t('reports.contaQuantos', 'Quantos'), contagem_distinta: () => t('reports.contaDiferentes', 'Quantos diferentes'), media_ponderada: () => t('reports.contaPonderada', 'Média ponderada'),
  percentual: () => t('reports.contaParte', 'Parte do total'), acumulado: () => t('reports.contaAcumulado', 'Acumulado'), anterior: () => t('reports.contaAntes', 'Antes'), variacao: () => t('reports.contaVariacao', 'Variação'),
  formula: () => t('reports.contaPropria', 'Conta própria'), '': () => t('reports.semTotal', 'Sem total'),
}));
/** @param {string} conta */
export const nomeDaConta = (conta) => CONTAS[conta]?.() ?? conta;

const GRAFICOS = Object.freeze(/** @type {Record<string, () => string>} */ ({
  colunas: () => t('reports.graficoColunas', 'Colunas'), barras: () => t('reports.graficoBarras', 'Barras'), linha: () => t('reports.graficoLinha', 'Linha'), pizza: () => t('reports.graficoPizza', 'Pizza'),
}));
/** @param {string} tipo */
export const nomeDoGrafico = (tipo) => GRAFICOS[tipo]?.() ?? t('reports.semGrafico', 'Sem gráfico');

const CORES = Object.freeze(/** @type {Record<string, () => string>} */ ({ verde: () => t('reports.verde', 'Verde'), amarelo: () => t('reports.amarelo', 'Amarelo'), vermelho: () => t('reports.vermelho', 'Vermelho') }));
/** A cor de um número destacado. @param {string} cor */
export const nomeDaCor = (cor) => CORES[cor]?.() ?? cor;

/** @param {string|null|undefined} c */
export const nomeDaComparacao = (c) => (c === 'periodo_anterior' ? t('reports.periodoAnterior', 'Período anterior') : c === 'mesmo_periodo_ano_anterior' ? t('reports.mesmoPeriodoDoAno', 'Mesmo período do ano anterior') : t('reports.naoComparar', 'Não comparar'));

/** @param {any} p @returns {string} */
export const periodoNaTela = (p) => {
  if (!p) return '';
  if (p.tipo === 'ultimos_dias') return t('reports.ultimosNDias', 'Últimos {{dias}} dias', { dias: p.dias });
  if (p.tipo === 'proximos_dias') return t('reports.proximosNDias', 'Próximos {{dias}} dias', { dias: p.dias });
  if (p.tipo === 'intervalo') return t('reports.deAte', '{{de}} a {{ate}}', { de: diaNaTela(p.de), ate: diaNaTela(p.ate) });
  return nomeDoPeriodo(p.tipo);
};

const AREAS = Object.freeze(/** @type {Record<string, () => string>} */ ({
  rebanho: () => t('reports.areaRebanho', 'Rebanho'), pastos: () => t('reports.areaPastos', 'Pastos'), estoque: () => t('reports.areaEstoque', 'Estoque'), cadastros: () => t('reports.areaEstoque', 'Estoque'),
  financeiro: () => t('reports.areaFinanceiro', 'Financeiro'), patrimonio: () => t('reports.areaMaquinas', 'Máquinas'), tarefas: () => t('reports.areaTarefas', 'Tarefas'), atividades: () => t('reports.areaAtividades', 'Atividades'),
}));
/** @param {string} modulo */
export const nomeDaArea = (modulo) => AREAS[modulo]?.() ?? modulo;

/** Listas do sistema em que as linhas têm sinais contrários: o que se paga e o que se recebe, o que entra e o que sai. O campo que diz qual é. */
export const O_QUE_SEPARA = Object.freeze(/** @type {Record<string, string>} */ ({ 'financeiro.titulos': 'direcao', 'financeiro.baixas': 'direcao', 'financeiro.itens': 'direcao', 'financeiro.por_natureza': 'direcao', 'estoque.movimentos': 'tipo', 'rebanho.movimentos': 'tipo', 'rebanho.acontecimentos': 'tipo' }));
