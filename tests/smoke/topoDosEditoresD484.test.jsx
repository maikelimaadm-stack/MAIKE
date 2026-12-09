/**
 * D-PROD-484 — no iPhone, a barra de cima do sistema segue o cabeçalho que está por cima (editor do mapa, janela de
 * dados, pontos em lote), e não só o do Layout.
 *   T1: com dois cabeçalhos na tela, a barra do sistema fica com o de cima; o de baixo volta a ser o da página.
 *   T2: o de cima sai (a janela fecha): a barra do sistema volta para o de baixo.
 *   T3: um cabeçalho que ainda está chegando (a janela sobe) só vira barra do sistema quando para.
 *   T4: uma chamada recusada devolve todos os cabeçalhos para a página.
 *   T5: `useCabecalhoDoSistema` entrega a referência e a marca de âncora; desligado, não disputa a barra.
 *   T6: o editor do mapa, a janela de dados e os pontos em lote ligam os cabeçalhos; a seta de voltar tem símbolo.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  plataforma: "ios",
  /** @type {Record<string, any>} */
  plugin: {},
  /** @type {Record<string, (e: any) => void>} */
  ouvintes: {},
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => estado.plataforma, isPluginAvailable: () => true },
  registerPlugin: () => estado.plugin,
}));

import { SIMBOLO_DO_ICONE } from "@/lib/nativo/topoNativoIos";
import { useCabecalhoDoSistema, useTopoNativoIos } from "@/lib/nativo/useTopoNativoIos";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

/** Quem está por cima no ponto medido (o que `elementFromPoint` devolve). */
let deCima = /** @type {HTMLElement | null} */ (null);

/** Um cabeçalho de edição com o título dado, medido na altura `topo`. */
function cabecalho(/** @type {string} */ titulo, topo = 62) {
  const div = document.createElement("div");
  div.className = "mk-mhdr mk-mhdr--edit";
  div.innerHTML = `
    <button type="button" class="mk-mhdr__round" aria-label="Descartar"><svg class="lucide lucide-x"></svg></button>
    <div class="mk-mhdr__center"><span class="mk-mhdr__title">${titulo}</span></div>
    <button type="submit" class="mk-mhdr__round mk-mhdr__round--salvar" aria-label="Salvar"><svg class="lucide lucide-check"></svg></button>`;
  document.body.appendChild(div);
  /** @type {any} */ (div).topo = topo;
  div.getBoundingClientRect = () => /** @type {any} */ ({ left: 0, top: /** @type {any} */ (div).topo, width: 393, height: 64 });
  return div;
}

const ligar = (/** @type {HTMLElement | null} */ ancora) => {
  const ancoraRef = { current: ancora };
  return renderHook(() => useTopoNativoIos({ ligada: true, ancoraRef }));
};
const ultimoPedido = () => estado.plugin.definirTopo.mock.calls.at(-1)?.[0];

beforeEach(() => {
  estado.plataforma = "ios";
  estado.ouvintes = {};
  estado.plugin.definirTopo = vi.fn(async () => ({}));
  estado.plugin.mostrarTopo = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async (nome, fn) => {
    estado.ouvintes[nome] = fn;
    return { remove: vi.fn() };
  });
  deCima = null;
  /** @type {any} */ (document).elementFromPoint = () => deCima;
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("D-PROD-484 — a barra do sistema fica com o cabeçalho de cima", () => {
  it("T1: com dois cabeçalhos, a barra é do de cima; o de baixo volta a ser o da página", async () => {
    const tela = cabecalho("Bebedouros");
    deCima = tela;
    const daTela = ligar(tela);
    await waitFor(() => expect(daTela.result.current).toBe(true));
    expect(ultimoPedido()).toMatchObject({ titulo: "Bebedouros", visivel: true });

    // a janela de dados abre por cima, no mesmo lugar
    const janela = cabecalho("Adicionar ponto");
    deCima = janela;
    const daJanela = ligar(janela);
    await waitFor(() => expect(daJanela.result.current).toBe(true), { timeout: 2000 });
    expect(daTela.result.current).toBe(false);
    expect(ultimoPedido()).toMatchObject({ titulo: "Adicionar ponto", visivel: true });
  });

  it("T1: o toque na barra do sistema vai para o botão do cabeçalho de cima", async () => {
    const tela = cabecalho("Bebedouros");
    const janela = cabecalho("Adicionar ponto");
    const cliquesDaTela = vi.fn();
    const cliquesDaJanela = vi.fn();
    tela.addEventListener("click", cliquesDaTela);
    janela.addEventListener("click", (e) => cliquesDaJanela(/** @type {HTMLElement} */ (e.target).closest("button")?.getAttribute("aria-label")));
    deCima = janela;
    ligar(tela);
    const daJanela = ligar(janela);
    await waitFor(() => expect(daJanela.result.current).toBe(true));
    await waitFor(() => expect(estado.ouvintes.topoTocado).toBeTypeOf("function"));
    act(() => estado.ouvintes.topoTocado({ id: "b1" }));
    expect(cliquesDaJanela).toHaveBeenCalledWith("Salvar");
    expect(cliquesDaTela).not.toHaveBeenCalled();
    // um ouvinte só para os dois cabeçalhos
    expect(estado.plugin.addListener.mock.calls.filter((/** @type {any[]} */ c) => c[0] === "topoTocado")).toHaveLength(1);
  });

  it("T2: a janela fecha e a barra do sistema volta para o cabeçalho de baixo", async () => {
    const tela = cabecalho("Bebedouros");
    const janela = cabecalho("Adicionar ponto");
    deCima = janela;
    const daTela = ligar(tela);
    const daJanela = ligar(janela);
    await waitFor(() => expect(daJanela.result.current).toBe(true));
    expect(daTela.result.current).toBe(false);

    janela.remove();
    deCima = tela;
    daJanela.unmount();
    await waitFor(() => expect(daTela.result.current).toBe(true), { timeout: 2000 });
    expect(ultimoPedido()).toMatchObject({ titulo: "Bebedouros", visivel: true });
    // a barra não foi desligada no meio: só o último cabeçalho a sair a esconde
    expect(estado.plugin.mostrarTopo).not.toHaveBeenCalled();
    daTela.unmount();
    expect(estado.plugin.mostrarTopo).toHaveBeenCalledWith({ visivel: false });
  });

  it("T3: um cabeçalho que ainda está andando não vira barra do sistema; parado, vira no lugar final", async () => {
    const janela = cabecalho("Adicionar ponto", 400);
    deCima = janela;
    // anda a cada medida, como a janela que sobe
    let passos = 0;
    janela.getBoundingClientRect = () => {
      const topo = passos < 6 ? 400 - passos * 60 : 62;
      passos += 1;
      return /** @type {any} */ ({ left: 0, top: topo, width: 393, height: 64 });
    };
    const daJanela = ligar(janela);
    await waitFor(() => expect(daJanela.result.current).toBe(true), { timeout: 2000 });
    expect(estado.plugin.definirTopo).toHaveBeenCalledTimes(1);
    expect(ultimoPedido()).toMatchObject({ titulo: "Adicionar ponto", centroY: 94 });
  });

  it("T3b: D-PROD-502 — parado lá embaixo (começo da subida) não vira a barra; no alto, vira", async () => {
    const janela = cabecalho("Adicionar ponto", 700);
    deCima = janela;
    const daJanela = ligar(janela);
    // parado em 700 por vários quadros: a barra do sistema não vai para lá
    await new Promise((r) => setTimeout(r, 300));
    expect(daJanela.result.current).toBe(false);
    expect(estado.plugin.definirTopo).not.toHaveBeenCalled();
    /** @type {any} */ (janela).topo = 62;
    await waitFor(() => expect(daJanela.result.current).toBe(true), { timeout: 2000 });
    expect(ultimoPedido()).toMatchObject({ titulo: "Adicionar ponto", centroY: 94 });
    expect(estado.plugin.definirTopo.mock.calls.every((/** @type {any[]} */ c) => c[0].centroY <= 160)).toBe(true);
  });

  it("T4: uma chamada recusada devolve todos os cabeçalhos para a página", async () => {
    const tela = cabecalho("Bebedouros");
    deCima = tela;
    const daTela = ligar(tela);
    await waitFor(() => expect(daTela.result.current).toBe(true));
    estado.plugin.definirTopo = vi.fn(async () => {
      throw new Error("not implemented");
    });
    const janela = cabecalho("Adicionar ponto");
    deCima = janela;
    const daJanela = ligar(janela);
    await waitFor(() => expect(estado.plugin.definirTopo).toHaveBeenCalledTimes(1), { timeout: 2000 });
    await act(async () => {});
    expect(daJanela.result.current).toBe(false);
    expect(daTela.result.current).toBe(false);
    expect(estado.plugin.mostrarTopo).toHaveBeenCalledWith({ visivel: false });
  });

  it("T5: useCabecalhoDoSistema entrega a referência e a marca de âncora só enquanto a barra aparece", async () => {
    /** @param {{ ligada?: boolean }} p */
    function Cab({ ligada = true }) {
      const cab = useCabecalhoDoSistema(ligada);
      return (
        <div className="mk-mhdr mk-mhdr--edit" data-testid="cab" {...cab}>
          <div className="mk-mhdr__center">
            <span className="mk-mhdr__title">Pontos em lote</span>
          </div>
        </div>
      );
    }
    const medirTodos = () =>
      document.querySelectorAll(".mk-mhdr").forEach((el) => {
        /** @type {any} */ (el).getBoundingClientRect = () => ({ left: 0, top: 62, width: 393, height: 64 });
        deCima = /** @type {HTMLElement} */ (el);
      });
    const { getByTestId, unmount } = render(<Cab />);
    medirTodos();
    const cab = getByTestId("cab");
    expect(cab.hasAttribute("data-topo-nativo")).toBe(false);
    await waitFor(() => expect(cab.hasAttribute("data-topo-nativo")).toBe(true), { timeout: 2000 });
    expect(cab.getAttribute("aria-hidden")).toBe("true");
    unmount();

    estado.plugin.definirTopo.mockClear();
    const desligado = render(<Cab ligada={false} />);
    medirTodos();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });
    expect(desligado.getByTestId("cab").hasAttribute("data-topo-nativo")).toBe(false);
    expect(estado.plugin.definirTopo).not.toHaveBeenCalled();
  });
});

describe("D-PROD-484 — os cabeçalhos do mapa ligados e os módulos sem perguntar pela plataforma", () => {
  it("T6: o editor do mapa, a janela de dados e os pontos em lote ligam os cabeçalhos pelo mesmo hook", () => {
    const editor = ler("src/components/mapa/EditorNoMapa.jsx");
    expect(editor).toContain('className="mk-mhdr mk-mhdr--edit mk-editor-mapa__cab" {...cabDoEditor}');
    expect(editor).toContain('className="mk-mhdr mk-mhdr--edit mk-editor-janela__cab" {...cabDaJanela}');
    const lote = ler("src/components/mapa/PainelPontosEmLote.jsx");
    expect(lote).toContain('className="mk-mhdr mk-mhdr--edit mk-editor-janela__cab" {...cabDoLote}');
    // ao lado (computador) o painel não disputa a barra
    expect(lote).toContain("useCabecalhoDoSistema(!aoLado)");
    // o Layout continua ligado pelo hook de sempre
    expect(ler("src/Layout.jsx")).toContain("useTopoNativoIos({ ligada: true, ancoraRef: topoRef })");
  });

  it("T6: a seta de voltar da lista tem símbolo do sistema", () => {
    expect(SIMBOLO_DO_ICONE["lucide-arrow-left"]).toBe("chevron.left");
  });

  it("T6: o controle do topo não pergunta pela plataforma (R14): quem pergunta é o módulo da barra, já na lista", () => {
    const hook = ler("src/lib/nativo/useTopoNativoIos.js");
    for (const proibido of ["isNativePlatform", "getPlatform(", "isPluginAvailable(", "ehIos("]) expect(hook).not.toContain(proibido);
    const lista = JSON.parse(ler("config/paridade-app-site.json"));
    expect(JSON.stringify(lista)).toContain("src/lib/nativo/abasNativasIos.js");
    expect(JSON.stringify(lista)).not.toContain("useTopoNativoIos");
  });
});
