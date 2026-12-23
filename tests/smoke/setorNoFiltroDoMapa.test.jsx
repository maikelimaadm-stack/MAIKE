/**
 * Setores × Mapa Geral, que fica vivo por trás das outras telas (D-PROD-305):
 *  - G-11: o setor criado aparece no filtro do mapa sem recarregar o app;
 *  - F-19: inativar um setor com áreas ativas avisa quantas ficaram nele (ele sai dos filtros).
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const h = vi.hoisted(() => ({ setores: /** @type {any[]} */ ([]), areas: /** @type {any[]} */ ([]), aviso: vi.fn(), sucesso: vi.fn() }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ clienteId: "cli-1", user: { id: "u1" } }) }));
vi.mock("@/lib/maikeNotify", () => ({ notifyWarning: h.aviso, notifySuccess: h.sucesso, notifyError: vi.fn(), notifyInfo: vi.fn() }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/services/mapaService", () => ({
  listarSetoresAtivos: async () => h.setores.filter((s) => s.ativo),
  listarAreasAtivas: async () => h.areas,
}));
vi.mock("@/services/setorService", () => ({
  listarSetoresPagina: async () => ({ items: [...h.setores], next_cursor: null, has_more: false, total: h.setores.length, limit: 100 }),
  criarSetor: async (/** @type {any} */ d) => {
    const s = { ...d, id: "s2", ativo: true, empresa_id: "emp-1" };
    h.setores.push(s);
    return s;
  },
  atualizarSetor: async (/** @type {string} */ id, /** @type {any} */ d) => {
    h.setores = h.setores.map((s) => (s.id === id ? { ...s, ...d } : s));
    return h.setores.find((s) => s.id === id);
  },
  excluirSetor: vi.fn(),
}));

import useSetorAreas from "@/hooks/useSetorAreas";

const MapaVivo = () => <p data-testid="filtro-do-mapa">{useSetorAreas("emp-1").setores.map((s) => s.nome).join(",")}</p>;
const noFiltro = () => screen.getByTestId("filtro-do-mapa").textContent;

const abrir = async () => {
  const { default: Tela } = await import("@/pages/CadastroSetores");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  render(<QueryClientProvider client={client}><MapaVivo /><div data-testid="tela"><Tela /></div></QueryClientProvider>);
  await waitFor(() => expect(noFiltro()).toBe("RETIRO 1"));
};

beforeEach(() => {
  localStorage.clear();
  h.setores = [{ id: "s1", nome: "RETIRO 1", sigla: "R1", tipo: "Fazenda", endereco: "KM 1", cidade: "SINOP", estado: "MT", ativo: true, empresa_id: "emp-1" }];
  h.areas = [];
  h.aviso.mockClear();
  h.sucesso.mockClear();
});
afterEach(cleanup);

describe("Setores com o mapa aberto por trás", () => {
  it("o setor criado aparece no filtro do mapa", async () => {
    await abrir();
    fireEvent.click((await screen.findAllByRole("button", { name: "Novo" }))[0]);
    const form = await screen.findByTestId("b1-form-setor");
    [...form.querySelectorAll("input[type=text]")].forEach((c) => fireEvent.change(c, { target: { value: "7" } }));
    fireEvent.click([...form.querySelectorAll("button[role=combobox]")].at(-1));
    fireEvent.click((await screen.findAllByRole("option", { name: /MATO GROSSO|^MT/i }))[0]);
    await act(async () => { fireEvent.submit(form); });
    await waitFor(() => expect(noFiltro()).toContain("7"));
  });

  const inativar = async () => {
    await abrir();
    fireEvent.doubleClick(await within(screen.getByTestId("tela")).findByText("RETIRO 1"));
    fireEvent.click((await screen.findAllByRole("button", { name: "Editar" }))[0]);
    fireEvent.click(await screen.findByRole("switch", { name: "Setor ativo" }));
    await act(async () => { fireEvent.submit(screen.getByTestId("b1-form-setor")); });
    await waitFor(() => expect(noFiltro()).toBe(""));
  };

  it("inativado com áreas ativas: avisa quantas ficaram", async () => {
    h.areas = [{ id: "a1", setor_id: "s1" }, { id: "a2", setor_id: "s1" }, { id: "a3", setor_id: "s9" }];
    await inativar();
    await waitFor(() => expect(h.aviso).toHaveBeenCalled());
    expect(h.aviso.mock.calls[0][1]).toMatch(/^Setor inativado com 2 áreas ativas\./);
    expect(h.sucesso).not.toHaveBeenCalled();
  });

  it("inativado sem área: o aviso de sempre", async () => {
    await inativar();
    await waitFor(() => expect(h.sucesso).toHaveBeenCalledWith("Sucesso", "Setor atualizado"));
    expect(h.aviso).not.toHaveBeenCalled();
  });
});
