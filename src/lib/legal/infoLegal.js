/**
 * Informações legais do MAK Gestão — ÚNICO arquivo de constantes das páginas
 * /privacidade, /termos, /suporte e /excluir-conta.
 *
 * Dados reais, informados pelo responsável (Maike Lima, pessoa física: não há razão
 * social nem CNPJ). Se um dado algum dia precisar ficar pendente, use um valor começando
 * por `PREENCHER_`: a página o destaca (`ehMarcadorPendente`) em vez de mostrá-lo como
 * texto comum. Nenhum marcador está ativo hoje. Não invente dados aqui.
 */

/** Nome do produto (fato). */
export const NOME_PRODUTO = 'MAK Gestão';

/** Site oficial (fato). */
export const SITE_OFICIAL = 'https://www.makgestao.com';

/** Data de vigência desta versão das políticas e termos (fato). */
export const DATA_VIGENCIA = '12 de dezembro de 2026';

/** Nome do responsável pelo MAK Gestão (controlador dos dados). Pessoa física. */
export const RESPONSAVEL = 'Maike Lima';

/** E-mail de suporte e de exercício dos direitos do titular. */
export const EMAIL_SUPORTE = 'maike.lima.adm@gmail.com';

/**
 * Indica se um valor ainda é marcador de preenchimento pendente.
 * @param {string} valor
 * @returns {boolean}
 */
export const ehMarcadorPendente = (valor) => valor.startsWith('PREENCHER_');
