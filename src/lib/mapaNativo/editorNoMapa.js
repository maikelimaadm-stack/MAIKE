/**
 * D-PROD-385 — as contas do editor no mapa: o ímã (grudar a mira num ponto ou numa divisa que já existe) e os pontos do
 * meio de cada lado (onde entra um ponto novo na edição da forma). Tudo em px da tela, com a projeção da câmera.
 */
import { EDITOR_VISUAL } from "@/lib/maplibre/estiloAreas.js";
import { numeroNaTela } from "@/lib/regional/formato";

/** O ímã gruda a menos disto (px) de um ponto ou de uma divisa. */
export const IMA_TOLERANCIA_PX = 16;
/** O tamanho dos botões redondos do mapa (px): régua, imagem, ímã, localização, atualizar, mover e o "+". */
export const BOTAO_DO_MAPA_PX = 52;
/** O desenho do editor, o mesmo do cadastro (`EDITOR_VISUAL`): linha, ponto, ponto do meio e o anel do ímã. */
export const VISUAL = EDITOR_VISUAL;

/**
 * A metragem de cada lado do desenho (a régua, o pasto, a linha): letra e pílula. A letra é a mesma na metragem presa
 * ao mapa (marcador) e na do lado que está sendo desenhado (ao lado da mira).
 */
export const MEDIDA_VISUAL = Object.freeze({ letra: 9.5, altura: 16, margem: 5, cor: "#1e293b", fundo: "rgba(255, 255, 255, 0.95)" });
/** Com os pontinhos do meio à mostra (edição da forma), a metragem fica acima do meio do lado (px): não cobre o pontinho. */
export const MEDIDA_ACIMA_DO_MEIO_PX = 16;

/** @typedef {{ lat: number, lng: number }} LatLng */
/** @typedef {{ pontos: LatLng[], fechado: boolean }} AlvoDoIma */

/**
 * Onde a mira gruda: o ponto mais perto (um canto vale mais do que o meio de um lado). Sem nada perto, null.
 * @param {{ x: number, y: number }} mira px da mira
 * @param {AlvoDoIma[]} alvos pastos (fechados) e linhas que já existem
 * @param {(lat: number, lng: number) => ({ x: number, y: number } | null)} projetar
 * @param {number} [tolerancia]
 * @returns {{ lat: number, lng: number, x: number, y: number, tipo: "ponto" | "divisa" } | null}
 */
export function grudar(mira, alvos, projetar, tolerancia = IMA_TOLERANCIA_PX) {
  if (!mira || typeof projetar !== "function") return null;
  /** @type {any} */
  let melhorPonto = null;
  /** @type {any} */
  let melhorDivisa = null;
  for (const alvo of alvos || []) {
    const pts = alvo?.pontos || [];
    const px = pts.map((p) => projetar(p.lat, p.lng));
    for (let i = 0; i < pts.length; i++) {
      const a = px[i];
      if (!a) continue;
      const d = Math.hypot(a.x - mira.x, a.y - mira.y);
      if (d <= tolerancia && (!melhorPonto || d < melhorPonto.d)) melhorPonto = { d, lat: pts[i].lat, lng: pts[i].lng, x: a.x, y: a.y };
      const j = i + 1 < pts.length ? i + 1 : alvo.fechado ? 0 : -1;
      const b = j >= 0 ? px[j] : null;
      if (!b || j === i) continue;
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const tam2 = vx * vx + vy * vy;
      if (!(tam2 > 0)) continue;
      const t = Math.max(0, Math.min(1, ((mira.x - a.x) * vx + (mira.y - a.y) * vy) / tam2));
      const x = a.x + vx * t;
      const y = a.y + vy * t;
      const dd = Math.hypot(x - mira.x, y - mira.y);
      if (dd <= tolerancia && (!melhorDivisa || dd < melhorDivisa.d)) {
        melhorDivisa = { d: dd, lat: pts[i].lat + (pts[j].lat - pts[i].lat) * t, lng: pts[i].lng + (pts[j].lng - pts[i].lng) * t, x, y };
      }
    }
  }
  if (melhorPonto) return { lat: melhorPonto.lat, lng: melhorPonto.lng, x: melhorPonto.x, y: melhorPonto.y, tipo: "ponto" };
  if (melhorDivisa) return { lat: melhorDivisa.lat, lng: melhorDivisa.lng, x: melhorDivisa.x, y: melhorDivisa.y, tipo: "divisa" };
  return null;
}

/**
 * O meio de cada lado do desenho: `depoisDe` é o índice do ponto de antes (o ponto novo entra logo depois dele).
 * @param {LatLng[]} pontos @param {boolean} fechado
 * @returns {Array<LatLng & { depoisDe: number }>}
 */
export function pontosDoMeio(pontos, fechado) {
  const lista = [];
  const n = pontos?.length || 0;
  for (let i = 0; i < n; i++) {
    const j = i + 1 < n ? i + 1 : fechado && n >= 3 ? 0 : -1;
    if (j < 0) continue;
    lista.push({ lat: (pontos[i].lat + pontos[j].lat) / 2, lng: (pontos[i].lng + pontos[j].lng) / 2, depoisDe: i });
  }
  return lista;
}

/** @param {number} m metragem de um lado: sempre em metros inteiros (km só no total) */
export function metrosDoLado(m) {
  return `${numeroNaTela(Math.round(m > 0 ? m : 0))} m`;
}

/**
 * Os lados do desenho, cada um com o meio (onde fica a metragem) e as duas pontas; numa área, o lado que fecha também.
 * @param {LatLng[]} pontos @param {boolean} fechado
 * @returns {Array<{ a: LatLng, b: LatLng, lat: number, lng: number }>}
 */
export function ladosDoDesenho(pontos, fechado) {
  const n = pontos?.length || 0;
  if (n < 2) return [];
  const lista = [];
  for (let i = 0; i + 1 < n; i++) lista.push([pontos[i], pontos[i + 1]]);
  if (fechado && n >= 3) lista.push([pontos[n - 1], pontos[0]]);
  return lista.map(([a, b]) => ({ a, b, lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }));
}

/** Os alvos do ímã a partir das áreas e das linhas do mapa (menos o item em edição). */
export function alvosDoIma(areas, linhas, parseVertices, idFora = null) {
  /** @type {AlvoDoIma[]} */
  const alvos = [];
  for (const a of areas || []) {
    if (idFora != null && String(a?.id) === String(idFora)) continue;
    const pontos = parseVertices(a?.coordenadas?.coords);
    if (pontos.length >= 3) alvos.push({ pontos, fechado: true });
  }
  for (const l of linhas || []) {
    if (idFora != null && String(l?.id) === String(idFora)) continue;
    const pontos = parseVertices(l?.coordenadas?.coords);
    if (pontos.length >= 2) alvos.push({ pontos, fechado: false });
  }
  return alvos;
}

/**
 * Os dois desenhos têm os mesmos pontos, na mesma ordem? (Nada mudou: não há o que gravar nem o que desfazer.)
 * @param {LatLng[]} a @param {LatLng[]} b
 */
export function mesmosPontos(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((p, i) => Math.abs(p.lat - b[i].lat) < 1e-9 && Math.abs(p.lng - b[i].lng) < 1e-9);
}

/**
 * O desenho inteiro está à vista, com folga das bordas? Se está, o mapa não precisa sair do lugar para editá-lo.
 * @param {LatLng[]} pontos
 * @param {{ largura?: number, altura?: number, projetar?: (lat: number, lng: number) => ({ x: number, y: number } | null) } | null} camera
 * @param {number} [folga] px
 */
export function cabeNaTela(pontos, camera, folga = 56) {
  if (!camera?.projetar || !(Number(camera.largura) > 0) || !(Number(camera.altura) > 0) || !pontos?.length) return false;
  return pontos.every((p) => {
    const q = camera.projetar?.(p.lat, p.lng);
    return Boolean(q) && q.x >= folga && q.x <= Number(camera.largura) - folga && q.y >= folga && q.y <= Number(camera.altura) - folga;
  });
}

/**
 * Os hectares de um pasto depois de mudar a forma dele no mapa, pelas regras do formulário da área:
 * - infraestrutura (curral, sede…) não tem hectares: fica 0;
 * - a área total é a do desenho;
 * - a pastejada que era IGUAL à total continua igual à total nova; a que era menor fica como está, sem passar da
 *   total nova.
 * @param {{ tipo_cultura?: string, tamanho_hectares?: unknown, area_pastejada?: unknown }} item
 * @param {number} hectaresDoDesenho
 * @returns {{ tamanho_hectares: number, area_pastejada?: number }}
 */
export function hectaresDepoisDaForma(item, hectaresDoDesenho) {
  if (item?.tipo_cultura === "Infraestrutura") return { tamanho_hectares: 0 };
  const total = Number.isFinite(hectaresDoDesenho) ? parseFloat(hectaresDoDesenho.toFixed(2)) : 0;
  const totalAntes = Number(item?.tamanho_hectares);
  const pastejada = item?.area_pastejada == null || item.area_pastejada === "" ? NaN : Number(item.area_pastejada);
  if (!Number.isFinite(pastejada)) return { tamanho_hectares: total };
  if (Number.isFinite(totalAntes) && totalAntes > 0 && Math.abs(pastejada - totalAntes) < 0.005) return { tamanho_hectares: total, area_pastejada: total };
  if (pastejada > total) return { tamanho_hectares: total, area_pastejada: total };
  return { tamanho_hectares: total };
}

/**
 * D-PROD-402 — no computador (mouse), o clique no mapa inclui o ponto. Até este tanto de movimento (px) entre apertar
 * e soltar é clique; passou disso, é o mapa sendo arrastado (ou o ponto, se o aperto começou num ponto).
 */
export const CLIQUE_MAXIMO_PX = 5;

/**
 * D-PROD-402 — o aparelho tem mouse (computador)? Pela mídia `(hover: hover) and (pointer: fine)`. Sem `matchMedia`
 * (teste, navegador antigo), não: fica o jeito do toque, pela mira.
 * @param {any} [janela] o `window` (o teste injeta um falso)
 */
export function temMouse(janela = typeof window === "undefined" ? undefined : window) {
  try {
    return Boolean(janela?.matchMedia?.("(hover: hover) and (pointer: fine)")?.matches);
  } catch {
    return false;
  }
}

/**
 * D-PROD-402 — o que está debaixo do ponteiro (px da tela): um ponto do desenho (vale mais) ou um pontinho do meio.
 * @param {{ x: number, y: number }} lugar
 * @param {LatLng[]} pontos
 * @param {Array<LatLng & { depoisDe: number }>} meios
 * @param {(lat: number, lng: number) => ({ x: number, y: number } | null)} projetar
 * @param {number} raio px
 * @returns {{ tipo: "ponto" | "meio", i: number } | null}
 */
export function alvoNaTela(lugar, pontos, meios, projetar, raio) {
  if (!lugar || typeof projetar !== "function") return null;
  /** @param {LatLng} p */
  const distancia = (p) => {
    const q = projetar(p.lat, p.lng);
    return q ? Math.hypot(q.x - lugar.x, q.y - lugar.y) : Infinity;
  };
  let melhor = /** @type {{ tipo: "ponto" | "meio", i: number, d: number } | null} */ (null);
  (pontos || []).forEach((p, i) => {
    const d = distancia(p);
    if (d <= raio && (!melhor || d < melhor.d)) melhor = { tipo: "ponto", i, d };
  });
  if (melhor) return { tipo: melhor.tipo, i: melhor.i };
  (meios || []).forEach((m) => {
    const d = distancia(m);
    if (d <= raio && (!melhor || d < melhor.d)) melhor = { tipo: "meio", i: m.depoisDe, d };
  });
  return melhor ? { tipo: melhor.tipo, i: melhor.i } : null;
}
