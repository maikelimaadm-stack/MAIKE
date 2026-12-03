/**
 * D-PROD-414 — mover lotes no mapa do Google (site e app) com o botão "Mover" ligado.
 *
 * O mapa do Google não arrasta os ícones dos lotes (no app eles são marcadores nativos, sem arrastar sem um APK novo),
 * então o mover é por dois toques, igual no site e no app: o primeiro toque no lote o "pega" (aparece a faixa
 * "toque no pasto de destino"); o toque num pasto (ou no lote de outro pasto) leva à movimentação com aquele pasto de
 * destino, a mesma que o arrastar abre no outro mapa. Tocar de novo no mesmo lote, ou no próprio pasto dele, solta sem
 * mover. Sem React e sem servidor.
 *
 * D-PROD-430: no app (marcadores do próprio mapa nativo), o ícone do lote também ARRASTA: segurar o ícone e arrastar
 * até o pasto abre a mesma movimentação. Os dois toques continuam valendo.
 */

/**
 * @typedef {{ lotes: any[], areaId: string }} LotePego
 * @typedef {{ tipo: "pegar", pego: LotePego } | { tipo: "mover", lotes: any[], destinoId: string } | { tipo: "soltar" } | { tipo: "nada" }} AcaoDoToque
 */

/** @param {unknown} v */
const id = (v) => (v == null || v === "" ? null : String(v));

/**
 * O toque num LOTE com o mover ligado.
 * @param {{ pego: LotePego | null, lotesTocados: any }} p `lotesTocados`: o lote ou os lotes do ícone tocado
 * @returns {AcaoDoToque}
 */
export function toqueNoLoteAoMover({ pego, lotesTocados }) {
  const lotes = (Array.isArray(lotesTocados) ? lotesTocados : [lotesTocados]).filter(Boolean);
  const areaId = id(lotes[0]?.area_atual_id);
  if (!areaId) return { tipo: "nada" };
  if (!pego) return { tipo: "pegar", pego: { lotes, areaId } };
  if (pego.areaId === areaId) return { tipo: "soltar" };
  return { tipo: "mover", lotes: pego.lotes, destinoId: areaId };
}

/**
 * O toque num PASTO com o mover ligado.
 * @param {{ pego: LotePego | null, areaTocadaId: unknown }} p
 * @returns {AcaoDoToque}
 */
export function toqueNoPastoAoMover({ pego, areaTocadaId }) {
  if (!pego) return { tipo: "nada" };
  const destinoId = id(areaTocadaId);
  if (!destinoId || destinoId === pego.areaId) return { tipo: "soltar" };
  return { tipo: "mover", lotes: pego.lotes, destinoId };
}

/**
 * A frase da faixa enquanto o lote está pego.
 * @param {LotePego} pego @param {string} [nomeDoPasto]
 */
export function fraseDoLotePego(pego, nomeDoPasto = "") {
  const n = pego.lotes.length;
  const quem = n === 1 ? `Lote ${pego.lotes[0]?.nome || ""}`.trim() : `${n} lotes`;
  const de = nomeDoPasto ? ` (${nomeDoPasto})` : "";
  return `${quem}${de}: toque no pasto de destino`;
}

/**
 * D-PROD-430: a frase da faixa com o "Mover" ligado e nenhum lote pego. Onde o ícone arrasta (app), ensina o arrastar;
 * os dois toques continuam valendo.
 * @param {boolean} arrasta
 */
export function fraseDoMoverLotes(arrasta) {
  return arrasta ? "Mover lotes: segure o lote e arraste até o pasto de destino" : "Mover lotes: toque no lote que quer mover";
}
