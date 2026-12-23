/** D-PROD-744 — as chaves das consultas de uso. Num arquivo sem dependências porque o menu, que abre com o app, também as usa. */
export const CHAVE_DO_USO = 'mak-studio-uso';
export const CHAVE_DOS_RELATORIOS = 'mak-relatorios';
export const CHAVE_DAS_AUTOMACOES = 'mak-automacoes';
/** O que relatório e automação podem usar: muda quando um módulo criado muda (D-PROD-750). */
export const CHAVES_DOS_MONTADORES = Object.freeze([[CHAVE_DOS_RELATORIOS, 'montador'], [CHAVE_DAS_AUTOMACOES, 'montador']]);
/** A consulta dos módulos que a pessoa usa: a mesma no menu e na tela. @param {string|null} empresaId @param {string} [ambiente] */
export const chaveDosModulos = (empresaId, ambiente = 'real') => [CHAVE_DO_USO, 'disponiveis', empresaId, ambiente];
