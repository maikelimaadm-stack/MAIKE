/** Interações — tudo o que os canais e o servidor usam (D-PROD-753). */
export { TIPOS_DE_MENSAGEM, normalizarMensagem } from './mensagem.js';
export { CAMPOS_DO_SERVIDOR, FORMAS_DE_ARQUIVO, camposDaOperacao, descobrir, maisProvaveis, noIdioma, problemasDaConversa, resumoParaIA, semContrato } from './capacidades.js';
export { conferirLeitura, formularioDeLeitura, juntarLeituras } from './documento.js';
export { conferirContas } from './contas.js';
export { ACOES, codigoDoBotao, decidir, lerCodigoDoBotao } from './confirmacao.js';
export { TEXTOS, dizer } from './textos.js';
export { VALIDADE_MINUTOS, criarMotor } from './motor.js';
