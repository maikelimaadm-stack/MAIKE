/**
 * D-PROD-384 — os nomes dos pastos no mapa do app por TABELA (marcadores de tamanho fixo).
 *  T1. As regras (regrasDosNomes.js): faixa do pasto, nome/sigla/oculto pelo zoom, degraus da letra, corte e hectares.
 *  T2. A imagem (imagemDoNome.js): letra do degrau, chave, margem da sombra.
 *  T3. O hook no app: revisto só com o mapa parado (e depois da espera); cada pasto por si; com lote, abaixo do ícone;
 *      nada muda, nada é publicado; de perto, a letra do degrau.
 *  T4. O site segue como antes; o componente não usa mais os nomes no chão; remendos que continuam valendo.
 *  T5. Os lotes perto um do outro viram um grupo (por zoom inteiro, só com o mapa parado); o toque aproxima.
 */
import { readFileSync } from "node:fs";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/maplibre/lotesNoMapa.js", async (orig) => {
  const real = /** @type {any} */ (await orig());
  const raster = (w, h) => ({ imagem: { width: w * 2, height: h * 2, data: new Uint8ClampedArray(w * h * 16) }, pixelRatio: 2, w, h });
  return {
    ...real,
    pixelRatioDaTela: () => 2,
    garantirImagens: vi.fn(() => null),
    imagemPronta: vi.fn((chave) => (String(chave).startsWith("mg-nome") ? raster(60, 26) : raster(44, 42))),
    desenharImagemReserva: () => raster(42, 42),
  };
});

import {
  DEGRAUS_DA_LETRA,
  FAIXAS_DOS_PASTOS,
  MS_ESPERA_PARADO,
  MUITOS_PASTOS,
  estadoDoNome,
  faixaDoPasto,
  fatorDaLetra,
  hectaresDoPasto,
  nomeNoMapa,
  textoDaArea,
} from "@/lib/mapaNativo/regrasDosNomes.js";
import { MARGEM_DA_SOMBRA_PX, chaveDaImagemDoNome, linhasDaImagem, medirImagemDoNome } from "@/lib/mapaNativo/imagemDoNome.js";
import useMarcadoresGoogle, { pastosDoApp } from "@/components/mapa/useMarcadoresGoogle.js";
import { RAIO_DO_GRUPO_PX, ZOOM_SEM_GRUPO, agruparLotes, idDoGrupo, pixelNoMundo, textoDoGrupo, zoomQueSepara } from "@/lib/mapaNativo/agrupamentoDosLotes.js";

/** Pasto quadrado com o tamanho dado (ha). */
const pasto = (id, lat, lng, hectares, nome = `Pasto ${id}`, lado = 0.01) => ({
  id,
  nome,
  tamanho_hectares: hectares,
  coordenadas: { coords: [[lat, lng], [lat, lng + lado], [lat - lado, lng + lado], [lat - lado, lng]] },
});
/** Câmera no zoom do MapLibre (o do Google − 1), como o mapa avisa. */
const camera = (zoomGoogle, final = true) => ({ zoom: zoomGoogle - 1, projetar: () => ({ x: 0, y: 0 }), largura: 800, altura: 600, final });
const nomes = (fn) => fn.mock.calls.filter(([g]) => g === "nomes");
const ultimaLista = (fn) => nomes(fn).at(-1)?.[1] || [];
const visiveis = (fn) => ultimaLista(fn).filter((m) => !m.oculto);

let antesGetContext;
let antesToDataURL;
beforeEach(() => {
  antesGetContext = HTMLCanvasElement.prototype.getContext;
  antesToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.getContext = /** @type {any} */ (() => new Proxy({}, { get: (alvo, k) => (k in alvo ? alvo[k] : k === "measureText" ? () => ({}) : () => {}), set: (alvo, k, v) => ((alvo[k] = v), true) }));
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
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("T1 — as regras da tabela", () => {
  it("a faixa do pasto pelo tamanho; pasto sem tamanho cai na menor", () => {
    expect(faixaDoPasto(40000).acimaDe).toBe(30000);
    expect(faixaDoPasto(1500).acimaDe).toBe(1000);
    expect(faixaDoPasto(100).acimaDe).toBe(10);
    expect(faixaDoPasto(10).acimaDe).toBe(-Infinity);
    expect(faixaDoPasto(null)).toBe(FAIXAS_DOS_PASTOS.at(-1));
  });

  it("cada pasto decide sozinho: o grande aparece de longe, o pequeno só de perto; antes do nome, a sigla", () => {
    expect(estadoDoNome(1500, 10)).toBe("oculto");
    expect(estadoDoNome(1500, 11)).toBe("sigla");
    expect(estadoDoNome(1500, 12)).toBe("nome");
    expect(estadoDoNome(50, 12)).toBe("oculto");
    expect(estadoDoNome(50, 13)).toBe("sigla");
    expect(estadoDoNome(50, 15)).toBe("nome");
    expect(estadoDoNome(5, 15)).toBe("sigla");
    expect(estadoDoNome(5, 16)).toBe("nome");
    expect(estadoDoNome(50, Number.NaN)).toBe("oculto");
  });

  it(`com mais de ${MUITOS_PASTOS} pastos, os nomes dos pastos menores esperam um zoom mais perto`, () => {
    expect(estadoDoNome(50, 14, false)).toBe("sigla");
    expect(estadoDoNome(50, 14, true)).toBe("oculto");
    expect(estadoDoNome(50, 15, true)).toBe("nome");
    expect(estadoDoNome(5, 16, true)).toBe("oculto");
    expect(estadoDoNome(5, 16.5, true)).toBe("nome");
  });

  it("a letra: normal até o zoom 17; de perto, em degraus", () => {
    expect(fatorDaLetra(16.9)).toBe(1);
    expect(fatorDaLetra(17)).toBeCloseTo(13 / 12);
    expect(fatorDaLetra(18.2)).toBeCloseTo(15 / 12);
    expect(fatorDaLetra(21)).toBeCloseTo(19 / 12);
    expect(DEGRAUS_DA_LETRA.map(([z]) => z)).toEqual([...DEGRAUS_DA_LETRA.map(([z]) => z)].sort((a, b) => b - a));
  });

  it("nome comprido cortado; hectares: nada até 0,5, uma casa até 10, inteiro acima", () => {
    expect(nomeNoMapa("  Pasto 1 ")).toBe("Pasto 1");
    expect(nomeNoMapa("Pasto da Divisa do Córrego Fundo")).toBe("Pasto da Divisa do C...");
    expect(textoDaArea(0.4)).toBeNull();
    expect(textoDaArea(4.56)).toBe("4,6 ha");
    expect(textoDaArea(12.6)).toBe("13 ha");
    expect(textoDaArea(1234.4)).toBe("1.234 ha");
    expect(hectaresDoPasto({ area_pastejada: 8, tamanho_hectares: 10 })).toBe(8);
    expect(hectaresDoPasto({ tamanho_hectares: 10 })).toBe(10);
    expect(hectaresDoPasto({})).toBeNull();
  });
});

describe("T2 — a imagem do nome", () => {
  it("nome 12 px e linha de baixo 10 px, crescendo no degrau; a chave muda com o degrau", () => {
    const l1 = linhasDaImagem("Pasto 1", "13 ha", 1);
    expect(l1.map((l) => l.px)).toEqual([12, 10]);
    const l2 = linhasDaImagem("Pasto 1", "13 ha", 19 / 12);
    expect(l2.map((l) => l.px)).toEqual([19, 15.75]);
    expect(chaveDaImagemDoNome(l1)).not.toBe(chaveDaImagemDoNome(l2));
    expect(chaveDaImagemDoNome(l1)).toBe(chaveDaImagemDoNome(linhasDaImagem("Pasto 1", "13 ha", 1)));
    expect(linhasDaImagem("Pasto 1", null, 1)).toHaveLength(1);
  });

  it("a imagem tem margem igual dos quatro lados para a sombra (o meio é o do texto)", () => {
    const m = medirImagemDoNome(linhasDaImagem("AB", null, 1));
    expect(m.h).toBe(Math.ceil(12 * 1.15) + 2 * MARGEM_DA_SOMBRA_PX);
    expect(m.w).toBeGreaterThan(2 * MARGEM_DA_SOMBRA_PX);
  });
});

describe("T3 — o hook no app", () => {
  const areas = [pasto("g", -15, -47, 1500, "Retiro Grande"), pasto("p", -15.2, -47, 50, "Pasto 7")];

  it("a linha de baixo é a extra do modo de cor ou, sem ela, os hectares", () => {
    const sem = pastosDoApp(areas, null, true);
    expect(sem.get("g").embaixo).toBe("1.500 ha");
    expect(pastosDoApp(areas, null, false).get("g").embaixo).toBeNull();
    expect(pastosDoApp(areas, (a) => (a.id === "g" ? "Ocupado 3d" : null), true).get("g").embaixo).toBe("Ocupado 3d");
  });

  it("só com o mapa parado e depois da espera; cada pasto pelo próprio tamanho", async () => {
    vi.useFakeTimers();
    const definirMarcadores = vi.fn();
    const { result } = renderHook(() => useMarcadoresGoogle({ definirMarcadores, nomesFixos: true }));
    await result.current.syncLabels(areas, true, null, true);
    const antes = nomes(definirMarcadores).length;
    // no gesto, nada
    result.current.revisarNomes(camera(12, false));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO * 2));
    expect(nomes(definirMarcadores).length).toBe(antes);
    // parado, mas antes da espera: nada ainda
    result.current.revisarNomes(camera(12, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO - 1));
    expect(nomes(definirMarcadores).length).toBe(antes);
    act(() => vi.advanceTimersByTime(1));
    // zoom 12: o pasto grande com o nome; o pequeno, nada
    expect(visiveis(definirMarcadores).map((m) => m.id)).toEqual(["g"]);
    // zoom 13: o pequeno com a sigla — sem os hectares, então um marcador à parte do nome com hectares
    result.current.revisarNomes(camera(13, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    expect(visiveis(definirMarcadores).map((m) => m.id).sort()).toEqual(["g", "p|sg"]);
  });

  it("a sigla nunca leva os hectares; o nome inteiro, sim", async () => {
    vi.useFakeTimers();
    const definirMarcadores = vi.fn();
    const { result } = renderHook(() => useMarcadoresGoogle({ definirMarcadores, nomesFixos: true }));
    await result.current.syncLabels([pasto("p", -15.2, -47, 50, "Pasto 7")], true, null, true);
    result.current.revisarNomes(camera(13, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    const [nome, sigla] = ultimaLista(definirMarcadores);
    expect(nome).toMatchObject({ id: "p", oculto: true });
    expect(sigla.id).toBe("p|sg");
    expect(sigla.oculto).toBeUndefined();
    const chaves = vi.mocked((await import("@/lib/maplibre/lotesNoMapa.js")).imagemPronta).mock.calls.map(([k]) => String(k));
    expect(chaves).toContain(chaveDaImagemDoNome(linhasDaImagem("Pasto 7", "50 ha", 1)));
    expect(chaves).toContain(chaveDaImagemDoNome(linhasDaImagem("Pasto 7", null, 1)));
  });

  it("a sigla diferente do nome é um marcador à parte (`<id>|sg`), escondido até o estado 'sigla'", async () => {
    vi.useFakeTimers();
    const definirMarcadores = vi.fn();
    const comSigla = [{ ...pasto("s", -15, -47, 50, "Pasto da Represa"), sigla: "PR" }];
    const { result } = renderHook(() => useMarcadoresGoogle({ definirMarcadores, nomesFixos: true }));
    await result.current.syncLabels(comSigla, true, null, true);
    result.current.revisarNomes(camera(13, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    expect(ultimaLista(definirMarcadores).map((m) => [m.id, Boolean(m.oculto)])).toEqual([["s", true], ["s|sg", false]]);
    result.current.revisarNomes(camera(15, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    expect(ultimaLista(definirMarcadores).map((m) => [m.id, Boolean(m.oculto)])).toEqual([["s", false], ["s|sg", true]]);
  });

  it("nada mudou (mesmo estado e mesma letra): nada é publicado; de perto, a letra do degrau entra", async () => {
    vi.useFakeTimers();
    const definirMarcadores = vi.fn();
    const { result } = renderHook(() => useMarcadoresGoogle({ definirMarcadores, nomesFixos: true }));
    await result.current.syncLabels(areas, true, null, true);
    result.current.revisarNomes(camera(15, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    const n = nomes(definirMarcadores).length;
    result.current.revisarNomes(camera(15.6, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    expect(nomes(definirMarcadores).length).toBe(n);
    const urlLonge = ultimaLista(definirMarcadores)[0].url;
    result.current.revisarNomes(camera(18, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    expect(nomes(definirMarcadores).length).toBe(n + 1);
    expect(ultimaLista(definirMarcadores)[0].url).toBe(urlLonge); // a imagem do teste é a mesma; o que muda é a chave
  });

  it("com lote: o nome abaixo do ícone (âncora no topo, 10 px abaixo do ponto); sem lote, no meio do ponto", async () => {
    vi.useFakeTimers();
    const definirMarcadores = vi.fn();
    const { result } = renderHook(() => useMarcadoresGoogle({ definirMarcadores, nomesFixos: true }));
    await result.current.syncLabels(areas, true, null, true);
    await result.current.syncLotes([{ id: "l1", area_atual_id: "g", quantidade_cabecas: 30 }], areas, true, [], vi.fn(), null, false, false);
    result.current.revisarNomes(camera(15, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    const porId = new Map(ultimaLista(definirMarcadores).map((m) => [m.id, m]));
    expect(porId.get("g")).toMatchObject({ ancora: "topo", dy: 10 });
    expect(porId.get("p").ancora).toBe("centro");
    expect(porId.get("p").dy).toBe(0);
  });
});

describe("T4 — o site, o componente e os remendos", () => {
  it("no site (sem `nomesFixos`): como antes, o tamanho segue o zoom (`escala`)", async () => {
    const definirMarcadores = vi.fn();
    const { result } = renderHook(() => useMarcadoresGoogle({ definirMarcadores }));
    await result.current.syncLabels([pasto("a", -15, -47, 100), pasto("b", -15, -46.99, 100)], true, null, true);
    const lista = visiveis(definirMarcadores);
    expect(lista.map((m) => m.id).sort()).toEqual(["a", "b"]);
    expect(typeof lista[0].escala).toBe("function");
  });

  it("o componente não desenha mais nomes no chão do mapa", () => {
    const fonte = readFileSync("src/components/mapa/MapaGoogleNativo.jsx", "utf8");
    expect(fonte).not.toContain("maikeChao");
    expect(fonte).not.toContain("definirNomesNoChao");
    expect(fonte).toContain("nomesFixos: Boolean(nativos)");
  });

  it("abrir o mapa: quem começa a ouvir a câmera recebe na hora a câmera em que o mapa abriu", () => {
    const fonte = readFileSync("src/components/mapa/MapaGoogleNativo.jsx", "utf8");
    expect(fonte).toContain("let ultimaParada = { latitude: config.center.lat, longitude: config.center.lng, zoom: config.zoom, bearing: 0 };");
    expect(fonte).toMatch(/ouvintesCamera\.add\(f\);\n\s+const projetar = el \? projetarNaCamera\(ultimaParada/);
  });

  it("o ícone do marcador continua nítido (o plugin não refaz sem filtro a imagem no tamanho certo)", async () => {
    const { MARCA_NITIDO } = await import("../../scripts/app/remendar-google-maps.mjs");
    const kt = readFileSync("node_modules/@capacitor/google-maps/android/src/main/java/com/capacitorjs/plugins/googlemaps/CapacitorGoogleMap.kt", "utf8");
    expect(kt).toContain(MARCA_NITIDO);
    expect(kt).toContain("Bitmap.createScaledBitmap(bitmap, maikeLargura, maikeAltura, true)");
  });
});

describe("T5 — os lotes perto um do outro viram um grupo", () => {
  // dois pontos a 0,01° de longitude (~1 km): ~29 px no zoom 12, ~58 no 13, ~116 no 14
  const a = { id: "a", lat: -15, lng: -47, cabecas: 30 };
  const b = { id: "b", lat: -15, lng: -46.99, cabecas: 10 };

  it("juntos de longe, separados de perto; o lugar do grupo pesa as cabeças", () => {
    const d = (z) => pixelNoMundo(b.lat, b.lng, z).x - pixelNoMundo(a.lat, a.lng, z).x;
    expect(d(13)).toBeLessThanOrEqual(RAIO_DO_GRUPO_PX);
    expect(d(14)).toBeGreaterThan(RAIO_DO_GRUPO_PX);
    const [g] = agruparLotes([b, a], 12);
    expect(g.ids).toEqual(["a", "b"]);
    expect(g.cabecas).toBe(40);
    expect(g.lng).toBeCloseTo(-47 + 0.01 * 0.25, 6);
    expect(agruparLotes([a, b], 14)).toHaveLength(2);
    expect(zoomQueSepara([a, b], 12)).toBe(14);
    expect(idDoGrupo(g)).toBe("grupo|a,b");
    expect(textoDoGrupo(1234)).toBe("1.234");
  });

  it("no hook: de longe, uma bolinha e os lotes escondidos; perto, os lotes de volta; o toque aproxima", async () => {
    vi.useFakeTimers();
    const definirMarcadores = vi.fn();
    const centrar = vi.fn();
    const areas = [pasto("a", -15, -47, 100), pasto("b", -15, -46.99, 100)];
    const { result } = renderHook(() => useMarcadoresGoogle({ definirMarcadores, centrar, nomesFixos: true }));
    const grupo = (g) => definirMarcadores.mock.calls.filter(([x]) => x === g).at(-1)?.[1] || [];
    result.current.revisarNomes(camera(12, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    await result.current.syncLotes(
      [
        { id: "l1", area_atual_id: "a", quantidade_cabecas: 30 },
        { id: "l2", area_atual_id: "b", quantidade_cabecas: 10 },
      ],
      areas,
      true,
      [],
      vi.fn(),
      null,
      false,
      false
    );
    await Promise.resolve();
    expect(grupo("lotes").filter((m) => !m.oculto)).toHaveLength(0);
    expect(grupo("grupos").map((m) => m.id)).toEqual(["grupo|a,b"]);
    grupo("grupos")[0].onClick();
    expect(centrar).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 13);
    // perto: sem grupo, os lotes aparecem
    result.current.revisarNomes(camera(ZOOM_SEM_GRUPO, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    expect(grupo("grupos")).toHaveLength(0);
    expect(grupo("lotes").filter((m) => !m.oculto).map((m) => m.id).sort()).toEqual(["a", "b"]);
    // a mesma câmera de novo: nada publicado
    const n = definirMarcadores.mock.calls.length;
    result.current.revisarNomes(camera(ZOOM_SEM_GRUPO + 0.4, true));
    act(() => vi.advanceTimersByTime(MS_ESPERA_PARADO));
    expect(definirMarcadores.mock.calls.length).toBe(n);
  });
});
