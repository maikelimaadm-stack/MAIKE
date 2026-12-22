import { t } from "@/lib/i18n";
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
  const quem = n === 1 ? t("maps.loteNome", "Lote {{nome}}", { nome: pego.lotes[0]?.nome || "" }).trim() : t("maps.nLotes", "{{n}} lotes", { n });
  const de = nomeDoPasto ? ` (${nomeDoPasto})` : "";
  return t("livestock.toqueNoPastoDeDestino", "{{quem}}{{de}}: toque no pasto de destino", { quem, de });
}

/**
 * D-PROD-430: a frase da faixa com o "Mover" ligado e nenhum lote pego. Onde o ícone arrasta (app), ensina o arrastar;
 * os dois toques continuam valendo.
 * @param {boolean} arrasta
 */
export function fraseDoMoverLotes(arrasta) {
  return arrasta ? t("livestock.moverLotesSegureOLoteEArraste", "Mover lotes: segure o lote e arraste até o pasto de destino") : t("livestock.moverLotesToqueNoLoteQueQuer", "Mover lotes: toque no lote que quer mover");
}

/**
 * D-PROD-455: como o Mapa Geral oferece o mover dos lotes, a partir do mapa que está aberto. A mesma regra no app e no
 * site (R14).
 *  - Sem a permissão `mover_lotes`: nada.
 *  - O outro mapa (só quando o Google não abriu nesta sessão): o botão "Mover" liga o arrastar, como sempre foi.
 *  - O mapa do Google ainda abrindo (`mapa` vazio): nada, nem o botão nem a faixa, porque ainda não se sabe se o lote
 *    arrasta. Antes, a escolha antiga "Mover ligado", gravada no aparelho, mostrava a faixa dos dois toques e o botão
 *    no site até o mapa terminar de abrir.
 *  - O mapa do Google que arrasta (site e APK 9 em diante): o lote arrasta sempre, sem o botão e sem a faixa.
 *  - O mapa do Google que não arrasta (APK antigo): o botão "Mover" e, ligado, os dois toques com a faixa.
 *  - D-PROD-602: no celular, o outro mapa também arrasta SEMPRE (com a permissão), sem depender do "Mover" gravado; o
 *    botão some, como no mapa do Google que arrasta. A preferência "Mover" continua valendo só para o toque simples
 *    (os dois toques do mapa do Google que não arrasta). Computador e tablet não mudam.
 * @param {{ mapaGoogle: boolean, mapa: { arrastaLotes?: boolean } | null | undefined, podeMover: boolean, moverLigado: boolean, celular?: boolean }} p
 * @returns {{ arrastaSempre: boolean, porToque: boolean, botao: boolean }}
 */
export function comoMoverLotes({ mapaGoogle, mapa, podeMover, moverLigado, celular = false }) {
  const nada = { arrastaSempre: false, porToque: false, botao: false };
  if (!podeMover) return nada;
  if (!mapaGoogle) return celular ? { ...nada, arrastaSempre: true } : { ...nada, botao: true };
  if (!mapa) return nada;
  if (mapa.arrastaLotes) return { ...nada, arrastaSempre: true };
  return { arrastaSempre: false, porToque: Boolean(moverLigado), botao: true };
}
