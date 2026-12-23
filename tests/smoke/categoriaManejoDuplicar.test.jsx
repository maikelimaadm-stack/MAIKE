/** Duplicar uma categoria de manejo abre o novo com os dados da original. */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ clienteId: "cli-1", user: { id: "u1" } }) }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/hooks/useOpcoesCurvaGanhoCategoria", () => ({ useOpcoesCurvaGanhoCategoria: () => ({ curvas: [], carregando: false, erro: null, empresaId: "emp-1" }), QUERY_OPCOES_CURVAS_GANHO_CATEGORIA: "x" }));
vi.mock("@/services/categoriaManejoService", async (orig) => ({ ...(await orig()), listarCategoriasManejoDaEmpresa: async () => [{ id: "c1", nome: "GARROTE NELORE", sigla: "GN", sexo: "Macho", especie: "Bovino", empresa_id: "emp-1", ativo: true }] }));
const montar = async (Tela) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Tela /></QueryClientProvider>);
beforeEach(() => localStorage.clear());
afterEach(cleanup);
describe("Categorias de Manejo", () => {
  it("Duplicar uma categoria de manejo leva os dados para o novo", async () => {
    const { default: Tela } = await import("@/pages/CategoriasManejo");
    await montar(Tela);
    fireEvent.doubleClick((await screen.findAllByText("GARROTE NELORE"))[0]);
    await waitFor(() => expect(document.querySelector("form")).toBeTruthy());
    const nomes = () => [...document.querySelectorAll("form input")].map((i) => i.value);
    expect(nomes()).toContain("GARROTE NELORE");
    fireEvent.click(screen.getAllByRole("button", { name: "Duplicar" })[0]);
    await act(async () => {});
    expect(nomes()).toContain("GARROTE NELORE");
    expect(nomes()).toContain("GN");
  });
});
