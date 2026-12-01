/**
 * D-PROD-402 — o editor no mapa com o mouse (computador) e o toque nos pontos também no desenho novo (celular).
 *  C1. Computador, mapa do site sem o Google (MapLibre): o clique no mapa inclui o ponto onde clicou; arrastar o mapa
 *      não inclui; o ímã gruda o clique no ponto que já existe; sem mira; a linha tracejada segue o cursor.
 *  C2. Arrastar um ponto com o mouse move o ponto, o mapa não recebe o aperto, e soltar é UM passo no Desfazer; o
 *      pontinho do meio inclui um ponto; clicar no primeiro ponto de um pasto com 3 pontos abre os dados.
 *  C3. Ponto novo com o mouse: o clique marca o lugar e abre os dados.
 *  C4. Computador, mapa do Google do site: o mesmo clique inclui o ponto (e o clique num marcador do mapa não abre
 *      o item); o mapa do Google do site tem `elemento` e `desprojetar`.
 *  C5. Celular: a mira continua; tocar num ponto do desenho NOVO seleciona (mira, Confirmar ponto / Excluir ponto);
 *      o pontinho do meio inclui; no site sem o Google o dedo arrasta o ponto direto (DesenhoNaTela).
 *  C6. `temMouse` pela mídia do aparelho, com proteção sem `matchMedia`; `alvoNaTela`.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/mapa/FormularioArea", () => ({ FORMULARIO_AREA_ID: "f-area", default: () => <div data-testid="form-area" /> }));
vi.mock("@/components/mapa/FormularioPonto", () => ({ FORMULARIO_PONTO_ID: "f-ponto", default: (p) => <div data-testid="form-ponto" data-lugar={JSON.stringify(p.coordenadas)} /> }));
vi.mock("@/components/mapa/FormularioLinha", () => ({ FORMULARIO_LINHA_ID: "f-linha", default: () => <div data-testid="form-linha" /> }));
vi.mock("@/services/mapaService", () => ({ atualizarArea: vi.fn(), excluirArea: vi.fn(), atualizarLinha: vi.fn(), excluirLinha: vi.fn(), excluirPontoComCascata: vi.fn() }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/components/common/ConfirmDialog", () => ({ default: () => null }));
vi.mock("@/lib/googleMaps", () => ({ loadGoogleMaps: vi.fn(async () => {}) }));

import EditorNoMapa from "@/components/mapa/EditorNoMapa.jsx";
import { DesenhoNaTela, mapaDoEditorMapLibre } from "@/components/mapa/editorNoMapaLibre.jsx";
import { criarMapaGoogleWeb } from "@/lib/mapaNativo/mapaGoogleWeb.js";
import { alvoNaTela, temMouse } from "@/lib/mapaNativo/editorNoMapa.js";

/** 1 px = 0,0001°, o centro (-15, -47) no meio de uma tela de 400 × 800. */
const ESCALA = 0.0001;
const paraTela = (lat, lng) => ({ x: 200 + (lng + 47) / ESCALA, y: 400 - (lat + 15) / ESCALA });
const daTela = (x, y) => ({ lat: -15 - (y - 400) * ESCALA, lng: -47 + (x - 200) * ESCALA });
const perto = (a, b) => Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lng - b.lng) < 1e-9;

/** Um evento do ponteiro com o lugar na tela (o jsdom não tem PointerEvent). */
function evento(tipo, x, y, pointerType = "mouse") {
  const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(e, "pointerType", { value: pointerType });
  Object.defineProperty(e, "pointerId", { value: 1 });
  return e;
}
function clicar(alvo, x, y) {
  act(() => {
    alvo.dispatchEvent(evento("pointerdown", x, y));
    alvo.dispatchEvent(evento("mousedown", x, y));
    alvo.dispatchEvent(evento("pointerup", x, y));
    alvo.dispatchEvent(evento("mouseup", x, y));
    alvo.dispatchEvent(evento("click", x, y));
  });
}
function arrastar(alvo, de, para) {
  act(() => {
    alvo.dispatchEvent(evento("pointerdown", de.x, de.y));
    alvo.dispatchEvent(evento("mousedown", de.x, de.y));
  });
  act(() => alvo.dispatchEvent(evento("pointermove", (de.x + para.x) / 2, (de.y + para.y) / 2)));
  act(() => alvo.dispatchEvent(evento("pointermove", para.x, para.y)));
  act(() => {
    alvo.dispatchEvent(evento("pointerup", para.x, para.y));
    alvo.dispatchEvent(evento("click", para.x, para.y));
  });
}

/** O MapLibre falso: o elemento do mapa com uma tela (onde o mapa ouve o mouse). */
function mapLibreFalso() {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: 400 });
  Object.defineProperty(el, "clientHeight", { value: 800 });
  const tela = document.createElement("canvas");
  el.appendChild(tela);
  document.body.appendChild(el);
  const ouvintes = {};
  const mapa = {
    getContainer: () => el,
    getZoom: () => 15,
    getCenter: () => ({ lat: -15, lng: -47 }),
    project: ([lng, lat]) => paraTela(lat, lng),
    unproject: ([x, y]) => daTela(x, y),
    on: (ev, f) => (ouvintes[ev] ||= []).push(f),
    off: (ev, f) => (ouvintes[ev] = (ouvintes[ev] || []).filter((g) => g !== f)),
    jumpTo: vi.fn(),
    fitBounds: vi.fn(),
  };
  const recebeu = { pointerdown: 0, mousedown: 0, click: 0 };
  for (const k of Object.keys(recebeu)) tela.addEventListener(k, () => (recebeu[k] += 1));
  return { mapa, el, tela, recebeu };
}

function montarEditor(mapa, props = {}) {
  const onDesenho = vi.fn();
  const toqueRef = { current: null };
  const util = render(
    <QueryClientProvider client={new QueryClient()}>
      <EditorNoMapa mapa={mapa} onFechar={vi.fn()} onDesenho={onDesenho} toqueNoDesenhoRef={toqueRef} {...props} />
    </QueryClientProvider>
  );
  const ultimo = () => onDesenho.mock.calls.at(-1)?.[0];
  return { onDesenho, toqueRef, ultimo, ...util };
}
function comecar(tipo) {
  fireEvent.click(screen.getByTestId("editor-mais"));
  fireEvent.click(screen.getByRole("menuitem", { name: tipo }));
}

const PASTO_VIZINHO = { id: "v1", nome: "VIZINHO", coordenadas: { coords: [[-15.01, -47.01], [-15.01, -47.005], [-15.015, -47.005]] } };

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("C1 — computador (MapLibre): o clique no mapa inclui o ponto", () => {
  it("clique inclui o ponto onde clicou; sem mira; arrastar o mapa não inclui", () => {
    const { mapa, tela, recebeu } = mapLibreFalso();
    const { ultimo } = montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true });
    comecar("Área");
    expect(screen.queryByTestId("editor-mira")).toBeNull();
    expect(screen.queryByTestId("editor-adicionar")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Clique no mapa para incluir pontos. Arraste um ponto para mudar o lugar.");
    clicar(tela, 100, 300);
    expect(ultimo().pontos).toHaveLength(1);
    expect(perto(ultimo().pontos[0], daTela(100, 300))).toBe(true);
    expect(ultimo().mouse).toBe(true);
    // o clique não chega ao mapa (um pasto clicado enquanto desenha não abre as ações dele)
    expect(recebeu.click).toBe(0);
    // arrastar o mapa (mais de 5 px): o mapa recebe o aperto e nenhum ponto entra
    arrastar(tela, { x: 250, y: 250 }, { x: 300, y: 320 });
    expect(recebeu.pointerdown).toBeGreaterThan(1);
    expect(ultimo().pontos).toHaveLength(1);
    // um tremor pequeno (até 5 px) ainda é clique
    arrastar(tela, { x: 300, y: 500 }, { x: 303, y: 502 });
    expect(ultimo().pontos).toHaveLength(2);
  });

  it("o ímã gruda o clique no ponto do pasto vizinho", () => {
    const { mapa, tela } = mapLibreFalso();
    const { ultimo } = montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true, areas: [PASTO_VIZINHO] });
    comecar("Linha");
    const canto = paraTela(-15.01, -47.005);
    clicar(tela, canto.x + 6, canto.y - 5);
    expect(ultimo().pontos[0]).toEqual({ lat: -15.01, lng: -47.005 });
  });

  it("a linha tracejada e a metragem ao vivo seguem o cursor", () => {
    const { mapa, el, tela } = mapLibreFalso();
    montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true });
    comecar("Linha");
    clicar(tela, 100, 300);
    act(() => el.dispatchEvent(evento("pointermove", 300, 300)));
    const linha = screen.getByTestId("editor-elastico").querySelector("line");
    expect([linha.getAttribute("x2"), linha.getAttribute("y2")]).toEqual(["300", "300"]);
    // 200 px a leste = 0,02° de longitude a -15° ≈ 2.150 m
    expect(screen.getByTestId("editor-trecho-ao-vivo").textContent).toMatch(/^2\.1\d\d m$/);
  });
});

describe("C2 — computador: arrastar o ponto com o mouse", () => {
  it("arrastar move o ponto, o mapa não recebe o aperto, e soltar é um passo no Desfazer", () => {
    const { mapa, tela, recebeu } = mapLibreFalso();
    const { ultimo } = montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true });
    comecar("Área");
    clicar(tela, 100, 300);
    clicar(tela, 300, 300);
    clicar(tela, 300, 500);
    const antes = ultimo().pontos;
    const apertosAntes = recebeu.pointerdown + recebeu.mousedown;
    arrastar(tela, { x: 301, y: 499 }, { x: 350, y: 560 });
    expect(recebeu.pointerdown + recebeu.mousedown).toBe(apertosAntes);
    expect(ultimo().pontos).toHaveLength(3);
    expect(perto(ultimo().pontos[2], daTela(350, 560))).toBe(true);
    // Desfazer volta o arrasto inteiro (um passo) e, depois, tira o terceiro ponto
    fireEvent.click(screen.getByTestId("editor-desfazer"));
    expect(ultimo().pontos).toEqual(antes);
    fireEvent.click(screen.getByTestId("editor-desfazer"));
    expect(ultimo().pontos).toHaveLength(2);
  });

  it("o pontinho do meio inclui um ponto já sendo arrastado; clicar no primeiro ponto fecha o pasto", () => {
    const { mapa, tela } = mapLibreFalso();
    const { ultimo } = montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true });
    comecar("Área");
    clicar(tela, 100, 300);
    clicar(tela, 300, 300);
    clicar(tela, 300, 500);
    expect(ultimo().tocavel).toBe(true);
    // o meio do lado 0 → 1 fica em (200, 300)
    arrastar(tela, { x: 200, y: 300 }, { x: 200, y: 250 });
    expect(ultimo().pontos).toHaveLength(4);
    expect(perto(ultimo().pontos[1], daTela(200, 250))).toBe(true);
    fireEvent.click(screen.getByTestId("editor-desfazer"));
    expect(ultimo().pontos).toHaveLength(3);
    expect(screen.getByRole("status").textContent).toContain("no primeiro ponto para fechar");
    clicar(tela, 101, 301);
    expect(screen.getByTestId("editor-janela")).toBeTruthy();
  });

  it("Editar forma: arrastar um ponto do pasto com o mouse", () => {
    const { mapa, tela } = mapLibreFalso();
    const AREA = { id: "a1", nome: "PASTO 01", coordenadas: { coords: [[-15, -47], [-15, -46.99], [-15.01, -46.99], [-15.01, -47]] } };
    const { ultimo } = montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true, itemTocado: { tipo: "area", item: AREA } });
    fireEvent.click(screen.getByText("Editar forma"));
    const p = paraTela(-15.01, -46.99);
    arrastar(tela, p, { x: p.x + 30, y: p.y + 20 });
    expect(perto(ultimo().pontos[2], daTela(p.x + 30, p.y + 20))).toBe(true);
    expect(screen.getByTestId("editor-desfazer-forma").disabled).toBe(false);
    fireEvent.click(screen.getByTestId("editor-desfazer-forma"));
    expect(ultimo().pontos[2]).toEqual({ lat: -15.01, lng: -46.99 });
  });
});

describe("C3 — computador: ponto novo pelo clique", () => {
  it("o clique marca o lugar e abre os dados do ponto", () => {
    const { mapa, tela } = mapLibreFalso();
    montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true });
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Ponto" }));
    fireEvent.click(screen.getByText("Ponto de referência"));
    expect(screen.queryByTestId("editor-fixar")).toBeNull();
    clicar(tela, 260, 340);
    const lugar = JSON.parse(screen.getByTestId("form-ponto").getAttribute("data-lugar"));
    expect(perto(lugar, daTela(260, 340))).toBe(true);
  });
});

/** `google.maps` falso, o bastante para o mapa do site e a projeção da câmera (a mesma escala do MapLibre falso). */
function instalarGoogleFalso() {
  class Ouvintes {
    constructor() {
      this.ouv = {};
    }
    addListener(ev, cb) {
      (this.ouv[ev] ||= []).push(cb);
      return { remove: () => (this.ouv[ev] = this.ouv[ev].filter((f) => f !== cb)) };
    }
  }
  class Map extends Ouvintes {
    constructor(div) {
      super();
      this.painel = document.createElement("div");
      div.appendChild(this.painel);
    }
    getCenter() {
      return { lat: () => -15, lng: () => -47 };
    }
    getZoom() {
      return 16;
    }
    setMapTypeId() {}
  }
  class OverlayView {
    setMap(m) {
      this.mapa = m;
      if (m) this.onAdd();
    }
    getPanes() {
      return { overlayMouseTarget: this.mapa.painel };
    }
    getProjection() {
      return {
        fromLatLngToDivPixel: (ll) => paraTela(ll.lat, ll.lng),
        fromLatLngToContainerPixel: (ll) => paraTela(ll.lat, ll.lng),
        fromContainerPixelToLatLng: (pt) => {
          const p = daTela(pt.x, pt.y);
          return { lat: () => p.lat, lng: () => p.lng };
        },
      };
    }
  }
  class LatLng {
    constructor(lat, lng) {
      this.lat = lat;
      this.lng = lng;
    }
  }
  class Point {
    constructor(x, y) {
      this.x = x;
      this.y = y;
    }
  }
  globalThis.google = { maps: { Map, OverlayView, LatLng, Point, event: { clearInstanceListeners: vi.fn() } } };
}

describe("C4 — computador: o mapa do Google do site", () => {
  it("tem elemento e desprojetar; o clique inclui o ponto e o clique num marcador não abre o item", async () => {
    instalarGoogleFalso();
    const element = document.createElement("div");
    document.body.appendChild(element);
    const mapa = await criarMapaGoogleWeb({ element, config: { center: { lat: -15, lng: -47 }, zoom: 16 } });
    expect(mapa.elemento()).toBe(element);
    let camera = null;
    mapa.aoMudarCamera((c) => (camera = c));
    expect(camera.desprojetar(300, 500)).toEqual(daTela(300, 500));
    const abriuLote = vi.fn();
    mapa.definirMarcadores("lotes", [{ id: "l1", lat: -15.02, lng: -46.98, url: "data:x", w: 20, h: 20, onClick: abriuLote }]);
    const { ultimo } = montarEditor(mapa, { comMouse: true });
    comecar("Linha");
    const tela = element.querySelector("div");
    clicar(tela, 120, 330);
    expect(perto(ultimo().pontos[0], daTela(120, 330))).toBe(true);
    const lote = element.querySelector("[data-marcador]");
    const l = paraTela(-15.02, -46.98);
    clicar(lote, l.x, l.y);
    expect(abriuLote).not.toHaveBeenCalled();
    expect(ultimo().pontos).toHaveLength(2);
    delete globalThis.google;
  });
});

describe("C5 — celular: a mira continua e o toque nos pontos vale também no desenho novo", () => {
  function mapaDaMira() {
    const ouvintes = new Set();
    const centros = [{ lat: -15, lng: -47 }, { lat: -15, lng: -46.99 }, { lat: -15.01, lng: -46.99 }];
    let n = 0;
    const camera = (final) => ({ final, largura: 400, altura: 800, projetar: (lat, lng) => paraTela(lat, lng) });
    const mapa = {
      centroFixo: null,
      centro: vi.fn(() => mapa.centroFixo || centros[n++ % centros.length]),
      centrar: vi.fn((lat, lng) => {
        mapa.centroFixo = { lat, lng };
        ouvintes.forEach((f) => f(camera(true)));
      }),
      aoMudarCamera: (f) => {
        ouvintes.add(f);
        f(camera(true));
        return () => ouvintes.delete(f);
      },
      parar: (lat, lng) => {
        mapa.centroFixo = { lat, lng };
        ouvintes.forEach((f) => f(camera(true)));
      },
    };
    return mapa;
  }

  it("tocar num ponto do desenho novo seleciona; o mapa leva o ponto à mira; Confirmar ponto grava; Desfazer volta", () => {
    const mapa = mapaDaMira();
    const { toqueRef, ultimo } = montarEditor(mapa, { comMouse: false });
    comecar("Área");
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(screen.getByTestId("editor-mira")).toBeTruthy();
    expect(ultimo()).toMatchObject({ tocavel: true, selecionado: null });
    expect(ultimo().mouse).toBeUndefined();
    act(() => toqueRef.current({ tipo: "ponto", i: 1 }));
    expect(mapa.centrar).toHaveBeenLastCalledWith(-15, -46.99);
    expect(ultimo()).toMatchObject({ selecionado: 1, tocavel: false });
    expect(screen.getByTestId("editor-salvar-ponto")).toBeTruthy();
    expect(screen.getByTestId("editor-tirar-ponto")).toBeTruthy();
    expect(screen.queryByTestId("editor-adicionar")).toBeNull();
    act(() => mapa.parar(-15.005, -46.985));
    fireEvent.click(screen.getByTestId("editor-salvar-ponto"));
    expect(ultimo().pontos[1]).toEqual({ lat: -15.005, lng: -46.985 });
    expect(ultimo().selecionado).toBeNull();
    fireEvent.click(screen.getByTestId("editor-desfazer"));
    expect(ultimo().pontos[1]).toEqual({ lat: -15, lng: -46.99 });
  });

  it("o pontinho do meio inclui um ponto no desenho novo, já selecionado; Excluir ponto volta como estava", () => {
    const mapa = mapaDaMira();
    const { toqueRef, ultimo } = montarEditor(mapa, { comMouse: false });
    comecar("Linha");
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    act(() => toqueRef.current({ tipo: "meio", i: 0 }));
    expect(ultimo().pontos).toHaveLength(3);
    expect(ultimo().selecionado).toBe(1);
    fireEvent.click(screen.getByTestId("editor-tirar-ponto"));
    expect(ultimo().pontos).toHaveLength(2);
    // o ponto entrou e saiu: nenhum passo sobrou além dos dois Adicionar
    fireEvent.click(screen.getByTestId("editor-desfazer"));
    fireEvent.click(screen.getByTestId("editor-desfazer"));
    expect(screen.getByTestId("editor-desfazer").disabled).toBe(true);
  });

  it("no site sem o Google, o dedo arrasta o ponto direto (DesenhoNaTela); só tocar seleciona", () => {
    const { mapa } = mapLibreFalso();
    const aoTocar = vi.fn();
    const desenho = { tipo: "area", pontos: [{ lat: -15, lng: -47 }, { lat: -15, lng: -46.99 }, { lat: -15.01, lng: -46.99 }], selecionado: null, tocavel: true };
    render(<DesenhoNaTela mapa={mapaDoEditorMapLibre(() => mapa)} desenho={desenho} aoTocar={aoTocar} />);
    const ponto = screen.getByTestId("ponto-do-desenho-1");
    act(() => {
      ponto.dispatchEvent(evento("pointerdown", 300, 400, "touch"));
      ponto.dispatchEvent(evento("pointermove", 330, 420, "touch"));
      ponto.dispatchEvent(evento("pointerup", 330, 420, "touch"));
      ponto.dispatchEvent(evento("click", 330, 420, "touch"));
    });
    expect(aoTocar.mock.calls.map((c) => c[0])).toEqual([
      { tipo: "ponto", i: 1, arrasto: "comeca" },
      { tipo: "ponto", i: 1, arrasto: "move", x: 330, y: 420 },
      { tipo: "ponto", i: 1, arrasto: "solta" },
    ]);
    aoTocar.mockClear();
    act(() => {
      ponto.dispatchEvent(evento("pointerdown", 300, 400, "touch"));
      ponto.dispatchEvent(evento("pointerup", 301, 400, "touch"));
      ponto.dispatchEvent(evento("click", 301, 400, "touch"));
    });
    expect(aoTocar.mock.calls.map((c) => c[0])).toEqual([{ tipo: "ponto", i: 1 }]);
  });

  it("o arrasto do dedo move o ponto no editor e é um passo no Desfazer", () => {
    const { mapa } = mapLibreFalso();
    const { toqueRef, ultimo } = montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: false });
    comecar("Linha");
    act(() => toqueRef.current({ tipo: "ponto", i: 0 })); // sem pontos ainda: nada
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    mapa.getCenter = () => ({ lat: -15.001, lng: -47.002 });
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(ultimo().pontos).toHaveLength(2);
    const antes = ultimo().pontos;
    act(() => toqueRef.current({ tipo: "ponto", i: 0, arrasto: "comeca" }));
    act(() => toqueRef.current({ tipo: "ponto", i: 0, arrasto: "move", x: 250, y: 260 }));
    act(() => toqueRef.current({ tipo: "ponto", i: 0, arrasto: "solta" }));
    expect(perto(ultimo().pontos[0], daTela(250, 260))).toBe(true);
    fireEvent.click(screen.getByTestId("editor-desfazer"));
    expect(ultimo().pontos).toEqual(antes);
  });
});

describe("C6 — as contas", () => {
  it("temMouse pela mídia do aparelho, sem quebrar sem matchMedia", () => {
    expect(temMouse({ matchMedia: (q) => ({ matches: q === "(hover: hover) and (pointer: fine)" }) })).toBe(true);
    expect(temMouse({ matchMedia: () => ({ matches: false }) })).toBe(false);
    expect(temMouse({})).toBe(false);
    expect(temMouse({ matchMedia: () => { throw new Error("x"); } })).toBe(false);
    expect(temMouse(undefined)).toBe(false);
  });

  it("alvoNaTela: o ponto vale mais que o pontinho do meio; longe, nada", () => {
    const projetar = (lat, lng) => ({ x: lng, y: lat });
    const pontos = [{ lat: 0, lng: 0 }, { lat: 0, lng: 10 }];
    const meios = [{ lat: 0, lng: 5, depoisDe: 0 }];
    expect(alvoNaTela({ x: 9, y: 0 }, pontos, meios, projetar, 8)).toEqual({ tipo: "ponto", i: 1 });
    expect(alvoNaTela({ x: 5, y: 1 }, pontos, meios, projetar, 3)).toEqual({ tipo: "meio", i: 0 });
    expect(alvoNaTela({ x: 50, y: 50 }, pontos, meios, projetar, 8)).toBeNull();
  });
});
