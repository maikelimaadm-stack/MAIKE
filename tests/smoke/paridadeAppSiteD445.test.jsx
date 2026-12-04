/**
 * D-PROD-445 — o que vale no app vale no site (computador e celular).
 *
 *  P1. O mapa do Google do site expõe `arrastaLotes`: o Mapa Geral usa a mesma regra do app (o lote arrasta sempre,
 *      sem o botão "Mover" e sem os dois toques).
 *  P2. Mouse: apertou no ícone do lote e andou, o ícone anda (o mapa fica travado e não recebe o aperto); solto, volta
 *      ao lugar, o mapa destrava e `aoSoltar` recebe o lugar do mapa; o clique que vem junto não abre o detalhe.
 *  P3. Dedo: andou antes do tempo, o gesto é do mapa (nada arrasta); parado o tempo, arrasta e solta como no mouse.
 *  P4. Ícone que não arrasta (sem `aoSoltar`): nada muda, o clique abre o detalhe.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/googleMaps", () => ({ loadGoogleMaps: vi.fn(async () => {}) }));

import { ESPERA_SEGURAR_MS, criarMapaGoogleWeb } from "@/lib/mapaNativo/mapaGoogleWeb.js";

/** `google.maps` falso: o mapa (com `setOptions`), a camada e a projeção nos dois sentidos (1 grau = 1000 px). */
function instalarGoogleFalso() {
  const estado = { mapa: /** @type {any} */ (null) };
  class Map {
    constructor(div, opcoes) {
      this.div = div;
      this.opcoes = { ...opcoes };
      this.setOptions = vi.fn((o) => Object.assign(this.opcoes, o));
      this.painel = document.createElement("div");
      div.appendChild(this.painel);
      estado.mapa = this;
    }
    addListener() {
      return { remove: () => {} };
    }
    getZoom() {
      return 15;
    }
  }
  class OverlayView {
    setMap(m) {
      if (m) {
        this.mapa = m;
        this.onAdd();
        this.draw();
      } else {
        this.onRemove();
        this.mapa = null;
      }
    }
    getPanes() {
      return { overlayMouseTarget: this.mapa.painel };
    }
    getProjection() {
      return this.mapa
        ? {
            fromLatLngToDivPixel: (ll) => ({ x: ll.lng * 1000, y: -ll.lat * 1000 }),
            fromContainerPixelToLatLng: (p) => ({ lat: () => -p.y / 1000, lng: () => p.x / 1000 }),
          }
        : null;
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
  /** @type {any} */ (globalThis).google = { maps: { Map, OverlayView, LatLng, Point, event: { clearInstanceListeners: vi.fn() } } };
  return estado;
}

const novoMapaWeb = async () => {
  const estado = instalarGoogleFalso();
  const el = document.createElement("div");
  document.body.appendChild(el);
  const mapa = await criarMapaGoogleWeb({ element: el, config: { center: { lat: -15, lng: -47 }, zoom: 15, mapTypeId: "satellite", gestureHandling: "greedy" } });
  return { estado, el, mapa };
};

/** Evento de ponteiro no jsdom (o tipo, a posição, o id e o aparelho). */
const ponteiro = (tipo, { x, y, id = 1, aparelho = "mouse", botao = 0 }) => {
  const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: botao });
  Object.defineProperty(e, "pointerId", { value: id });
  Object.defineProperty(e, "pointerType", { value: aparelho });
  return e;
};

const loteQueArrasta = (aoSoltar, onClick = vi.fn()) => ({ id: "a1", lat: -0.2, lng: 0.1, url: "data:lote", w: 40, h: 40, z: 900, onClick, arrastavel: true, aoSoltar });

afterEach(() => {
  vi.useRealTimers();
  delete (/** @type {any} */ (globalThis).google);
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("P1 — o site arrasta os lotes como o app", () => {
  it("o mapa do Google do site diz que os ícones dos lotes arrastam", async () => {
    const { mapa } = await novoMapaWeb();
    expect(mapa.arrastaLotes).toBe(true);
  });
});

describe("P2 — arrastar com o mouse", () => {
  it("anda, trava o mapa, solta no lugar certo, volta ao lugar e não abre o detalhe", async () => {
    const { estado, el, mapa } = await novoMapaWeb();
    const aoSoltar = vi.fn();
    const clique = vi.fn();
    mapa.definirMarcadores("lotes", [loteQueArrasta(aoSoltar, clique)]);
    const img = /** @type {HTMLImageElement} */ (el.querySelector("img"));
    expect(img.style.cursor).toBe("grab");

    // o aperto do mouse no ícone não chega ao mapa
    const aoMapa = vi.fn();
    el.addEventListener("pointerdown", aoMapa);
    img.dispatchEvent(ponteiro("pointerdown", { x: 100, y: 200 }));
    expect(aoMapa).not.toHaveBeenCalled();

    // andou menos que a folga: ainda não arrasta
    img.dispatchEvent(ponteiro("pointermove", { x: 102, y: 201 }));
    expect(estado.mapa.setOptions).not.toHaveBeenCalled();

    img.dispatchEvent(ponteiro("pointermove", { x: 150, y: 260 }));
    expect(estado.mapa.setOptions).toHaveBeenLastCalledWith({ gestureHandling: "none" });
    expect(img.style.translate).toBe("50.0px 60.0px");
    expect(img.style.cursor).toBe("grabbing");

    img.dispatchEvent(ponteiro("pointerup", { x: 150, y: 260 }));
    expect(aoSoltar).toHaveBeenCalledTimes(1);
    const [lat, lng] = aoSoltar.mock.calls[0];
    expect(lat).toBeCloseTo(-0.26);
    expect(lng).toBeCloseTo(0.15);
    expect(estado.mapa.setOptions).toHaveBeenLastCalledWith({ gestureHandling: "greedy" });
    expect(img.style.translate).toBe("");
    expect(img.style.cursor).toBe("grab");

    // o clique que o navegador manda junto com o soltar não abre o detalhe; o próximo clique abre
    img.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clique).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    img.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clique).toHaveBeenCalledTimes(1);
  });

  it("apertar e soltar sem andar é um clique (nada arrasta)", async () => {
    const { estado, el, mapa } = await novoMapaWeb();
    const aoSoltar = vi.fn();
    const clique = vi.fn();
    mapa.definirMarcadores("lotes", [loteQueArrasta(aoSoltar, clique)]);
    const img = /** @type {HTMLImageElement} */ (el.querySelector("img"));
    img.dispatchEvent(ponteiro("pointerdown", { x: 100, y: 200 }));
    img.dispatchEvent(ponteiro("pointerup", { x: 100, y: 200 }));
    img.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(aoSoltar).not.toHaveBeenCalled();
    expect(estado.mapa.setOptions).not.toHaveBeenCalled();
    expect(clique).toHaveBeenCalledTimes(1);
  });
});

describe("P3 — arrastar com o dedo", () => {
  it("andou antes do tempo: o gesto é do mapa (nada arrasta)", async () => {
    vi.useFakeTimers();
    const { estado, el, mapa } = await novoMapaWeb();
    const aoSoltar = vi.fn();
    mapa.definirMarcadores("lotes", [loteQueArrasta(aoSoltar)]);
    const img = /** @type {HTMLImageElement} */ (el.querySelector("img"));
    const aoMapa = vi.fn();
    el.addEventListener("pointerdown", aoMapa);
    img.dispatchEvent(ponteiro("pointerdown", { x: 100, y: 200, aparelho: "touch" }));
    // o dedo chega ao mapa: ele decide se é arrasto do mapa
    expect(aoMapa).toHaveBeenCalledTimes(1);
    img.dispatchEvent(ponteiro("pointermove", { x: 130, y: 200, aparelho: "touch" }));
    vi.advanceTimersByTime(ESPERA_SEGURAR_MS + 50);
    img.dispatchEvent(ponteiro("pointerup", { x: 130, y: 200, aparelho: "touch" }));
    expect(estado.mapa.setOptions).not.toHaveBeenCalled();
    expect(aoSoltar).not.toHaveBeenCalled();
  });

  it("parado o tempo: arrasta, trava o mapa e solta no lugar certo", async () => {
    vi.useFakeTimers();
    const { estado, el, mapa } = await novoMapaWeb();
    const aoSoltar = vi.fn();
    mapa.definirMarcadores("lotes", [loteQueArrasta(aoSoltar)]);
    const img = /** @type {HTMLImageElement} */ (el.querySelector("img"));
    img.dispatchEvent(ponteiro("pointerdown", { x: 100, y: 200, aparelho: "touch" }));
    vi.advanceTimersByTime(ESPERA_SEGURAR_MS);
    expect(estado.mapa.setOptions).toHaveBeenLastCalledWith({ gestureHandling: "none" });
    img.dispatchEvent(ponteiro("pointermove", { x: 300, y: 400, aparelho: "touch" }));
    expect(img.style.translate).toBe("200.0px 200.0px");
    img.dispatchEvent(ponteiro("pointerup", { x: 300, y: 400, aparelho: "touch" }));
    expect(aoSoltar).toHaveBeenCalledTimes(1);
    expect(aoSoltar.mock.calls[0][0]).toBeCloseTo(-0.4);
    expect(aoSoltar.mock.calls[0][1]).toBeCloseTo(0.3);
    expect(estado.mapa.setOptions).toHaveBeenLastCalledWith({ gestureHandling: "greedy" });
  });

  it("o sistema cancelou o gesto: o ícone volta e nada é movido", async () => {
    vi.useFakeTimers();
    const { estado, el, mapa } = await novoMapaWeb();
    const aoSoltar = vi.fn();
    mapa.definirMarcadores("lotes", [loteQueArrasta(aoSoltar)]);
    const img = /** @type {HTMLImageElement} */ (el.querySelector("img"));
    img.dispatchEvent(ponteiro("pointerdown", { x: 100, y: 200, aparelho: "touch" }));
    vi.advanceTimersByTime(ESPERA_SEGURAR_MS);
    img.dispatchEvent(ponteiro("pointermove", { x: 140, y: 200, aparelho: "touch" }));
    img.dispatchEvent(ponteiro("pointercancel", { x: 140, y: 200, aparelho: "touch" }));
    expect(aoSoltar).not.toHaveBeenCalled();
    expect(img.style.translate).toBe("");
    expect(estado.mapa.setOptions).toHaveBeenLastCalledWith({ gestureHandling: "greedy" });
  });
});

describe("P4 — ícone que não arrasta", () => {
  it("sem `aoSoltar`: apertar e andar não arrasta e o aperto chega ao mapa", async () => {
    const { estado, el, mapa } = await novoMapaWeb();
    const clique = vi.fn();
    mapa.definirMarcadores("supl", [{ id: "c1", lat: -0.2, lng: 0.1, url: "data:cocho", w: 40, h: 40, z: 500, onClick: clique }]);
    const img = /** @type {HTMLImageElement} */ (el.querySelector("img"));
    expect(img.style.cursor).toBe("pointer");
    const aoMapa = vi.fn();
    el.addEventListener("pointerdown", aoMapa);
    img.dispatchEvent(ponteiro("pointerdown", { x: 100, y: 200 }));
    img.dispatchEvent(ponteiro("pointermove", { x: 200, y: 300 }));
    img.dispatchEvent(ponteiro("pointerup", { x: 200, y: 300 }));
    expect(aoMapa).toHaveBeenCalledTimes(1);
    expect(estado.mapa.setOptions).not.toHaveBeenCalled();
    expect(img.style.translate).toBe("");
  });
});
