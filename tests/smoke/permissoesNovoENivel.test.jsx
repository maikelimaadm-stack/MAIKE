/** Tela Permissões: "Novo" abre a permissão que a pessoa já tem (G-15) e a lista mostra o acesso que vale (G-16). */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ salvar: vi.fn(async () => ({})) }));
const usuarios = [
  { id: "u1", nome: "ANA", login: "ana", email: "ana", ativo: true, papel_tenant: "usuario" },
  { id: "u2", nome: "BRUNO", login: "bruno", email: "bruno", ativo: true, papel_tenant: "usuario" },
  { id: "u3", nome: "DONA", login: "dona", email: "dona", ativo: true, papel_tenant: "administrador" },
];
const permissoes = [
  { id: "p2", user_email: "bruno", user_nome: "BRUNO", modulos_permitidos: ["estoque"], permissoes_telas: [], mobile_menu_ids: [], is_admin: false },
];
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ clienteId: "cli-1", user: { id: "u9" } }) }));
vi.mock("@/services/sessionService", async (orig) => ({
  ...(await orig()),
  getCurrentUser: async () => ({ id: "u9", email: "adm", administrador_fazenda: true }),
  listarUsuarios: async () => usuarios,
  listarPermissoes: async () => permissoes,
  salvarPermissao: (...a) => h.salvar(...a),
}));

const montar = async () => {
  const { default: Tela } = await import("@/pages/Permissoes");
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Tela /></QueryClientProvider>);
  await screen.findAllByText("BRUNO");
};
const novoPara = async (nome) => {
  await montar();
  fireEvent.click(screen.getAllByRole("button", { name: /Permissões|Novo/ })[0]);
  await waitFor(() => expect(document.querySelector("form")).toBeTruthy());
  fireEvent.click(document.querySelector('form [role="combobox"]'));
  fireEvent.click((await screen.findAllByRole("option", { name: nome }))[0]);
  await act(async () => { fireEvent.submit(document.querySelector("form")); });
  await waitFor(() => expect(h.salvar).toHaveBeenCalled());
  return h.salvar.mock.calls[0][0].dados;
};

beforeEach(() => {
  localStorage.clear();
  h.salvar.mockClear();
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(cleanup);

describe("Novo na tela Permissões", () => {
  it("quem já tem permissão abre com a que existe, e o Salvar não a apaga", async () => {
    const dados = await novoPara(/BRUNO/);
    expect(dados.user_email).toBe("bruno");
    expect(dados.modulos_permitidos).toEqual(["estoque"]);
  });

  it("quem ainda não tem começa com tudo bloqueado", async () => {
    const dados = await novoPara(/ANA/);
    expect(dados.user_email).toBe("ana");
    expect(dados.modulos_permitidos).toEqual([]);
  });
});

describe("nível de acesso na lista", () => {
  const linha = (nome) => within(screen.getAllByText(nome)[0].closest("tr"));

  it("sem permissão gravada: Sem acesso, 0 e 0", async () => {
    await montar();
    expect(linha("ANA").getByText("Sem acesso")).toBeTruthy();
    expect(linha("ANA").getAllByText("0")).toHaveLength(2);
  });

  it("administrador da fazenda aparece como Administrador, com tudo", async () => {
    await montar();
    expect(linha("DONA").getByText("Administrador")).toBeTruthy();
    expect(linha("DONA").getByText("Todos")).toBeTruthy();
  });
});
