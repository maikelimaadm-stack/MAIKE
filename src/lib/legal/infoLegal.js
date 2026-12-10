/**
 * Informações legais do MAK Gestão — ÚNICO arquivo de constantes preenchíveis das
 * páginas /privacidade, /termos e /suporte.
 *
 * Os marcadores `PREENCHER_*` são literais de propósito: enquanto o responsável não
 * preencher, eles aparecem nas páginas. Troque-os pelos dados reais antes de publicar
 * na App Store. Não invente nome, CNPJ, e-mail, telefone ou comarca aqui.
 */

/** Nome do produto (fato). */
export const NOME_PRODUTO = 'MAK Gestão';

/** Site oficial (fato). */
export const SITE_OFICIAL = 'https://www.makgestao.com';

/** Data de vigência desta versão das políticas e termos (fato). */
export const DATA_VIGENCIA = '7 de dezembro de 2026';

/** Razão social ou nome do responsável pelo tratamento de dados (controlador). */
export const RESPONSAVEL = 'PREENCHER_RESPONSAVEL';

/** CNPJ do responsável. */
export const CNPJ = 'PREENCHER_CNPJ';

/** E-mail de suporte e de exercício dos direitos do titular. */
export const EMAIL_SUPORTE = 'PREENCHER_EMAIL_SUPORTE';

/**
 * Indica se um valor ainda é marcador de preenchimento pendente.
 * @param {string} valor
 * @returns {boolean}
 */
export const ehMarcadorPendente = (valor) => valor.startsWith('PREENCHER_');
