// @vitest-environment jsdom
/**
 * D-PROD-433 — Pesagem no padrão visual do Mover: cards, "Mesmo peso para todos?",
 * uma linha por categoria (ou por lote quando os pesos da categoria divergem).
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import FormularioPesagem, { linhasPesagem } from "@/components/lotes/FormularioPesagem";

afterEach(cleanup);

const LOTES = [
  { id: "l1", nome: "LOTE 1", categoria: "BOI", quantidade_cabecas: 150, peso_medio_kg: 420 },
  { id: "l2", nome: "LOTE 2", categoria: "NOVILHA", quantidade_cabecas: 40, peso_medio_kg: 310 },
];
const enviar = () => fireEvent.submit(document.querySelector("form"));

describe("Pesagem D-PROD-433", () => {
  it("PS1: uma linha por categoria, com cabeças e peso atual", () => {
    render(<FormularioPesagem lote={LOTES} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getAllByTestId("pes-linha")).toHaveLength(2);
    expect(screen.getByText("150 cab · atual 420 kg")).toBeTruthy();
  });

  it("PS2: peso por categoria envia só as preenchidas e mostra o ganho médio", async () => {
    const onSubmit = vi.fn();
    render(<FormularioPesagem lote={LOTES} onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Peso de BOI"), { target: { value: "450" } });
    expect(screen.getByTestId("pes-resumo").textContent).toBe("Ganho médio+30 kg");
    enviar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ modo: "por_lote", pesos_por_lote: { l1: 450 } });
    // D-PROD-435: a linha é a categoria de manejo; o peso vai para os grupos dela (por id).
    expect(onSubmit.mock.calls[0][0].pesos_por_lote).not.toHaveProperty("l2");
  });

  it("PS3: 'Mesmo peso para todos?' envia o modo todos", async () => {
    const onSubmit = vi.fn();
    render(<FormularioPesagem lote={LOTES} onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("switch", { name: "Mesmo peso para todos?" }));
    fireEvent.change(screen.getByLabelText(/Peso para todos/), { target: { value: "400" } });
    enviar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ modo: "todos", pesos_por_categoria: { BOI: 400, NOVILHA: 400 } });
  });

  it("PS4: categoria com pesos diferentes fica numa linha só, com a média ponderada e sem nome de lote", async () => {
    const lotes = [...LOTES, { id: "l3", nome: "PASTO X", categoria: "BOI", quantidade_cabecas: 50, peso_medio_kg: 380 }];
    expect(linhasPesagem(lotes).map((l) => [l.titulo, l.cabecas, l.pesoAtual])).toEqual([["BOI", 200, 410], ["NOVILHA", 40, 310]]);
    const onSubmit = vi.fn();
    render(<FormularioPesagem lote={lotes} onSubmit={onSubmit} onCancel={vi.fn()} />);
    expect(screen.queryByText(/PASTO X|LOTE 1/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Peso de BOI"), { target: { value: "430" } });
    enviar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ modo: "por_lote" });
    expect(onSubmit.mock.calls[0][0].pesos_por_lote).toEqual({ l1: 430, l3: 430 });
  });
});
