/** Automações: a definição, as alterações aceitas, a conta e o construtor. Código puro. */
export {
  CATEGORIAS, CONTAS_DO_GRUPO, DESTINOS, FORMATO_AUTOMACAO, LIMITES_AUTOMACAO, PRIORIDADES, REPETICOES, TIPO_AUTOMACAO,
  automacaoVazia, camposDaFonteUsados, camposDaRegra, citaAMeta, conferirAutomacao, horasDo, marcasDoTexto,
} from './definicao.js';
export { alvoDaColuna, corpoSugerido, erroDoValor, moduloDaOperacao, operacaoDoModulo, serveNoCampo } from './lancamento.js';
export { ALTERACOES_DA_AUTOMACAO, OPERACOES_DA_AUTOMACAO, aplicarNaAutomacao } from './alteracoes.js';
export { LETRAS_POR_AVISO, LINHAS_POR_AVISO, SEPARADOS_POR_RODADA, encontrar, escrever, montarAvisos, oQueFalta, preencher, preencherCorpo } from './avaliar.js';
export { condicaoEmPalavras, periodoEmPalavras } from '../palavras.js';
export { TIPO_DE_DEFINICAO_AUTOMACAO, compararAutomacoes, criarConstrutorDaAutomacao, resumirAutomacao, vocabularioDaAutomacao } from './construtor.js';
