/** Relatórios: a definição, as alterações aceitas, a conta, a exportação e o construtor. Código puro. */
export { FORMATO_RELATORIO, LIMITES_DO_CRUZAMENTO, LIMITES_RELATORIO, TIPO_RELATORIO, agrupado, camposUsados, colunasDoRelatorio, conferirRelatorio, paraQuemAbre, relatorioVazio, seSoma } from './definicao.js';
export { ALTERACOES_DO_RELATORIO, OPERACOES_DO_RELATORIO, aplicarNoRelatorio } from './alteracoes.js';
export { montarRelatorio, planoDoGrafico } from './montar.js';
export { documentoDoDetalhe, linhasDaLinha, semColunasVazias, soAsQueSaem } from './detalhe.js';
export { contaPorSi } from './cruzar.js';
export { LIMITES_DO_GRAFICO, OUTROS, TIPOS_DE_GRAFICO, medidaDaColuna, montarGrafico, seSomaNoGrafico } from './grafico.js';
export { CORES_DO_DESTAQUE, LIMITE_DE_DESTAQUES, QUANDO_DESTACA, corDoNumero } from './destaques.js';
export { METAS, colunasDoIndicador, metaEscrita, metasDe } from './indicador.js';
export { soDeUm } from './soDe.js';
export { tabelaDoRelatorio } from './tabela.js';
export { escreverCsv, semFormula } from './csv.js';
export { partesDoXlsx } from './xlsx.js';
export { TIPO_DE_DEFINICAO_RELATORIO, compararRelatorios, criarConstrutorDoRelatorio, resumirRelatorio, vocabularioDoRelatorio } from './construtor.js';
