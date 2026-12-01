import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

// ───────────────────────────────────────────────────────── editorModos (D)
import {
  MODOS,
  desenhoAlterado,
  modoInicial,
  podeAdicionarVertice,
  podeEditarVertices,
  podeMoverArea,
  removerVertice,
  segmentosDaRegua,
  transladarPontos,
  travarAngulo45,
} from "@/lib/maplibre/editorModos.js";
import { areaHectares, comprimentoMetros } from "@/lib/geografia";

const quadrado = [
  { lat: 0, lng: 0 },
  { lat: 0, lng: 0.001 },
  { lat: -0.001, lng: 0.001 },
  { lat: -0.001, lng: 0 },
];

describe("D — máquina de estados do editor", () => {
  it("D01/D03 — NAVEGAR nunca cria vértice; DESENHAR só com desenho aberto", () => {
    expect(podeAdicionarVertice(MODOS.NAVEGAR, false)).toBe(false);
    expect(podeAdicionarVertice(MODOS.EDITAR, false)).toBe(false);
    expect(podeAdicionarVertice(MODOS.MOVER, false)).toBe(false);
    expect(podeAdicionarVertice(MODOS.DESENHAR, false)).toBe(true);
    expect(podeAdicionarVertice(MODOS.DESENHAR, true)).toBe(false);
  });

  it("modo inicial: novo desenho → DESENHAR; edição de área/linha → EDITAR", () => {
    expect(modoInicial({ tipo: "area", editando: false })).toBe(MODOS.DESENHAR);
    expect(modoInicial({ tipo: "area", editando: true })).toBe(MODOS.EDITAR);
    expect(modoInicial({ tipo: "linha", editando: true })).toBe(MODOS.EDITAR);
    expect(modoInicial({ tipo: "ponto", editando: true })).toBe(MODOS.DESENHAR);
    expect(modoInicial({ tipo: null })).toBe(MODOS.NAVEGAR);
  });

  it("D04 — editar vértices só em EDITAR (área/linha)", () => {
    expect(podeEditarVertices(MODOS.EDITAR, "area")).toBe(true);
    expect(podeEditarVertices(MODOS.NAVEGAR, "area")).toBe(false);
    expect(podeEditarVertices(MODOS.MOVER, "area")).toBe(false);
    expect(podeEditarVertices(MODOS.DESENHAR, "area")).toBe(false);
  });

  it("D05 — remover vértice preserva mínimo (3 área, 2 linha)", () => {
    const r = removerVertice(quadrado, 1, "area");
    expect(r).toHaveLength(3);
    expect(r[1]).toEqual(quadrado[2]);
    expect(removerVertice(r, 0, "area")).toBeNull();
    expect(removerVertice(quadrado.slice(0, 2), 0, "linha")).toBeNull();
    expect(removerVertice(quadrado, 9, "area")).toBeNull();
  });

  it("D06 — Shift trava em 45° (pixels)", () => {
    expect(travarAngulo45({ x: 0, y: 0 }, { x: 10, y: 1 })).toEqual({ x: 10.04987562112089, y: 0 });
    const d = travarAngulo45({ x: 0, y: 0 }, { x: 10, y: 9 });
    expect(Math.abs(d.x - d.y)).toBeLessThan(1e-9);
    expect(travarAngulo45({ x: 3, y: 3 }, { x: 3, y: 3 })).toEqual({ x: 3, y: 3 });
  });

  it("D07 — mover só com a mão; translação preserva forma e área", () => {
    expect(podeMoverArea(MODOS.EDITAR, quadrado)).toBe(false);
    expect(podeMoverArea(MODOS.MOVER, [])).toBe(false);
    expect(podeMoverArea(MODOS.MOVER, quadrado)).toBe(true);
    const movido = transladarPontos(quadrado, 0.01, -0.02);
    expect(movido[0]).toEqual({ lat: 0.01, lng: -0.02 });
    expect(Math.abs(areaHectares(movido) - areaHectares(quadrado))).toBeLessThan(1e-3);
    expect(transladarPontos(quadrado, NaN, 0)).toEqual(quadrado);
  });

  it("régua: segmentos geodésicos; polígono fechado mede o último→primeiro", () => {
    const aberto = segmentosDaRegua(quadrado, false, (a, b) => comprimentoMetros([a, b]));
    const fechado = segmentosDaRegua(quadrado, true, (a, b) => comprimentoMetros([a, b]));
    expect(aberto).toHaveLength(3);
    expect(fechado).toHaveLength(4);
    expect(fechado[0].metros).toBeGreaterThan(110);
    expect(fechado[0].metros).toBeLessThan(112);
  });

  it("D09/D10 — alteração detectada para avisar antes de descartar", () => {
    expect(desenhoAlterado(quadrado, quadrado.map((p) => ({ ...p })))).toBe(false);
    expect(desenhoAlterado(quadrado, transladarPontos(quadrado, 0.0001, 0))).toBe(true);
    expect(desenhoAlterado([], [])).toBe(false);
  });
});

// ─────────────────────────────────────────────────── mapaGeralRender (V)
import {
  MG_LAYER_IDS,
  boundsDasAreas,
  buildMgAreasCollection,
  buildMgLinhasCollection,
  centroideArea,
  ensureMgLayers,
  fontesRotuloPorZoom,
  iconeSemAchatar,
  lerVisaoSalva,
  resolverIconeLote,
  resolverIconeSuplementacao,
  textoHectares,
} from "@/lib/maplibre/mapaGeralRender.js";
import { corExibidaNoMapa, paintAreaDivisa, LARGURA_DIVISA_EXPR } from "@/lib/maplibre/estiloAreas.js";

const area = (id, extra = {}) => ({
  id,
  nome: `Área ${id}`,
  tamanho_hectares: 12.5,
  coordenadas: { coords: [[0, 0], [0, 0.01], [-0.01, 0.01], [-0.01, 0]], cor: "#0d67ad" },
  ...extra,
});

describe("V — visualização das áreas cadastradas", () => {
  it("V01 — cor salva (+5% branco) e modo de coloração; zero válido; [lng,lat]", () => {
    const fc = buildMgAreasCollection([area("a"), area("b", { coordenadas: { coords: [[1, 2]] } })]);
    expect(fc.features).toHaveLength(1);
    const f = fc.features[0];
    expect(f.properties.fill).toBe(corExibidaNoMapa("#0d67ad"));
    expect(f.geometry.coordinates[0][0]).toEqual([0, 0]);
    expect(f.geometry.coordinates[0][1]).toEqual([0.01, 0]);
    const modo = buildMgAreasCollection([area("a")], () => "#ef4444");
    expect(modo.features[0].properties.cor).toBe("#ef4444");
    const semModo = buildMgAreasCollection([area("a")], () => null);
    expect(semModo.features[0].properties.cor).toBe("#0d67ad");
  });

  it("V01 — divisa branca fina interpolada por zoom (mesmo SSOT do editor)", () => {
    const p = paintAreaDivisa();
    expect(p["line-color"]).toBe("#ffffff");
    expect(p["line-width"]).toEqual([...LARGURA_DIVISA_EXPR]);
    const editor = readFileSync("src/lib/maplibre/lifecycle.js", "utf8");
    expect(editor).toContain("paintAreaDivisa()");
  });

  it("rótulos: hectares legíveis, fonte por faixa de zoom", () => {
    expect(textoHectares(area("a"))).toBe("ha 12,50");
    expect(textoHectares(area("a", { area_pastejada: 3 }))).toBe("ha 3,00");
    expect(textoHectares(area("a", { tamanho_hectares: 0 }))).toBeNull();
    expect(fontesRotuloPorZoom(10)).toEqual({ nome: 10, ha: 9 });
    expect(fontesRotuloPorZoom(17).nome).toBeGreaterThan(fontesRotuloPorZoom(14).nome);
  });

  it("lotes: âncora no centroide (ícone deslocado em px); ícone do lote vem do código (D-PROD-191)", () => {
    const c = centroideArea(area("a"));
    expect(c.lat).toBeCloseTo(-0.005, 9);
    expect(c.lng).toBeCloseTo(0.005, 9);
    // D-PROD-349: o lote é desenhado pelo mapa; o deslocamento em px é o `icon-offset` da camada.
    const lotesNoMapa = readFileSync("src/lib/maplibre/lotesNoMapa.js", "utf8");
    expect(lotesNoMapa).toMatch(/export const OFFSET_LOTE_PX = \/\*\* @type \{\[number, number\]\} \*\/ \(\[0, -26\]\);/);
    expect(lotesNoMapa).toMatch(/\["literal", soma\(OFFSET_LOTE_PX, desloc\)\]/);
    // Sem ConfiguracaoIcone: sempre há figura, a data URL do SVG montado no código.
    const dataSvg = /^data:image\/svg\+xml;base64,/;
    const semCategoria = resolverIconeLote([{ categoria: "boi" }]);
    expect(semCategoria.iconUrl).toMatch(dataSvg);
    expect(resolverIconeLote([]).iconUrl).toMatch(dataSvg);
    // macho e fêmea adultos no mesmo pasto: um misto, desenho diferente
    const misto = resolverIconeLote([
      { sexo: "Macho", categoria: "Touro + 36 meses", quantidade_cabecas: 3 },
      { sexo: "Fêmea", categoria: "Vaca + 36 meses", quantidade_cabecas: 2 },
    ]);
    expect(misto.iconUrl).toMatch(dataSvg);
    expect(misto.chave).not.toBe(semCategoria.chave);
    expect(resolverIconeSuplementacao({ categoria_ponto: "DEPOSITO" }, [{ tipo_entidade: "Ponto", categoria: "cocho", icone_url: "u://c" }]).iconUrl).toMatch(/^data:image\/svg\+xml/);
  });

  it("ícone sem achatar; bounds e visão salva zero-safe", () => {
    expect(iconeSemAchatar(400, 100, 40)).toEqual({ width: 40, height: 10 });
    expect(boundsDasAreas([area("a")])).toEqual([[0, -0.01], [0.01, 0]]);
    expect(boundsDasAreas([])).toBeNull();
    expect(lerVisaoSalva('{"center":{"lat":0,"lng":0},"zoom":15}')).toEqual({ center: { lat: 0, lng: 0 }, zoom: 15 });
    expect(lerVisaoSalva("{lixo")).toBeNull();
  });

  it("linhas e camadas idempotentes", () => {
    expect(buildMgLinhasCollection([{ id: "l", coordenadas: { coords: [[0, 0], [1, 1]] } }]).features).toHaveLength(1);
    const sources = new Map();
    const layers = [];
    const map = {
      getSource: (id) => sources.get(id),
      addSource: (id, spec) => sources.set(id, spec),
      getLayer: (id) => layers.find((l) => l.id === id),
      addLayer: (l) => layers.push(l),
    };
    ensureMgLayers(map);
    ensureMgLayers(map);
    expect(layers.map((l) => l.id)).toEqual(Object.values(MG_LAYER_IDS));
    expect(sources.get("mg-areas").promoteId).toBe("id");
  });
});

// ─────────────────────────────────────────────── Map Tiles / satélite (S)
const fakeMap = () => {
  const handlers = new Map();
  const layers = [{ id: "base-bg", source: "openmaptiles" }, { id: "mg-areas-fill", source: "mg-areas" }];
  const sources = new Map();
  const layout = new Map();
  return {
    handlers,
    layers,
    sources,
    layout,
    on: (ev, fn) => handlers.set(ev, fn),
    off: (ev) => handlers.delete(ev),
    once: vi.fn(),
    fire: (ev, arg) => handlers.get(ev)?.(arg),
    getStyle: () => ({ layers }),
    getSource: (id) => sources.get(id),
    addSource: (id, s) => sources.set(id, s),
    removeSource: (id) => sources.delete(id),
    getLayer: (id) => layers.find((l) => l.id === id),
    addLayer: (l, before) => {
      const i = before ? layers.findIndex((x) => x.id === before) : layers.length;
      layers.splice(i < 0 ? layers.length : i, 0, { ...l });
    },
    removeLayer: (id) => layers.splice(layers.findIndex((l) => l.id === id), 1),
    setLayoutProperty: (id, k, v) => layout.set(id, v),
    setStyle: vi.fn(),
    getZoom: () => 15,
    getBounds: () => ({ getNorth: () => -14, getSouth: () => -15, getEast: () => -59, getWest: () => -60 }),
  };
};

const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

describe("S — satélite via Google Map Tiles API", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());

  it("S05 — sem chave: estado de erro honesto, volta para Mapa, sem requisição", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "");
    vi.stubEnv("VITE_MAP_SATELLITE_STYLE_URL", "");
    const { createBasemapController } = await import("@/lib/maplibre/basemapController.js");
    const fetchImpl = vi.fn();
    const states = [];
    const map = fakeMap();
    const c = createBasemapController(/** @type {any} */ (map), { fetchImpl, onState: (s) => states.push(s) });
    c.setBasemap("satelite");
    expect(fetchImpl).not.toHaveBeenCalled();
    const ult = states.at(-1);
    expect(ult.basemapId).toBe("ruas");
    expect(ult.status).toBe("erro");
    expect(ult.mensagem).toMatch(/Map Tiles API/);
  });

  it("S01/S02 — createSession → raster abaixo das camadas de negócio; alterna sem remontar", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "chave-teste");
    const { createBasemapController } = await import("@/lib/maplibre/basemapController.js");
    const { descartarSessoesMapTiles } = await import("@/lib/maplibre/googleMapTiles.js");
    descartarSessoesMapTiles();
    const fetchImpl = vi.fn(async (url, init) => {
      if (String(url).includes("createSession")) {
        expect(init.method).toBe("POST");
        expect(JSON.parse(init.body)).toMatchObject({ mapType: "satellite" });
        return resp(200, { session: "SESS", expiry: String(Math.floor(Date.now() / 1000) + 86400), tileWidth: 256 });
      }
      return resp(200, { copyright: "Imagens ©2026 Maxar" });
    });
    const states = [];
    const map = fakeMap();
    const c = createBasemapController(/** @type {any} */ (map), { fetchImpl, onState: (s) => states.push(s) });
    c.setBasemap("satelite");
    // R1-01: sessão + camada NÃO bastam — continua "carregando" até tile real.
    await vi.waitFor(() => expect(map.sources.get("maike-basemap-satelite")).toBeTruthy());
    expect(states.at(-1).status).toBe("carregando");
    expect(states.some((x) => x.status === "pronto" && x.basemapId === "satelite")).toBe(false);
    map.fire("sourcedata", { sourceId: "outra-fonte", tile: {} });
    expect(states.at(-1).status).toBe("carregando");
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: { tileID: {} } });
    expect(states.at(-1).status).toBe("pronto");
    expect(states.at(-1).basemapId).toBe("satelite");
    expect(map.layers.map((l) => l.id)).toEqual(["base-bg", "maike-basemap-satelite", "mg-areas-fill"]);
    const src = map.sources.get("maike-basemap-satelite");
    expect(src.type).toBe("raster");
    expect(src.tiles[0]).toMatch(/^https:\/\/tile\.googleapis\.com\/v1\/2dtiles\/\{z\}\/\{x\}\/\{y\}\?session=SESS&key=/);
    expect(src.attribution).toBe("Google Maps");
    // atribuição dinâmica do viewport
    map.fire("moveend");
    await vi.waitFor(() => expect(states.at(-1).atribuicao).toBe("Google Maps · Imagens ©2026 Maxar"), { timeout: 2000 });
    // ruas ↔ satélite N vezes: só visibilidade, mesma sessão (1 createSession)
    for (let i = 0; i < 3; i += 1) {
      c.setBasemap("ruas");
      expect(map.layout.get("maike-basemap-satelite")).toBe("none");
      c.setBasemap("satelite");
      await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    }
    expect(fetchImpl.mock.calls.filter(([u]) => String(u).includes("createSession"))).toHaveLength(1);
    expect(map.setStyle).not.toHaveBeenCalled();
    c.dispose();
    expect(map.handlers.size).toBe(0);
  });

  it("S03 — 403 na sessão e 429 no tile → erro visível, volta a Mapa, retry força nova sessão", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "chave-teste");
    const { createBasemapController } = await import("@/lib/maplibre/basemapController.js");
    const { descartarSessoesMapTiles } = await import("@/lib/maplibre/googleMapTiles.js");
    descartarSessoesMapTiles();
    let falhar = true;
    const fetchImpl = vi.fn(async () => (falhar ? resp(403, {}) : resp(200, { session: "S2", expiry: "9999999999" })));
    const states = [];
    const map = fakeMap();
    const c = createBasemapController(/** @type {any} */ (map), { fetchImpl, onState: (s) => states.push(s) });
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(states.at(-1).status).toBe("erro"));
    expect(states.at(-1).basemapId).toBe("ruas");
    expect(states.at(-1).mensagem).toMatch(/Map Tiles API/);
    falhar = false;
    c.retry();
    await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    expect(states.at(-1).basemapId).toBe("satelite");
    map.fire("error", { sourceId: "maike-basemap-satelite", error: { status: 429 } });
    expect(states.at(-1).status).toBe("erro");
    expect(states.at(-1).mensagem).toMatch(/429/);
    expect(map.layout.get("maike-basemap-satelite")).toBe("none");
    c.dispose();
  });

  const prepararSessao = async (opts = {}) => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "chave-teste");
    const { createBasemapController } = await import("@/lib/maplibre/basemapController.js");
    const { descartarSessoesMapTiles } = await import("@/lib/maplibre/googleMapTiles.js");
    descartarSessoesMapTiles();
    let n = 0;
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes("createSession")) {
        n += 1;
        return resp(200, { session: `SESS${n}`, expiry: "9999999999" });
      }
      return opts.viewport ? opts.viewport(url) : resp(200, { copyright: "©X" });
    });
    const states = [];
    const map = fakeMap();
    const c = createBasemapController(/** @type {any} */ (map), { fetchImpl, onState: (st) => states.push(st), timeoutProvaMs: opts.timeout ?? 15000 });
    return { c, map, states, fetchImpl, sessoes: () => n };
  };

  it("S03b — tiles 404/5xx/rede sem sourceId: não fica 'pronto'; após 3 falhas volta a Mapa", async () => {
    const { c, map, states } = await prepararSessao();
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    // erro de OUTRA fonte (ruas) não derruba nada
    map.fire("error", { sourceId: "openmaptiles", error: { status: 500 } });
    // erro de rede/CORS sem sourceId, identificado pela URL do tile
    map.fire("error", { error: { message: "Failed to fetch https://tile.googleapis.com/v1/2dtiles/1/2/3?session=…" } });
    map.fire("error", { sourceId: "maike-basemap-satelite", error: { status: 404 } });
    expect(states.at(-1).status).toBe("carregando");
    map.fire("error", { sourceId: "maike-basemap-satelite", error: { message: "AJAXError: Internal (500)" } });
    expect(states.at(-1).status).toBe("erro");
    expect(states.at(-1).basemapId).toBe("ruas");
    expect(map.layout.get("maike-basemap-satelite")).toBe("none");
    c.dispose();
  });

  it("S03c — depois de tiles ok, falha isolada não derruba; sequência longa sim", async () => {
    const { c, map, states } = await prepararSessao();
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    for (let i = 0; i < 5; i += 1) map.fire("error", { sourceId: "maike-basemap-satelite", error: { status: 503 } });
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    expect(states.at(-1).status).toBe("pronto");
    for (let i = 0; i < 8; i += 1) map.fire("error", { sourceId: "maike-basemap-satelite", error: { status: 503 } });
    expect(states.at(-1).status).toBe("erro");
    c.dispose();
  });

  it("S03d — timeout sem nenhum tile: falha explícita e recuperável", async () => {
    const { c, map, states } = await prepararSessao({ timeout: 50 });
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(states.at(-1).status).toBe("erro"), { timeout: 2000 });
    expect(states.at(-1).mensagem).toMatch(/não chegaram a tempo/);
    expect(map.layout.get("maike-basemap-satelite")).toBe("none");
    c.dispose();
  });

  it("S05b — 403 de tile com sessão ativa (expirada): renova UMA vez; 403 de novo → erro", async () => {
    const { c, map, states, sessoes } = await prepararSessao();
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    expect(sessoes()).toBe(1);
    map.fire("error", { sourceId: "maike-basemap-satelite", error: { status: 403 } });
    await vi.waitFor(() => expect(sessoes()).toBe(2));
    await vi.waitFor(() => expect(map.sources.get("maike-basemap-satelite").tiles[0]).toMatch(/session=SESS2/));
    map.fire("error", { sourceId: "maike-basemap-satelite", error: { status: 403 } });
    expect(states.at(-1).status).toBe("erro");
    expect(sessoes()).toBe(2);
    c.dispose();
  });

  it("S02b — troca rápida satélite→ruas antes da sessão não ressuscita a camada", async () => {
    const { c, map, states } = await prepararSessao();
    c.setBasemap("satelite");
    c.setBasemap("ruas");
    await new Promise((r) => setTimeout(r, 30));
    expect(map.sources.get("maike-basemap-satelite")).toBeUndefined();
    expect(states.at(-1).basemapId).toBe("ruas");
    expect(states.at(-1).status).toBe("pronto");
    c.dispose();
  });

  it("S04b — resposta de viewport atrasada não sobrescreve a mais recente", async () => {
    const resolvers = [];
    const { c, map, states } = await prepararSessao({
      viewport: () => new Promise((res) => resolvers.push(res)),
    });
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    await vi.waitFor(() => expect(resolvers.length).toBe(1), { timeout: 2000 });
    map.fire("moveend");
    await vi.waitFor(() => expect(resolvers.length).toBe(2), { timeout: 2000 });
    resolvers[1](resp(200, { copyright: "Novo ©B" }));
    await vi.waitFor(() => expect(states.at(-1).atribuicao).toBe("Google Maps · Novo ©B"));
    resolvers[0](resp(200, { copyright: "Velho ©A" }));
    await new Promise((r) => setTimeout(r, 20));
    expect(states.at(-1).atribuicao).toBe("Google Maps · Novo ©B");
    c.dispose();
  });

  it("S04 — chave fora do bundle de logs; nenhuma imagem guardada (só a sessão, no app, D-PROD-294); expiry respeitado", async () => {
    const mod = await import("@/lib/maplibre/googleMapTiles.js");
    expect(mod.expiryParaMs("100", 0)).toBe(100000);
    expect(mod.expiryParaMs("x", 0)).toBe(3600000);
    expect(mod.urlViewportMapTiles({ session: "s", key: "k" }, { zoom: 30, north: 95, south: -95, east: 200, west: -200 })).toMatch(
      /zoom=22&north=89\.999&south=-89\.999&east=179\.999&west=-179\.999/
    );
    const fonte = readFileSync("src/lib/maplibre/googleMapTiles.js", "utf8");
    expect(fonte).not.toMatch(/console\.|sessionStorage|indexedDB|caches\./);
    // D-PROD-294: o único armazenamento é a sessão (autorização), por uma chave fixa.
    expect([...fonte.matchAll(/localStorage\.(\w+)\(([^,)]*)/g)].every((m) => m[2].trim() === "CHAVE_SESSAO_GUARDADA")).toBe(true);
  });
});

// ─────────────────────────────────────────── renderer do Mapa Geral (V03)
const marcadores = [];
vi.mock("@/lib/maplibre/lifecycle.js", async (orig) => {
  const real = await orig();
  class Marker {
    constructor(opts) {
      this.el = opts.element;
      this.opts = opts;
      this.handlers = {};
      this.removed = false;
      marcadores.push(this);
    }
    setLngLat(ll) {
      this.ll = Array.isArray(ll) ? { lng: ll[0], lat: ll[1] } : ll;
      return this;
    }
    getLngLat() {
      return this.ll;
    }
    addTo(map) {
      map.container.appendChild(this.el);
      return this;
    }
    getElement() {
      return this.el;
    }
    setOffset(o) {
      this.offset = o;
      return this;
    }
    on(ev, fn) {
      this.handlers[ev] = fn;
      return this;
    }
    remove() {
      this.removed = true;
      this.el.remove();
    }
  }
  class Popup {
    setLngLat() {
      return this;
    }
    setDOMContent(el) {
      this.el = el;
      return this;
    }
    addTo() {
      return this;
    }
    remove() {}
  }
  return { ...real, maplibregl: { Marker, Popup, LngLatBounds: class {} }, setSourceData: (map, id, data) => map.data.set(id, data) };
});

describe("V03 — renderer MapLibre preserva o contrato do Mapa Geral", () => {
  const mkMap = () => {
    const container = document.createElement("div");
    const handlers = [];
    const sources = new Map();
    const layers = [];
    return {
      container,
      data: new Map(),
      handlers,
      getSource: (id) => sources.get(id),
      addSource: (id, s) => sources.set(id, s),
      getLayer: (id) => layers.find((l) => l.id === id),
      addLayer: (l) => layers.push(l),
      on: (...a) => handlers.push(a),
      off: (...a) => {
        const i = handlers.findIndex((h) => h[0] === a[0] && h[h.length - 1] === a[a.length - 1]);
        if (i >= 0) handlers.splice(i, 1);
      },
      getZoom: () => 15,
      getCanvas: () => ({ style: {} }),
      setFeatureState: vi.fn(),
      queryRenderedFeatures: () => [],
      project: () => ({ x: 0, y: 0 }),
      unproject: ([x, y]) => ({ lng: x, lat: y }),
      addImage: vi.fn(),
      hasImage: () => false,
    };
  };

  it("áreas/rótulos/lotes/pontos/tarefas/usuário; clique e arrasto; clearAll limpa tudo", async () => {
    const { instalarCanvasFalso } = await import("./helpers/canvasLotesFalso.js");
    instalarCanvasFalso();
    marcadores.length = 0;
    const { default: useMapRenderer } = await import("@/components/mapa/useMapRenderer.jsx");
    const map = mkMap();
    const ref = { current: map };
    const { result } = renderHook(() => useMapRenderer(/** @type {any} */ (ref)));
    const r = result.current;
    const onArea = vi.fn();
    r.syncAreas([area("a1"), area("a2", { nome: '<img src=x onerror="window.__x=1">' })], true, onArea, vi.fn(), null);
    expect(map.data.get("mg-areas").features).toHaveLength(2);
    const clickArea = map.handlers.find((h) => h[0] === "click" && h[1] === "mg-areas-fill")[2];
    clickArea({ features: [{ properties: { id: "a1" } }], lngLat: { lat: 0, lng: 0 } });
    expect(onArea).toHaveBeenCalledWith(expect.objectContaining({ id: "a1" }), { lat: 0, lng: 0 });

    // D-PROD-354: os nomes são desenhados pelo mapa (fonte mg-nomes); nenhum elemento HTML, texto só pintado no canvas
    r.syncLabels([area("a1"), area("a2", { nome: '<img src=x onerror="window.__x=1">' })], true, (a) => (a.id === "a1" ? "Ocupado 3d" : null), true);
    for (let i = 0; i < 3; i += 1) {
      await new Promise((res) => requestAnimationFrame(() => res(undefined)));
      for (let j = 0; j < 8; j += 1) await new Promise((res) => setTimeout(res, 0));
    }
    expect(map.container.querySelector(".mg-area-label")).toBeNull();
    const nomes = map.data.get("mg-nomes").features;
    expect(nomes).toHaveLength(2);
    // o mapa falso põe tudo no mesmo ponto (área sem tamanho na tela): o nível é a sigla, igual para os dois
    expect(nomes[0].properties).toMatchObject({ id: "a1", nome: "Área a1", nivel: "sigla" });
    expect(nomes[1].properties.nivel).toBe("sigla");
    expect(nomes[1].properties.nome).toBe('<img src=x onerror="window.__x=1">');
    expect(map.container.querySelector("img")).toBeNull();
    expect(/** @type {any} */ (window).__x).toBeUndefined();

    const onLotes = vi.fn();
    const onDrag = vi.fn();
    const lotes = [
      { id: "l1", area_atual_id: "a1", quantidade_cabecas: 30, categoria: "BOI", identificador_cor: "#f00", identificador_sigla: "AB" },
      { id: "l2", area_atual_id: "a1", quantidade_cabecas: 12, categoria: "BOI" },
    ];
    // 4º argumento: as Categorias de Manejo (D-PROD-191); vazio, o ícone sai mesmo assim.
    // D-PROD-349: o lote é um ponto na fonte `mg-lotes`, desenhado pela camada symbol (nenhum marcador HTML).
    await r.syncLotes(lotes, [area("a1")], true, [], onLotes, onDrag, true, false);
    expect(marcadores.find((m) => m.el.querySelector(".mg-lote-count"))).toBeUndefined();
    const [loteF] = map.data.get("mg-lotes").features;
    expect(loteF.properties).toMatchObject({ areaId: "a1", contagem: "42", ident: "mg-lote-ident|#f00|AB" });
    const naCamada = (ev) => map.handlers.find((h) => h[0] === ev && h[1] === "mg-lotes")[2];
    naCamada("click")({ features: [{ properties: { areaId: "a1" } }] });
    expect(onLotes).toHaveBeenCalledWith(lotes);
    naCamada("mousedown")({ type: "mousedown", point: { x: 0, y: 0 }, features: [{ properties: { areaId: "a1" } }], preventDefault: vi.fn() });
    const doMapa = (ev) => map.handlers.find((h) => h[0] === ev && typeof h[1] === "function")[1];
    doMapa("mousemove")({ point: { x: 10, y: -5 } });
    doMapa("mouseup")({ point: { x: 10, y: -5 } });
    expect(onDrag).toHaveBeenCalledWith({ lat: -5, lng: 10 }, lotes, "a1", [area("a1")]);

    // D-PROD-353: cocho, ponto e tarefa desenhados pelo mapa (fontes mg-supl/mg-pontos/mg-tarefas), clique pela camada.
    const naCamadaDe = (camada, ev) => map.handlers.find((h) => h[0] === ev && h[1] === camada)[2];
    const onSupl = vi.fn();
    await r.syncPontosSuplementacao([{ id: "c1", nome_ponto: "Cocho", coordenadas: { lat: 0, lng: 0 } }], true, [], onSupl);
    const [cochoF] = map.data.get("mg-supl").features;
    expect(cochoF.properties).toMatchObject({ id: "c1", titulo: "Cocho" });
    expect(marcadores.find((m) => m.el.title === "Cocho")).toBeUndefined(); // nenhum marcador HTML
    naCamadaDe("mg-supl", "click")({ point: { x: 0, y: 0 }, features: [{ properties: { id: "c1" } }] });
    expect(onSupl).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }));

    const tarefa = { id: "t1", titulo: "Cerca", prioridade: "Urgente", area_id: "a1", status: "Pendente", data_prevista: "2026-11-29" };
    const onTarefa = vi.fn();
    await r.syncTarefas([tarefa], [area("a1")], [], onTarefa, "2026-11-26");
    const [tarefaF] = map.data.get("mg-tarefas").features;
    expect(tarefaF.properties.titulo).toMatch(/^Cerca — prioridade Urgente —/);
    expect(tarefaF.properties.imagem).toContain("|3d~"); // o indicador "3d" pintado na imagem
    expect(tarefaF.properties.urgente).toBe(true); // por cima das outras tarefas (era o z-index 3000)
    const tarefaEmAndamento = { ...tarefa, status: "Em Andamento" };
    await r.syncTarefas([tarefaEmAndamento], [area("a1")], [], onTarefa, "2026-11-30");
    const tarefasF = map.data.get("mg-tarefas").features;
    expect(tarefasF).toHaveLength(1);
    expect(tarefasF[0].properties.imagem).toContain("|1d~");
    expect(tarefasF[0].properties.titulo).toContain('Em andamento, 1 dia(s) de atraso');
    naCamadaDe("mg-tarefas", "click")({ point: { x: 0, y: 0 }, features: [{ properties: { id: "t1" } }] });
    expect(onTarefa).toHaveBeenLastCalledWith(tarefaEmAndamento);
    r.syncUserLocation({ lat: 0, lng: 0 }, true);
    expect(map.data.get("mg-user").features).toHaveLength(1);

    // filtro esconde pontos: esvazia só o grupo
    await r.syncPontosSuplementacao([], false, [], onSupl);
    expect(map.data.get("mg-supl").features).toHaveLength(0);
    expect(map.data.get("mg-tarefas").features).toHaveLength(1);
    expect(map.data.get("mg-lotes").features).toHaveLength(1);

    r.clearAll();
    expect(marcadores.every((m) => m.removed)).toBe(true);
    expect(map.data.get("mg-lotes").features).toHaveLength(0);
    expect(map.data.get("mg-tarefas").features).toHaveLength(0);
    expect(map.handlers.filter((h) => typeof h[1] === "string")).toHaveLength(0);
  });

  it("fontes do Mapa Geral e do renderer não têm Google nem innerHTML", () => {
    const geral = readFileSync("src/pages/MapaGeral.jsx", "utf8");
    const renderer = readFileSync("src/components/mapa/useMapRenderer.jsx", "utf8");
    for (const src of [geral, renderer]) {
      expect(src).not.toMatch(/google\.maps|loadGoogleMaps/);
      expect(src).not.toMatch(/innerHTML/);
      expect(src).not.toMatch(/c\[0\] \|\| c\.lat/);
    }
    // D-PROD-405: o lote de pontos com o mapa do Google do site saiu (o lote é o do editor do Mapa Geral)
    expect(existsSync("src/components/mapa/ModalCadastroLotePontos.jsx")).toBe(false);
  });
});

// ───────────────────────────────────── R1 polígonos (GEO-01/03/11, P0)
import { buildDesenhoCollection } from "@/lib/maplibre/geojsonBuilders.js";
import { pontoRotuloSeguro } from "@/lib/maplibre/mapaGeralRender.js";
import { pointInPolygonRing } from "@/lib/maplibre/taskLocationPicker.js";

describe("R1 — polígono do editor sempre representado", () => {
  it("P0: sync do DESENHO não depende de isStyleLoaded (causa raiz do polígono invisível)", () => {
    const src = readFileSync("src/components/mapa/MapaDesenho.jsx", "utf8");
    expect(src).not.toMatch(/if \(!map\.isStyleLoaded\(\)\) return;/);
    expect(src).not.toMatch(/!map\.isStyleLoaded\?\.\(\)\) return;/);
    expect(src).toMatch(/if \(!map\.getSource\(SOURCE_IDS\.DESENHO\)\) return;/);
  });

  it("zoom programático não bloqueia toque (só gesto com originalEvent)", () => {
    const src = readFileSync("src/components/mapa/MapaDesenho.jsx", "utf8");
    expect(src).toMatch(/if \(!e\?\.originalEvent\) return;\s*zoomingRef\.current = true;/);
  });

  it("GEO-01/03: área ≥3 vira Polygon; 2 pontos = linha de prévia; edição usa a cor salva", () => {
    const pts = [{ lat: 0, lng: 0 }, { lat: 0, lng: 0.001 }, { lat: -0.001, lng: 0.001 }];
    expect(buildDesenhoCollection(pts.slice(0, 2), "area").features[0].geometry.type).toBe("LineString");
    const novo = buildDesenhoCollection(pts, "area").features[0];
    expect(novo.geometry.type).toBe("Polygon");
    expect(novo.properties.fill).toBeUndefined();
    const edit = buildDesenhoCollection(pts, "area", null, { cor: "#92ca25" }).features[0];
    expect(edit.properties.fill).toBe(corExibidaNoMapa("#92ca25"));
    expect(edit.geometry.coordinates[0][0]).toEqual([0, 0]);
    // D-PROD-66: a expressão vive no SSOT de estilo; o lifecycle só a consome.
    const life = readFileSync("src/lib/maplibre/lifecycle.js", "utf8");
    expect(life).toContain("paint: paintEditorPreenchimento()");
    const estilo = readFileSync("src/lib/maplibre/estiloAreas.js", "utf8");
    expect(estilo).toContain('"fill-color": ["coalesce", ["get", "fill"], COR_DESENHO]');
  });
});

describe("GEO-11 — coordenadas e casos de borda", () => {
  it("rótulo de área côncava (U) fica DENTRO do polígono", () => {
    // U: centroide cai no "vão" (fora)
    const u = [
      { lat: 0, lng: 0 }, { lat: 0, lng: 3 }, { lat: -3, lng: 3 }, { lat: -3, lng: 2 },
      { lat: -1, lng: 2 }, { lat: -1, lng: 1 }, { lat: -3, lng: 1 }, { lat: -3, lng: 0 },
    ];
    const p = pontoRotuloSeguro(u);
    expect(pointInPolygonRing(p, u)).toBe(true);
    const quad = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }, { lat: -2, lng: 2 }, { lat: -2, lng: 0 }];
    expect(pontoRotuloSeguro(quad)).toEqual({ lat: -1, lng: 1 });
  });

  it("zero, negativos, anel fechado duplicado e lixo não lançam nem inventam posição", () => {
    const fechado = [[0, 0], [0, 0.01], [-0.01, 0.01], [-0.01, 0], [0, 0]];
    const fc = buildMgAreasCollection([area("z", { coordenadas: { coords: fechado, cor: "#000000" } })]);
    expect(fc.features).toHaveLength(1);
    expect(fc.features[0].geometry.coordinates[0][0]).toEqual([0, 0]);
    const lixo = [area("x", { coordenadas: { coords: [["a", "b"], [NaN, 1], null] } }), area("y", { coordenadas: null }), { id: null }];
    expect(() => buildMgAreasCollection(lixo)).not.toThrow();
    expect(buildMgAreasCollection(lixo).features).toHaveLength(0);
    expect(centroideArea(area("y", { coordenadas: null }))).toBeNull();
    expect(() => buildDesenhoCollection([{ lat: NaN, lng: 0 }], "area")).not.toThrow();
  });
});

describe("D-PROD-360 — com o satélite pronto, o mapa de ruas por baixo dele não é mais desenhado", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());

  const mapaComRuas = () => {
    const map = fakeMap();
    map.layers.splice(0, map.layers.length,
      { id: "fundo", type: "background" },
      { id: "agua", type: "fill", source: "openmaptiles" },
      { id: "estrada", type: "line", source: "openmaptiles" },
      { id: "ja-escondida", type: "line", source: "openmaptiles", layout: { visibility: "none" } },
      { id: "nome-cidade", type: "symbol", source: "openmaptiles" },
      { id: "mg-areas-fill", type: "fill", source: "mg-areas" },
      { id: "mg-nomes", type: "symbol", source: "mg-nomes" },
    );
    // a visibilidade que o mapa devolve no getStyle acompanha o setLayoutProperty
    const setLayout = map.setLayoutProperty;
    map.setLayoutProperty = (id, k, v) => {
      setLayout(id, k, v);
      const l = map.layers.find((x) => x.id === id);
      if (l) l.layout = { ...(l.layout || {}), visibility: v };
    };
    // fonte do satélite carregada na tela (o `idle` só esconde com ela carregada)
    map.satCarregado = true;
    map.isSourceLoaded = (id) => (id === "maike-basemap-satelite" ? map.satCarregado : true);
    return map;
  };

  it("SR-01 escondidas só com o satélite carregado na tela (idle); o fundo, o negócio e o que já estava escondido ficam; Mapa devolve igual", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "chave-teste");
    const { createBasemapController } = await import("@/lib/maplibre/basemapController.js");
    const { descartarSessoesMapTiles } = await import("@/lib/maplibre/googleMapTiles.js");
    descartarSessoesMapTiles();
    const fetchImpl = vi.fn(async (url) =>
      String(url).includes("createSession") ? resp(200, { session: "SESS", expiry: "9999999999", tileWidth: 256 }) : resp(200, { copyright: "©X" })
    );
    const map = mapaComRuas();
    const states = [];
    const c = createBasemapController(/** @type {any} */ (map), { fetchImpl, onState: (s) => states.push(s) });
    const vis = (id) => map.layers.find((l) => l.id === id)?.layout?.visibility ?? "visible";
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    // carregando: as ruas continuam (até a primeira imagem do satélite chegar)
    expect(vis("estrada")).toBe("visible");
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    expect(states.at(-1).status).toBe("pronto");
    // um tile só não basta: as ruas continuam até o satélite cobrir a tela
    expect(vis("estrada")).toBe("visible");
    map.satCarregado = false;
    map.fire("idle");
    expect(vis("estrada")).toBe("visible");
    map.satCarregado = true;
    map.fire("idle");
    expect(["agua", "estrada", "nome-cidade"].map(vis)).toEqual(["none", "none", "none"]);
    expect(["fundo", "mg-areas-fill", "mg-nomes", "maike-basemap-satelite"].map(vis)).toEqual(["visible", "visible", "visible", "visible"]);
    // volta para Mapa: cada camada como estava (a que já estava escondida continua escondida)
    c.setBasemap("ruas");
    expect(["agua", "estrada", "nome-cidade"].map(vis)).toEqual(["visible", "visible", "visible"]);
    expect(vis("ja-escondida")).toBe("none");
    // satélite de novo, mesma sessão: escondidas outra vez
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    map.fire("idle");
    expect(vis("estrada")).toBe("none");
    c.dispose();
    expect(map.handlers.has("idle")).toBe(false);
  });

  it("SR-02 satélite que falha devolve as ruas", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "chave-teste");
    const { createBasemapController } = await import("@/lib/maplibre/basemapController.js");
    const { descartarSessoesMapTiles } = await import("@/lib/maplibre/googleMapTiles.js");
    descartarSessoesMapTiles();
    const fetchImpl = vi.fn(async (url) =>
      String(url).includes("createSession") ? resp(200, { session: "S9", expiry: "9999999999" }) : resp(200, { copyright: "©X" })
    );
    const map = mapaComRuas();
    const states = [];
    const c = createBasemapController(/** @type {any} */ (map), { fetchImpl, onState: (s) => states.push(s) });
    const vis = (id) => map.layers.find((l) => l.id === id)?.layout?.visibility ?? "visible";
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    map.fire("idle");
    expect(vis("estrada")).toBe("none");
    map.fire("error", { sourceId: "maike-basemap-satelite", error: { status: 429 } });
    expect(states.at(-1).status).toBe("erro");
    expect(states.at(-1).basemapId).toBe("ruas");
    expect(vis("estrada")).toBe("visible");
    c.dispose();
  });

  it("SR-03 sessão renovada (401): as ruas voltam enquanto a fonte nova carrega e somem de novo no idle", async () => {
    vi.stubEnv("VITE_GOOGLE_MAPS_API_KEY", "chave-teste");
    const { createBasemapController } = await import("@/lib/maplibre/basemapController.js");
    const { descartarSessoesMapTiles } = await import("@/lib/maplibre/googleMapTiles.js");
    descartarSessoesMapTiles();
    let n = 0;
    const fetchImpl = vi.fn(async (url) => {
      if (String(url).includes("createSession")) {
        n += 1;
        return resp(200, { session: `R${n}`, expiry: "9999999999" });
      }
      return resp(200, { copyright: "©X" });
    });
    const map = mapaComRuas();
    const states = [];
    const c = createBasemapController(/** @type {any} */ (map), { fetchImpl, onState: (s) => states.push(s) });
    const vis = (id) => map.layers.find((l) => l.id === id)?.layout?.visibility ?? "visible";
    c.setBasemap("satelite");
    await vi.waitFor(() => expect(map.layout.get("maike-basemap-satelite")).toBe("visible"));
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    map.fire("idle");
    expect(vis("estrada")).toBe("none");
    map.fire("error", { sourceId: "maike-basemap-satelite", error: { status: 401 } });
    await vi.waitFor(() => expect(n).toBe(2));
    await vi.waitFor(() => expect(map.sources.get("maike-basemap-satelite")?.tiles?.[0]).toMatch(/session=R2/));
    expect(vis("estrada")).toBe("visible");
    map.fire("sourcedata", { sourceId: "maike-basemap-satelite", tile: {} });
    map.fire("idle");
    expect(vis("estrada")).toBe("none");
    c.dispose();
  });
});
