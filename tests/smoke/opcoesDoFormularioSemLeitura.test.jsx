/** Campo de lista do formulário cuja leitura falhou: a tela diz qual, em vez de a lista abrir vazia sem motivo. */
import React from "react";
import { it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ grupos: vi.fn(), tipos: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ clienteId: "cli-1", user: { id: "u1" } }) }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/services/tarefaCadastroService", async (orig) => ({
  .../** @type {any} */ (await orig()),
  listarGruposSimples: () => h.grupos(),
  listarTiposAtividade: () => h.tipos(),
  listarTipos: async () => [{ id: "t1", nome_tipo: "ROÇADA", ativo: true }],
}));

import TiposTarefa from "@/pages/TiposTarefa";

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("Tipos de tarefa: na edição, avisa o campo que não carregou; tentar de novo tira o aviso", async () => {
  h.grupos.mockRejectedValueOnce(new Error("rede")).mockResolvedValue([{ id: "g1", nome_grupo: "PASTO" }]);
  h.tipos.mockResolvedValue([{ id: "a1", nome: "ROÇAR" }]);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><TiposTarefa /></QueryClientProvider>);
  await screen.findAllByText("ROÇADA");
  const aviso = /^Não foi possível carregar as opções de Grupo\./;
  expect(screen.queryByText(aviso)).toBeNull(); // na lista não atrapalha
  fireEvent.click(screen.getAllByRole("button", { name: "Novo" })[0]);
  expect(await screen.findByText(aviso)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
  await waitFor(() => expect(screen.queryByText(aviso)).toBeNull());
  expect(h.grupos).toHaveBeenCalledTimes(2);
});
