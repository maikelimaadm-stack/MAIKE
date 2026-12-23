/** Renomear um depósito que não está na lista visível (outro filtro ou página) também muda o nome no mapa. */
import React from "react";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { atualizarLocal, tela } = vi.hoisted(() => ({ atualizarLocal: vi.fn(async () => ({ atualizado: null, etapas: [] })), tela: { atual: null } }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ clienteId: "cli-1", user: { id: "u1" } }) }));
vi.mock("@/services/localEstoqueService", () => ({
  listarLocaisPagina: async () => ({ items: [{ id: "l1", nome: "GALPÃO" }], next_cursor: null, has_more: false, total: 1, limit: 100 }),
  numerarLocaisSemNumero: async () => ({ numerados: [] }),
  criarLocal: vi.fn(),
  excluirLocais: vi.fn(),
  atualizarLocal,
}));
vi.mock("@/components/cadastro/base1/CadastroBase1Screen", () => ({ default: (props) => { tela.atual = props; return null; } }));

import LocaisEstoque from "@/pages/LocaisEstoque";

afterEach(cleanup);

it("o nome de antes vai junto, mesmo com o registro fora da lista", async () => {
  render(<QueryClientProvider client={new QueryClient()}><LocaisEstoque /></QueryClientProvider>);
  await waitFor(() => expect(tela.atual?.controller.visibleRows).toHaveLength(1));
  act(() => tela.atual.controller.setEditingItem({ id: "l9", nome: "VELHO" }));
  act(() => tela.atual.controller.handleSubmit({ nome: "NOVO" }));
  await waitFor(() => expect(atualizarLocal).toHaveBeenCalled());
  expect(atualizarLocal.mock.calls[0][0].locais.find((l) => l.id === "l9")).toEqual({ id: "l9", nome: "VELHO" });
});
