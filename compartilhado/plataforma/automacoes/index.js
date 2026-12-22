/** Automações: a definição, as alterações aceitas, a conta e o construtor. Código puro. */
export {
  CATEGORIAS, DESTINOS, FORMATO_AUTOMACAO, LIMITES_AUTOMACAO, PRIORIDADES, REPETICOES, TIPO_AUTOMACAO,
  automacaoVazia, camposDaFonteUsados, camposDaRegra, conferirAutomacao, marcasDoTexto,
} from './definicao.js';
export { ALTERACOES_DA_AUTOMACAO, OPERACOES_DA_AUTOMACAO, aplicarNaAutomacao } from './alteracoes.js';
export { LETRAS_POR_AVISO, LINHAS_POR_AVISO, SEPARADOS_POR_RODADA, encontrar, escrever, montarAvisos, oQueFalta, preencher } from './avaliar.js';
export { condicaoEmPalavras, periodoEmPalavras } from '../palavras.js';
export { TIPO_DE_DEFINICAO_AUTOMACAO, compararAutomacoes, criarConstrutorDaAutomacao, resumirAutomacao, vocabularioDaAutomacao } from './construtor.js';
