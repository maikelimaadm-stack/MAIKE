/** Interações — tudo o que os canais e o servidor usam (D-PROD-753). */
export { TIPOS_DE_MENSAGEM, normalizarMensagem } from './mensagem.js';
export { CAMPOS_DO_SERVIDOR, FORMAS_DE_ARQUIVO, camposDaOperacao, camposDoDocumento, descobrir, maisProvaveis, noIdioma, problemasDaConversa, resumoParaIA, semContrato } from './capacidades.js';
export { CAMPOS_DO_PAPEL, PAPEL, conferirLeitura, escritaDoLocale, formularioDeLeitura, juntarLeituras } from './documento.js';
export { conferirContas, contaDoCorpo } from './contas.js';
export { ACOES, codigoDoBotao, decidir, lerCodigoDoBotao } from './confirmacao.js';
export { TEXTOS, dizer } from './textos.js';
export { VALIDADE_MINUTOS, criarMotor } from './motor.js';
