/**
 * D-PROD-384 — os nomes dos pastos no mapa do app por TABELA, sem conta de encaixe.
 *
 * O nome é um marcador de tamanho fixo na tela (como os nomes do próprio mapa do Google). Pelo zoom em que o mapa
 * PAROU: o nome inteiro, por pasto (pelo tamanho dele); antes disso a sigla, todas as siglas juntas; de longe, nada. Nada de "a mesma
 * letra para todos", de caber no pasto nem de desviar de ícone: só consultas a tabelas fixas, as mesmas em qualquer
 * fazenda. Perto (zoom 17 em diante) a letra cresce em degraus.
 *
 * O zoom aqui é o do mapa do Google (o do MapLibre + 1).
 */

/**
 * Faixas de tamanho do pasto (ha), do maior para o menor: `nomeAPartirDe` é o zoom em que o nome inteiro (com os
 * hectares) aparece. Pasto grande mostra o nome de longe; pasto pequeno, só de perto.
 * @type {ReadonlyArray<Readonly<{ acimaDe: number, nomeAPartirDe: number }>>}
 */
export const FAIXAS_DOS_PASTOS = Object.freeze([
  Object.freeze({ acimaDe: 30000, nomeAPartirDe: 9 }),
  Object.freeze({ acimaDe: 20000, nomeAPartirDe: 10 }),
  Object.freeze({ acimaDe: 5000, nomeAPartirDe: 10 }),
  Object.freeze({ acimaDe: 1000, nomeAPartirDe: 12 }),
  Object.freeze({ acimaDe: 100, nomeAPartirDe: 14 }),
  Object.freeze({ acimaDe: 10, nomeAPartirDe: 15 }),
  Object.freeze({ acimaDe: -Infinity, nomeAPartirDe: 16 }),
]);

/**
 * As siglas aparecem TODAS JUNTAS a partir deste zoom (ou nenhuma): no pasto que ainda não mostra o nome inteiro, a
 * sigla. Na fazenda com mais de MUITOS_PASTOS pastos, a partir de ZOOM_DAS_SIGLAS_COM_MUITOS.
 */
export const ZOOM_DAS_SIGLAS = 13;
export const ZOOM_DAS_SIGLAS_COM_MUITOS = 15;

/** Fazenda com mais pastos do que isto: as siglas esperam um zoom mais perto. */
export const MUITOS_PASTOS = 450;

/** Letra do nome e da linha de baixo (hectares), em px, no tamanho normal. */
export const LETRA_DO_NOME_PX = 12;
export const LETRA_DA_AREA_PX = 10;

/** Degraus da letra perto do chão: a partir do zoom, a letra × o fator (do mais perto para o mais longe). */
export const DEGRAUS_DA_LETRA = Object.freeze([
  [20, 19 / 12],
  [19.5, 18 / 12],
  [19, 17 / 12],
  [18.5, 16 / 12],
  [18, 15 / 12],
  [17.5, 14 / 12],
  [17, 13 / 12],
]);

/** Nome com mais letras do que isto é cortado em CORTE_DO_NOME + "...". */
export const MAXIMO_DE_LETRAS = 23;
export const CORTE_DO_NOME = 20;

/** Abaixo disto (ha) a linha dos hectares não aparece; acima de HECTARES_SEM_DECIMAL, sem casa decimal. */
export const HECTARES_MINIMOS = 0.5;
export const HECTARES_SEM_DECIMAL = 10;

/** Depois que o mapa para, os nomes esperam isto (ms) antes de serem revistos: um toque rápido não refaz nada. */
export const MS_ESPERA_PARADO = 250;

/** @typedef {"nome" | "sigla" | "oculto"} EstadoDoNome */

/** A faixa do pasto pelo tamanho (ha). @param {number | null | undefined} hectares */
export function faixaDoPasto(hectares) {
  const ha = Number(hectares);
  const valor = Number.isFinite(ha) ? ha : 0;
  return FAIXAS_DOS_PASTOS.find((f) => valor > f.acimaDe) || FAIXAS_DOS_PASTOS[FAIXAS_DOS_PASTOS.length - 1];
}

/**
 * O que o nome do pasto mostra neste zoom: o nome inteiro quando o pasto já chegou ao zoom dele; senão a sigla, se as
 * siglas já aparecem (todas juntas); senão nada.
 * @param {number | null | undefined} hectares @param {number} zoomGoogle @param {boolean} [muitosPastos]
 * @returns {EstadoDoNome}
 */
export function estadoDoNome(hectares, zoomGoogle, muitosPastos = false) {
  if (!Number.isFinite(zoomGoogle)) return "oculto";
  if (zoomGoogle >= faixaDoPasto(hectares).nomeAPartirDe) return "nome";
  return zoomGoogle >= (muitosPastos ? ZOOM_DAS_SIGLAS_COM_MUITOS : ZOOM_DAS_SIGLAS) ? "sigla" : "oculto";
}

/** O fator da letra neste zoom (1 longe; em degraus a partir do zoom 17). @param {number} zoomGoogle */
export function fatorDaLetra(zoomGoogle) {
  const d = DEGRAUS_DA_LETRA.find(([z]) => zoomGoogle >= z);
  return d ? d[1] : 1;
}

/** O nome como vai no mapa: sem espaços nas pontas e cortado se for comprido demais. @param {string} nome */
export function nomeNoMapa(nome) {
  const t = String(nome ?? "").trim();
  return t.length > MAXIMO_DE_LETRAS ? `${t.slice(0, CORTE_DO_NOME)}...` : t;
}

/**
 * A linha dos hectares embaixo do nome: "13 ha", "4,5 ha"; pasto pequeno (até HECTARES_MINIMOS), nenhuma.
 * @param {number | null | undefined} hectares
 * @returns {string | null}
 */
export function textoDaArea(hectares) {
  const ha = Number(hectares);
  if (!Number.isFinite(ha) || ha <= HECTARES_MINIMOS) return null;
  const valor = ha > HECTARES_SEM_DECIMAL ? Math.round(ha).toLocaleString("pt-BR") : ha.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${valor} ha`;
}

/** Os hectares do pasto: a área pastejada, ou o tamanho. @param {any} area @returns {number | null} */
export function hectaresDoPasto(area) {
  const pastejada = Number(area?.area_pastejada);
  if (Number.isFinite(pastejada) && pastejada > 0) return pastejada;
  const ha = Number(area?.tamanho_hectares);
  return Number.isFinite(ha) && ha > 0 ? ha : null;
}
