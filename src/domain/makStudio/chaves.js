/** D-PROD-744 — as chaves das consultas de uso. Num arquivo sem dependências porque o menu, que abre com o app, também as usa. */
export const CHAVE_DO_USO = 'mak-studio-uso';
/** A consulta dos módulos que a pessoa usa: a mesma no menu e na tela. @param {string|null} empresaId @param {string} [ambiente] */
export const chaveDosModulos = (empresaId, ambiente = 'real') => [CHAVE_DO_USO, 'disponiveis', empresaId, ambiente];
