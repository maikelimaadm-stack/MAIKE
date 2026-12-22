/**
 * D-PROD-726 — o setor de uma linha (cerca, rio, estrada) ou de um ponto comum, pela posição no mapa.
 *
 * O cadastro da linha e o do ponto de referência não guardam setor nem área: o setor é o da área onde o ponto está, ou
 * o das áreas em que a linha entra ou encosta. Cerca de divisa vale para os dois lados.
 *
 * Puro: sem React, sem provider, sem `window`, sem storage.
 */
import { parseVertex, parseVertices } from '@/lib/geografia';

/** @typedef {{ lat: number, lng: number }} Lugar */
/** @typedef {{ area: any, anel: Lugar[], n: number, s: number, l: number, o: number }} AreaMedida */

/** A cerca é desenhada em cima da divisa, quase nunca exata: até esta distância do contorno ela encosta na área. */
const ENCOSTA_M = 15;
const METROS_POR_GRAU = 111320;

/** @param {any} area @returns {AreaMedida | null} */
const medir = (area) => {
  const anel = parseVertices(area?.coordenadas?.coords);
  if (anel.length < 3) return null;
  let n = -Infinity, s = Infinity, l = -Infinity, o = Infinity;
  for (const p of anel) {
    n = Math.max(n, p.lat); s = Math.min(s, p.lat);
    l = Math.max(l, p.lng); o = Math.min(o, p.lng);
  }
  return { area, anel, n, s, l, o };
};

/** @param {any[]} areas @returns {AreaMedida[]} */
const medirTodas = (areas) => /** @type {AreaMedida[]} */ ((areas || []).map(medir).filter(Boolean));

/** @param {Lugar} p @param {Lugar[]} anel */
const dentro = (p, anel) => {
  let sim = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const a = anel[i], b = anel[j];
    if (a.lng > p.lng !== b.lng > p.lng && p.lat < ((b.lat - a.lat) * (p.lng - a.lng)) / (b.lng - a.lng) + a.lat) sim = !sim;
  }
  return sim;
};

/** Distância em metros do ponto ao trecho a–b (plano local: basta para poucos metros). @param {Lugar} p @param {Lugar} a @param {Lugar} b */
const distanciaAoTrecho = (p, a, b) => {
  const kx = METROS_POR_GRAU * Math.cos((p.lat * Math.PI) / 180);
  const ax = (a.lng - p.lng) * kx, ay = (a.lat - p.lat) * METROS_POR_GRAU;
  const dx = (b.lng - a.lng) * kx, dy = (b.lat - a.lat) * METROS_POR_GRAU;
  const tamanho = dx * dx + dy * dy;
  const f = tamanho ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / tamanho)) : 0;
  return Math.hypot(ax + f * dx, ay + f * dy);
};

/** @param {Lugar} a @param {Lugar} b @param {Lugar} c */
const lado = (a, b, c) => Math.sign((b.lng - a.lng) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lng - a.lng));
/** Os trechos a–b e c–d se cruzam? @param {Lugar} a @param {Lugar} b @param {Lugar} c @param {Lugar} d */
const cruzam = (a, b, c, d) => lado(a, b, c) !== lado(a, b, d) && lado(c, d, a) !== lado(c, d, b);

/**
 * A linha entra na área, atravessa ou corre encostada no contorno dela?
 * @param {Lugar[]} linha @param {AreaMedida} m
 */
const linhaNaArea = (linha, { anel, n, s, l, o }) => {
  const folgaLat = ENCOSTA_M / METROS_POR_GRAU;
  const folgaLng = folgaLat / Math.max(0.1, Math.cos((n * Math.PI) / 180));
  for (let i = 0; i < linha.length; i++) {
    const a = linha[i], b = linha[Math.min(i + 1, linha.length - 1)];
    if (Math.min(a.lat, b.lat) > n + folgaLat || Math.max(a.lat, b.lat) < s - folgaLat) continue;
    if (Math.min(a.lng, b.lng) > l + folgaLng || Math.max(a.lng, b.lng) < o - folgaLng) continue;
    if (dentro(a, anel) || dentro(b, anel)) return true;
    for (let j = 0, k = anel.length - 1; j < anel.length; k = j++) {
      const c = anel[k], d = anel[j];
      if (cruzam(a, b, c, d)) return true;
      if (distanciaAoTrecho(a, c, d) <= ENCOSTA_M || distanciaAoTrecho(b, c, d) <= ENCOSTA_M) return true;
      if (distanciaAoTrecho(c, a, b) <= ENCOSTA_M) return true;
    }
  }
  return false;
};

/**
 * A área onde o ponto está (a menor, quando uma área fica dentro de outra), ou null.
 * @param {unknown} coordenadas @param {any[]} areas
 * @returns {any | null}
 */
export const areaDaPosicao = (coordenadas, areas) => {
  const lugar = parseVertex(coordenadas);
  if (!lugar) return null;
  const achadas = medirTodas(areas).filter((m) => dentro(lugar, m.anel));
  achadas.sort((a, b) => (a.n - a.s) * (a.l - a.o) - (b.n - b.s) * (b.l - b.o));
  return achadas[0]?.area ?? null;
};

/**
 * Linhas em que alguma das áreas (as do setor escolhido) encosta. Linha longe de qualquer área não tem setor e sai.
 * @param {any[]} linhas @param {any[]} areasDoSetor
 */
export const linhasNasAreas = (linhas, areasDoSetor) => {
  const medidas = medirTodas(areasDoSetor);
  return (linhas || []).filter((linha) => {
    const trechos = parseVertices(linha?.coordenadas?.coords);
    return trechos.length > 0 && medidas.some((m) => linhaNaArea(trechos, m));
  });
};
