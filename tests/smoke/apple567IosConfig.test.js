/**
 * D-PROD-567 (itens 2, 5, 6 e 8 do relatório 01; item 1 do relatório 08) — configuração do app do iPhone:
 *  - o build do Codemagic para sem a chave do mapa nativo do iPhone (sem imprimir o valor);
 *  - textos de permissão com o uso concreto, arm64 e o iPhone só em retrato (o iPad com as 4 orientações);
 *  - no iPhone o seletor de arquivo da importação de áreas vai sem filtro (a tela confere a extensão depois).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ plataforma: "web" }));
vi.mock("@capacitor/core", () => ({ Capacitor: { getPlatform: () => estado.plataforma } }));

import { filtroDoSeletorDeArquivo } from "@/lib/nativo/seletorDeArquivoIos";
import { semTraducao } from "./helpers/semTraducao";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => semTraducao(fs.readFileSync(path.join(RAIZ, f), "utf8"));

/** O valor de uma chave do Info.plist (string ou lista de strings). @param {string} xml @param {string} chave */
const valor = (xml, chave) => {
  const i = xml.indexOf(`<key>${chave}</key>`);
  if (i < 0) return undefined;
  const resto = xml.slice(i + chave.length + 11).trimStart();
  if (resto.startsWith("<string>")) return resto.slice(8, resto.indexOf("</string>"));
  if (resto.startsWith("<array>")) {
    const bloco = resto.slice(7, resto.indexOf("</array>"));
    return [...bloco.matchAll(/<string>([^<]*)<\/string>/g)].map((m) => m[1]);
  }
  return undefined;
};

afterEach(() => {
  estado.plataforma = "web";
});

describe("D-PROD-567 — Codemagic", () => {
  it("CFG-01 o passo do frontend para o build sem VITE_GOOGLE_MAPS_IOS_KEY, antes do vite build, sem imprimir a chave", () => {
    const cm = ler("codemagic.yaml");
    const guarda = cm.indexOf('if [ -z "$VITE_GOOGLE_MAPS_IOS_KEY" ]; then');
    expect(guarda).toBeGreaterThan(0);
    expect(guarda).toBeLessThan(cm.indexOf("vite.js build"));
    expect(cm.slice(guarda, cm.indexOf("fi", guarda))).toContain("exit 1");
    expect(cm).not.toMatch(/echo[^\n]*\$VITE_GOOGLE_MAPS_IOS_KEY/);
    expect(cm).toMatch(/VITE_GOOGLE_MAPS_IOS_KEY \(OBRIGATÓRIA/);
  });
});

describe("D-PROD-567 — Info.plist", () => {
  const xml = ler("ios/App/App/Info.plist");

  it("CFG-02 textos de permissão com o uso concreto", () => {
    expect(valor(xml, "NSCameraUsageDescription")).toBe(
      "O MAK Gestão usa a câmera para você fotografar o que encontrou no campo (por exemplo, um bebedouro quebrado ou o pasto) e anexar a foto à tarefa ou ao comentário.",
    );
    expect(valor(xml, "NSPhotoLibraryUsageDescription")).toBe(
      "O MAK Gestão abre suas fotos para você escolher imagens já tiradas e anexá-las às tarefas, aos comentários e ao cadastro da fazenda.",
    );
    expect(valor(xml, "NSLocationWhenInUseUsageDescription")).toBe(
      "O MAK Gestão usa sua localização para mostrar onde você está no mapa da fazenda e marcar pontos, cochos e áreas no lugar certo.",
    );
  });

  it("CFG-03 arm64; iPhone só em retrato; iPad com as 4 orientações", () => {
    expect(valor(xml, "UIRequiredDeviceCapabilities")).toEqual(["arm64"]);
    expect(valor(xml, "UISupportedInterfaceOrientations")).toEqual(["UIInterfaceOrientationPortrait"]);
    expect(valor(xml, "UISupportedInterfaceOrientations~ipad")).toHaveLength(4);
  });
});

describe("D-PROD-567 — importar áreas no iPhone", () => {
  it("CFG-04 no iPhone o seletor vai sem filtro; no site e no Android o filtro segue igual", () => {
    const filtro = ".kml,.kmz,.geojson,.json";
    estado.plataforma = "ios";
    expect(filtroDoSeletorDeArquivo(filtro)).toBeUndefined();
    estado.plataforma = "android";
    expect(filtroDoSeletorDeArquivo(filtro)).toBe(filtro);
    estado.plataforma = "web";
    expect(filtroDoSeletorDeArquivo(filtro)).toBe(filtro);
  });

  it("CFG-05 a tela confere a extensão depois da escolha e o texto de ajuda não cita outro app", () => {
    const tela = ler("src/components/mapa/importacaoAreas/ImportarAreasDialog.jsx");
    expect(tela).toContain('setErroArquivo("Escolha um arquivo .kml, .kmz, .geojson ou .json")');
    expect(tela).toContain("Aceita .kml e .kmz, .geojson e .json com GeoJSON.");
    expect(tela).not.toMatch(/Google Earth/);
  });
});
