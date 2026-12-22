/**
 * D-PROD-430 — mover lotes ARRASTANDO no mapa do Google do app, o botão "Mover" igual aos outros e o selo de teste
 * sem a linha dos tempos.
 *
 *  MA1. A frase da faixa: no app ensina o arrastar; no site, o toque (D-PROD-414).
 *  MA2. `criarMarcadoresNativos`: o marcador `arrastavel` vai ao mapa com `draggable`; ligar ou desligar o arrastar
 *       refaz o ícone; `devolver` põe o ícone arrastado de volta no ponto do lote; id desconhecido não faz nada.
 *  MA3. `useMarcadoresGoogle.syncLotes`: com o "Mover" ligado, o ícone do lote arrasta e, solto, chama o mesmo
 *       `onDragLotes` do outro mapa (lugar, lotes do pasto, id do pasto, áreas); o identificador não arrasta; com o
 *       "Mover" desligado, nada arrasta.
 *  MA4. `MapaGoogleNativo` (app com marcadores nativos): ouve o "soltou" do mapa, devolve o ícone e entrega o lugar;
 *       avisa o Mapa Geral que os lotes arrastam (`arrastaLotes`). APK sem o ouvinte: não arrasta.
 *  MA5. O Mapa Geral: a faixa usa a frase do arrastar; arrastar solta o lote pego por toque.
 *  MA6. O botão "Mover" com a mesma sombra dos outros: a pilha do mapa novo não recorta (overflow visível).
 *  MA7. O selo de teste: só "TESTE N" (sem os tempos da abertura e sem "· tabela").
 */
import React from "react";
import { readFileSync } from "node:fs";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/googleMaps", () => ({ loadGoogleMaps: vi.fn(async () => {}) }));

// imagens: pixels falsos (o jsdom não desenha em canvas)
vi.mock("@/lib/maplibre/lotesNoMapa.js", async (orig) => {
  const real = /** @type {any} */ (await orig());
  const raster = (w, h) => ({ imagem: { width: w * 2, height: h * 2, data: new Uint8ClampedArray(w * h * 16) }, pixelRatio: 2, w, h });
  return {
    ...real,
    pixelRatioDaTela: () => 2,
    garantirImagens: vi.fn(() => null),
    imagemPronta: vi.fn((chave) => (String(chave).includes("ident") ? raster(17, 17) : String(chave).startsWith("mg-lote") ? raster(44, 42) : raster(40, 40))),
    desenharImagemReserva: () => raster(42, 42),
  };
});

const app = vi.hoisted(() => ({ build: "9" }));
vi.mock("@capacitor/app", () => ({ App: { getInfo: vi.fn(async () => ({ build: app.build })) } }));

const plugin = vi.hoisted(() => ({ nativo: false, comArrastar: true }));
vi.mock("@capacitor/core", async (orig) => {
  const real = /** @type {any} */ (await orig());
  return {
    ...real,
    registerPlugin: () => ({ addListener: async () => ({ remove: () => {} }) }),
    Capacitor: {
      ...real.Capacitor,
      isNativePlatform: () => plugin.nativo,
      getPlatform: () => (plugin.nativo ? "android" : "web"),
      isPluginAvailable: () => plugin.nativo,
    },
  };
});

const falso = vi.hoisted(() => ({ mapa: /** @type {any} */ (null) }));
vi.mock("@capacitor/google-maps", () => ({
  GoogleMap: {
    create: vi.fn(async () => {
      const ouvintes = {};
      let n = 0;
      falso.mapa = {
        id: "mapa-430",
        ouvintes,
        setMapType: vi.fn(async () => {}),
        addPolygons: vi.fn(async (l) => l.map((_, i) => `p${i}`)),
        removePolygons: vi.fn(async () => {}),
        addMarkers: vi.fn(async (l) => l.map(() => `n${++n}`)),
        removeMarkers: vi.fn(async () => {}),
        fitBounds: vi.fn(async () => {}),
        setOnPolygonClickListener: vi.fn(async (cb) => { ouvintes.poligono = cb; }),
        setOnCameraIdleListener: vi.fn(async (cb) => { ouvintes.parou = cb; }),
        setOnCameraMoveStartedListener: vi.fn(async (cb) => { ouvintes.mexeu = cb; }),
        setOnMapClickListener: vi.fn(async (cb) => { ouvintes.toque = cb; }),
        setOnMarkerClickListener: vi.fn(async (cb) => { ouvintes.marcador = cb; }),
        ...(plugin.comArrastar ? { setOnMarkerDragEndListener: vi.fn(async (cb) => { ouvintes.soltou = cb; }) } : {}),
        enableTouch: vi.fn(async () => {}),
        disableTouch: vi.fn(async () => {}),
        destroy: vi.fn(async () => {}),
      };
      return falso.mapa;
    }),
  },
}));

import { fraseDoMoverLotes } from "@/domain/mapa/moverLotePorToque";
import { MS_JUNTAR_GRUPOS, criarMarcadoresNativos } from "@/lib/mapaNativo/marcadoresNativos.js";
import useMarcadoresGoogle from "@/components/mapa/useMarcadoresGoogle.js";
import MapaGoogleNativo from "@/components/mapa/MapaGoogleNativo.jsx";
import { semTraducao } from "./helpers/semTraducao";

let antesGetContext;
let antesToDataURL;
beforeEach(() => {
  plugin.nativo = false;
  plugin.comArrastar = true;
  app.build = "9";
  falso.mapa = null;
  localStorage.clear();
  antesGetContext = HTMLCanvasElement.prototype.getContext;
  antesToDataURL = HTMLCanvasElement.prototype.toDataURL;
  // @ts-ignore canvas falso: qualquer método do contexto vale (nada é desenhado de verdade)
  HTMLCanvasElement.prototype.getContext = () => new Proxy({}, { get: (alvo, k) => (k in alvo ? alvo[k] : k === "measureText" ? () => ({}) : () => {}), set: (alvo, k, v) => ((alvo[k] = v), true) });
  HTMLCanvasElement.prototype.toDataURL = function () {
    return `data:image/png;base64,${this.width}x${this.height}`;
  };
  if (typeof globalThis.ImageData === "undefined") {
    // @ts-ignore jsdom sem ImageData
    globalThis.ImageData = class {
      constructor(data, w, h) {
        this.data = data;
        this.width = w;
        this.height = h;
      }
    };
  }
});
afterEach(() => {
  HTMLCanvasElement.prototype.getContext = antesGetContext;
  HTMLCanvasElement.prototype.toDataURL = antesToDataURL;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const esperarTroca = () => new Promise((r) => setTimeout(r, MS_JUNTAR_GRUPOS + 10));

describe("MA1 — a frase da faixa com o Mover ligado", () => {
  it("no app ensina segurar e arrastar; no site, tocar no lote", () => {
    expect(fraseDoMoverLotes(true)).toBe("Mover lotes: segure o lote e arraste até o pasto de destino");
    expect(fraseDoMoverLotes(false)).toBe("Mover lotes: toque no lote que quer mover");
  });
});

describe("MA2 — marcadores nativos que arrastam", () => {
  const lote = { id: "a1", lat: -15, lng: -47, url: "data:a", w: 40, h: 40, z: 1000 };
  const novoMapa = () => {
    let n = 0;
    return { addMarkers: vi.fn(async (l) => l.map(() => `id${++n}`)), removeMarkers: vi.fn(async () => {}) };
  };

  it("arrastavel vai com draggable; sem arrastar, nem a chave", async () => {
    const mapa = novoMapa();
    const camada = criarMarcadoresNativos(mapa);
    await camada.definir("lotes", [{ ...lote, arrastavel: true }, { ...lote, id: "a2" }]);
    const [[pArrasta, pParado]] = mapa.addMarkers.mock.calls[0];
    expect(pArrasta.draggable).toBe(true);
    expect(pParado).not.toHaveProperty("draggable");
  });

  it("ligar ou desligar o arrastar refaz o ícone (o arrastar é do marcador nativo)", async () => {
    const mapa = novoMapa();
    const camada = criarMarcadoresNativos(mapa);
    await camada.definir("lotes", [lote]);
    await camada.definir("lotes", [{ ...lote }]);
    expect(mapa.addMarkers).toHaveBeenCalledTimes(1);
    await camada.definir("lotes", [{ ...lote, arrastavel: true }]);
    expect(mapa.addMarkers).toHaveBeenCalledTimes(2);
    expect(mapa.addMarkers.mock.calls[1][0][0].draggable).toBe(true);
    expect(mapa.removeMarkers).toHaveBeenLastCalledWith(["id1"]);
    await camada.definir("lotes", [lote]);
    expect(mapa.addMarkers).toHaveBeenCalledTimes(3);
    expect(mapa.addMarkers.mock.calls[2][0][0]).not.toHaveProperty("draggable");
  });

  it("devolver: o ícone arrastado volta ao ponto do lote (sai o arrastado, entra um novo no lugar certo)", async () => {
    const mapa = novoMapa();
    const camada = criarMarcadoresNativos(mapa);
    const aoSoltar = vi.fn();
    await camada.definir("lotes", [{ ...lote, arrastavel: true, aoSoltar }]);
    expect(camada.marcadorDoToque("id1")?.aoSoltar).toBe(aoSoltar);
    camada.devolver("id1");
    await esperarTroca();
    await waitFor(() => expect(mapa.addMarkers).toHaveBeenCalledTimes(2));
    const [[novo]] = mapa.addMarkers.mock.calls[1];
    expect(novo.coordinate).toEqual({ lat: -15, lng: -47 });
    expect(novo.draggable).toBe(true);
    await waitFor(() => expect(mapa.removeMarkers).toHaveBeenCalledWith(["id1"]));
    expect(camada.marcadorDoToque("id1")).toBeNull();
    expect(camada.marcadorDoToque("id2")?.aoSoltar).toBe(aoSoltar);
  });

  it("devolver um id que não é da camada não faz nada", async () => {
    const mapa = novoMapa();
    const camada = criarMarcadoresNativos(mapa);
    await camada.definir("lotes", [lote]);
    camada.devolver("outro");
    camada.devolver(undefined);
    await esperarTroca();
    expect(mapa.addMarkers).toHaveBeenCalledTimes(1);
    expect(mapa.removeMarkers).not.toHaveBeenCalled();
  });
});

describe("MA3 — syncLotes: o ícone do lote arrasta com o Mover ligado", () => {
  const quadrado = (id, lat, lng) => ({ id, nome: `Pasto ${id}`, coordenadas: { coords: [[lat, lng], [lat, lng + 0.01], [lat - 0.01, lng + 0.01], [lat - 0.01, lng]] } });
  const A1 = quadrado("a1", -15, -47);
  const A2 = quadrado("a2", -15.1, -47);
  const lotes = [
    { id: "l1", area_atual_id: "a1", quantidade_cabecas: 30, identificador_cor: "#ef4444", identificador_sigla: "N" },
    { id: "l2", area_atual_id: "a1", quantidade_cabecas: 12 },
  ];

  it("com o Mover: o lote arrasta e, solto, chama onDragLotes com o lugar, os lotes do pasto, o pasto e as áreas", async () => {
    const definirMarcadores = vi.fn();
    const { result } = renderHook(() => useMarcadoresGoogle({ definirMarcadores }));
    const onDrag = vi.fn();
    await result.current.syncLotes(lotes, [A1, A2], true, [], vi.fn(), onDrag, true, false);
    const [, lista] = definirMarcadores.mock.calls.at(-1);
    const lote = lista.find((m) => m.id === "a1");
    expect(lote.arrastavel).toBe(true);
    lote.aoSoltar(-15.105, -46.995);
    expect(onDrag).toHaveBeenCalledTimes(1);
    const [lugar, doPasto, areaId, areas] = onDrag.mock.calls[0];
    expect(lugar).toEqual({ lat: -15.105, lng: -46.995 });
    expect(doPasto.map((l) => l.id)).toEqual(["l1", "l2"]);
    expect(areaId).toBe("a1");
    expect(areas).toEqual([A1, A2]);
    // o identificador ao lado não arrasta (só o ícone do lote)
    const ident = lista.find((m) => m.id === "a1|ident");
    expect(ident).toBeTruthy();
    expect(ident.arrastavel).toBeUndefined();
    expect(ident.aoSoltar).toBeUndefined();
  });

  it("sem o Mover (ou sem quem receba o soltar): nada arrasta", async () => {
    const definirMarcadores = vi.fn();
    const { result } = renderHook(() => useMarcadoresGoogle({ definirMarcadores }));
    await result.current.syncLotes(lotes, [A1], true, [], vi.fn(), vi.fn(), false, false);
    await result.current.syncLotes(lotes, [A1], true, [], vi.fn(), null, true, false);
    for (const [, lista] of definirMarcadores.mock.calls) {
      for (const m of lista) {
        expect(m.arrastavel).toBeUndefined();
        expect(m.aoSoltar).toBeUndefined();
      }
    }
  });
});

describe("MA4 — o mapa nativo do app: soltar o ícone abre a movimentação", () => {
  const props = (extra = {}) => ({ areas: [], mostrarAreas: true, corDaArea: () => null, tipoMapa: "satelite", empresaId: "e1", ...extra });

  it("o ícone solto volta para o lugar e quem o pôs recebe o lugar do dedo; o Mapa Geral sabe que arrasta", async () => {
    plugin.nativo = true;
    const onMapa = vi.fn();
    const { unmount } = render(<MapaGoogleNativo {...props({ onMapa })} />);
    await waitFor(() => expect(onMapa).toHaveBeenCalled());
    await waitFor(() => expect(falso.mapa.setOnMarkerDragEndListener).toHaveBeenCalled());
    const alvo = onMapa.mock.calls.at(-1)[0];
    expect(alvo.arrastaLotes).toBe(true);

    const aoSoltar = vi.fn();
    await act(async () => {
      await alvo.definirMarcadores("lotes", [{ id: "a1", lat: -15, lng: -47, url: "data:a", w: 40, h: 40, z: 1000, arrastavel: true, aoSoltar }]);
    });
    expect(falso.mapa.addMarkers).toHaveBeenCalledTimes(1);
    expect(falso.mapa.addMarkers.mock.calls[0][0][0].draggable).toBe(true);
    const id = (await falso.mapa.addMarkers.mock.results[0].value)[0];

    await act(async () => {
      falso.mapa.ouvintes.soltou({ markerId: id, latitude: -15.2, longitude: -47.1 });
      await esperarTroca();
    });
    expect(aoSoltar).toHaveBeenCalledWith(-15.2, -47.1);
    // o ícone volta para o ponto do lote (o mapa só muda quando a movimentação for gravada)
    await waitFor(() => expect(falso.mapa.addMarkers).toHaveBeenCalledTimes(2));
    expect(falso.mapa.addMarkers.mock.calls[1][0][0].coordinate).toEqual({ lat: -15, lng: -47 });

    // soltou sem lugar (evento estranho): o ícone volta, ninguém é chamado
    const id2 = (await falso.mapa.addMarkers.mock.results[1].value)[0];
    await act(async () => {
      falso.mapa.ouvintes.soltou({ markerId: id2 });
      await esperarTroca();
    });
    expect(aoSoltar).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("APK sem o ouvinte do soltar: os lotes não arrastam (fica o mover por dois toques)", async () => {
    plugin.nativo = true;
    plugin.comArrastar = false;
    const onMapa = vi.fn();
    const { unmount } = render(<MapaGoogleNativo {...props({ onMapa })} />);
    await waitFor(() => expect(onMapa).toHaveBeenCalled());
    await waitFor(() => expect(falso.mapa.setOnMarkerClickListener).toHaveBeenCalled());
    expect(onMapa.mock.calls.at(-1)[0].arrastaLotes).toBe(false);
    unmount();
  });
});

describe("MA5 — o Mapa Geral", () => {
  const mapaGeral = semTraducao(readFileSync("src/pages/MapaGeral.jsx", "utf8"));

  it("a faixa usa a frase do arrastar quando o mapa do app arrasta", () => {
    expect(mapaGeral).toMatch(/fraseDoMoverLotes\(Boolean\(mapaGoogleWeb\?\.arrastaLotes\)\)/);
    expect(mapaGeral).not.toContain("'Mover lotes: toque no lote que quer mover'");
  });

  it("arrastar solta o lote que estava pego por toque", () => {
    const drag = mapaGeral.slice(mapaGeral.indexOf("const handleDragLotes"), mapaGeral.indexOf("const handleDragLotes") + 400);
    expect(drag).toMatch(/mover_lotes\) return;\s*\/\/[^\n]*\n\s*setLotePego\(null\);/);
  });
});

describe("MA8 — arrastar sem faixa e a movimentação sozinha (pedido de 2026-12-03)", () => {
  const mapaGeral = semTraducao(readFileSync("src/pages/MapaGeral.jsx", "utf8"));
  const detalhes = semTraducao(readFileSync("src/components/mapa/DetalhesLote.jsx", "utf8"));

  it("no app que arrasta, mover é só arrastar: sem dois toques e sem faixa", () => {
    expect(mapaGeral).toContain("{moverPorToque && !editorAberto &&");
    // D-PROD-455: o mapa que arrasta nunca usa os dois toques (`comoMoverLotes`)
    // D-PROD-642: e só na aba Lotes
    expect(mapaGeral).toContain("const moverPorToque = comoMover.porToque && acoesFoco.moverLotes;");
  });

  it("arrastar e dois toques abrem só a janela de mover, sem os detalhes do pasto ao fundo", () => {
    const abrir = mapaGeral.slice(mapaGeral.indexOf("const abrirMovimentacaoPara"), mapaGeral.indexOf("}, []);", mapaGeral.indexOf("const abrirMovimentacaoPara")));
    expect(abrir).toContain("setShowDetalhesLote(false);");
    expect(abrir).not.toContain("setShowDetalhesLote(true)");
    expect(abrir).not.toContain("open-movimentacao");
    expect(mapaGeral).toContain("apenasMovimentacao={{ areaDestinoId: movimentacaoSozinha.destinoId }}");
    expect(detalhes).toContain("if (apenasMovimentacao) return modoLedger ? dialogoMover : null;");
    expect(detalhes).toContain("useState(Boolean(apenasMovimentacao))");
    expect(detalhes).toContain("useState(apenasMovimentacao?.areaDestinoId ?? null)");
    // fechar ou cancelar a janela fecha tudo
    expect(detalhes.match(/if \(!open && apenasMovimentacao\) onClose\?\.\(\);/g)).toHaveLength(1);
    expect(detalhes).toContain("if (apenasMovimentacao) onClose?.();");
  });
});

describe("MA6 — o botão Mover com a mesma sombra dos outros", () => {
  it("a pilha do mapa novo não recorta a sombra (overflow visível, sem a cápsula antiga)", () => {
    const css = semTraducao(readFileSync("src/styles/mapa-controles-v13.css", "utf8"));
    const i = css.indexOf(".mk-mapa--v13 .mk-mapa-dir .mk13-pilha:not(#mk13a)");
    expect(i).toBeGreaterThan(-1);
    const bloco = css.slice(i, css.indexOf("}", i));
    expect(bloco).toMatch(/overflow:\s*visible/);
    expect(bloco).toMatch(/border-radius:\s*0/);
  });
});

describe("MA7 — o selo de teste sem a linha dos tempos", () => {
  it("só 'TESTE N', mesmo com os tempos da abertura e os nomes por tabela avisados", async () => {
    vi.stubEnv("VITE_CANAL_APP", "teste");
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ versao: "teste-9d8cff0baf52-12" }) })));
    vi.resetModules();
    const { EVENTO_TEMPOS_DE_ABERTURA, marcarTempoDeAbertura } = await import("@/lib/app/temposDeAbertura");
    const { default: Selo } = await import("@/components/app/SeloDeTeste");
    const r = render(<Selo />);
    await waitFor(() => expect(r.getByTestId("selo-de-teste")).toHaveTextContent("TESTE 12"));
    act(() => {
      marcarTempoDeAbertura("mapa");
      window.dispatchEvent(new CustomEvent(EVENTO_TEMPOS_DE_ABERTURA));
      window.dispatchEvent(new CustomEvent("maike:nomes-por-tabela"));
    });
    expect(r.getByTestId("selo-de-teste").textContent).toBe("TESTE 12");
    expect(r.queryByTestId("tempos-de-abertura")).toBeNull();
  });
});

describe("MA9 — no app, arrastar sem ligar o Mover (pedido de 2026-12-03)", () => {
  const mapaGeral = semTraducao(readFileSync("src/pages/MapaGeral.jsx", "utf8"));
  it("o lote arrasta sempre no app e o botão Mover some lá", () => {
    // D-PROD-642: arrastar e o botão Mover só na aba Lotes
    expect(mapaGeral).toContain("const arrastaSempre = comoMover.arrastaSempre && acoesFoco.moverLotes;");
    expect(mapaGeral).toContain("mapaGeralPermissions.mover_lotes && (dragLotesEnabled || arrastaSempre)");
    expect(mapaGeral).toContain("showMoverButton={comoMover.botao && acoesFoco.moverLotes}");
  });
});

describe("MA10 — saída automática no formulário de mover (pedido de 2026-12-03)", () => {
  const form = semTraducao(readFileSync("src/components/lotes/FormularioMovimentacaoLote.jsx", "utf8"));
  it("com a origem conhecida, mostra 'Saindo de' e só pede a entrada", () => {
    expect(form).toContain("const origemFixa = Boolean(areaOrigem?.id || lotesOriginais[0]?.area_atual_id);");
    expect(form).toContain('data-testid="mov-saida-fixa"');
    expect(form.indexOf("{origemFixa ?")).toBeLessThan(form.indexOf('label="Setor de saída"'));
  });
});
