/**
 * D-PROD-384 — os lotes perto um do outro viram um GRUPO no mapa do app: uma bolinha com o total de cabeças. Os
 * ícones têm tamanho fixo na tela; de longe, em vez de se amontoarem, juntam-se. O grupo é calculado por zoom INTEIRO
 * (não muda dentro do mesmo nível) e só quando o mapa para; do ZOOM_SEM_GRUPO em diante, cada lote no seu lugar.
 * Tocar no grupo aproxima até o zoom em que ele se separa.
 *
 * O zoom aqui é o do mapa do Google (o do MapLibre + 1).
 */
import { baseDoTexto, contextoDeDesenho, lerPixelsDoCanvas } from "@/lib/maplibre/lotesNoMapa.js";
import { FAMILIA_NOME } from "@/lib/maplibre/nomesNoMapa.js";

/** Dois lotes a menos disto (px da tela) um do outro ficam no mesmo grupo. */
export const RAIO_DO_GRUPO_PX = 60;
/** Deste zoom em diante não há grupo: cada lote no seu lugar. */
export const ZOOM_SEM_GRUPO = 18;
/** Tamanho do ladrilho do mapa (px) no zoom 0. */
const LADRILHO_PX = 256;

/** @typedef {{ id: string, lat: number, lng: number, cabecas: number }} PontoDoLote */
/** @typedef {{ ids: string[], lat: number, lng: number, cabecas: number }} GrupoDeLotes */

/**
 * O ponto em px do "mundo" no zoom (projeção do mapa): a distância entre dois pontos é a da tela nesse zoom.
 * @param {number} lat @param {number} lng @param {number} zoom
 */
export function pixelNoMundo(lat, lng, zoom) {
  const escala = LADRILHO_PX * Math.pow(2, zoom);
  const s = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)));
  return { x: ((lng + 180) / 360) * escala, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * escala };
}

/**
 * Os grupos no zoom: cada lote ainda sem grupo junta os outros a menos de RAIO_DO_GRUPO_PX dele. O lugar do grupo é
 * o meio dos lotes (pesado pelas cabeças, ou simples sem cabeças). Lote sozinho = grupo de um.
 * Sempre na mesma ordem (pelo id): os mesmos lotes no mesmo zoom dão os mesmos grupos.
 * @param {PontoDoLote[]} pontos @param {number} zoom
 * @returns {GrupoDeLotes[]}
 */
export function agruparLotes(pontos, zoom) {
  const ordem = [...pontos].filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const px = ordem.map((p) => pixelNoMundo(p.lat, p.lng, zoom));
  const usado = new Array(ordem.length).fill(false);
  /** @type {GrupoDeLotes[]} */
  const grupos = [];
  for (let i = 0; i < ordem.length; i++) {
    if (usado[i]) continue;
    usado[i] = true;
    const membros = [i];
    for (let j = i + 1; j < ordem.length; j++) {
      if (usado[j]) continue;
      if (Math.hypot(px[j].x - px[i].x, px[j].y - px[i].y) <= RAIO_DO_GRUPO_PX) {
        usado[j] = true;
        membros.push(j);
      }
    }
    const cabecas = membros.reduce((s, k) => s + Math.max(0, Number(ordem[k].cabecas) || 0), 0);
    const peso = (/** @type {number} */ k) => (cabecas > 0 ? Math.max(0, Number(ordem[k].cabecas) || 0) / cabecas : 1 / membros.length);
    grupos.push({
      ids: membros.map((k) => ordem[k].id),
      lat: membros.reduce((s, k) => s + ordem[k].lat * peso(k), 0),
      lng: membros.reduce((s, k) => s + ordem[k].lng * peso(k), 0),
      cabecas,
    });
  }
  return grupos;
}

/**
 * O zoom (inteiro) em que os lotes do grupo deixam de estar todos juntos: para onde o toque no grupo aproxima.
 * @param {PontoDoLote[]} membros @param {number} zoom o zoom inteiro de agora
 */
export function zoomQueSepara(membros, zoom) {
  for (let z = Math.floor(zoom) + 1; z < ZOOM_SEM_GRUPO; z++) if (agruparLotes(membros, z).length > 1) return z;
  return ZOOM_SEM_GRUPO;
}

/** Um id estável para o grupo (os mesmos lotes, o mesmo id). @param {GrupoDeLotes} g */
export const idDoGrupo = (g) => `grupo|${g.ids.join(",")}`;

// ─── A bolinha do grupo ─────────────────────────────────────────────────────

export const COR_DO_GRUPO = "#334155";
export const BORDA_DO_GRUPO = "#ffffff";
export const LETRA_DO_GRUPO_PX = 12;
const BORDA_PX = 2;
const FOLGA_LADO_PX = 15;
const FOLGA_ALTO_PX = 5;

/** O texto da bolinha: o total de cabeças. @param {number} cabecas */
export const textoDoGrupo = (cabecas) => Math.max(0, Math.round(Number(cabecas) || 0)).toLocaleString("pt-BR");

/** A chave da imagem do grupo. @param {number} cabecas */
export const chaveDoGrupo = (cabecas) => `mg-grupo|${COR_DO_GRUPO}|${textoDoGrupo(cabecas)}`;

/**
 * Desenha a bolinha: fundo escuro, borda branca, o total de cabeças em branco no meio.
 * @param {{ cabecas: number, pixelRatio: number }} p
 * @returns {Promise<import('@/lib/maplibre/lotesNoMapa.js').Raster | null>}
 */
export async function desenharImagemDoGrupo({ cabecas, pixelRatio }) {
  const texto = textoDoGrupo(cabecas);
  const fonte = `700 ${LETRA_DO_GRUPO_PX}px ${FAMILIA_NOME}`;
  const medidor = contextoDeDesenho(1, 1);
  let tw = 0.6 * LETRA_DO_GRUPO_PX * texto.length;
  if (medidor) {
    medidor.font = fonte;
    const m = Number(medidor.measureText?.(texto)?.width);
    if (Number.isFinite(m)) tw = m;
  }
  const alto = Math.ceil(LETRA_DO_GRUPO_PX * 1.15) + 2 * FOLGA_ALTO_PX;
  const largo = Math.max(alto, Math.ceil(Math.max(14, tw)) + 2 * FOLGA_LADO_PX);
  const w = largo + 2 * BORDA_PX;
  const h = alto + 2 * BORDA_PX;
  const largura = Math.max(1, Math.round(w * pixelRatio));
  const altura = Math.max(1, Math.round(h * pixelRatio));
  const ctx = contextoDeDesenho(largura, altura);
  if (!ctx) return null;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  const r = alto / 2;
  ctx.beginPath();
  ctx.moveTo(BORDA_PX + r, BORDA_PX);
  ctx.lineTo(BORDA_PX + largo - r, BORDA_PX);
  ctx.arc(BORDA_PX + largo - r, BORDA_PX + r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(BORDA_PX + r, BORDA_PX + alto);
  ctx.arc(BORDA_PX + r, BORDA_PX + r, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
  ctx.fillStyle = COR_DO_GRUPO;
  ctx.fill();
  ctx.lineWidth = BORDA_PX;
  ctx.strokeStyle = BORDA_DO_GRUPO;
  ctx.stroke();
  ctx.font = fonte;
  ctx.textAlign = "center";
  ctx.fillStyle = BORDA_DO_GRUPO;
  ctx.fillText(texto, w / 2, baseDoTexto(ctx, texto, h / 2));
  const imagem = lerPixelsDoCanvas(ctx, largura, altura);
  return imagem ? { imagem, pixelRatio, w, h } : null;
}

/** Pedido da imagem do grupo. @param {number} cabecas @param {number} pixelRatio */
export function pedidoDaImagemDoGrupo(cabecas, pixelRatio) {
  return { chave: chaveDoGrupo(cabecas), gerar: () => desenharImagemDoGrupo({ cabecas, pixelRatio }) };
}
