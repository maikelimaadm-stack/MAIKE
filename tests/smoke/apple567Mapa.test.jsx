/**
 * D-PROD-567 — Mapa Geral no iPhone (auditoria Apple, PR de configuração).
 *
 *  A567M-1. O logo e os termos do Google ficam à vista: a folga (`setPadding`) do mapa nativo afasta o resumo (embaixo
 *           à esquerda) e a coluna de botões (embaixo à direita); a folga é simétrica (o centro da câmera não sai do
 *           meio da tela), em pixels físicos no Android, e não passa de 40% do mapa. No site não há folga.
 *  A567M-2. Marcando o local da tarefa, a linha não pega o toque (no iPhone o toque na linha não traz o lugar): o
 *           toque cai no mapa e marca o lugar do dedo. Fora disso, a linha continua tocável.
 */
import React from "react";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/googleMaps", () => ({ loadGoogleMaps: vi.fn(async () => {}) }));
vi.mock("@capacitor/app", () => ({ App: { getInfo: vi.fn(async () => ({ build: "0" })) } }));

const plugin = vi.hoisted(() => ({ nativo: false, plataforma: "web" }));
vi.mock("@capacitor/core", async (orig) => {
  const real = /** @type {any} */ (await orig());
  return {
    ...real,
    registerPlugin: () => ({ addListener: async () => ({ remove: () => {} }) }),
    Capacitor: {
      ...real.Capacitor,
      isNativePlatform: () => plugin.nativo,
      getPlatform: () => plugin.plataforma,
      isPluginAvailable: () => plugin.nativo,
    },
  };
});

const falso = vi.hoisted(() => ({ mapa: /** @type {any} */ (null) }));
const novoMapa = vi.hoisted(() => () => {
  const ouvintes = {};
  let n = 0;
  const ids = (l, p) => l.map(() => `${p}${++n}`);
  falso.mapa = {
    id: "mapa-1",
    ouvintes,
    setMapType: vi.fn(async () => {}),
    setPadding: vi.fn(async () => {}),
    addPolygons: vi.fn(async (l) => ids(l, "p")),
    removePolygons: vi.fn(async () => {}),
    addPolylines: vi.fn(async (l) => ids(l, "l")),
    removePolylines: vi.fn(async () => {}),
    addCircles: vi.fn(async (l) => ids(l, "c")),
    removeCircles: vi.fn(async () => {}),
    setCamera: vi.fn(async () => {}),
    fitBounds: vi.fn(async () => {}),
    setOnPolygonClickListener: vi.fn(async (cb) => { ouvintes.poligono = cb; }),
    setOnPolylineClickListener: vi.fn(async (cb) => { ouvintes.linha = cb; }),
    setOnCameraIdleListener: vi.fn(async (cb) => { ouvintes.parou = cb; }),
    setOnCameraMoveStartedListener: vi.fn(async (cb) => { ouvintes.mexeu = cb; }),
    setOnMapClickListener: vi.fn(async (cb) => { ouvintes.toque = cb; }),
    enableTouch: vi.fn(async () => {}),
    disableTouch: vi.fn(async () => {}),
    destroy: vi.fn(async () => {}),
  };
  return falso.mapa;
});
vi.mock("@capacitor/google-maps", () => ({ GoogleMap: { create: vi.fn(async () => novoMapa()) } }));
vi.mock("@/lib/mapaNativo/mapaGoogleWeb.js", () => ({ criarMapaGoogleWeb: vi.fn(async () => novoMapa()) }));

import { folgaDoLogo } from "@/lib/mapaNativo/mapaGoogleNativo.js";
import MapaGoogleNativo, { linhasDoMapa } from "@/components/mapa/MapaGoogleNativo.jsx";

const ret = (left, top, right, bottom) => ({ left, top, right, bottom, width: right - left, height: bottom - top });
const MAPA = ret(0, 0, 400, 800);
const RESUMO = ret(10, 746, 250, 790);
const COLUNA = ret(334, 600, 390, 790);

const CERCA = { id: 7, nome: "Cerca do rio", coordenadas: { coords: [[-15, -47], [-15.01, -47.01]], cor: "#ff0000" } };

let antesRet;
let antesDpr;
beforeEach(() => {
  plugin.nativo = false;
  plugin.plataforma = "web";
  falso.mapa = null;
  localStorage.clear();
  antesRet = Element.prototype.getBoundingClientRect;
  antesDpr = globalThis.devicePixelRatio;
  // o tamanho na tela de cada peça (o jsdom não desenha)
  Element.prototype.getBoundingClientRect = /** @type {any} */ (function () {
    if (this.tagName?.toLowerCase() === "capacitor-google-map" || this.getAttribute?.("data-testid") === "mapa-geral-google") return MAPA;
    if (this.classList?.contains("mk-mapa-resumo")) return RESUMO;
    if (this.classList?.contains("mk-mapa-dir")) return COLUNA;
    return ret(0, 0, 0, 0);
  });
});
afterEach(() => {
  Element.prototype.getBoundingClientRect = antesRet;
  globalThis.devicePixelRatio = antesDpr;
  vi.clearAllMocks();
});

const Tela = (props) => (
  <div className="mk-mapa">
    <div className="mk-mapa-area">
      <MapaGoogleNativo areas={[]} mostrarAreas corDaArea={() => null} estiloPasto="cheio" tipoMapa="satellite" empresaId="e1" {...props} />
      <div className="mk-mapa-dir" />
      <div className="mk-mapa-resumo" />
    </div>
  </div>
);

describe("A567M-1 — logo e termos do Google à vista (folga do mapa nativo)", () => {
  it("resumo embaixo à esquerda → folga embaixo; coluna embaixo à direita → folga à direita; simétrica", () => {
    expect(folgaDoLogo(MAPA, [RESUMO, COLUNA])).toEqual({ top: 58, bottom: 58, left: 70, right: 70 });
  });

  it("Android: em pixels físicos (escala da tela)", () => {
    expect(folgaDoLogo(MAPA, [RESUMO, COLUNA], 2)).toEqual({ top: 116, bottom: 116, left: 140, right: 140 });
  });

  it("controle na metade de cima, fora do mapa ou sem tamanho não conta; mapa escondido → null; nunca passa de 40%", () => {
    expect(folgaDoLogo(MAPA, [ret(10, 10, 100, 60), ret(10, 900, 100, 950), ret(0, 0, 0, 0)])).toEqual({ top: 0, bottom: 0, left: 0, right: 0 });
    expect(folgaDoLogo(ret(0, 0, 0, 0), [RESUMO])).toBeNull();
    expect(folgaDoLogo(MAPA, [ret(10, 100, 100, 790)])).toEqual({ top: 320, bottom: 320, left: 0, right: 0 });
  });

  it("app (iPhone): o mapa recebe a folga ao abrir", async () => {
    plugin.nativo = true;
    plugin.plataforma = "ios";
    render(<Tela />);
    await waitFor(() => expect(falso.mapa?.setPadding).toHaveBeenCalled());
    expect(falso.mapa.setPadding).toHaveBeenLastCalledWith({ top: 58, bottom: 58, left: 70, right: 70 });
  });

  it("site: sem folga (o mapa do navegador não tem logo nativo para mover)", async () => {
    render(<Tela />);
    await waitFor(() => expect(falso.mapa?.ouvintes.parou).toBeTypeOf("function"));
    await act(async () => {});
    expect(falso.mapa.setPadding).not.toHaveBeenCalled();
  });
});

describe("A567M-2 — tocar numa linha marca o local da tarefa", () => {
  it("marcando o local, nenhuma linha pega o toque; fora disso, pega", () => {
    expect(linhasDoMapa([CERCA], 1, false)[0].clickable).toBe(true);
    expect(linhasDoMapa([CERCA], 1, true)[0].clickable).toBe(false);
  });

  it("app: ao marcar o local, a linha é reposta sem toque e o toque cai no mapa com o lugar do dedo", async () => {
    plugin.nativo = true;
    plugin.plataforma = "ios";
    const onTocarMapa = vi.fn();
    const { rerender } = render(<Tela linhas={[CERCA]} />);
    await waitFor(() => expect(falso.mapa?.addPolylines).toHaveBeenCalledTimes(1));
    const mapa = falso.mapa;
    expect(mapa.addPolylines.mock.calls[0][0][0].clickable).toBe(true);

    rerender(<Tela linhas={[CERCA]} onTocarMapa={onTocarMapa} />);
    await waitFor(() => expect(mapa.addPolylines).toHaveBeenCalledTimes(2));
    expect(mapa.addPolylines.mock.calls[1][0][0].clickable).toBe(false);
    // a linha velha (tocável) sai depois da nova entrar
    await waitFor(() => expect(mapa.removePolylines).toHaveBeenCalledWith(["l1"]));

    act(() => mapa.ouvintes.toque({ latitude: -15.005, longitude: -47.005 }));
    expect(onTocarMapa).toHaveBeenCalledWith({ lat: -15.005, lng: -47.005 });

    rerender(<Tela linhas={[CERCA]} />);
    await waitFor(() => expect(mapa.addPolylines).toHaveBeenCalledTimes(3));
    expect(mapa.addPolylines.mock.calls[2][0][0].clickable).toBe(true);
  });
});
