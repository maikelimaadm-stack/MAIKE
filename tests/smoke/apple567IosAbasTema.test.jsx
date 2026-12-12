/**
 * D-PROD-567 (item 4 do relatório 08) — a cor da aba ativa da barra de baixo do sistema segue o tema: ao trocar o
 * tema (o `data-tema` do <html>), a cor nova vai de novo ao sistema, com as mesmas abas, a mesma ativa e a mesma
 * visibilidade. Nenhuma cor muda: a cor certa já está no tema (`--ds-acento-texto`).
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  /** @type {Record<string, any>} */
  plugin: {},
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    getPlatform: () => "ios",
    isPluginAvailable: () => true,
  },
  registerPlugin: () => estado.plugin,
}));

import { abasParaOSistema } from "@/lib/nativo/abasNativasIos";
import { useAbasNativasIos } from "@/lib/nativo/useAbasNativasIos";

const ITENS = abasParaOSistema(
  [
    { id: "pec-mapa-geral", url: "MapaGeral", label: "Mapa" },
    { id: "pec-lotes", url: "CadastroLotes", label: "Entradas" },
  ],
  () => true,
);

function ancora() {
  const nav = document.createElement("nav");
  document.body.appendChild(nav);
  nav.getBoundingClientRect = () => /** @type {any} */ ({ left: 0, top: 770, width: 393, height: 82 });
  /** @type {any} */ (document).elementFromPoint = () => nav;
  return nav;
}

beforeEach(() => {
  estado.plugin.definirAbas = vi.fn(async () => ({ altura: 0 }));
  estado.plugin.marcarAba = vi.fn(async () => ({}));
  estado.plugin.mostrarAbas = vi.fn(async () => ({ altura: 83 }));
  estado.plugin.definirTema = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async () => ({ remove: vi.fn() }));
  document.documentElement.setAttribute("data-tema", "claro");
  document.documentElement.style.setProperty("--ds-acento-texto", "#15803D");
});

afterEach(() => {
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-tema");
  document.documentElement.style.removeProperty("--ds-acento-texto");
  delete (/** @type {any} */ (document).elementFromPoint);
});

describe("D-PROD-567 — cor da aba ativa ao trocar o tema", () => {
  it("TEMA-01 troca de tema: a cor nova vai de novo, com as mesmas abas, a ativa e a barra à vista", async () => {
    const ancoraRef = { current: ancora() };
    const props = { ligada: true, itens: ITENS, ativa: "pec-lotes", tema: "claro", ancoraRef, aoTocar: vi.fn() };
    const { result, rerender } = renderHook((/** @type {any} */ p) => useAbasNativasIos(p), { initialProps: props });
    await waitFor(() => expect(result.current).toBe(true));
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: true }));
    expect(estado.plugin.definirAbas).toHaveBeenCalledTimes(1);
    expect(estado.plugin.definirAbas.mock.calls[0][0]).toMatchObject({ cor: "#15803D" });

    await act(async () => {
      document.documentElement.style.setProperty("--ds-acento-texto", "#5AE67A");
      document.documentElement.setAttribute("data-tema", "escuro");
    });
    rerender({ ...props, tema: "escuro" });
    await waitFor(() => expect(estado.plugin.definirAbas).toHaveBeenCalledTimes(2));
    expect(estado.plugin.definirAbas.mock.calls[1][0]).toEqual({ itens: ITENS, ativa: "pec-lotes", cor: "#5AE67A", visivel: true });
    expect(estado.plugin.definirTema).toHaveBeenLastCalledWith({ tema: "escuro" });
  });

  it("TEMA-02 com \"sistema\", a troca do aparelho (o data-tema muda sozinho) também reenvia a cor", async () => {
    const ancoraRef = { current: ancora() };
    const { result } = renderHook((/** @type {any} */ p) => useAbasNativasIos(p), {
      initialProps: { ligada: true, itens: ITENS, ativa: "pec-mapa-geral", tema: "sistema", ancoraRef, aoTocar: vi.fn() },
    });
    await waitFor(() => expect(result.current).toBe(true));
    await waitFor(() => expect(estado.plugin.mostrarAbas).toHaveBeenLastCalledWith({ visivel: true }));
    await act(async () => {
      document.documentElement.style.setProperty("--ds-acento-texto", "#5AE67A");
      document.documentElement.setAttribute("data-tema", "escuro");
    });
    await waitFor(() => expect(estado.plugin.definirAbas).toHaveBeenCalledTimes(2));
    expect(estado.plugin.definirAbas.mock.calls[1][0]).toMatchObject({ ativa: "pec-mapa-geral", cor: "#5AE67A", visivel: true });
  });
});
