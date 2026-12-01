/**
 * D-PROD-385 — o editor no mapa também no mapa do site sem o Google (MapLibre): o mesmo EditorNoMapa, com
 *  - `mapaDoEditorMapLibre`: o mesmo contrato do mapa do Google (`centro`, `centrar`, `enquadrar`, `aoMudarCamera` a cada
 *    quadro), em cima do MapLibre do Mapa Geral;
 *  - `<DesenhoNaTela>`: o rascunho (linha, preenchimento, pontos e pontinhos do meio, com o toque) desenhado por cima do
 *    mapa, com as mesmas medidas do cadastro (EDITOR_VISUAL). No mapa do Google quem desenha é o próprio mapa.
 */
import React, { useEffect, useRef, useState } from "react";
import { COR_DESENHO, EDITOR_VISUAL, OPACIDADE_FILL_DESENHO } from "@/lib/maplibre/estiloAreas.js";
import { CLIQUE_MAXIMO_PX, pontosDoMeio } from "@/lib/mapaNativo/editorNoMapa.js";
import "@/styles/editor-no-mapa.css";

/**
 * @param {() => any} pegarMapa devolve o mapa do MapLibre de agora (ou null)
 */
export function mapaDoEditorMapLibre(pegarMapa) {
  /** @param {any} m @param {boolean} final */
  const camera = (m, final) => {
    const el = typeof m.getContainer === "function" ? m.getContainer() : null;
    if (!el || typeof m.project !== "function") return null;
    return {
      final,
      zoom: m.getZoom(),
      largura: el.clientWidth,
      altura: el.clientHeight,
      projetar: (/** @type {number} */ lat, /** @type {number} */ lng) => m.project([lng, lat]),
      // D-PROD-402: o caminho de volta (px da tela → lugar no mapa), para o clique e o arrasto com o mouse
      desprojetar: (/** @type {number} */ x, /** @type {number} */ y) => {
        const ll = m.unproject([x, y]);
        return ll && Number.isFinite(ll.lat) ? { lat: ll.lat, lng: ll.lng } : null;
      },
    };
  };
  return {
    /** D-PROD-402: o elemento do mapa (o clique e o arrasto com o mouse são ouvidos nele). */
    elemento() {
      return pegarMapa()?.getContainer?.() || null;
    },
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
 *
 * D-PROD-402: o toque nos pontos vale também no desenho novo (não só no "Editar forma"). No celular, o dedo pode
 * arrastar o ponto direto: apertar num ponto (ou num pontinho do meio) e arrastar manda `arrasto` "comeca" / "move" /
 * "solta" com o lugar do dedo na tela; só tocar (sem arrastar) é o toque de sempre (seleciona). O arrasto do mapa
 * continua: o dedo fora dos pontos cai no mapa. Com `desenho.mouse` (computador), os pontos não pegam nada: quem
 * cuida do clique e do arrasto com o mouse é o editor, no elemento do mapa.
 * @param {{ mapa: any, desenho: null | { tipo: string, pontos: Array<{ lat: number, lng: number }>, selecionado?: number | null, tocavel?: boolean, mouse?: boolean }, aoTocar?: (alvo: { tipo: "ponto" | "meio", i: number, arrasto?: "comeca" | "move" | "solta", x?: number, y?: number }) => void }} p
 */
export function DesenhoNaTela({ mapa, desenho, aoTocar }) {
  const [camera, setCamera] = useState(/** @type {any} */ (null));
  useEffect(() => (mapa?.aoMudarCamera ? mapa.aoMudarCamera((/** @type {any} */ c) => setCamera(c)) : undefined), [mapa]);
  /** o dedo apertado num ponto: onde começou e se já virou arrasto */
  const gestoRef = useRef(/** @type {null | { tipo: "ponto" | "meio", i: number, x: number, y: number, arrastando: boolean }} */ (null));
  /** depois de um arrasto, o clique que o navegador ainda manda não é um toque */
  const engolirCliqueRef = useRef(false);
  const pontos = desenho?.pontos || [];
  if (!camera?.projetar || !pontos.length) return null;
  const v = EDITOR_VISUAL;
  const px = pontos.map((p) => camera.projetar(p.lat, p.lng)).map((q) => (q ? [q.x, q.y] : [0, 0]));
  const fechado = desenho.tipo === "area" && px.length >= 3;
  const tocavel = Boolean(desenho.tocavel && !desenho.mouse);
  const meios = desenho.tocavel ? pontosDoMeio(pontos, fechado) : [];
  const caminho = px.map((q) => q.join(",")).join(" ");
  /** @param {any} e */
  const naTela = (e) => {
    const r = e.currentTarget?.ownerSVGElement?.getBoundingClientRect?.() || { left: 0, top: 0 };
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /** @param {"ponto" | "meio"} tipo @param {number} i */
  const gestos = (tipo, i) =>
    tocavel
      ? {
          className: "mk-editor-mapa__alvo",
          onPointerDown: (/** @type {any} */ e) => {
            if (e.pointerType === "mouse") return;
            const q = naTela(e);
            gestoRef.current = { tipo, i, ...q, arrastando: false };
            engolirCliqueRef.current = false;
            e.currentTarget.setPointerCapture?.(e.pointerId);
          },
          onPointerMove: (/** @type {any} */ e) => {
            const g = gestoRef.current;
            if (!g) return;
            const q = naTela(e);
            if (!g.arrastando) {
              if (Math.hypot(q.x - g.x, q.y - g.y) <= CLIQUE_MAXIMO_PX) return;
              g.arrastando = true;
              aoTocar?.({ tipo: g.tipo, i: g.i, arrasto: "comeca" });
            }
            aoTocar?.({ tipo: g.tipo, i: g.i, arrasto: "move", ...q });
          },
          onPointerUp: () => {
            const g = gestoRef.current;
            gestoRef.current = null;
            if (!g?.arrastando) return;
            engolirCliqueRef.current = true;
            aoTocar?.({ tipo: g.tipo, i: g.i, arrasto: "solta" });
          },
          onPointerCancel: () => {
            const g = gestoRef.current;
            gestoRef.current = null;
            if (g?.arrastando) aoTocar?.({ tipo: g.tipo, i: g.i, arrasto: "solta" });
          },
          onClick: () => {
            if (engolirCliqueRef.current) {
              engolirCliqueRef.current = false;
              return;
            }
            aoTocar?.({ tipo, i });
          },
        }
      : {};
  return (
    <svg className="mk-editor-mapa__desenho" width={camera.largura} height={camera.altura} data-testid="editor-desenho-na-tela">
      {fechado && <polygon points={caminho} fill={COR_DESENHO} fillOpacity={OPACIDADE_FILL_DESENHO} stroke={COR_DESENHO} strokeWidth={v.linha} />}
      {!fechado && px.length >= 2 && desenho.tipo !== "pontos" && <polyline points={caminho} fill="none" stroke={COR_DESENHO} strokeWidth={v.linha} />}
      {meios.map((m) => {
        const q = camera.projetar(m.lat, m.lng);
        if (!q) return null;
        return (
          <g key={`m${m.depoisDe}`} data-testid={`meio-do-desenho-${m.depoisDe}`} {...gestos("meio", m.depoisDe)}>
            {tocavel && <circle cx={q.x} cy={q.y} r={v.acerto.toque} fill="transparent" />}
            <circle cx={q.x} cy={q.y} r={v.meio.raio} fill={COR_DESENHO} stroke="#fff" strokeWidth={1} />
          </g>
        );
      })}
      {px.map(([x, y], i) => {
        const sel = i === desenho.selecionado;
        return (
          <g key={i} data-testid={`ponto-do-desenho-${i}`} {...gestos("ponto", i)}>
            {tocavel && <circle cx={x} cy={y} r={v.acerto.toque} fill="transparent" />}
            {sel && <circle cx={x} cy={y} r={v.selecao.raio} fill="none" stroke={COR_DESENHO} strokeWidth={v.selecao.borda} />}
            <circle cx={x} cy={y} r={sel ? v.vertice.raioAtivo : v.vertice.raio} fill="#fff" stroke={COR_DESENHO} strokeWidth={v.vertice.borda} />
          </g>
        );
      })}
    </svg>
  );
}
