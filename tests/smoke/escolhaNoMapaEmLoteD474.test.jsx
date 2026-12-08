/**
 * D-PROD-474 — a escolha no próprio mapa (D-PROD-471) também nos pontos em lote, e a mensagem do mapa quando a janela
 * ficou numa versão antiga do site.
 *  EL-1. celular: o ponto aberto do lote pede "areas" — o painel do lote encolhe para a faixa (o formulário continua
 *        montado), o Mapa Geral é avisado e o toque no pasto vai para o formulário; Concluir volta o painel;
 *  EL-2. computador: o painel fica ao lado; escolhendo, o clique no mapa NÃO marca um ponto novo do lote (é do mapa:
 *        marca o pasto ou o depósito); terminada a escolha, o clique volta a marcar pontos;
 *  EL-3. voltar à lista (o ponto aberto fechou) termina a escolha;
 *  EL-4. a biblioteca do mapa não veio e há internet: a mensagem diz que saiu uma versão nova (e não "verifique a
 *        conexão"); sem internet, a mensagem de sempre.
 */
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

const recebidos = vi.hoisted(() => ({ ponto: /** @type {any} */ (null) }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/services/mapaService", () => ({
  criarPonto: vi.fn(),
  criarPontoSuplementacao: vi.fn(),
  desfazerCriacaoDePonto: vi.fn(),
  listarTodosPontosSuplementacao: vi.fn(async () => []),
  listarIconesPorTipoEntidade: vi.fn(async () => []),
  listarSetoresAtivos: vi.fn(async () => []),
  listarAreasAtivas: vi.fn(async () => []),
  listarAreasDaEmpresa: vi.fn(async () => []),
  listarPontosAtivos: vi.fn(async () => []),
  listarLinhasAtivas: vi.fn(async () => []),
  listarPontosSuplementacaoDaEmpresa: vi.fn(async () => []),
  listarBebedourosAtivos: vi.fn(async () => []),
  atualizarArea: vi.fn(),
  atualizarLinha: vi.fn(),
  excluirArea: vi.fn(),
  excluirLinha: vi.fn(),
  excluirPontoComCascata: vi.fn(),
}));
vi.mock("@/services/bebedouroDataService", () => ({ criarBebedouro: vi.fn() }));
vi.mock("@/components/common/ConfirmDialog", () => ({ default: () => null }));
vi.mock("@/components/mapa/FormularioArea", () => ({ FORMULARIO_AREA_ID: "f-area", default: () => null }));
vi.mock("@/components/mapa/FormularioLinha", () => ({ FORMULARIO_LINHA_ID: "f-linha", default: () => null }));
vi.mock("@/components/mapa/FormularioPonto", () => ({
  FORMULARIO_PONTO_ID: "f-ponto",
  ProdutoSuplementacaoSelect: () => null,
  default: (p) => { recebidos.ponto = p; return <div data-testid="form-ponto-lote" />; },
}));

import EditorNoMapa from "@/components/mapa/EditorNoMapa.jsx";
import { mapaDoEditorMapLibre } from "@/components/mapa/editorNoMapaLibre.jsx";

const PASTO = { id: "a1", nome: "PASTO 01" };
const DEPOSITO = { id: "dep1", nome_ponto: "DEP. 01", categoria_ponto: "DEPOSITO" };

// o mapa falso (MapLibre): 1 px = 0,0001°, o centro (-15, -47) no meio de 400 × 800
const ESCALA = 0.0001;
function evento(tipo, x, y) {
  const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(e, "pointerType", { value: "mouse" });
  return e;
}
function clicar(alvo, x, y) {
  act(() => {
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) alvo.dispatchEvent(evento(t, x, y));
  });
}
function mapLibreFalso() {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: 400 });
  Object.defineProperty(el, "clientHeight", { value: 800 });
  const tela = document.createElement("canvas");
  el.appendChild(tela);
  document.body.appendChild(el);
  const mapa = {
    getContainer: () => el,
    getZoom: () => 15,
    getCenter: () => ({ lat: -15, lng: -47 }),
    project: ([lng, lat]) => ({ x: 200 + (lng + 47) / ESCALA, y: 400 - (lat + 15) / ESCALA }),
    unproject: ([x, y]) => ({ lat: -15 - (y - 400) * ESCALA, lng: -47 + (x - 200) * ESCALA }),
    on: () => {},
    off: () => {},
    jumpTo: vi.fn(),
    fitBounds: vi.fn(),
  };
  return { mapa, tela };
}
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

function montar(comMouse) {
  const { mapa, tela } = mapLibreFalso();
  const onDesenho = vi.fn();
  const onEscolhaNoMapa = vi.fn();
  const onLimparItemTocado = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const mapaDoEditor = mapaDoEditorMapLibre(() => mapa);
  const arvore = (itemTocado = null) => (
    <QueryClientProvider client={qc}>
      <EditorNoMapa mapa={mapaDoEditor} onFechar={vi.fn()} onDesenho={onDesenho} toqueNoDesenhoRef={{ current: null }} comMouse={comMouse}
        pedido={{ acao: "lote", tipo: "ponto" }} itemTocado={itemTocado} onLimparItemTocado={onLimparItemTocado} onEscolhaNoMapa={onEscolhaNoMapa} />
    </QueryClientProvider>
  );
  const util = render(arvore());
  return {
    tela, onEscolhaNoMapa, onLimparItemTocado,
    pontos: () => onDesenho.mock.calls.at(-1)?.[0]?.pontos || [],
    tocar: (item) => { util.rerender(arvore(item)); util.rerender(arvore(null)); },
  };
}
const pedir = (tipo) => act(() => { recebidos.ponto.escolhaNoMapa.pedir(tipo); });
const abrirPonto = (n) => fireEvent.click(screen.getByTestId(`lote-item-${n}`).querySelector(".mk-editor-lote__abrir"));

afterEach(() => { recebidos.ponto = null; });

describe("Pontos em lote — escolher pastos e depósito no próprio mapa (D-PROD-474)", () => {
  it("EL-1 — celular: o painel encolhe para a faixa, o mapa é avisado e o toque no pasto vai para o formulário", async () => {
    const { onEscolhaNoMapa, onLimparItemTocado, tocar } = montar(false);
    await assentar();
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-lista-lote"));
    abrirPonto(1);
    expect(recebidos.ponto.escolhaNoMapa, "o formulário do ponto do lote recebe a escolha no mapa").toMatchObject({ ativa: null });

    pedir("areas");
    const painel = screen.getByTestId("editor-lote");
    expect(painel.className).toContain("mk-editor-janela--escolhendo");
    expect(screen.getByTestId("form-ponto-lote"), "o formulário continua montado").toBeTruthy();
    expect(screen.getByTestId("editor-escolha").textContent).toContain("Toque nos pastos no mapa");
    expect(onEscolhaNoMapa).toHaveBeenLastCalledWith({ tipo: "areas", ids: [] });
    expect(document.documentElement.classList.contains("ds-painel-escolhendo")).toBe(true);

    tocar({ tipo: "area", item: PASTO });
    expect(recebidos.ponto.escolhaNoMapa.toque).toEqual({ n: 1, tipo: "area", item: PASTO });
    expect(onLimparItemTocado).toHaveBeenCalled();
    act(() => { recebidos.ponto.escolhaNoMapa.aoMudar(["a1"]); });
    expect(screen.getByTestId("editor-escolha").textContent).toContain("1 pasto marcado");

    fireEvent.click(screen.getByTestId("editor-escolha-concluir"));
    expect(onEscolhaNoMapa).toHaveBeenLastCalledWith(null);
    expect(screen.getByTestId("editor-lote").className).not.toContain("escolhendo");
    expect(screen.getByTestId("form-ponto-lote")).toBeTruthy();
    expect(document.documentElement.classList.contains("ds-painel-escolhendo")).toBe(false);
  });

  it("EL-2 — computador: escolhendo, o clique no mapa não marca ponto novo; depois volta a marcar", async () => {
    const { tela, pontos, tocar } = montar(true);
    await assentar();
    clicar(tela, 100, 300);
    expect(pontos()).toHaveLength(1);
    expect(screen.getByTestId("editor-lote").className).toContain("mk-editor-lote--lado");
    abrirPonto(1);

    pedir("deposito");
    expect(screen.getByTestId("editor-lote").className, "no computador o painel não encolhe").not.toContain("escolhendo");
    expect(screen.getByTestId("editor-escolha").textContent).toContain("Toque no depósito no mapa");
    clicar(tela, 300, 500);
    expect(pontos(), "o clique é do mapa: não vira ponto do lote").toHaveLength(1);
    tocar({ tipo: "deposito", item: DEPOSITO });
    expect(recebidos.ponto.escolhaNoMapa.toque).toMatchObject({ tipo: "deposito", item: DEPOSITO });

    fireEvent.click(screen.getByTestId("editor-escolha-concluir"));
    expect(screen.queryByTestId("editor-escolha")).toBeNull();
    clicar(tela, 300, 500);
    expect(pontos(), "fora da escolha o clique volta a marcar").toHaveLength(2);
  });

  it("EL-3 — voltar à lista termina a escolha", async () => {
    const { onEscolhaNoMapa } = montar(false);
    await assentar();
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-lista-lote"));
    abrirPonto(1);
    pedir("areas");
    expect(onEscolhaNoMapa).toHaveBeenLastCalledWith({ tipo: "areas", ids: [] });
    act(() => { recebidos.ponto.onCancel(); });
    expect(onEscolhaNoMapa).toHaveBeenLastCalledWith(null);
    expect(screen.queryByTestId("editor-escolha")).toBeNull();
    expect(screen.getByTestId("editor-lote").className).not.toContain("escolhendo");
  });
});

describe("Mapa do site — a janela ficou numa versão antiga (D-PROD-474)", () => {
  it("EL-4 — o arquivo do mapa não veio e há internet: a mensagem pede para reabrir; sem internet, a de sempre", async () => {
    vi.resetModules();
    vi.doMock("maplibre-gl", () => { throw new Error("Failed to fetch dynamically imported module"); });
    const sob = await import("@/lib/maplibre/carregarMapLibre.js");
    const { createEditorMap, MENSAGEM_VERSAO_ANTIGA } = await import("@/lib/maplibre/lifecycle.js");
    expect(sob.mapLibreNaoVeio()).toBe(false);
    expect(() => createEditorMap(document.createElement("div")), "ainda nem pediu: a mensagem de sempre").toThrow(/ainda não carregou/);
    await sob.carregarMapLibre().catch(() => {});
    expect(sob.mapLibreNaoVeio()).toBe(true);
    expect(() => createEditorMap(document.createElement("div"))).toThrow(MENSAGEM_VERSAO_ANTIGA);
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    expect(() => createEditorMap(document.createElement("div")), "sem internet não é versão antiga").toThrow(/ainda não carregou/);
    online.mockRestore();
    vi.doUnmock("maplibre-gl");
    vi.resetModules();
  });
});
