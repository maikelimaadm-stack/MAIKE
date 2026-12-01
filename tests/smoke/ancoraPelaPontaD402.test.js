/**
 * D-PROD-402 (junto) — cocho, depósito e tarefa presos ao mapa pela PONTA da ponteira, nos três mapas.
 *
 *  A402-1. A ponta sai do próprio SVG da moldura (≈ 0,44 da altura abaixo do centro); só as figuras montadas com a
 *          moldura têm ponteira.
 *  A402-2. Cada tipo tem o deslocamento certo: cocho, depósito e tarefa sobem a ponta até o ponto; ponto de
 *          referência sem figura ou com figura própria fica pelo centro. A reserva usa o mesmo deslocamento.
 *  A402-3. MapLibre: o `icon-offset` da camada dá [0, dy] por item; a ponta cai no ponto em qualquer zoom.
 *  A402-4. Google (site e app): a caixa da imagem e a âncora nativa põem a ponta no ponto; a camada nativa leva o dy.
 *  A402-5. Toque: conta o ícone visível (acima do ponto), não a margem transparente abaixo da ponta.
 *  A402-6. Desenho: figura esperada no centro da imagem; reserva no mesmo centro (não pula); figura que veio no lugar
 *          de outra (modelo local, cópia enviada do modelo) desenhada deslocada para a ponta DELA cair no ponto.
 *  A402-7. Mapa de escolher o lugar da tarefa: a ponta no lugar da tarefa.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPropertyExpression, latest } from "@maplibre/maplibre-gl-style-spec";

import { COCHO_DESCOBERTO_SVG, urlIconeCocho } from "@/assets/icones/cocho-descoberto.js";
import { urlIconeDeposito } from "@/assets/icones/deposito-sal.js";
import { svgIconeTarefa, urlIconeTarefa } from "@/assets/icones/tarefas.js";
import { PONTEIRA_REDONDO, REDONDO_ORIGINAL_SVG, temPonteira } from "@/assets/icones/pontos/redondo.js";
import { itensDaSuplementacao, itensDasTarefas, itensDosPontos } from "@/lib/maplibre/itensDoMapaGeral.js";
import { limparCacheImagensLotes } from "@/lib/maplibre/lotesNoMapa.js";
import {
  TAMANHO_PONTO_PX,
  TAMANHO_SUPL_PX,
  TAMANHO_TAREFA_PX,
  camadasAbaixoDosLotes,
  camadasAcimaDosLotes,
  colecaoPontos,
  pedidosImagemPonto,
  pontaDaFigura,
  pontaNaCaixa,
  toqueNoIconeVisivel,
} from "@/lib/maplibre/pontosNoMapa.js";
import { caixaDoMarcador } from "@/lib/mapaNativo/posicaoDoMarcador.js";
import { geometriaNoZoom } from "@/lib/mapaNativo/marcadoresNativos.js";
import { itemDaCamada } from "@/lib/mapaNativo/camadaNativa.js";
import { instalarCanvasFalso } from "./helpers/canvasLotesFalso.js";

const PR = 1;
const ALTURA_42 = 42; // a moldura é mais alta que larga: o lado maior (42 px) é a altura
const PONTA_42 = ALTURA_42 * PONTEIRA_REDONDO.fracaoAbaixoDoCentro;
const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const AREA = { id: "a1", nome: "Pasto", coordenadas: { coords: [[-15, -47], [-15, -46.99], [-15.01, -46.99], [-15.01, -47]] } };

describe("A402-1 — a ponta vem do SVG da moldura", () => {
  it("≈ 0,4394 da altura abaixo do centro, pela conta do caminho da ponteira", () => {
    const [, y, , h] = /viewBox="([^"]+)"/.exec(REDONDO_ORIGINAL_SVG)[1].split(" ").map(Number);
    // caminho da ponteira: L500 960 no espaço 1000, matriz 0.11646828800439835 e ty −103.2063856124878
    const yPonta = 960 * 0.11646828800439835 - 103.2063856124878;
    expect(yPonta).toBeCloseTo(8.6, 2);
    expect(PONTEIRA_REDONDO.fracaoAbaixoDoCentro).toBeCloseTo((yPonta - (y + h / 2)) / h, 10);
    expect(PONTEIRA_REDONDO.fracaoAbaixoDoCentro).toBeCloseTo(0.4394, 4);
    expect(PONTEIRA_REDONDO.altura).toBeGreaterThan(PONTEIRA_REDONDO.largura);
  });

  it("só a figura montada com a moldura tem ponteira", () => {
    expect(temPonteira(urlIconeCocho(0.5, true))).toBe(true);
    expect(temPonteira(urlIconeDeposito(0.5, true))).toBe(true);
    for (const p of ["Baixa", "Média", "Alta", "Urgente"]) expect(temPonteira(urlIconeTarefa(p))).toBe(true);
    expect(temPonteira(svgUrl(COCHO_DESCOBERTO_SVG))).toBe(false); // cocho sem moldura (subícone)
    expect(temPonteira("https://exemplo.invalid/porteira.png")).toBe(false);
    expect(temPonteira(null)).toBe(false);
  });
});

describe("A402-2 — deslocamento de cada tipo (o mesmo nos três mapas)", () => {
  it("cocho e depósito sobem a ponta até o ponto; a reserva tem o mesmo deslocamento", () => {
    const pontos = [
      { id: "c1", categoria_ponto: "COCHO", coordenadas: { lat: -15, lng: -47 }, indicador_percentual: 0.4 },
      { id: "d1", categoria_ponto: "DEPOSITO", coordenadas: { lat: -15, lng: -47 }, indicador_percentual: 0.4 },
    ];
    const itens = itensDaSuplementacao({ pontosSupl: pontos, show: true, iconesConfig: [], pixelRatio: PR });
    expect(itens).toHaveLength(2);
    for (const { item } of itens) expect(item.dy).toBeCloseTo(-PONTA_42, 9);
    expect(TAMANHO_SUPL_PX).toBe(ALTURA_42);
  });

  it("tarefa no ponto marcado e no centro da área: a ponta no lugar", () => {
    const tarefas = [
      { id: "t1", titulo: "Cerca", prioridade: "Alta", coordenadas: { lat: -15.001, lng: -47.001 } },
      { id: "t2", titulo: "Água", prioridade: "Urgente", area_id: "a1" },
    ];
    const itens = itensDasTarefas({ tarefasMapa: tarefas, areas: [AREA], iconesConfig: [], hoje: "2026-12-01", pixelRatio: PR });
    expect(itens.map((i) => i.item.lngLat[0])).toEqual([-47.001, expect.any(Number)]);
    for (const { item } of itens) expect(item.dy).toBeCloseTo(-pontaDaFigura(urlIconeTarefa("Alta"), TAMANHO_TAREFA_PX), 9);
    expect(itens[0].item.dy).toBeCloseTo(-PONTA_42, 9);
  });

  it("ponto de referência: sem figura (círculo) e com figura própria, pelo centro", () => {
    const pontos = [
      { id: "p1", nome: "Porteira", tipo: "Porteira", coordenadas: { lat: -15, lng: -47 } },
      { id: "p2", nome: "Bebedouro", tipo: "Bebedouro", coordenadas: { lat: -15, lng: -47 } },
    ];
    const iconesConfig = [{ id: "i1", tipo_entidade: "Ponto", categoria: "BEBEDOURO", icone_url: "https://exemplo.invalid/bebedouro.png" }];
    const itens = itensDosPontos({ pontos, show: true, iconesConfig, pixelRatio: PR });
    expect(itens.map((i) => i.item.dy)).toEqual([0, 0]);
    expect(TAMANHO_PONTO_PX).toBe(44);
  });

  it("tarefa com ícone enviado pela empresa (sem moldura conhecida): pelo centro, como a figura esperada", () => {
    const { dy } = pedidosImagemPonto("mg-tarefa", { urls: ["https://exemplo.invalid/t.png", urlIconeTarefa("Alta")], base: 42, cor: "#f00" }, PR);
    expect(dy).toBe(0);
  });
});

describe("A402-3 — MapLibre: o icon-offset põe a ponta no ponto", () => {
  const offsetDe = (/** @type {any} */ layer, /** @type {any} */ feature) => {
    const e = createPropertyExpression(layer.layout["icon-offset"], latest.layout_symbol["icon-offset"]);
    expect(e.result).toBe("success");
    return /** @type {any} */ (e.value).evaluate({ zoom: 14 }, feature);
  };

  it("cocho, ponto e tarefa: [0, dy] por item, sem depender do zoom; sem dy, [0, 0]", () => {
    const camadas = [...camadasAbaixoDosLotes(), ...camadasAcimaDosLotes()];
    expect(camadas).toHaveLength(3);
    const fc = colecaoPontos([
      { id: "c1", lngLat: [0, 0], imagem: "x", reserva: "y", titulo: "", dy: -PONTA_42 },
      { id: "p1", lngLat: [0, 0], imagem: "x", reserva: "y", titulo: "" },
    ]);
    const [comPonta, semPonta] = fc.features;
    expect(comPonta.properties.dy).toBeCloseTo(-PONTA_42, 9);
    expect("dy" in semPonta.properties).toBe(false);
    for (const layer of camadas) {
      expect(layer.layout["icon-anchor"]).toBe("center");
      const [ox, oy] = offsetDe(layer, comPonta);
      expect(ox).toBe(0);
      expect(oy).toBeCloseTo(-PONTA_42, 6);
      // centro da imagem no ponto + dy; a ponta fica `ponta` px abaixo do centro: cai no ponto
      expect(oy + PONTA_42).toBeCloseTo(0, 6);
      expect(offsetDe(layer, semPonta)).toEqual([0, 0]);
      // o expression não depende do zoom: o ícone não escorrega ao dar zoom
      expect(JSON.stringify(layer.layout["icon-offset"])).not.toContain("zoom");
    }
  });
});

describe("A402-4 — mapa do Google (site e app)", () => {
  const m = { id: "c1", lat: 0, lng: 0, url: "data:x", w: 50, h: 52, dx: 0, dy: -PONTA_42 };

  it("site: a caixa da imagem põe a ponta no ponto, no mesmo lugar em qualquer zoom", () => {
    const p = { x: 300, y: 200 };
    for (const zoom of [10, 15, 20]) {
      const c = caixaDoMarcador(m, p, zoom);
      expect(c.x + c.w / 2).toBe(p.x);
      // centro da imagem = ponto + dy; ponta = centro + ponta
      expect(c.y + c.h / 2 + PONTA_42).toBeCloseTo(p.y, 9);
    }
  });

  it("app: a âncora nativa (px da imagem) é a ponta; a camada nativa leva o dy e o centro", () => {
    const g = geometriaNoZoom(m, 15);
    expect(g.ax).toBe(m.w / 2);
    expect(g.ay).toBeCloseTo(m.h / 2 + PONTA_42, 9);
    expect(itemDaCamada(m, "k")).toMatchObject({ dx: 0, dy: m.dy, ancora: "centro" });
  });
});

describe("A402-5 — toque no ícone visível", () => {
  const map = { project: ([x, y]) => ({ x, y }) };
  const f = { geometry: { coordinates: [100, 100] }, properties: { hw: 19.5, hh: 21, dy: -PONTA_42 } };

  it("no ícone (acima do ponto) conta; logo abaixo da ponta, na margem transparente, não", () => {
    expect(toqueNoIconeVisivel(map, f, [100, 100 - PONTA_42])).toBe(true); // centro do ícone
    expect(toqueNoIconeVisivel(map, f, [110, 100 - PONTA_42 - 15])).toBe(true); // em cima do ícone
    expect(toqueNoIconeVisivel(map, f, [100, 100 + 6])).toBe(false); // abaixo da ponta
    expect(toqueNoIconeVisivel(map, f, [100, 100 - PONTA_42 - 25])).toBe(false); // acima do ícone
  });

  it("com `oy` (figura deslocada dentro da imagem) o ícone visível acompanha", () => {
    const g = { geometry: { coordinates: [100, 100] }, properties: { hw: 20, hh: 21, oy: -PONTA_42 } };
    expect(toqueNoIconeVisivel(map, g, [100, 100 - PONTA_42])).toBe(true);
    expect(toqueNoIconeVisivel(map, g, [100, 100 + 6])).toBe(false);
  });
});

describe("A402-6 — desenho: figura, reserva e figura que veio no lugar de outra", () => {
  /** @type {ReturnType<typeof instalarCanvasFalso>} */
  let canvas;
  beforeEach(() => {
    limparCacheImagensLotes();
    canvas = instalarCanvasFalso();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const gerar = async (/** @type {any} */ pedido) => pedido.gerar(pedido.preparar ? await pedido.preparar() : undefined);
  /** Centro (y) do último drawImage, no canvas da imagem. */
  const centroDaFigura = () => {
    const d = canvas.chamadas.filter((c) => c.nome === "drawImage").at(-1);
    return d.args[2] + d.args[4] / 2;
  };

  it("cocho: figura no centro da imagem (oy 0); reserva no mesmo centro", async () => {
    const { imagem, reserva, dy } = pedidosImagemPonto("mg-supl", { urls: [urlIconeCocho(0.3, true)], base: 42, cor: "#10b981" }, PR);
    const r = await gerar(imagem);
    expect(r.corpo.oy).toBe(0);
    expect(centroDaFigura()).toBeCloseTo(r.h / 2, 9);
    expect(dy).toBeCloseTo(-PONTA_42, 9);
    const res = await gerar(reserva);
    expect(res.corpo.oy).toBe(0);
    // o círculo da reserva no centro da imagem: no mesmo lugar do círculo da figura (nada pula quando ela chega)
    const arco = canvas.chamadas.filter((c) => c.nome === "arc").at(-1);
    expect(arco.args[1]).toBe(res.h / 2);
  });

  it("ícone da empresa não carregou e veio o modelo (com ponteira): a ponta do modelo cai no ponto", async () => {
    canvas.falharUrl = (u) => u.startsWith("https://exemplo.invalid/falha");
    const local = urlIconeTarefa("Alta");
    const { imagem, dy } = pedidosImagemPonto("mg-tarefa", { urls: ["https://exemplo.invalid/falha.png", local], base: 42, cor: "#f00" }, PR);
    expect(dy).toBe(0); // a figura esperada (da empresa) era presa pelo centro
    const r = await gerar(imagem);
    expect(r.corpo.oy).toBeCloseTo(-PONTA_42, 9);
    // a ponta do modelo (centro da figura + ponta) fica no centro da imagem, que está no ponto
    expect(centroDaFigura() + PONTA_42).toBeCloseTo(r.h / 2, 9);
  });

  it("cópia enviada do modelo de tarefa (SVG com a moldura) também vai pela ponta; imagem que não é SVG, pelo centro", async () => {
    const svg = svgIconeTarefa("Média");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url) => ({
        ok: true,
        headers: { get: () => (String(url).endsWith(".svg") ? "image/svg+xml" : "image/png") },
        text: async () => (String(url).endsWith(".svg") ? svg : ""),
      }))
    );
    const copia = await gerar(pedidosImagemPonto("mg-tarefa", { urls: ["https://exemplo.invalid/modelo.svg"], base: 42, cor: "#f00" }, PR).imagem);
    expect(copia.corpo.oy).toBeCloseTo(-PONTA_42, 9);
    const png = await gerar(pedidosImagemPonto("mg-ponto", { urls: ["https://exemplo.invalid/porteira.png"], base: 44, cor: "#00f" }, PR).imagem);
    expect(png.corpo.oy).toBe(0);
  });
});

describe("A402-7 — mapa de escolher o lugar da tarefa", () => {
  it("a figura (40 × 44, sem achatar) sobe a ponta até o lugar; figura sem moldura fica no centro", () => {
    const altura = (40 * PONTEIRA_REDONDO.altura) / PONTEIRA_REDONDO.largura;
    expect(altura).toBeLessThan(44);
    expect(pontaNaCaixa(urlIconeTarefa("Alta"), 40, 44)).toBeCloseTo(altura * PONTEIRA_REDONDO.fracaoAbaixoDoCentro, 9);
    expect(pontaNaCaixa("https://exemplo.invalid/t.png", 40, 44)).toBe(0);
  });
});
