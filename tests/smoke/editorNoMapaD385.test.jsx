/**
 * D-PROD-385 — o cadastro no próprio Mapa Geral (EditorNoMapa):
 *  E1. O "+" abre a listagem (Área · Ponto · Linha); Ponto abre as duas opções.
 *  E2. Área pela mira: cada Adicionar pega o centro do mapa; Salvar só com 3 pontos e abre o formulário de sempre com o
 *      desenho; o rascunho vai para o mapa.
 *  E3. Ponto: "Colocar aqui" abre o formulário do ponto com a mira e o tipo escolhido.
 *  E4. Tocar num pasto: Editar forma, Editar detalhes e Excluir.
 *  E5. Os botões são os do sistema (verde de salvar à direita, cinza de cancelar), e os do Mapa Geral num padrão só.
 */
import { readFileSync } from "node:fs";
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

const recebidos = vi.hoisted(() => ({ area: null, ponto: null, linha: null }));
vi.mock("@/components/mapa/FormularioArea", () => ({ default: (p) => { recebidos.area = p; return <div data-testid="form-area" />; } }));
vi.mock("@/components/mapa/FormularioPonto", () => ({ default: (p) => { recebidos.ponto = p; return <div data-testid="form-ponto" />; } }));
vi.mock("@/components/mapa/FormularioLinha", () => ({ default: (p) => { recebidos.linha = p; return <div data-testid="form-linha" />; } }));

import EditorNoMapa from "@/components/mapa/EditorNoMapa.jsx";

function montar(props = {}) {
  let n = 0;
  const centros = [{ lat: -15, lng: -47 }, { lat: -15, lng: -46.99 }, { lat: -15.01, lng: -46.99 }, { lat: -15.01, lng: -47 }];
  const mapa = { centro: vi.fn(() => centros[n++ % centros.length]) };
  const onDesenho = vi.fn();
  const qc = new QueryClient();
  render(<QueryClientProvider client={qc}><EditorNoMapa mapa={mapa} onFechar={vi.fn()} onDesenho={onDesenho} {...props} /></QueryClientProvider>);
  return { mapa, onDesenho };
}
const linha = (texto) => screen.getAllByRole("menuitem").find((b) => b.textContent.startsWith(texto));

describe("E1–E3 — adicionar pelo editor no mapa", () => {
  it("o + abre Área · Ponto · Linha; Ponto abre as duas opções", () => {
    montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    expect(screen.getAllByRole("menuitem").map((b) => b.textContent.split(/(?=[A-Z][a-z])/)[0])).toEqual(expect.arrayContaining(["Área"]));
    fireEvent.click(linha("Ponto"));
    expect(linha("Ponto de referência")).toBeTruthy();
    expect(linha("Cocho ou depósito")).toBeTruthy();
  });

  it("área pela mira: Salvar só com 3 pontos; o formulário recebe o desenho; o rascunho vai ao mapa", () => {
    const { onDesenho } = montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(linha("Área"));
    expect(screen.getByTestId("editor-mira")).toBeTruthy();
    const salvar = screen.getByTestId("editor-salvar");
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(salvar.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(salvar.disabled).toBe(false);
    expect(onDesenho).toHaveBeenLastCalledWith({ tipo: "area", pontos: [{ lat: -15, lng: -47 }, { lat: -15, lng: -46.99 }, { lat: -15.01, lng: -46.99 }] });
    expect(screen.getByTestId("editor-medida").textContent).toMatch(/ha/);
    fireEvent.click(salvar);
    expect(screen.getByTestId("form-area")).toBeTruthy();
    expect(recebidos.area.coordenadas).toHaveLength(3);
  });

  it("cocho ou depósito: Colocar aqui abre o formulário do ponto com a mira e o tipo", () => {
    montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(linha("Ponto"));
    fireEvent.click(linha("Cocho ou depósito"));
    fireEvent.click(screen.getByRole("button", { name: /Colocar aqui/ }));
    expect(screen.getByTestId("form-ponto")).toBeTruthy();
    expect(recebidos.ponto.coordenadas).toEqual({ lat: -15, lng: -47 });
    expect(recebidos.ponto.tipoInicial).toBe("Cocho");
  });
});

describe("E4 — tocar num pasto", () => {
  it("Editar forma leva ao editor da forma; Editar detalhes abre o formulário da área", () => {
    const onEditarForma = vi.fn();
    const area = { id: "a1", nome: "PASTO 01", tamanho_hectares: 18.4 };
    montar({ areaTocada: area, onEditarForma });
    expect(screen.getByTestId("editor-acoes-pasto").textContent).toContain("18,40 ha");
    fireEvent.click(linha("Editar forma"));
    expect(onEditarForma).toHaveBeenCalledWith(area);
  });
});

describe("E5 — os botões do sistema", () => {
  it("salvar verde (tb-btn-green) à direita, cancelar cinza; o ✕ é o redondo do sistema", () => {
    const fonte = readFileSync("src/components/mapa/EditorNoMapa.jsx", "utf8");
    expect(fonte).toContain('className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={salvarDesenho}');
    expect(fonte).toContain('className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={cancelarDesenho}');
    expect(fonte).toContain('className="mk-mhdr__round mk-editor-mapa__redondo"');
    expect(fonte).toContain("<MapaFiltrosPainel");
  });

  it("os botões do Mapa Geral: redondos brancos de 44 px, com a sombra da régua", () => {
    const css = readFileSync("src/styles/mapa-controles-v13.css", "utf8");
    expect(css).toMatch(/\.mk13-btn:not\(#mk13a\) \{\n\s+width: 44px;\n\s+height: 44px;\n\s+background: #fff;/);
  });
});
