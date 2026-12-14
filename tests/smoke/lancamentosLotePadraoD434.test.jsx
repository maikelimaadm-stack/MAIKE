// @vitest-environment jsdom
/**
 * D-PROD-434 — Morte, Abate e Nascimento no padrão visual do Mover: o envio
 * continua no formato que o servidor já aceita (`linhas`).
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import FormularioMorte from "@/components/lotes/FormularioMorte";
import FormularioAbate from "@/components/lotes/FormularioAbate";
import FormularioNascimento from "@/components/lotes/FormularioNascimento";

afterEach(cleanup);

const LOTES = [
  { id: "l1", categoria: "Boi 25 a 36 meses", sexo: "Macho", quantidade_cabecas: 150 },
  { id: "l2", categoria: "Vaca + 36 meses", sexo: "Fêmea", quantidade_cabecas: 40 },
];
const enviar = () => fireEvent.submit(document.querySelector("form"));

describe("D-PROD-434", () => {
  it("LP1 Morte: causa única para as categorias marcadas; desmarcada mostra 'N cab'", () => {
    const onSubmit = vi.fn();
    render(<FormularioMorte lote={LOTES} onSubmit={onSubmit} onCancel={vi.fn()} />);
    expect(screen.getByText("40 cab")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Doença" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Baixar Boi 25 a 36 meses" }));
    fireEvent.change(screen.getByLabelText("Quantidade de Boi 25 a 36 meses"), { target: { value: "2" } });
    expect(screen.getByTestId("morte-resumo").textContent).toBe("Baixa2 cab");
    enviar();
    expect(onSubmit.mock.calls[0][0].linhas).toEqual([{ categoria: "Boi 25 a 36 meses", quantidade: 2, causa_morte: "Doença" }]);
  });

  it("LP2 Abate: pesos por categoria marcada e rendimento no resumo", () => {
    const onSubmit = vi.fn();
    render(<FormularioAbate lote={LOTES} onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Abater Boi 25 a 36 meses" }));
    fireEvent.change(screen.getByLabelText("Quantidade de Boi 25 a 36 meses"), { target: { value: "30" } });
    fireEvent.change(screen.getByLabelText(/Vivo total/), { target: { value: "16200" } });
    fireEvent.change(screen.getByLabelText(/Carcaça/), { target: { value: "8700" } });
    expect(screen.getByTestId("abate-rendimento").textContent).toBe("Rendimento53,7%");
    enviar();
    expect(onSubmit.mock.calls[0][0].linhas[0]).toMatchObject({ categoria: "Boi 25 a 36 meses", quantidade: 30, peso_vivo_total: 16200, peso_carcaca_total: 8700 });
  });

  it("LP3 Nascimento: permite lançar machos e fêmeas juntos; só matrizes viram opção de mãe", async () => {
    const onSubmit = vi.fn();
    render(<FormularioNascimento lote={LOTES} onSubmit={onSubmit} onCancel={vi.fn()} />);
    expect(screen.queryByRole("radio", { name: "Boi 25 a 36 meses" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Qtd. Machos"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Qtd. Fêmeas"), { target: { value: "12" } });
    enviar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].linhas).toEqual([
      { categoria_mae: "Vaca + 36 meses", quantidade: 5, sexo: "Macho", peso_medio: null },
      { categoria_mae: "Vaca + 36 meses", quantidade: 12, sexo: "Fêmea", peso_medio: null },
    ]);
  });

  it("minDataDosLotes prioriza a data de entrada no pasto (data_entrada) sobre origens[].data_entrada", async () => {
    const { minDataDosLotes } = await import("@/components/lotes/LancLotePadrao");
    expect(minDataDosLotes([{ data_entrada: "2026-11-10", origens: [{ data_entrada: "2026-11-05" }] }])).toBe("2026-11-10");
    expect(minDataDosLotes([{ origens: [{ data_entrada: "2026-11-05" }] }])).toBe("2026-11-05");
    expect(minDataDosLotes([{ id: "1" }])).toBeUndefined();
  });
});
