/**
 * MAPLIBRE-EDITOR-PARIDADE-VISUAL-01 (D-PROD-66) — editor de polígonos com o
 * acabamento do CONTROLE-DE-ESTOQUE (`camada-desenho.tsx` @6aef845e).
 */
import { describe, it, expect } from "vitest";
import {
  COR_DESENHO,
  EDITOR_VISUAL,
  LAYER_IDS,
  OPACIDADE_FILL_AREA,
  OPACIDADE_FILL_DESENHO,
  OPACIDADE_FILL_DESENHO_ABERTO,
  paintAreaDivisa,
  paintEditorMeios,
  paintEditorPreenchimento,
  paintEditorVertices,
  paintElastico,
  paintGuiaShift,
  raioCirculoMapLibre,
} from "@/lib/maplibre/estiloAreas.js";
import { ensureBusinessLayers } from "@/lib/maplibre/lifecycle.js";

/** Mapa falso: projeção linear 1° = 1000 px (y para baixo), sources/layers em memória. */
function mapaFalso(feats = []) {
  const layers = [];
  const sources = {};
  return {
    layers,
    getSource: (id) => sources[id],
    addSource: (id, s) => { sources[id] = s; },
    getLayer: (id) => layers.find((l) => l.id === id),
    addLayer: (l) => layers.push(l),
    project: ([lng, lat]) => ({ x: lng * 1000, y: -lat * 1000 }),
    unproject: ([x, y]) => ({ lng: x / 1000, lat: -y / 1000 }),
    queryRenderedFeatures: () => feats,
  };
}

describe("D-PROD-66 — tokens da referência", () => {
  it("valores exatos de camada-desenho.tsx", () => {
    expect(COR_DESENHO).toBe("#f5a01b");
    expect(EDITOR_VISUAL.linha).toBe(2.2);
    expect(EDITOR_VISUAL.vertice).toEqual({ raio: 5, raioAtivo: 5.6, borda: 2.4 });
    expect(EDITOR_VISUAL.meio).toEqual({ raio: 2.8, raioHover: 3.4 });
    expect(EDITOR_VISUAL.ima.anel).toBe(8);
    expect(EDITOR_VISUAL.ima.anelBorda).toBe(1.6);
    expect(EDITOR_VISUAL.cruz).toEqual({ braco: 7, largura: 1.8 });
    expect(EDITOR_VISUAL.guiaShift.traco).toEqual([4, 6]);
    expect(EDITOR_VISUAL.guiaShift.largura).toBe(1.2);
    expect(OPACIDADE_FILL_DESENHO).toBe(0.18);
    expect(OPACIDADE_FILL_DESENHO_ABERTO).toBe(0.1);
  });

  it("VIS-03: círculo MapLibre compensa o traço por fora (SVG r5 + borda 2.4 → r3.8)", () => {
    expect(raioCirculoMapLibre(5, 2.4)).toBeCloseTo(3.8);
    const v = paintEditorVertices();
    expect(v["circle-radius"][2]).toBeCloseTo(4.4); // ativo 5.6
    expect(v["circle-radius"][3]).toBeCloseTo(3.8); // normal 5
    expect(v["circle-color"]).toBe("#ffffff");
    expect(v["circle-stroke-color"]).toBe(COR_DESENHO);
    expect(v["circle-stroke-width"]).toBe(2.4);
    expect(JSON.stringify(v["circle-radius"])).toContain('"feature-state","ativo"');
  });

  it("VIS-04: meio laranja sólido sem borda, 2.8 → 3.4 no hover", () => {
    const m = paintEditorMeios();
    expect(m["circle-radius"]).toEqual(["case", ["boolean", ["feature-state", "hover"], false], 3.4, 2.8]);
    expect(m["circle-opacity"]).toBe(1);
    expect(m["circle-stroke-width"]).toBe(0);
  });

  it("VIS-02: elástico sólido; Shift é guia ADICIONAL pontilhada 4/6 px", () => {
    expect(paintElastico()).toEqual({ "line-color": COR_DESENHO, "line-width": 2.2, "line-opacity": 1 });
    expect(paintElastico()).not.toHaveProperty("line-dasharray");
    const g = paintGuiaShift();
    expect(g["line-width"]).toBe(1.2);
    expect(g["line-dasharray"].map((v) => v * 1.2)).toEqual([expect.closeTo(4, 3), expect.closeTo(6, 3)]);
  });

  it("VIS-07: preenchimento — cor salva 0.78, fechado 0.18, aberto 0.1", () => {
    const op = paintEditorPreenchimento()["fill-opacity"];
    expect(op).toEqual(["case", ["has", "fill"], OPACIDADE_FILL_AREA, ["boolean", ["get", "fechado"], true], 0.18, 0.1]);
  });

  it("Mapa Geral/áreas cadastradas intactas (divisa branca fina)", () => {
    expect(paintAreaDivisa()["line-color"]).toBe("#ffffff");
  });
});

describe("D-PROD-66 — camadas (ordem, filtros, layout)", () => {
  it("ordem da referência e linhas com junta/ponta redondas", () => {
    const m = mapaFalso();
    ensureBusinessLayers(m);
    const ids = m.layers.map((l) => l.id).filter((id) => id.startsWith("m1-desenho") || id.startsWith("m1-ima") || id.startsWith("m1-guia") || id.startsWith("m1-v") || id.startsWith("m1-mid"));
    expect(ids).toEqual([
      LAYER_IDS.DESENHO_FILL, LAYER_IDS.IMA_ARESTA_HALO, LAYER_IDS.IMA_ARESTA, LAYER_IDS.DESENHO_LINE,
      LAYER_IDS.GUIA, LAYER_IDS.GUIA_SHIFT, LAYER_IDS.MIDPOINTS, LAYER_IDS.VERTICES_SELECAO, LAYER_IDS.VERTICES,
    ]);
    const linha = m.getLayer(LAYER_IDS.DESENHO_LINE);
    expect(linha.layout).toEqual({ "line-cap": "round", "line-join": "round" });
    expect(linha.filter).toEqual(["==", ["get", "contorno"], true]);
    expect(m.getLayer(LAYER_IDS.GUIA).filter).toEqual(["==", ["get", "tipo"], "elastico"]);
    expect(m.getLayer(LAYER_IDS.GUIA_SHIFT).filter).toEqual(["==", ["get", "tipo"], "shift"]);
    // idempotente (troca Mapa ↔ Satélite reaplica)
    const n = m.layers.length;
    ensureBusinessLayers(m);
    expect(m.layers.length).toBe(n);
  });
});
