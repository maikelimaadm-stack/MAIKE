/**
 * D-PROD-584 — o modo 3D do Mapa Geral (só para ver), igual no site, no Android e no iPhone.
 *   M1: a cor da cena sai sempre em "#rrggbb".
 *   M2: a câmera enquadra a caixa dos pastos, inclinada, com a distância entre o mínimo e o máximo.
 *   M3: o nome leva as cabeças dos lotes que estão no pasto.
 *   M4: a cena tem os pastos (preenchimento leve), as linhas e os nomes; sem pasto com contorno, não há cena.
 *   M5: o toque acha o pasto pelo id (app) ou pelo lugar (site).
 *   M6: no site, a cor vira "rgba" para o mapa 3D do navegador.
 *   M7: o app tem o plugin Mapa3D nos dois sistemas, e o iPhone vai do iOS 16 em diante.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  DISTANCIA_MAXIMA_M,
  DISTANCIA_MINIMA_M,
  INCLINACAO_DO_3D,
  OPACIDADE_MAXIMA_NO_3D,
  cabecasPorPasto,
  cameraDaCaixa,
  corHex,
  montarCenaDo3D,
  pastoDoToque,
  textoDoNome,
} from "@/lib/mapa3d/cenaDo3D.js";
import { rgbaDaCor } from "@/lib/mapa3d/mapa3dWeb.js";

const raiz = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ arquivo) => fs.readFileSync(path.join(raiz, arquivo), "utf8");

const quadrado = (/** @type {number} */ lat, /** @type {number} */ lng, d = 0.01) => [
  { lat, lng },
  { lat, lng: lng + d },
  { lat: lat + d, lng: lng + d },
  { lat: lat + d, lng },
];

const areas = [
  { id: 1, nome: "Pasto 1", coordenadas: { coords: quadrado(-15.6, -56.1) } },
  { id: 2, nome: "Pasto 2", coordenadas: { coords: quadrado(-15.58, -56.08) } },
  { id: 3, nome: "Sem contorno", coordenadas: { coords: [] } },
];

describe("D-PROD-584 · modo 3D do Mapa Geral", () => {
  it("M1: cor em #rrggbb", () => {
    expect(corHex("#ABC")).toBe("#aabbcc");
    expect(corHex("#22C55E")).toBe("#22c55e");
    expect(corHex("rgb(255, 0, 16)")).toBe("#ff0010");
    expect(corHex("verde")).toBe("#94a3b8");
    expect(corHex(null)).toBe("#94a3b8");
  });

  it("M2: câmera inclinada sobre a caixa, distância limitada", () => {
    const perto = cameraDaCaixa({ sul: -15.6, oeste: -56.1, norte: -15.5999, leste: -56.0999 });
    expect(perto).toMatchObject({ lat: expect.closeTo(-15.59995, 5), inclinacao: INCLINACAO_DO_3D, rumo: 0 });
    expect(perto?.distancia).toBe(DISTANCIA_MINIMA_M);
    const longe = cameraDaCaixa({ sul: -20, oeste: -60, norte: -10, leste: -50 });
    expect(longe?.distancia).toBe(DISTANCIA_MAXIMA_M);
    expect(cameraDaCaixa(null)).toBeNull();
  });

  it("M3: nome com as cabeças do pasto", () => {
    const soma = cabecasPorPasto([
      { area_atual_id: 1, quantidade_cabecas: 100 },
      { area_atual_id: "1", quantidade_cabecas: 20 },
      { area_atual_id: null, quantidade_cabecas: 5 },
    ]);
    expect(soma.get("1")).toBe(120);
    expect(textoDoNome("Pasto 1", 120)).toBe("Pasto 1 · 120 cab.");
    expect(textoDoNome("Pasto 1", 0)).toBe("Pasto 1");
    expect(textoDoNome("  ", 5)).toBe("");
  });

  it("M4: a cena tem pastos, linhas e nomes; sem contorno, nada", () => {
    const cena = montarCenaDo3D({
      areas,
      corDaArea: () => "#22c55e",
      estiloPasto: "cheio",
      linhas: [{ id: 9, coordenadas: { coords: [{ lat: -15.6, lng: -56.1 }, { lat: -15.59, lng: -56.09 }], cor: "#f00" } }],
      lotes: [{ area_atual_id: 2, quantidade_cabecas: 45 }],
    });
    expect(cena).not.toBeNull();
    expect(cena?.pastos.map((p) => p.id)).toEqual(["1", "2"]);
    for (const p of cena?.pastos || []) {
      expect(p.cor).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.corDoContorno).toMatch(/^#[0-9a-f]{6}$/);
      expect(p.opacidade).toBeLessThanOrEqual(OPACIDADE_MAXIMA_NO_3D);
      expect(p.pontos).toHaveLength(4);
    }
    expect(cena?.linhas).toEqual([expect.objectContaining({ id: "9", cor: "#ff0000" })]);
    expect(cena?.nomes.map((n) => n.texto)).toEqual(["Pasto 1", "Pasto 2 · 45 cab."]);
    expect(cena?.camera.lat).toBeGreaterThan(-15.6);
    expect(cena?.camera.lat).toBeLessThan(-15.57);
    expect(montarCenaDo3D({ areas: [areas[2]], corDaArea: () => "#000" })).toBeNull();
  });

  it("M5: toque pelo id ou pelo lugar", () => {
    const noPonto = vi.fn(() => areas[1]);
    expect(pastoDoToque({ areaId: "1" }, areas, noPonto)).toBe(areas[0]);
    expect(noPonto).not.toHaveBeenCalled();
    expect(pastoDoToque({ lat: -15.575, lng: -56.075 }, areas, noPonto)).toBe(areas[1]);
    expect(noPonto).toHaveBeenCalledWith({ lat: -15.575, lng: -56.075 });
    expect(pastoDoToque({ lat: "x", lng: 1 }, areas, noPonto)).toBeNull();
    expect(pastoDoToque(null, areas, noPonto)).toBeNull();
  });

  it("M6: rgba para o site", () => {
    expect(rgbaDaCor("#22c55e", 0.5)).toBe("rgba(34, 197, 94, 0.5)");
    expect(rgbaDaCor("#000000", 3)).toBe("rgba(0, 0, 0, 1)");
  });

  it("M7: plugin nos dois sistemas e iOS 16", () => {
    const pbx = ler("ios/App/App.xcodeproj/project.pbxproj");
    expect(pbx).not.toMatch(/IPHONEOS_DEPLOYMENT_TARGET = 15\.0;/);
    expect(pbx).toMatch(/ios-maps-3d-sdk/);
    expect(pbx).toMatch(/Mapa3D\.swift in Sources/);
    const swift = ler("ios/App/App/Mapa3D.swift");
    expect(swift).toMatch(/jsName = "Mapa3D"/);
    expect(swift).toMatch(/\.clampToGround/);
    expect(swift).toMatch(/systemName: "chevron\.left"/);
    expect(ler("ios/App/App/NavegacaoNativa.swift")).toMatch(/registerPluginInstance\(Mapa3DPlugin\(\)\)/);
    expect(ler("android/app/src/main/java/com/makgestao/app/MainActivity.java")).toMatch(/registerPlugin\(Mapa3DPlugin\.class\)/);
    expect(ler("android/app/src/main/java/com/makgestao/app/Mapa3DPlugin.java")).toMatch(/@CapacitorPlugin\(name = "Mapa3D"\)/);
    expect(ler("android/app/build.gradle")).toMatch(/play-services-maps3d/);
    expect(ler("android/app/src/main/AndroidManifest.xml")).toMatch(/com\.google\.android\.geo\.maps3d\.API_KEY/);
  });
});
