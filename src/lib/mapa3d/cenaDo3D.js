/**
 * D-PROD-584 — a cena do modo 3D do Mapa Geral: o que o mapa 3D desenha, igual no site, no Android e no iPhone.
 *
 * O 3D só mostra (não edita nem move lote): os pastos na cor do Mapa Geral, presos ao relevo, com o contorno; as linhas
 * (cerca, estrada, rede) na cor delas; o nome de cada pasto com as cabeças dos lotes que estão nele. A câmera começa
 * inclinada, olhando para a caixa que contém os pastos mostrados.
 *
 * Tudo aqui é dado puro (sem mapa): o site entrega a cena ao mapa 3D do navegador e o app entrega a mesma cena ao mapa
 * 3D nativo (mapa3d.js). Cores em "#rrggbb" e opacidade de 0 a 1, para os três lerem do mesmo jeito.
 */
import { parseVertices } from "@/lib/geografia/coords.js";
import { centroideArea } from "@/lib/maplibre/mapaGeralRender.js";
import { estiloDoPoligono, poligonosDasAreas, polilinhasDasLinhas } from "@/lib/mapaNativo/mapaGoogleNativo.js";

/** Inclinação da câmera ao abrir (graus a partir de olhar reto para baixo). */
export const INCLINACAO_DO_3D = 60;
/** Distância mínima e máxima da câmera ao centro (m). */
export const DISTANCIA_MINIMA_M = 600;
export const DISTANCIA_MAXIMA_M = 60000;
/** No 3D o preenchimento fica mais leve que no mapa de cima: o relevo e o satélite aparecem por baixo. */
export const OPACIDADE_MAXIMA_NO_3D = 0.5;
/** Cor do pasto sem cor válida. */
const COR_PADRAO = "#94a3b8";
const METROS_POR_GRAU = 111320;

/**
 * Cor em "#rrggbb" (aceita "#rgb", "#rrggbb" e "rgb(r, g, b)"); qualquer outra coisa vira a cor padrão.
 * @param {unknown} cor
 */
export function corHex(cor) {
  const t = String(cor ?? "").trim().toLowerCase();
  const curta = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(t);
  if (curta) return `#${curta[1]}${curta[1]}${curta[2]}${curta[2]}${curta[3]}${curta[3]}`;
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/.exec(t);
  if (rgb) {
    const h = (/** @type {string} */ v) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, "0");
    return `#${h(rgb[1])}${h(rgb[2])}${h(rgb[3])}`;
  }
  return COR_PADRAO;
}

/**
 * A câmera que enquadra a caixa: centro da caixa, distância pela diagonal, inclinada e virada para o norte.
 * @param {{ sul: number, oeste: number, norte: number, leste: number } | null} caixa
 */
export function cameraDaCaixa(caixa) {
  if (!caixa) return null;
  const lat = (caixa.sul + caixa.norte) / 2;
  const lng = (caixa.oeste + caixa.leste) / 2;
  const altura = (caixa.norte - caixa.sul) * METROS_POR_GRAU;
  const largura = (caixa.leste - caixa.oeste) * METROS_POR_GRAU * Math.cos((lat * Math.PI) / 180);
  const diagonal = Math.hypot(altura, largura);
  const distancia = Math.round(Math.min(DISTANCIA_MAXIMA_M, Math.max(DISTANCIA_MINIMA_M, diagonal * 1.6)));
  return { lat, lng, altitude: 0, inclinacao: INCLINACAO_DO_3D, rumo: 0, distancia };
}

/**
 * Texto do nome no 3D: o nome do pasto e, com gado nele, as cabeças ("Pasto 3 · 120 cab.").
 * @param {string} nome @param {number} cabecas
 */
export function textoDoNome(nome, cabecas) {
  const n = String(nome || "").trim();
  if (!n) return "";
  return cabecas > 0 ? `${n} · ${cabecas.toLocaleString("pt-BR")} cab.` : n;
}

/**
 * Cabeças por pasto (id da área → soma das cabeças dos lotes que estão nela).
 * @param {Array<{ area_atual_id?: unknown, quantidade_cabecas?: unknown }>} lotes
 * @returns {Map<string, number>}
 */
export function cabecasPorPasto(lotes) {
  /** @type {Map<string, number>} */
  const soma = new Map();
  for (const l of lotes || []) {
    if (l?.area_atual_id == null) continue;
    const id = String(l.area_atual_id);
    soma.set(id, (soma.get(id) || 0) + (Number(l.quantidade_cabecas) || 0));
  }
  return soma;
}

/**
 * @typedef {{ lat: number, lng: number }} Ponto
 * @typedef {{
 *   camera: { lat: number, lng: number, altitude: number, inclinacao: number, rumo: number, distancia: number },
 *   pastos: Array<{ id: string, pontos: Ponto[], cor: string, opacidade: number, corDoContorno: string }>,
 *   linhas: Array<{ id: string, pontos: Ponto[], cor: string }>,
 *   nomes: Array<{ id: string, lat: number, lng: number, texto: string }>,
 * }} CenaDo3D
 */

/**
 * Monta a cena do 3D com o que o Mapa Geral mostra agora (os pastos filtrados, as linhas ligadas, o estilo do pasto).
 * Sem pasto com contorno, não há cena (null): o botão 3D não aparece.
 * @param {{ areas: any[], corDaArea: (area: any) => string, estiloPasto?: string, linhas?: any[], lotes?: any[] }} dados
 * @returns {CenaDo3D | null}
 */
export function montarCenaDo3D({ areas, corDaArea, estiloPasto, linhas = [], lotes = [] }) {
  const poligonos = poligonosDasAreas(areas || [], corDaArea, estiloPasto);
  if (!poligonos.length) return null;
  let sul = Infinity, oeste = Infinity, norte = -Infinity, leste = -Infinity;
  const pastos = poligonos.map((p) => {
    for (const v of p.paths) {
      sul = Math.min(sul, v.lat);
      norte = Math.max(norte, v.lat);
      oeste = Math.min(oeste, v.lng);
      leste = Math.max(leste, v.lng);
    }
    const cor = corHex(p.fillColor);
    const estilo = estiloDoPoligono(estiloPasto, cor);
    return {
      id: p.tag,
      pontos: p.paths,
      cor,
      opacidade: Math.min(OPACIDADE_MAXIMA_NO_3D, estilo.fillOpacity),
      corDoContorno: corHex(estilo.strokeColor),
    };
  });
  const camera = cameraDaCaixa({ sul, oeste, norte, leste });
  if (!camera) return null;
  const cabecas = cabecasPorPasto(lotes);
  const nomes = [];
  for (const area of areas || []) {
    if (area?.id == null || parseVertices(area?.coordenadas?.coords).length < 3) continue;
    const centro = centroideArea(area);
    const texto = textoDoNome(area.nome, cabecas.get(String(area.id)) || 0);
    if (!centro || !texto) continue;
    nomes.push({ id: String(area.id), lat: centro.lat, lng: centro.lng, texto });
  }
  const linhasDaCena = polilinhasDasLinhas(linhas).map((l) => ({ id: l.tag, pontos: l.path, cor: corHex(l.strokeColor) }));
  return { camera, pastos, linhas: linhasDaCena, nomes };
}

/**
 * O pasto tocado no 3D: pelo id (o app manda o pasto tocado) ou pelo lugar (o site manda o ponto do toque).
 * @param {{ areaId?: unknown, lat?: unknown, lng?: unknown } | null | undefined} toque
 * @param {any[]} areas
 * @param {(ponto: Ponto) => any} areaNoPonto
 */
export function pastoDoToque(toque, areas, areaNoPonto) {
  if (!toque) return null;
  if (toque.areaId != null && toque.areaId !== "") {
    return (areas || []).find((a) => String(a?.id) === String(toque.areaId)) || null;
  }
  const lat = Number(toque.lat), lng = Number(toque.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return areaNoPonto({ lat, lng }) || null;
}
