/**
 * D-PROD-539 — Permissões: a ficha só abre e salva com a lista de permissões lida.
 *
 * Antes a leitura caía em `[]`: com a lista ainda chegando (ou com erro) a ficha abria
 * tudo bloqueado e o "Salvar" criava uma permissão nova em vez de atualizar a existente.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const listarUsuariosMock = vi.fn();
const listarPermissoesMock = vi.fn();
const salvarPermissaoMock = vi.fn();
const toastErrorMock = vi.fn();

vi.mock("@/services/sessionService", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    getCurrentUser: async () => ({ email: "admin@test.com", login: "admin" }),
    listarUsuarios: (...a) => listarUsuariosMock(...a),
    listarPermissoes: (...a) => listarPermissoesMock(...a),
    salvarPermissao: (...a) => salvarPermissaoMock(...a),
    removerPermissao: vi.fn(),
  };
});

vi.mock("@/lib/AuthContext", () => ({
  useAuth: () => ({ clienteId: "c1", user: { id: "u-admin" } }),
}));

vi.mock("sonner", () => ({
  toast: { error: (...a) => toastErrorMock(...a), success: vi.fn(), info: vi.fn(), message: vi.fn() },
  Toaster: () => null,
}));

const USUARIO = { id: "u1", email: "user@test.com", full_name: "User Test" };
const PERMISSAO = {
  id: "p1",
  user_email: "user@test.com",
  user_nome: "User Test",
  modulos_permitidos: ["administracao"],
  permissoes_telas: [],
  mobile_menu_ids: [],
  is_admin: false,
  mapa_geral_permissoes: {},
};

const renderPermissoes = async () => {
  const { default: Permissoes } = await import("@/pages/Permissoes");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(
      <QueryClientProvider client={qc}>
        <Permissoes />
      </QueryClientProvider>,
    );
  });
};

/** O botão de criar desta tela leva o rótulo "Permissões" (`createLabel`). */
const botaoNovo = () => screen.getAllByRole("button", { name: /^permissões$/i })[0];

beforeEach(() => {
  cleanup();
  localStorage.clear();
  listarUsuariosMock.mockReset();
  listarPermissoesMock.mockReset();
  salvarPermissaoMock.mockReset();
  toastErrorMock.mockReset();
  listarUsuariosMock.mockResolvedValue([USUARIO]);
  salvarPermissaoMock.mockResolvedValue(PERMISSAO);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

describe("D-PROD-539 — lista de permissões carregando", () => {
  it("com a lista ainda chegando, Novo não abre a ficha", async () => {
    listarPermissoesMock.mockReturnValue(new Promise(() => {}));
    await renderPermissoes();
    await waitFor(() => expect(listarPermissoesMock).toHaveBeenCalled());
    await act(async () => {
      fireEvent.click(botaoNovo());
    });
    expect(toastErrorMock).toHaveBeenCalledWith(expect.stringMatching(/carregando/i));
    expect(screen.queryByRole("button", { name: /salvar permissões/i })).toBeNull();
  });
});

describe("D-PROD-539 — erro ao ler as permissões", () => {
  it("mostra a mensagem com Tentar novamente e bloqueia a ficha até a leitura voltar", async () => {
    listarPermissoesMock.mockRejectedValueOnce(new Error("rede"));
    listarPermissoesMock.mockResolvedValue([PERMISSAO]);
    await renderPermissoes();

    expect(await screen.findByText(/não foi possível carregar as permissões/i)).toBeTruthy();
    await act(async () => {
      fireEvent.click(botaoNovo());
    });
    expect(toastErrorMock).toHaveBeenCalledWith(expect.stringMatching(/tentar novamente/i));
    expect(screen.queryByRole("button", { name: /salvar permissões/i })).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /tentar novamente/i }));
    });
    await waitFor(() => expect(screen.queryByText(/não foi possível carregar as permissões/i)).toBeNull());
    expect(listarPermissoesMock).toHaveBeenCalledTimes(2);

    toastErrorMock.mockReset();
    await act(async () => {
      fireEvent.click(botaoNovo());
    });
    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: /salvar permissões/i })).toBeTruthy();
  });
});

describe("D-PROD-539 — lista lida: Salvar atualiza a permissão existente", () => {
  it("a ficha aberta da linha manda ao serviço a lista com a permissão já gravada", async () => {
    listarPermissoesMock.mockResolvedValue([PERMISSAO]);
    await renderPermissoes();
    const celula = await screen.findByText("user@test.com");
    await act(async () => {
      fireEvent.doubleClick(celula);
    });
    const salvar = await screen.findByRole("button", { name: /salvar permissões/i });
    await act(async () => {
      fireEvent.click(salvar);
    });
    await waitFor(() => expect(salvarPermissaoMock).toHaveBeenCalledTimes(1));
    const [{ dados, permissoes }] = salvarPermissaoMock.mock.calls[0];
    expect(dados.user_email).toBe("user@test.com");
    expect(dados.modulos_permitidos).toEqual(["administracao"]);
    expect(permissoes).toEqual([PERMISSAO]);
  });
});

describe("D-PROD-539 — código da tela", () => {
  it("a tela lê o estado da consulta de permissões e não cita o provedor antigo", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/pages/Permissoes.jsx", "utf8");
    expect(src).toMatch(/permissoesStatus === "success"/);
    expect(src).toMatch(/refetchPermissoes/);
    expect(src.toLowerCase()).not.toContain("base44");
  });
});
