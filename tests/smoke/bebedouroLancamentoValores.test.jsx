/** Lançamento no bebedouro: valor negativo e data futura não saem do aparelho. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { criarHistorico, erro } = vi.hoisted(() => ({ criarHistorico: vi.fn(async () => ({ id: "h1" })), erro: vi.fn() }));
vi.mock("@/services/bebedouroDataService", () => ({ criarHistorico }));
vi.mock("@/services/sessionService", () => ({ getCurrentUser: async () => ({ full_name: "OPERADOR" }) }));
vi.mock("sonner", () => ({ toast: { error: erro, success: vi.fn() } }));

import FormularioLancamentoBebedouro from "@/components/bebedouros/FormularioLancamentoBebedouro";

beforeEach(() => {
  localStorage.setItem("empresa_selecionada_id", "emp-1");
  vi.clearAllMocks();
});
afterEach(cleanup);

const abrir = () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FormularioLancamentoBebedouro bebedouro={{ id: "beb-1", nome: "B1" }} onSaved={() => {}} onCancel={() => {}} />
    </QueryClientProvider>
  );
  const form = screen.getByTestId("form-lancamento-bebedouro");
  return { form, escore: form.querySelector('input[type="number"]') };
};

describe("lançamento no bebedouro", () => {
  it("escore negativo avisa e não envia; corrigido, envia", async () => {
    const { form, escore } = abrir();
    fireEvent.change(escore, { target: { value: "-1" } });
    fireEvent.submit(form);
    expect(erro).toHaveBeenCalledWith("Quantidade, custo e escore não podem ser negativos.");
    expect(criarHistorico).not.toHaveBeenCalled();
    fireEvent.change(escore, { target: { value: "3" } });
    fireEvent.submit(form);
    await waitFor(() => expect(criarHistorico).toHaveBeenCalledWith(expect.objectContaining({ escore_agua: 3 })));
  });

  it("data futura avisa e não envia", () => {
    const { form } = abrir();
    const data = form.querySelector('input[type="hidden"]').nextElementSibling;
    const campo = data.matches("input") ? data : data.querySelector("input");
    fireEvent.change(campo, { target: { value: "01/01/2099" } });
    fireEvent.blur(campo);
    fireEvent.submit(form);
    expect(erro).toHaveBeenCalledWith("A data do lançamento não pode ser futura.");
    expect(criarHistorico).not.toHaveBeenCalled();
  });
});
