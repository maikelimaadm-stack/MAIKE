/**
 * D-PROD-548 — o voltar do cabeçalho do celular (e o deslizar da borda e o voltar do Android, que fazem o mesmo).
 * O proprietário: "as telas não voltam no lugar certo". A tela aberta pela lista de Módulos continua voltando para as
 * telas do módulo; a aberta de outro lugar (o menu do usuário, outra tela) volta para a tela de onde veio.
 *   V1: Minha conta pelo menu do usuário → voltar → a tela de antes.
 *   V2: sem tela anterior no app → voltar → Módulos.
 *   V3: endereço corrigido por redirecionamento (chave nova, posição 0 no histórico) → voltar → Módulos.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({ largura: 390 }));

vi.mock("@/apis/_core/nativeHttpClient.js", () => ({ nativeRequest: vi.fn(async () => []) }));
vi.mock("@/services/sessionService", async (importOriginal) => {
  const real = /** @type {Record<string, any>} */ (await importOriginal());
  const admin = { id: "u-smoke", login: "smoke", email: "smoke", nome: "Smoke", administrador_fazenda: true };
  return { ...real, getCurrentUser: async () => admin, getCachedUser: () => admin };
});
vi.mock("@/services/mapaCacheService", () => ({
  getMapaCachedData: () => Promise.resolve([]),
  refreshMapaCacheEntry: () => Promise.resolve([]),
  updateMapaCachedData: () => Promise.resolve([]),
  warmMapaCache: () => Promise.resolve(),
  CACHE_KEYS: [],
}));
vi.mock("@/services/empresaService", async (importOriginal) => {
  const real = /** @type {Record<string, any>} */ (await importOriginal());
  return {
    ...real,
    listEmpresas: async () => [
      { id: "e1", apelido: "Retiro", cidade: "Campo Grande", uf: "MS" },
      { id: "e2", nome: "Fazenda Boa Vista" },
    ],
  };
});

const clicar = (/** @type {Element} */ el) =>
  act(async () => {
    fireEvent.click(el);
  });


function OndeEstou() {
  const l = useLocation();
  return <span data-testid="onde">{l.pathname}</span>;
}

async function montar(/** @type {any[]} */ entradas) {
  const { default: Layout } = await import("@/Layout");
  const { AuthProvider } = await import("@/lib/AuthContext");
  const { BootSplashProvider } = await import("@/lib/bootSplashContext");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    render(
      <MemoryRouter initialEntries={entradas} initialIndex={entradas.length - 1}>
        <QueryClientProvider client={client}>
          <AuthProvider>
            <BootSplashProvider>
              <Routes>
                <Route
                  path="*"
                  element={
                    <Layout currentPageName="CadastroLotes">
                      <OndeEstou />
                    </Layout>
                  }
                />
              </Routes>
            </BootSplashProvider>
          </AuthProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
  });
}

const voltar = () => /** @type {HTMLElement} */ (document.querySelector(".mk-mhdr__back"));

beforeEach(() => {
  cleanup();
  estado.largura = 390;
  localStorage.clear();
  localStorage.setItem("empresa_selecionada_id", "e1");
  window.matchMedia = /** @type {any} */ (
    vi.fn().mockImplementation((/** @type {string} */ q) => {
      const max = /max-width:\s*(\d+)px/.exec(q);
      const min = /min-width:\s*(\d+)px/.exec(q);
      const casa = (!max || estado.largura <= Number(max[1])) && (!min || estado.largura >= Number(min[1])) && Boolean(max || min);
      return { matches: casa, media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} };
    })
  );
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "");
});

describe("D-PROD-548 — o voltar leva para a tela de onde a pessoa veio", () => {
  it("V1: a Minha conta aberta pelo menu do usuário volta para a tela de antes, não para os Módulos", async () => {
    await montar(["/cadastrolotes"]);
    await clicar(await screen.findByTestId("botao-da-conta"));
    await clicar(/** @type {Element} */ (screen.getByTestId("folha-da-conta").querySelector('[data-item="minha-conta"]')));
    await waitFor(() => expect(screen.getByTestId("onde").textContent?.toLowerCase()).toBe("/minhaconta"));
    await clicar(voltar());
    await waitFor(() => expect(screen.getByTestId("onde").textContent).toBe("/cadastrolotes"));
    expect(document.querySelector(".mk-mods__row")).toBeNull();
  });

  it("V2: sem tela anterior no app, o voltar abre os Módulos como antes", async () => {
    await montar(["/minhaconta"]);
    await waitFor(() => expect(voltar()).not.toBeNull());
    await clicar(voltar());
    expect(screen.getByTestId("onde").textContent).toBe("/minhaconta");
    await waitFor(() => expect(document.querySelector(".mk-mods__row")).not.toBeNull());
  });

  it("V3: aberta direto com o endereço corrigido por redirecionamento, o voltar abre os Módulos", async () => {
    window.history.replaceState({ idx: 0, key: "corrigida" }, "");
    await montar([{ pathname: "/minhaconta", key: "corrigida" }]);
    await waitFor(() => expect(voltar()).not.toBeNull());
    await clicar(voltar());
    expect(screen.getByTestId("onde").textContent).toBe("/minhaconta");
    await waitFor(() => expect(document.querySelector(".mk-mods__row")).not.toBeNull());
  });
});
