/*
 * D-PROD-602 — o botão de centralizar do Mapa Geral no celular, em dois toques.
 *
 * 1º toque: o mapa vai para a pessoa, em nível de rua (zoom 17 do MapLibre, ou o máximo que o mapa tiver, se for
 *    menor).
 * 2º toque, com o mapa ainda parado onde o 1º deixou: volta para a visão geral da fazenda (a fazenda inteira na tela).
 *    Esteja a pessoa dentro ou fora da fazenda, o 2º toque mostra a fazenda inteira. A visão geral nunca pede um zoom
 *    que o mapa não tem (no máximo o maior zoom do mapa, e nunca mais que 18, o mesmo do primeiro enquadramento).
 * Se a pessoa mexeu no mapa depois do 1º toque, o próximo toque centraliza de novo (é um 1º toque).
 *
 * Só regra de tela: nada aqui grava ou lê do servidor.
 */

/** O nível de rua do 1º toque (zoom do MapLibre; o mapa do Google converte). */
export const ZOOM_DA_RUA = 17;

/** O zoom mais perto da visão geral (o mesmo do primeiro enquadramento da fazenda). */
export const ZOOM_MAXIMO_DA_VISAO_GERAL = 18;

/** Quanto o centro do mapa pode ter andado (m) e ainda contar como "parado onde o 1º toque deixou". */
export const FOLGA_DO_CENTRO_M = 40;

/**
 * Distância entre dois pontos (m), pela fórmula de haversine.
 * @param {{ lat: number, lng: number }} a
 * @param {{ lat: number, lng: number }} b
 */
export function distanciaEmMetros(a, b) {
  const r = 6371000;
  const rad = (/** @type {number} */ g) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

const valido = (/** @type {any} */ p) => Boolean(p) && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));

/**
 * O que o toque no botão faz agora.
 * @param {{ centradoEm?: { lat: number, lng: number } | null, centroAtual?: { lat: number, lng: number } | null, folgaM?: number }} p
 *   `centradoEm`: onde o 1º toque deixou o mapa (nada = ainda não houve 1º toque, ou ele já foi usado);
 *   `centroAtual`: o meio do mapa agora.
 * @returns {"visao-geral" | "centralizar"}
 */
export function acaoDoToqueNoCentralizar({ centradoEm = null, centroAtual = null, folgaM = FOLGA_DO_CENTRO_M } = {}) {
  if (!valido(centradoEm) || !valido(centroAtual)) return "centralizar";
  return distanciaEmMetros(/** @type {any} */ (centradoEm), /** @type {any} */ (centroAtual)) <= folgaM ? "visao-geral" : "centralizar";
}

/**
 * O zoom do 1º toque: o nível de rua, ou o máximo do mapa se ele não chega lá.
 * @param {number | null | undefined} [zoomMaximoDoMapa]
 */
export function zoomDaRua(zoomMaximoDoMapa) {
  return Number.isFinite(zoomMaximoDoMapa) ? Math.min(ZOOM_DA_RUA, /** @type {number} */ (zoomMaximoDoMapa)) : ZOOM_DA_RUA;
}

/**
 * O zoom mais perto que a visão geral pode chegar: nunca além do que o mapa tem.
 * @param {number | null | undefined} [zoomMaximoDoMapa]
 */
export function zoomMaximoDaVisaoGeral(zoomMaximoDoMapa) {
  return Number.isFinite(zoomMaximoDoMapa) ? Math.min(ZOOM_MAXIMO_DA_VISAO_GERAL, /** @type {number} */ (zoomMaximoDoMapa)) : ZOOM_MAXIMO_DA_VISAO_GERAL;
}
