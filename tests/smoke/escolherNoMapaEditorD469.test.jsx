/**
 * D-PROD-469 — o editor do Mapa Geral (`EditorNoMapa`) com o formulário do ponto escolhendo no próprio mapa.
 *  EE-1. o formulário pede "areas": a janela dos dados continua aberta (com a faixa da escolha), o Mapa Geral é
 *        avisado, o toque num pasto vai para o formulário (e não fica guardado) e os marcados sobem para o mapa;
 *  EE-2. "deposito": só o toque num depósito conta; Cancelar termina a escolha e a janela continua;
 *  EE-3. fora da escolha, o toque com a janela aberta continua sendo jogado fora (como antes);
 *  EE-4. no celular a janela dos dados põe um véu por cima do mapa: durante a escolha a classe
 *        `ds-painel-escolhendo` no <html> tira o véu (senão o toque não chega ao mapa).
 */
import React from "react";
import { readFileSync } from "node:fs";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const recebidos = vi.hoisted(() => ({ ponto: /** @type {any} */ (null) }));
vi.mock("@/components/mapa/FormularioArea", () => ({ FORMULARIO_AREA_ID: "f-area", default: () => null }));
vi.mock("@/components/mapa/FormularioPonto", () => ({ FORMULARIO_PONTO_ID: "f-ponto", default: (p) => { recebidos.ponto = p; return <div data-testid="form-ponto" />; } }));
vi.mock("@/components/mapa/FormularioLinha", () => ({ FORMULARIO_LINHA_ID: "f-linha", default: () => null }));
vi.mock("@/services/mapaService", () => ({ atualizarArea: vi.fn(), excluirArea: vi.fn(), atualizarLinha: vi.fn(), excluirLinha: vi.fn(), excluirPontoComCascata: vi.fn() }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/components/common/ConfirmDialog", () => ({ default: () => null }));

import EditorNoMapa from "@/components/mapa/EditorNoMapa.jsx";

const PASTO = { id: "a1", nome: "PASTO 01" };
const DEPOSITO = { id: "dep1", nome_ponto: "DEP. 01", categoria_ponto: "DEPOSITO" };

function montar() {
  const camera = { final: true, largura: 400, altura: 800, projetar: () => ({ x: 200, y: 400 }) };
  const mapa = { centro: vi.fn(() => ({ lat: -15, lng: -47 })), centrar: vi.fn(), aoMudarCamera: vi.fn((f) => { f(camera); return () => {}; }) };
  const onEscolhaNoMapa = vi.fn();
  const onLimparItemTocado = vi.fn();
  const qc = new QueryClient();
  const arvore = (itemTocado = null) => (
    <QueryClientProvider client={qc}>
      <EditorNoMapa mapa={mapa} onFechar={vi.fn()} onDesenho={vi.fn()} toqueNoDesenhoRef={{ current: null }} comMouse={false}
        itemTocado={itemTocado} onLimparItemTocado={onLimparItemTocado} onEscolhaNoMapa={onEscolhaNoMapa} />
    </QueryClientProvider>
  );
  const util = render(arvore());
  // abre a janela dos dados de um cocho novo
  fireEvent.click(screen.getByTestId("editor-mais"));
  fireEvent.click(screen.getByRole("menuitem", { name: "Ponto" }));
  fireEvent.click(screen.getByText("Cocho ou depósito"));
  fireEvent.click(screen.getByTestId("editor-fixar"));
  return { onEscolhaNoMapa, onLimparItemTocado, tocar: (item) => { util.rerender(arvore(item)); util.rerender(arvore(null)); } };
}
const pedir = (tipo) => act(() => { recebidos.ponto.escolhaNoMapa.pedir(tipo); });

describe("EditorNoMapa — escolher pastos e depósito no próprio mapa (D-PROD-469)", () => {
  it("EE-1 — pastos: a janela continua aberta, o mapa é avisado e o toque no pasto vai para o formulário", () => {
    const { onEscolhaNoMapa, onLimparItemTocado, tocar } = montar();
    expect(recebidos.ponto.escolhaNoMapa).toMatchObject({ ativa: null, toque: null });
    expect(screen.queryByTestId("editor-escolha")).toBeNull();

    pedir("areas");
    expect(screen.getByTestId("editor-janela").className).toContain("mk-editor-janela--escolhendo");
    expect(screen.getByTestId("form-ponto"), "o formulário continua montado").toBeTruthy();
    expect(screen.getByTestId("editor-escolha").textContent).toContain("Toque nos pastos no mapa");
    expect(onEscolhaNoMapa).toHaveBeenLastCalledWith({ tipo: "areas", ids: [] });
    expect(document.documentElement.classList.contains("ds-painel-escolhendo"), "o véu do celular sai").toBe(true);

    tocar({ tipo: "area", item: PASTO });
    expect(recebidos.ponto.escolhaNoMapa.toque).toEqual({ n: 1, tipo: "area", item: PASTO });
    expect(onLimparItemTocado).toHaveBeenCalled();
    tocar({ tipo: "area", item: PASTO });
    expect(recebidos.ponto.escolhaNoMapa.toque.n, "cada toque é um toque novo").toBe(2);

    act(() => { recebidos.ponto.escolhaNoMapa.aoMudar(["a1"]); });
    expect(onEscolhaNoMapa).toHaveBeenLastCalledWith({ tipo: "areas", ids: ["a1"] });
    expect(screen.getByTestId("editor-escolha").textContent).toContain("1 pasto marcado");

    fireEvent.click(screen.getByTestId("editor-escolha-concluir"));
    expect(onEscolhaNoMapa).toHaveBeenLastCalledWith(null);
    expect(screen.queryByTestId("editor-escolha")).toBeNull();
    expect(screen.getByTestId("editor-janela").className).not.toContain("escolhendo");
    expect(document.documentElement.classList.contains("ds-painel-escolhendo"), "o véu do celular volta").toBe(false);
    expect(screen.getByTestId("form-ponto")).toBeTruthy();
  });

  it("EE-2 — depósito: só o toque num depósito conta; Cancelar termina a escolha", () => {
    const { onEscolhaNoMapa, tocar } = montar();
    pedir("deposito");
    expect(onEscolhaNoMapa).toHaveBeenLastCalledWith({ tipo: "deposito", ids: [] });
    expect(screen.getByTestId("editor-escolha").textContent).toContain("Toque no depósito no mapa");
    const antes = recebidos.ponto.escolhaNoMapa.toque;
    tocar({ tipo: "area", item: PASTO });
    expect(recebidos.ponto.escolhaNoMapa.toque, "pasto não é depósito").toBe(antes);
    tocar({ tipo: "deposito", item: DEPOSITO });
    expect(recebidos.ponto.escolhaNoMapa.toque).toMatchObject({ tipo: "deposito", item: DEPOSITO });
    fireEvent.click(screen.getByTestId("editor-escolha-concluir"));
    expect(onEscolhaNoMapa).toHaveBeenLastCalledWith(null);
    expect(screen.getByTestId("form-ponto")).toBeTruthy();
  });

  it("EE-3 — fora da escolha, o toque com a janela aberta é jogado fora", () => {
    const { onLimparItemTocado, tocar } = montar();
    const antes = recebidos.ponto.escolhaNoMapa.toque;
    tocar({ tipo: "area", item: PASTO });
    expect(onLimparItemTocado).toHaveBeenCalled();
    expect(recebidos.ponto.escolhaNoMapa.toque).toBe(antes);
    expect(screen.queryByTestId("editor-acoes")).toBeNull();
    expect(document.documentElement.classList.contains("ds-painel-escolhendo")).toBe(false);
  });

  it("EE-4 — o véu do celular (ds-mapa.css) sai enquanto se escolhe no mapa", () => {
    const css = readFileSync("src/styles/ds-mapa.css", "utf8");
    expect(css).toContain("html.ds-painel-editor:not(.ds-painel-escolhendo) body");
    expect(css, "sem a regra antiga, que tampava o mapa durante a escolha").not.toMatch(/html\.ds-painel-editor body\)[^{]*::after/);
  });
});
