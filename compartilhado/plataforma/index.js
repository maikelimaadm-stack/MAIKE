/**
 * Base compartilhada da plataforma: decimal exato, grandezas, campos, condições, fórmulas, agregações, períodos e ordem
 * de cálculo. Código puro (sem Prisma, React nem Node), para dar o mesmo resultado no servidor, no navegador e no
 * aparelho sem internet. Usam: indicadores, automações, relatórios, importador e o Studio.
 */
export { ErroPlataforma } from './erros.js';
export * as decimal from './decimal.js';
export { GRANDEZAS, UNIDADES, converterGrandeza, lerGrandeza, mesmaGrandeza, unidadeCanonica, unidadeEscrita } from './grandezas.js';
export { TIPOS, ehNumerico, ehVazio, lerValor } from './campos.js';
export { LIMITES_CONDICAO, OPERADORES, avaliarCondicao, compilarCondicao, operadoresDoTipo, validarCondicao } from './condicoes.js';
export { LIMITES_FORMULA, OPERACOES, PREFIXO_INDICADOR, VERSAO_MOTOR, avaliarFormula, compilarFormula, validarFormula } from './formulas.js';
export { AGREGACOES, agregacoesDoTipo, criarAcumulador } from './agregacoes.js';
export { TIPOS_COMPARACAO, TIPOS_PERIODO, diasEntre, ehDia, mesmoPeriodo, periodoDeComparacao, periodoDeComparacaoAteHoje, resolverPeriodo, somarDias } from './periodos.js';
export { ordenarDependencias } from './dependencias.js';
