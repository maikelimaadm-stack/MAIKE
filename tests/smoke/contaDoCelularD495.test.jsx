/**
 * D-PROD-495 — a conta e a troca de empresa no celular, com o `Layout` montado (o proprietário: "quando eu clico no
 * meu usuário, abre o POP de configuração […] Essas coisas tem que ser tudo padrão").
 *   C1: tocar no usuário abre a folha "Conta": quem está na conta, as linhas em grupos, o tema com ✓ e o Sair.
 *   C2: "Trocar empresa" abre a lista de empresas inteira, com ✓ na atual; escolher troca a empresa.
 *   C3: o título do cabeçalho se toca e abre a mesma lista.
 *   C4: escolher um tema na folha troca o tema e fecha a folha.
 *   C5: no computador a folha não existe: o menu de sempre, preso ao botão.
 */
import { menuDoTopo } from "@/lib/nativo/topoNativoIos";
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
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

async function montar() {
  const { default: Layout } = await import("@/Layout");
  const { AuthProvider } = await import("@/lib/AuthContext");
  const { BootSplashProvider } = await import("@/lib/bootSplashContext");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    render(
      <MemoryRouter initialEntries={["/cadastrolotes"]}>
        <QueryClientProvider client={client}>
          <AuthProvider>
            <BootSplashProvider>
              <Routes>
                <Route
                  path="*"
                  element={
                    <Layout currentPageName="CadastroLotes">
                      <div data-testid="pagina">lotes</div>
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

/** A folha aberta com este nome. */
const folha = (/** @type {string} */ nome) => /** @type {HTMLElement | null} */ (document.querySelector(`.mk-sheet[aria-label="${nome}"]`));

beforeEach(() => {
  cleanup();
  estado.largura = 390;
  localStorage.clear();
  localStorage.setItem("empresa_selecionada_id", "e1");
  document.documentElement.removeAttribute("data-tema");
  window.matchMedia = /** @type {any} */ (
    vi.fn().mockImplementation((/** @type {string} */ q) => {
      const max = /max-width:\s*(\d+)px/.exec(q);
      const min = /min-width:\s*(\d+)px/.exec(q);
      const casa = (!max || estado.largura <= Number(max[1])) && (!min || estado.largura >= Number(min[1])) && Boolean(max || min);
      return { matches: casa, media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} };
    })
  );
});
afterEach(() => cleanup());

describe("D-PROD-495 — a conta no celular", () => {
  it("C1: tocar no usuário abre a folha 'Conta', no modelo das folhas de menu", async () => {
    await montar();
    const botao = await screen.findByTestId("botao-da-conta");
    expect(botao.getAttribute("aria-haspopup")).toBe("dialog");
    // D-PROD-506: no iPhone a barra do sistema abre o pop-up da conta; aqui (site) abre a folha
    expect(botao.getAttribute("data-topo-menu")).toBe("conta");
    // a barra do sistema não mostra o título do menu: quem está na conta vai como a seção em linha que o abre
    const doSistema = menuDoTopo("conta");
    expect(doSistema?.itens).toHaveLength(1);
    expect(doSistema?.itens[0]).toMatchObject({ emLinha: true });
    expect(doSistema?.itens[0].titulo).toBeTruthy();
    expect(doSistema?.itens[0].filhos?.some((i) => i.id === "sair" || i.filhos?.some((f) => f.id === "sair"))).toBe(true);
    expect(screen.queryByTestId("folha-da-conta")).toBeNull();
    await clicar(botao);

    const conta = /** @type {HTMLElement} */ (folha("Conta"));
    expect(conta.classList.contains("mk-fm-folha")).toBe(true);
    const menu = screen.getByTestId("folha-da-conta");
    // quem está na conta, em cima
    expect(conta.querySelector(".mk-fm__quem-nome")?.textContent).toBeTruthy();
    // as linhas, em grupos: a empresa atual à direita, com a setinha
    await waitFor(() => expect(within(menu).getByRole("menuitem", { name: /Trocar empresa/ })).toBeTruthy());
    const empresa = within(menu).getByRole("menuitem", { name: /Trocar empresa/ });
    expect(empresa.querySelector(".mk-fm__valor")?.textContent).toBe("Retiro");
    expect(empresa.querySelector(".mk-fm__seta")).not.toBeNull();
    expect(within(menu).getByRole("menuitem", { name: /Sincronização/ })).toBeTruthy();
    // o tema: três escolhas, uma com ✓
    expect(within(menu).getByText("Tema")).toBeTruthy();
    const temas = within(menu).getAllByRole("menuitemradio");
    expect(temas.map((t) => t.textContent)).toEqual(["Sistema", "Claro", "Escuro"]);
    expect(temas.filter((t) => t.getAttribute("aria-checked") === "true")).toHaveLength(1);
    // o Sair, sozinho no último grupo, em vermelho
    const sair = within(menu).getByRole("menuitem", { name: "Sair" });
    expect(sair.classList.contains("is-destrutivo")).toBe(true);
    expect(sair.closest(".mk-fm__grupo")?.querySelectorAll(".mk-fm__linha")).toHaveLength(1);
    // o ✕ fecha (a folha desce e sai)
    await clicar(within(conta).getByRole("button", { name: /Fechar/ }));
    await waitFor(() => expect(screen.queryByTestId("folha-da-conta")).toBeNull());
  });

  it("C1b: a folha traz 'Privacidade e ajuda' com os links legais, e escolher navega para a rota; o iPhone recebe os mesmos itens", async () => {
    await montar();
    const doSistema = menuDoTopo("conta");
    // No iPhone a lista da conta fica dentro da seção em linha "quem" (grupo-quem).
    const doGrupo = doSistema?.itens.flatMap((i) => [i, ...(i.filhos ?? [])]) ?? [];
    const secao = doGrupo.find((i) => i.id === "grupo-ajuda");
    expect(secao).toMatchObject({ emLinha: true, titulo: "Privacidade e ajuda" });
    expect(secao?.filhos?.map((f) => f.id)).toEqual(["legal:privacidade", "legal:termos", "legal:suporte", "legal:excluir-conta"]);
    await clicar(await screen.findByTestId("botao-da-conta"));
    const menu = screen.getByTestId("folha-da-conta");
    for (const nome of ["Política de Privacidade", "Termos de Uso", "Suporte", "Excluir conta"]) {
      expect(within(menu).getByRole("menuitem", { name: nome })).toBeTruthy();
    }
    await clicar(within(menu).getByRole("menuitem", { name: "Excluir conta" }));
    expect(screen.queryByTestId("folha-da-conta")).toBeNull();
  });

  it("C2: 'Trocar empresa' abre a lista de empresas inteira, com ✓ na atual; escolher troca a empresa", async () => {
    await montar();
    await clicar(await screen.findByTestId("botao-da-conta"));
    const menu = screen.getByTestId("folha-da-conta");
    await waitFor(() => expect(within(menu).getByRole("menuitem", { name: /Trocar empresa/ })).toBeTruthy());
    await clicar(within(menu).getByRole("menuitem", { name: /Trocar empresa/ }));

    expect(screen.queryByTestId("folha-da-conta")).toBeNull();
    const lista = /** @type {HTMLElement} */ (folha("Trocar empresa"));
    expect(lista.getAttribute("data-detent")).toBe("medium");
    const linhas = [...lista.querySelectorAll("button")].filter((b) => /Retiro|Fazenda Boa Vista/.test(b.textContent || ""));
    expect(linhas).toHaveLength(2);
    await clicar(/** @type {Element} */ (linhas.find((b) => /Fazenda Boa Vista/.test(b.textContent || ""))));
    expect(localStorage.getItem("empresa_selecionada_id")).toBe("e2");
    expect(folha("Trocar empresa")).toBeNull();
  });

  it("C3: o título do cabeçalho se toca e abre a mesma lista de empresas", async () => {
    await montar();
    await screen.findByTestId("botao-da-conta");
    const titulo = /** @type {HTMLElement} */ (document.querySelector(".mk-mhdr .mk-mhdr__main"));
    await waitFor(() => expect(titulo.hasAttribute("data-topo-toque")).toBe(true));
    expect(titulo.hasAttribute("data-topo-menu")).toBe(false);
    await clicar(titulo);
    expect(folha("Trocar empresa")?.getAttribute("data-detent")).toBe("medium");
  });

  it("C4: escolher um tema na folha troca o tema e fecha a folha", async () => {
    await montar();
    await clicar(await screen.findByTestId("botao-da-conta"));
    const menu = screen.getByTestId("folha-da-conta");
    await clicar(within(menu).getByRole("menuitemradio", { name: "Escuro" }));
    expect(document.documentElement.getAttribute("data-tema")).toBe("escuro");
    expect(screen.queryByTestId("folha-da-conta")).toBeNull();
    // aberta de novo, o ✓ está no Escuro
    await clicar(screen.getByTestId("botao-da-conta"));
    expect(within(screen.getByTestId("folha-da-conta")).getByRole("menuitemradio", { name: "Escuro" }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("D-PROD-495 — a conta no computador", () => {
  it("C5: o botão do usuário abre o menu de sempre, preso a ele; o botão da folha só existe no cabeçalho do celular", async () => {
    estado.largura = 1366;
    await montar();
    // o botão da folha mora no cabeçalho do celular (escondido no computador pela folha de estilos)
    expect((await screen.findByTestId("botao-da-conta")).closest(".mk-mhdr")).not.toBeNull();
    const doComputador = /** @type {HTMLElement} */ (
      [...document.querySelectorAll("button[aria-haspopup='menu']")].find((b) => !b.closest(".mk-mhdr") && b.querySelector(".rounded-full"))
    );
    expect(doComputador).toBeTruthy();
    await act(async () => {
      fireEvent(doComputador, new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(screen.getByTestId("seletor-tema")).toBeTruthy();
    expect(screen.queryByTestId("folha-da-conta")).toBeNull();
  });
});
