/**
 * Religar o mapa do Google no iOS ao voltar ao Mapa Geral (D-PROD-305): módulo `religarMapaIos` e remendo nativo.
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ plataforma: "ios", onDisplay: vi.fn(() => Promise.resolve()) }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => h.plataforma, isNativePlatform: () => h.plataforma !== "web" },
  registerPlugin: () => ({ onDisplay: h.onDisplay }),
}));

import { religarMapaGoogleNoIos } from "../../src/lib/mapaNativo/religarMapaIos.js";
import { contextoWebGLPerdido } from "../../src/lib/maplibre/falhaWebGL.js";
import { MARCA_RELIGAR, MARCA_RELIGAR_ALVO, REMENDOS, remendar } from "../../scripts/app/remendar-google-maps.mjs";

const elemento = (largura, altura) => ({ getBoundingClientRect: () => ({ x: 1, y: 2, width: largura, height: altura }) });

describe("religarMapaGoogleNoIos", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.onDisplay.mockClear();
    h.plataforma = "ios";
  });
  afterEach(() => vi.useRealTimers());

  it("no iOS chama onDisplay com o retângulo, em 3 atrasos", () => {
    religarMapaGoogleNoIos({ id: "m1" }, elemento(300, 400));
    vi.runAllTimers();
    expect(h.onDisplay).toHaveBeenCalledTimes(3);
    expect(h.onDisplay).toHaveBeenCalledWith({ id: "m1", mapBounds: { x: 1, y: 2, width: 300, height: 400 } });
  });

  it("na web e no Android não chama", () => {
    for (const p of ["web", "android"]) {
      h.plataforma = p;
      religarMapaGoogleNoIos({ id: "m1" }, elemento(300, 400));
    }
    vi.runAllTimers();
    expect(h.onDisplay).not.toHaveBeenCalled();
  });

  it("com tamanho 0 não chama", () => {
    religarMapaGoogleNoIos({ id: "m1" }, elemento(0, 400));
    religarMapaGoogleNoIos({ id: "m1" }, elemento(300, 0));
    vi.runAllTimers();
    expect(h.onDisplay).not.toHaveBeenCalled();
  });

  it("cancelar impede os atrasos que faltam; erro do plugin é engolido", () => {
    const cancelar = religarMapaGoogleNoIos({ id: "m1" }, elemento(300, 400));
    vi.advanceTimersByTime(0);
    expect(h.onDisplay).toHaveBeenCalledTimes(1);
    cancelar();
    vi.runAllTimers();
    expect(h.onDisplay).toHaveBeenCalledTimes(1);
    h.onDisplay.mockImplementationOnce(() => Promise.reject(new Error("x")));
    expect(() => {
      religarMapaGoogleNoIos({ id: "m1" }, elemento(300, 400));
      vi.runAllTimers();
    }).not.toThrow();
  });
});

describe("contextoWebGLPerdido (qualquer aparelho)", () => {
  it("detecta contexto perdido; sem canvas ou com erro, false", () => {
    const mapa = (perdido) => ({ getCanvas: () => ({ getContext: () => ({ isContextLost: () => perdido }) }) });
    expect(contextoWebGLPerdido(mapa(true))).toBe(true);
    expect(contextoWebGLPerdido(mapa(false))).toBe(false);
    expect(contextoWebGLPerdido({})).toBe(false);
    expect(contextoWebGLPerdido({ getCanvas: () => { throw new Error("x"); } })).toBe(false);
  });
});

describe("remendo nativo iOS: religar mapa ao voltar", () => {
  const caminho = "node_modules/@capacitor/google-maps/ios/Sources/CapacitorGoogleMapsPlugin/Map.swift";

  it("o plugin instalado está remendado", () => {
    const swift = readFileSync(caminho, "utf8");
    expect(swift).toContain(MARCA_RELIGAR);
    expect(swift).toContain(MARCA_RELIGAR_ALVO);
    expect(swift).toContain("item === self.targetViewController && item.window != nil");
  });

  it("aplica uma vez e é idempotente (cópia temporária)", () => {
    const pasta = mkdtempSync(join(tmpdir(), "gmaps-religar-"));
    const arquivo = "ios/Sources/CapacitorGoogleMapsPlugin/Map.swift";
    const mio = REMENDOS.filter((r) => r.marca === MARCA_RELIGAR || r.marca === MARCA_RELIGAR_ALVO);
    expect(mio).toHaveLength(2);
    mkdirSync(dirname(join(pasta, arquivo)), { recursive: true });
    writeFileSync(join(pasta, arquivo), mio.map((r) => r.ancora).join("\n"));
    const meus = new Set(mio.map((r) => REMENDOS.indexOf(r)));
    const so = (r) => r.filter((_, i) => meus.has(i)).map((x) => x.estado);
    expect(so(remendar(pasta))).toEqual(["remendado", "remendado"]);
    expect(so(remendar(pasta)).every((e) => e === "ja-remendado")).toBe(true);
    const texto = readFileSync(join(pasta, arquivo), "utf8");
    expect(texto.split(MARCA_RELIGAR)).toHaveLength(2);
    expect(texto.split(MARCA_RELIGAR_ALVO)).toHaveLength(2);
  });
});
