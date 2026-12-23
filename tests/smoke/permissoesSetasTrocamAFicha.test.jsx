import React from "react";
import { it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const salvarPermissaoMock = vi.fn();
const A = { id: "u1", email: "ana", login: "ana", full_name: "ANA" }; const B = { id: "u2", email: "bruno", login: "bruno", full_name: "BRUNO" };
const P = [{ id: "p1", user_email: "ana", user_nome: "ANA", modulos_permitidos: ["administracao"], permissoes_telas: [], mobile_menu_ids: [], is_admin: true, mapa_geral_permissoes: {} },
 { id: "p2", user_email: "bruno", user_nome: "BRUNO", modulos_permitidos: ["mapa"], permissoes_telas: [], mobile_menu_ids: [], is_admin: false, mapa_geral_permissoes: {} }];
vi.mock("@/services/sessionService", async (o) => ({ ...(await o()), getCurrentUser: async () => ({ email: "admin", login: "admin" }), listarUsuarios: async () => [A, B], listarPermissoes: async () => P, salvarPermissao: (...a) => salvarPermissaoMock(...a), removerPermissao: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ clienteId: "c1", user: { id: "u-admin" } }) }));
beforeEach(() => { vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }); salvarPermissaoMock.mockResolvedValue({}); });
it("Permissões: a seta de próximo registro troca a ficha, e o Salvar grava na pessoa do topo", async () => {
  const { default: Permissoes } = await import("@/pages/Permissoes");
  await act(async () => { render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Permissoes /></QueryClientProvider>); });
  const cel = (await screen.findAllByText(/^ana$/i))[0]; await act(async () => { fireEvent.doubleClick(cel); });
  await screen.findByRole("button", { name: /salvar permissões/i });
  const prox = screen.getAllByRole("button").filter((b) => /pr[oó]xim/i.test((b.getAttribute("aria-label") || "") + (b.title || "") + b.textContent));
  await act(async () => { fireEvent.click(prox[0]); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /salvar permissões/i })); });
  await waitFor(() => expect(salvarPermissaoMock).toHaveBeenCalled());
  const [{ dados }] = salvarPermissaoMock.mock.calls[0];
  expect(dados.user_email).toBe("bruno");
});
