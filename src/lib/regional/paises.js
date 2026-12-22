import { t } from "../i18n/estado.js";
/**
 * D-PROD-711 — catálogo de países e moedas (a parte que a tela usa).
 *
 * O servidor decide o que se grava (`backend/src/modules/financeiro/financeiroCatalogo.js`); o teste `regionalD711`
 * confere que os dois são iguais. Só há aqui o que serve para MOSTRAR e SUGERIR: nome do documento, da divisão
 * política e do código postal, código telefônico e fusos. Nenhuma regra fiscal de outro país, e nada que valide ou
 * recuse um documento estrangeiro: isso depende de quem conhece a lei de lá.
 *
 * Sem importar nada: os testes do servidor carregam este arquivo no Node.
 */

/** Moeda (ISO 4217) → casas decimais. */
export const CASAS_DA_MOEDA = Object.freeze(
  /** @type {Record<string, number>} */ ({ BRL: 2, USD: 2, EUR: 2, ARS: 2, UYU: 2, PYG: 0, JPY: 0, KWD: 3, BOB: 2, MXN: 2, CAD: 2, AUD: 2 }),
);

/**
 * @typedef {Object} Pais
 * @property {string} nome em português
 * @property {string} moeda a moeda que se sugere
 * @property {string} locale o formato de números e datas que se sugere
 * @property {string} ddi
 * @property {{ empresa: string, pessoa: string }} documento como se chama o registro fiscal
 * @property {'estado'|'provincia'|'departamento'|'distrito'|'prefeitura'} divisao
 * @property {string} codigoPostal como se chama
 * @property {'metrico'|'imperial'} medidas o sistema do dia a dia
 * @property {0|1|6} semana primeiro dia da semana no calendário (0 = domingo, 1 = segunda, 6 = sábado)
 * @property {readonly string[]} fusos nomes IANA, o mais usado primeiro
 */

/** @type {Readonly<Record<string, Pais>>} */
export const PAISES = Object.freeze({
  BR: {
    get nome() { return t("common.brasil", "Brasil"); }, moeda: 'BRL', locale: 'pt-BR', ddi: '55', documento: { empresa: 'CNPJ', pessoa: 'CPF' }, divisao: 'estado', codigoPostal: 'CEP', medidas: 'metrico', semana: 0,
    fusos: ['America/Sao_Paulo', 'America/Cuiaba', 'America/Campo_Grande', 'America/Manaus', 'America/Porto_Velho', 'America/Boa_Vista', 'America/Bahia', 'America/Fortaleza', 'America/Recife', 'America/Maceio', 'America/Belem', 'America/Santarem', 'America/Araguaina', 'America/Eirunepe', 'America/Rio_Branco', 'America/Noronha'],
  },
  AR: {
    get nome() { return t("common.argentina", "Argentina"); }, moeda: 'ARS', locale: 'es-AR', ddi: '54', documento: { empresa: 'CUIT', pessoa: 'CUIL' }, divisao: 'provincia', codigoPostal: 'Código postal', medidas: 'metrico', semana: 1,
    fusos: ['America/Argentina/Buenos_Aires', 'America/Argentina/Cordoba', 'America/Argentina/Salta', 'America/Argentina/Tucuman', 'America/Argentina/Mendoza', 'America/Argentina/San_Juan', 'America/Argentina/San_Luis', 'America/Argentina/Jujuy', 'America/Argentina/Catamarca', 'America/Argentina/La_Rioja', 'America/Argentina/Rio_Gallegos', 'America/Argentina/Ushuaia'],
  },
  PY: {
    get nome() { return t("common.paraguai", "Paraguai"); }, moeda: 'PYG', locale: 'es-PY', ddi: '595', documento: { empresa: 'RUC', pessoa: 'CI' }, divisao: 'departamento', codigoPostal: 'Código postal', medidas: 'metrico', semana: 0,
    fusos: ['America/Asuncion'],
  },
  UY: {
    get nome() { return t("common.uruguai", "Uruguai"); }, moeda: 'UYU', locale: 'es-UY', ddi: '598', documento: { empresa: 'RUT', pessoa: 'CI' }, divisao: 'departamento', codigoPostal: 'Código postal', medidas: 'metrico', semana: 1,
    fusos: ['America/Montevideo'],
  },
  BO: {
    get nome() { return t("common.bolivia", "Bolívia"); }, moeda: 'BOB', locale: 'es-BO', ddi: '591', documento: { empresa: 'NIT', pessoa: 'CI' }, divisao: 'departamento', codigoPostal: 'Código postal', medidas: 'metrico', semana: 1,
    fusos: ['America/La_Paz'],
  },
  US: {
    get nome() { return t("common.estadosUnidos", "Estados Unidos"); }, moeda: 'USD', locale: 'en-US', ddi: '1', documento: { empresa: 'EIN', pessoa: 'ID' }, divisao: 'estado', codigoPostal: 'ZIP code', medidas: 'imperial', semana: 0,
    fusos: ['America/Chicago', 'America/New_York', 'America/Denver', 'America/Los_Angeles', 'America/Phoenix', 'America/Anchorage', 'Pacific/Honolulu', 'America/Boise', 'America/Detroit', 'America/Indiana/Indianapolis'],
  },
  MX: {
    get nome() { return t("common.mexico", "México"); }, moeda: 'MXN', locale: 'es-MX', ddi: '52', documento: { empresa: 'RFC', pessoa: 'CURP' }, divisao: 'estado', codigoPostal: 'Código postal', medidas: 'metrico', semana: 0,
    fusos: ['America/Mexico_City', 'America/Monterrey', 'America/Merida', 'America/Cancun', 'America/Chihuahua', 'America/Hermosillo', 'America/Mazatlan', 'America/Tijuana'],
  },
  CA: {
    get nome() { return t("common.canada", "Canadá"); }, moeda: 'CAD', locale: 'en-CA', ddi: '1', documento: { empresa: 'BN', pessoa: 'ID' }, divisao: 'provincia', codigoPostal: 'Postal code', medidas: 'metrico', semana: 0,
    fusos: ['America/Toronto', 'America/Winnipeg', 'America/Regina', 'America/Edmonton', 'America/Vancouver', 'America/Halifax', 'America/St_Johns'],
  },
  AU: {
    get nome() { return t("common.australia", "Austrália"); }, moeda: 'AUD', locale: 'en-AU', ddi: '61', documento: { empresa: 'ABN', pessoa: 'ID' }, divisao: 'estado', codigoPostal: 'Postcode', medidas: 'metrico', semana: 1,
    fusos: ['Australia/Sydney', 'Australia/Brisbane', 'Australia/Melbourne', 'Australia/Adelaide', 'Australia/Darwin', 'Australia/Perth', 'Australia/Hobart'],
  },
  PT: {
    get nome() { return t("common.portugal", "Portugal"); }, moeda: 'EUR', locale: 'pt-PT', ddi: '351', documento: { empresa: 'NIPC', pessoa: 'NIF' }, divisao: 'distrito', codigoPostal: 'Código postal', medidas: 'metrico', semana: 0,
    fusos: ['Europe/Lisbon', 'Atlantic/Madeira', 'Atlantic/Azores'],
  },
  ES: {
    get nome() { return t("common.espanha", "Espanha"); }, moeda: 'EUR', locale: 'es-ES', ddi: '34', documento: { empresa: 'NIF', pessoa: 'NIF' }, divisao: 'provincia', codigoPostal: 'Código postal', medidas: 'metrico', semana: 1,
    fusos: ['Europe/Madrid', 'Atlantic/Canary'],
  },
  JP: {
    get nome() { return t("common.japao", "Japão"); }, moeda: 'JPY', locale: 'ja-JP', ddi: '81', documento: { empresa: 'ID', pessoa: 'ID' }, divisao: 'prefeitura', codigoPostal: 'Postal code', medidas: 'metrico', semana: 0,
    fusos: ['Asia/Tokyo'],
  },
  // O formato em árabe pede a tela da direita para a esquerda (fora desta entrega): sugere o inglês, com três casas.
  KW: {
    get nome() { return t("common.kuwait", "Kuwait"); }, moeda: 'KWD', locale: 'en-US', ddi: '965', documento: { empresa: 'ID', pessoa: 'ID' }, divisao: 'provincia', codigoPostal: 'Postal code', medidas: 'metrico', semana: 6,
    fusos: ['Asia/Kuwait'],
  },
});

/** Locale do perfil → nome em português. */
export const ROTULO_DO_LOCALE = Object.freeze(
  /** @type {Record<string, string>} */ ({
    get 'pt-BR'() { return t("common.portuguesBrasil", "Português (Brasil)"); }, get 'pt-PT'() { return t("common.portuguesPortugal", "Português (Portugal)"); }, get 'es-AR'() { return t("common.espanholArgentina", "Espanhol (Argentina)"); }, get 'es-PY'() { return t("common.espanholParaguai", "Espanhol (Paraguai)"); },
    get 'es-UY'() { return t("common.espanholUruguai", "Espanhol (Uruguai)"); }, get 'es-ES'() { return t("common.espanholEspanha", "Espanhol (Espanha)"); }, get 'en-US'() { return t("common.inglesEstadosUnidos", "Inglês (Estados Unidos)"); }, get 'ja-JP'() { return t("common.japonesJapao", "Japonês (Japão)"); },
    get 'es-BO'() { return t("common.espanholBolivia", "Espanhol (Bolívia)"); }, get 'es-MX'() { return t("common.espanholMexico", "Espanhol (México)"); }, get 'en-CA'() { return t("common.inglesCanada", "Inglês (Canadá)"); }, get 'en-AU'() { return t("common.inglesAustralia", "Inglês (Austrália)"); },
  }),
);

/** Os formatos de número e data que o perfil aceita. */
export const LOCALES_DO_PERFIL = Object.freeze(Object.keys(ROTULO_DO_LOCALE));

/** O que o país escolhido sugere para o perfil; país desconhecido não sugere nada. @param {string} pais */
export const sugestaoDoPais = (pais) => (PAISES[pais] ? { moeda: PAISES[pais].moeda, locale: PAISES[pais].locale } : null);
