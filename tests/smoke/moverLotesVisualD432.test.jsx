// @vitest-environment jsdom
/**
 * D-PROD-432 — Mover Lotes: rota empilhada, "Mover todos?" com a chave padrão do app,
 * categorias com caixas só quando é parcial, quantidade "X de 🔒Y".
 */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";

vi.mock("@/services/mapaService", () => ({ listarTodosPontosSuplementacao: vi.fn(async () => []) }));
vi.mock("@/services/loteManejoService", () => ({ listarEventosSuplementacao: vi.fn(async () => []) }));
const SETOR_AREAS = vi.hoisted(() => ({
  setores: [{ id: "s1", nome: "SETOR 1" }],
  areas: [{ id: "area-a", nome: "PASTO A", setor_id: "s1" }, { id: "area-b", nome: "PASTO B", setor_id: "s1" }],
  getAreasBySetor: () => [],
}));
vi.mock("@/hooks/useSetorAreas", () => ({ default: () => SETOR_AREAS }));

import FormularioMovimentacaoLote from "@/components/lotes/FormularioMovimentacaoLote";
import { semTraducao } from "./helpers/semTraducao";

const LOTES = [
  { id: "l1", categoria: "BOI", quantidade_cabecas: 150, area_atual_id: "area-a" },
  { id: "l2", categoria: "VACA", quantidade_cabecas: 40, area_atual_id: "area-a" },
];
const montar = (onSubmit = vi.fn()) => {
  render(<FormularioMovimentacaoLote lotesOriginais={LOTES} areaOrigem={{ id: "area-a", nome: "PASTO A", setor_id: "s1" }} areaDestinoPreSelecionada="area-b" onSubmit={onSubmit} onCancel={vi.fn()} />);
  return onSubmit;
};

beforeEach(() => localStorage.setItem("empresa_selecionada_id", "emp-1"));
afterEach(cleanup);

describe("D-PROD-432 — visual do Mover Lotes", () => {
  it("MV1: a chave é o ToggleSwitch padrão, com o texto 'Mover todos?'", () => {
    const src = semTraducao(readFileSync("src/components/lotes/FormularioMovimentacaoLote.jsx", "utf8"));
    expect(src).toContain('<ToggleSwitch ariaLabel="Mover todos?"');
    expect(src).not.toContain("Movimentar todo o lote?");
  });

  it("MV2: ligado lista todas as categorias com o total, sem caixas", async () => {
    montar();
    const chave = await screen.findByRole("switch", { name: "Mover todos?" });
    expect(chave.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.getByText("150 cab")).toBeTruthy();
    expect(screen.getByTestId("mov-resumo").textContent).toBe("Movendo190 de 190 cab");
    expect(screen.getByTestId("mov-saida-fixa").textContent).toContain("Saindo de");
  });

  it("MV3: parcial envia só as marcadas, com a quantidade digitada", async () => {
    const onSubmit = montar(vi.fn(async () => {}));
    fireEvent.click(await screen.findByRole("switch", { name: "Mover todos?" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Mover VACA" }));
    fireEvent.change(screen.getByRole("spinbutton", { name: "Quantidade de BOI" }), { target: { value: "50" } });
    expect(screen.getByLabelText("total 150")).toBeTruthy();
    expect(screen.getByTestId("mov-resumo").textContent).toBe("Movendo50 de 190 cab");
    fireEvent.submit(screen.getByTestId("mov-rota").closest("form"));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    const dados = onSubmit.mock.calls[0][0];
    expect(dados.movimentacoes).toEqual([{ categoria: "BOI", quantidade: 50, peso_medio: 0, quantidade_maxima: 150 }]);
  });
});

describe("D-PROD-432 — escolher o pasto de entrada", () => {
  it("MV4: escolhe o setor (um só, sem 'Todos') e o pasto, que aparece só com o nome", async () => {
    render(<FormularioMovimentacaoLote lotesOriginais={LOTES} areaOrigem={{ id: "area-a", nome: "PASTO A", setor_id: "s1" }} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Entrando em" }));
    expect(screen.queryByRole("radio", { name: "Todos" })).toBeNull();
    expect(screen.getByRole("radio", { name: "SETOR 1" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("option", { name: "PASTO A" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Pesquisar pasto"), { target: { value: "b" } });
    // D-PROD-567: com texto, a pesquisa procura em todos os setores e mostra o setor ao lado do nome.
    fireEvent.click(screen.getByRole("option", { name: "PASTO B · SETOR 1" }));
    expect(screen.getByRole("button", { name: "Entrando em" }).textContent).toContain("PASTO B");
  });

  it("MV5: os cards se chamam 'Trajeto' e 'Categorias'", async () => {
    montar();
    expect(await screen.findByText("Trajeto")).toBeTruthy();
    expect(screen.getByText("Categorias")).toBeTruthy();
  });
});
