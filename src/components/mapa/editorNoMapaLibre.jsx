/**
 * D-PROD-385 — o editor no mapa também no mapa do site sem o Google (MapLibre): o mesmo EditorNoMapa, com
 *  - `mapaDoEditorMapLibre`: o mesmo contrato do mapa do Google (`centro`, `centrar`, `enquadrar`, `aoMudarCamera` a cada
 *    quadro), em cima do MapLibre do Mapa Geral;
 *  - `<DesenhoNaTela>`: o rascunho (linha, preenchimento, pontos e pontinhos do meio, com o toque) desenhado por cima do
 *    mapa, com as mesmas medidas do cadastro (EDITOR_VISUAL). No mapa do Google quem desenha é o próprio mapa.
 */
import React, { useEffect, useState } from "react";
import { COR_DESENHO, EDITOR_VISUAL, OPACIDADE_FILL_DESENHO } from "@/lib/maplibre/estiloAreas.js";
import { pontosDoMeio } from "@/lib/mapaNativo/editorNoMapa.js";
import "@/styles/editor-no-mapa.css";

/**
 * @param {() => any} pegarMapa devolve o mapa do MapLibre de agora (ou null)
 */
export function mapaDoEditorMapLibre(pegarMapa) {
  /** @param {any} m @param {boolean} final */
  const camera = (m, final) => {
    const el = typeof m.getContainer === "function" ? m.getContainer() : null;
    if (!el || typeof m.project !== "function") return null;
    return { final, zoom: m.getZoom(), largura: el.clientWidth, altura: el.clientHeight, projetar: (/** @type {number} */ lat, /** @type {number} */ lng) => m.project([lng, lat]) };
  };
  return {
    centro() {
      const c = pegarMapa()?.getCenter?.();
      return c ? { lat: c.lat, lng: c.lng } : null;
    },
    /** @param {number} lat @param {number} lng @param {number} [zoom] */
    centrar(lat, lng, zoom) {
      pegarMapa()?.jumpTo({ center: [lng, lat], ...(Number.isFinite(zoom) ? { zoom } : {}) });
    },
    /** @param {Array<{ lat: number, lng: number }>} pts */
    enquadrar(pts) {
      const m = pegarMapa();
      if (!m || !pts?.length) return;
      const lats = pts.map((p) => p.lat);
      const lngs = pts.map((p) => p.lng);
      m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 80, duration: 0, maxZoom: 19 });
    },
    /** @param {(c: any) => void} f */
    aoMudarCamera(f) {
      const m = pegarMapa();
      if (!m) return () => {};
      const avisar = (/** @type {boolean} */ final) => {
        const c = camera(m, final);
        if (c) f(c);
      };
      const aoMover = () => avisar(false);
      const aoParar = () => avisar(true);
      m.on("move", aoMover);
      m.on("moveend", aoParar);
      m.on("resize", aoParar);
      avisar(true);
      return () => {
        m.off("move", aoMover);
        m.off("moveend", aoParar);
        m.off("resize", aoParar);
      };
    },
  };
}

/**
 * O rascunho do editor por cima do mapa do site: acompanha o mapa a cada quadro.
 * @param {{ mapa: any, desenho: null | { tipo: string, pontos: Array<{ lat: number, lng: number }>, selecionado?: number | null, tocavel?: boolean }, aoTocar?: (alvo: { tipo: "ponto" | "meio", i: number }) => void }} p
 */
export function DesenhoNaTela({ mapa, desenho, aoTocar }) {
  const [camera, setCamera] = useState(/** @type {any} */ (null));
  useEffect(() => (mapa?.aoMudarCamera ? mapa.aoMudarCamera((/** @type {any} */ c) => setCamera(c)) : undefined), [mapa]);
  const pontos = desenho?.pontos || [];
  if (!camera?.projetar || !pontos.length) return null;
  const v = EDITOR_VISUAL;
  const px = pontos.map((p) => camera.projetar(p.lat, p.lng)).map((q) => (q ? [q.x, q.y] : [0, 0]));
  const fechado = desenho.tipo === "area" && px.length >= 3;
  const meios = desenho.tocavel ? pontosDoMeio(pontos, fechado) : [];
  const caminho = px.map((q) => q.join(",")).join(" ");
  return (
    <svg className="mk-editor-mapa__desenho" width={camera.largura} height={camera.altura} data-testid="editor-desenho-na-tela">
      {fechado && <polygon points={caminho} fill={COR_DESENHO} fillOpacity={OPACIDADE_FILL_DESENHO} stroke={COR_DESENHO} strokeWidth={v.linha} />}
      {!fechado && px.length >= 2 && <polyline points={caminho} fill="none" stroke={COR_DESENHO} strokeWidth={v.linha} />}
      {meios.map((m) => {
        const q = camera.projetar(m.lat, m.lng);
        if (!q) return null;
        return (
          <g key={`m${m.depoisDe}`} className="mk-editor-mapa__alvo" data-testid={`meio-do-desenho-${m.depoisDe}`} onClick={() => aoTocar?.({ tipo: "meio", i: m.depoisDe })}>
            <circle cx={q.x} cy={q.y} r={v.acerto.toque} fill="transparent" />
            <circle cx={q.x} cy={q.y} r={v.meio.raio} fill={COR_DESENHO} stroke="#fff" strokeWidth={1} />
          </g>
        );
      })}
      {px.map(([x, y], i) => {
        const sel = i === desenho.selecionado;
        return (
          <g key={i} className={desenho.tocavel ? "mk-editor-mapa__alvo" : undefined} data-testid={`ponto-do-desenho-${i}`} onClick={desenho.tocavel ? () => aoTocar?.({ tipo: "ponto", i }) : undefined}>
            {desenho.tocavel && <circle cx={x} cy={y} r={v.acerto.toque} fill="transparent" />}
            {sel && <circle cx={x} cy={y} r={v.selecao.raio} fill="none" stroke={COR_DESENHO} strokeWidth={v.selecao.borda} />}
            <circle cx={x} cy={y} r={sel ? v.vertice.raioAtivo : v.vertice.raio} fill="#fff" stroke={COR_DESENHO} strokeWidth={v.vertice.borda} />
          </g>
        );
      })}
    </svg>
  );
}
