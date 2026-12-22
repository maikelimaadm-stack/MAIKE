/**
 * D-PROD-593 — as folhas do MAPA GERAL no celular desenham com as peças do modelo Base1 do celular
 * (docs/engineering/MODELO-LINHAS-BASE1.md): grupos em cartão com título (`B1LinhasGrupo`), liga/desliga na chave
 * da linha, escolha única em linha de escolha (`B1LinhaEscolha`, nunca botões lado a lado), marcar vários no
 * `B1MultiSelecao` e a ação da folha no ✓ do topo. No computador e no tablet o desenho de antes continua.
 *
 *   M1: Filtros (`MapaFiltrosAvancados` + `MapaFiltroSelecao`): cartões, chaves nas linhas, marcar vários do modelo.
 *   M2: o painel de filtros (`MapaFiltrosPainel`): o corpo da folha é a tela do modelo (`.b1l-tela`).
 *   M3: Visualização (`MapaVisualizacao`): tipo de mapa, estilo e cores em linhas de escolha; camadas em chaves.
 *   M4: editor: a cor da linha (`FormularioLinha`) é uma linha de escolha.
 *   M5: Situação do capim: a folha do modelo, a situação numa linha de escolha e as ações em linhas de ação.
 *   M6: ações em lote do "Selecionar no mapa": a folha com o ✓ "Aplicar" no topo e o campo na linha do modelo.
 *   M7: travas de código: as folhas usam as peças do modelo e não perguntam pela plataforma (R14).
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ largura: 390, estacoes: /** @type {any[]} */ ([]) }));

vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/hooks/useForragemDaFazenda", async (importOriginal) => ({
  ...(await importOriginal()),
  useCacheDoMapa: (/** @type {string} */ chave) => ({ data: chave === "estacoes" ? estado.estacoes : [] }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/services/mapaService", () => ({
  renumerarAreas: vi.fn(async (itens) => itens),
  atualizarArea: vi.fn(async (id, dados) => ({ id, ...dados })),
  listarAreasAtivas: async () => [
    { id: "a1", empresa_id: "emp-1", nome: "PASTO 1", numero_area: "1", tipo_cultura: "Pastagem", tipo_pastagem: "Marandu", coordenadas: { coords: [[-15.6, -56.1], [-15.6, -56.09], [-15.61, -56.09]], cor: "#61aad9" } },
  ],
  atualizarLinha: vi.fn(async (id, dados) => ({ id, ...dados })),
  criarLinha: vi.fn(async (d) => d),
  listarTodasLinhas: vi.fn(async () => []),
}));
// Mapa falso: o teste é do desenho das folhas, não do mapa.
vi.mock("@/lib/maplibre/lifecycle.js", () => {
  const map = {
    on: (/** @type {string} */ evento, /** @type {() => void} */ fn) => {
      if (evento === "load") setTimeout(fn, 0);
    },
    off: () => {},
    resize: () => {},
    fitBounds: () => {},
    jumpTo: () => {},
    setFeatureState: () => {},
    queryRenderedFeatures: () => [],
    getCanvas: () => document.createElement("canvas"),
  };
  class Marker {
    setLngLat() {
      return this;
    }
    addTo() {
      return this;
    }
    remove() {}
  }
  class LngLatBounds {
    extend() {
      return this;
    }
  }
  return {
    createEditorMap: () => ({ map, getCancelled: () => false, dispose: () => {} }),
    maplibregl: { Marker, LngLatBounds },
    setSourceData: () => {},
  };
});
vi.mock("@/lib/maplibre/selecaoAreasMapa.js", async (importOriginal) => ({
  ...(await importOriginal()),
  ensureSelecaoAreasLayers: () => {},
}));

import MapaFiltrosAvancados from "@/components/mapa/MapaFiltrosAvancados";
import MapaFiltrosPainel, { MapaFiltrosHeaderRightCtx } from "@/components/mapa/MapaFiltrosPainel";
import MapaVisualizacao from "@/components/mapa/MapaVisualizacao";
import FormularioLinha from "@/components/mapa/FormularioLinha";
import SituacaoDoCapim from "@/components/mapa/SituacaoDoCapim";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

/** Responde `(max-width: N)` e `(min-width: N)` pela largura do teste. */
const midia = (/** @type {string} */ q) => {
  const max = /max-width:\s*(\d+)px/.exec(q);
  const min = /min-width:\s*(\d+)px/.exec(q);
  const casa = (!max || estado.largura <= Number(max[1])) && (!min || estado.largura >= Number(min[1])) && Boolean(max || min);
  return { matches: casa, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
};

let midiaOriginal = /** @type {any} */ (null);
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
  window.requestAnimationFrame ??= (fn) => /** @type {any} */ (setTimeout(fn, 0));
});
beforeEach(() => {
  estado.largura = 390;
  estado.estacoes = [];
  midiaOriginal = window.matchMedia;
  window.matchMedia = /** @type {any} */ (midia);
});
afterEach(() => {
  cleanup();
  window.matchMedia = midiaOriginal;
});

const tocar = async (/** @type {Element | null} */ el) => {
  if (!el) throw new Error("não há o que tocar");
  await act(async () => {
    fireEvent.click(el);
  });
};

const comCliente = (/** @type {React.ReactNode} */ ui) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
};

function Filtros() {
  const nada = () => {};
  const [lotes, setLotes] = React.useState(true);
  return (
    <MapaFiltrosHeaderRightCtx.Provider value={nada}>
      <MapaFiltrosAvancados
        showAreas showNomesAreas showHectaresAreas showPontos showLinhas showAlertas showUserLocation
        showLotes={lotes} setShowLotes={setLotes}
        filtroCategoria="todas" setFiltroCategoria={nada}
        filtroIdentificador="todos" setFiltroIdentificador={nada}
        filtroStatus="todos" setFiltroStatus={nada}
        filtroSistema="todos" setFiltroSistema={nada}
        filtroAlertaTipo="todos" setFiltroAlertaTipo={nada}
        filtroPesoMin={null} setFiltroPesoMin={nada}
        filtroPesoMax={null} setFiltroPesoMax={nada}
        filtroSetor="todos" setFiltroSetor={nada}
        filtroTipoCultura="todas" setFiltroTipoCultura={nada}
        filtroTipoPastagem="todas" setFiltroTipoPastagem={nada}
        setores={[{ id: "s1", nome: "SETOR 1" }]}
        foco="lotes"
        mostrarCores={false}
      />
    </MapaFiltrosHeaderRightCtx.Provider>
  );
}

describe("M1 — Filtros do mapa no celular", () => {
  it("cartões com título, cada camada é a chave da linha e cada filtro é o marcar vários do modelo", async () => {
    render(<Filtros />);
    const raiz = screen.getByTestId("mapa-filtros-modelo");
    const grupos = [...raiz.querySelectorAll(".b1l-grupo")];
    expect(grupos.length).toBeGreaterThan(1);
    expect(raiz.textContent).toContain("Camadas do mapa");
    // liga/desliga: a chave do modelo dentro da linha, no cartão
    const chaves = within(raiz).getAllByRole("switch");
    expect(chaves.length).toBe(8);
    for (const c of chaves) {
      expect(c.closest("[data-b1-linha]")).not.toBeNull();
      expect(c.closest(".b1l-grupo")).not.toBeNull();
    }
    // filtros: o marcar vários (abre a folha de lista), na linha, no cartão
    const campos = within(raiz).getAllByRole("combobox");
    expect(campos.length).toBeGreaterThan(4);
    for (const c of campos) {
      expect(c.getAttribute("aria-haspopup")).toBe("dialog");
      expect(c.closest("[data-b1-linha]")).not.toBeNull();
    }
    // o peso é a linha de texto do modelo (a unidade vai para o fim da linha)
    const peso = within(raiz).getByLabelText("Peso mínimo");
    expect(peso.closest("[data-b1-linha]")?.textContent).toContain("kg");
    // nada do desenho de antes no celular
    expect(raiz.querySelector(".mk-map-filter-fields, .mk-map-layer-list, .mk-chave-linha, .mk-mapa-menu")).toBeNull();
    expect(within(raiz).queryAllByRole("checkbox")).toHaveLength(0);

    await tocar(screen.getByRole("combobox", { name: "Setor" }));
    const lista = screen.getByRole("listbox", { name: "Setor" });
    expect(lista).toHaveClass("b1l-grupo");
    expect(lista.closest(".mk-sheet")).not.toBeNull();
  });

  it("no computador o painel continua o de antes", () => {
    estado.largura = 1280;
    render(<Filtros />);
    expect(screen.queryByTestId("mapa-filtros-modelo")).toBeNull();
    expect(document.querySelector(".mk-map-filter-fields")).not.toBeNull();
    expect(document.querySelector(".mk-map-layer-list")).not.toBeNull();
    expect(document.querySelector("[data-b1-linha], .b1l-grupo")).toBeNull();
  });
});

describe("M2 — o painel de filtros", () => {
  it("no celular o corpo da folha é a tela do modelo", () => {
    render(
      <MapaFiltrosPainel open onOpenChange={() => {}}>
        <p>conteúdo</p>
      </MapaFiltrosPainel>,
    );
    const tela = /** @type {HTMLElement} */ (document.querySelector(".mk-sheet .b1l-tela"));
    expect(tela).not.toBeNull();
    expect(tela.textContent).toContain("conteúdo");
  });

  it("no computador continua o painel ao lado do mapa, sem a tela do modelo", () => {
    estado.largura = 1280;
    render(
      <MapaFiltrosPainel open onOpenChange={() => {}}>
        <p>conteúdo</p>
      </MapaFiltrosPainel>,
    );
    expect(document.querySelector(".mk-map-filter-host")).not.toBeNull();
    expect(document.querySelector(".b1l-tela")).toBeNull();
  });
});

describe("M3 — Visualização", () => {
  const props = () => ({
    mapType: "roadmap", setMapType: vi.fn(), estiloPasto: "cheio", setEstiloPasto: vi.fn(), modoColoracao: "padrao", setModoColoracao: vi.fn(),
    camadas: [{ id: "lotes", label: "Lotes", checked: true, onChange: vi.fn() }],
  });

  it("no celular: tipo, estilo e cores em linhas de escolha (nunca botões lado a lado) e as camadas em chaves", () => {
    render(<MapaVisualizacao {...props()} />);
    const raiz = screen.getByTestId("mapa-visualizacao-modelo");
    for (const id of ["mapa-vis-tipo", "mapa-vis-estilo", "mapa-vis-cores"]) {
      const linha = screen.getByTestId(id);
      expect(linha.getAttribute("aria-haspopup"), id).toBe("menu");
      expect(linha.closest(".b1l-grupo"), id).not.toBeNull();
    }
    expect(raiz.querySelectorAll("[aria-pressed]")).toHaveLength(0);
    expect(raiz.querySelector(".mk-vis__seg, .mk-vis__chips")).toBeNull();
    const chave = within(raiz).getByRole("switch");
    expect(chave.closest("[data-b1-linha]")).not.toBeNull();
  });

  it("no computador continuam os botões de antes", () => {
    estado.largura = 1280;
    render(<MapaVisualizacao {...props()} />);
    expect(screen.queryByTestId("mapa-visualizacao-modelo")).toBeNull();
    expect(document.querySelectorAll(".mk-vis__seg-op[aria-pressed]").length).toBeGreaterThan(1);
  });
});

describe("M4 — a cor da linha no editor", () => {
  it("no celular é uma linha de escolha; no computador, os botões de cor", () => {
    const { unmount } = comCliente(<FormularioLinha coordenadas={[]} />);
    const cor = screen.getByTestId("linha-cor");
    expect(cor.getAttribute("aria-haspopup")).toBe("menu");
    expect(cor.closest("[data-b1-linha]")).not.toBeNull();
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
    unmount();

    estado.largura = 1280;
    comCliente(<FormularioLinha coordenadas={[]} />);
    expect(screen.queryByTestId("linha-cor")).toBeNull();
    expect(screen.getAllByRole("button", { pressed: true })).toHaveLength(1);
  });
});

describe("M5 — Situação do capim", () => {
  it("no celular abre a folha do modelo: a situação numa linha de escolha e o histórico numa linha de ação", async () => {
    comCliente(<SituacaoDoCapim empresaId="emp-1" hoje="2026-12-08" pode={{ criar: true, editar: true }} />);
    await tocar(screen.getByTestId("situacao-capim"));
    const tela = screen.getByTestId("situacao-capim-janela");
    expect(tela).toHaveClass("b1l-tela");
    expect(tela.closest(".mk-sheet")).not.toBeNull();
    const escolha = screen.getByTestId("situacao-capim-escolha");
    expect(escolha.getAttribute("aria-haspopup")).toBe("menu");
    expect(escolha.closest(".b1l-grupo")).not.toBeNull();
    expect(screen.getByTestId("situacao-capim-historico").closest(".b1l-grupo")).not.toBeNull();
    // nada de botões lado a lado para a situação
    expect(screen.queryByTestId("situacao-capim-AGUAS")).toBeNull();
  });

  it("no computador continua a janela de antes, com um botão por situação", async () => {
    estado.largura = 1280;
    comCliente(<SituacaoDoCapim empresaId="emp-1" hoje="2026-12-08" pode={{ criar: true, editar: true }} />);
    await tocar(screen.getByTestId("situacao-capim"));
    expect(screen.getByTestId("situacao-capim-AGUAS")).toBeTruthy();
    expect(screen.getByTestId("situacao-capim-janela")).not.toHaveClass("b1l-tela");
  });
});

describe("M6 — ações em lote do Selecionar no mapa", () => {
  it("no celular a ação abre a folha do modelo com o ✓ 'Aplicar' no topo e o campo na linha", async () => {
    const { default: SelecaoAreasMapa } = await import("@/components/mapa/SelecaoAreasMapa");
    comCliente(<SelecaoAreasMapa onClose={() => {}} selectedIds={["a1"]} />);
    await waitFor(() => expect(screen.queryByText("Carregando mapa…")).not.toBeInTheDocument());
    await act(async () => {});
    // o gatilho do menu (abre pelo teclado: o jsdom não tem os eventos de ponteiro do toque)
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("button", { name: /Ações em Lote/ }), { key: "Enter" });
    });
    await tocar(within(screen.getByTestId("acoes-em-lote")).getByText("Reatribuir Códigos"));
    const tela = screen.getByTestId("acao-em-lote-folha");
    expect(tela).toHaveClass("b1l-tela");
    const folha = /** @type {HTMLElement} */ (tela.closest(".mk-sheet"));
    expect(folha).not.toBeNull();
    const aplicar = within(folha).getByRole("button", { name: "Aplicar" });
    expect(aplicar).toHaveClass("mk-sheet__new--salvar");
    // o campo de início é a linha de texto do modelo (começa em 1); vazio, o ✓ fica desligado
    const inicio = /** @type {HTMLInputElement} */ (within(folha).getByLabelText("Iniciar numeração a partir de"));
    expect(inicio.closest("[data-b1-linha]")).not.toBeNull();
    expect(inicio.value).toBe("1");
    expect(aplicar).not.toBeDisabled();
    await act(async () => {
      fireEvent.change(inicio, { target: { value: "" } });
    });
    expect(within(folha).getByRole("button", { name: "Aplicar" })).toBeDisabled();
    // sem os botões de rodapé do computador
    expect(within(folha).queryByRole("button", { name: "Cancelar" })).toBeNull();
  });
});

describe("M7 — travas de código", () => {
  const ARQUIVOS = [
    "src/components/mapa/MapaFiltrosAvancados.jsx",
    "src/components/mapa/MapaFiltroSelecao.jsx",
    "src/components/mapa/MapaFiltrosPainel.jsx",
    "src/components/mapa/MapaVisualizacao.jsx",
    "src/components/mapa/MapaControlesMobile.jsx",
    "src/components/mapa/FormularioLinha.jsx",
    "src/components/mapa/FormularioArea.jsx",
    "src/components/mapa/EditorNoMapa.jsx",
    "src/components/mapa/SituacaoDoCapim.jsx",
    "src/components/mapa/SelecaoAreasMapa.jsx",
    "src/components/mapa/FormularioTransferenciaDeposito.jsx",
  ];

  it("as folhas usam as peças do modelo e nada pergunta pela plataforma (R14)", () => {
    for (const f of ARQUIVOS) {
      const fonte = ler(f);
      expect(fonte, f).toMatch(/@\/components\/cadastro\/base1\//);
      expect(fonte, f).not.toMatch(/getPlatform|ehIos|isNativePlatform|abasNativasIos|menuDoSistema/);
    }
  });

  it("as regras próprias do celular dos filtros e do menu suspenso saíram do CSS", () => {
    const semComentario = (/** @type {string} */ t) => t.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(semComentario(ler("src/styles/ds-mapa.css"))).not.toMatch(/\.mk-map-filter-folha/);
    expect(ler("src/styles/mk-chave.css")).not.toContain(".mk-mapa-menu");
  });
});
