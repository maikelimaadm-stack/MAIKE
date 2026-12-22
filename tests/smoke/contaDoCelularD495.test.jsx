/**
 * D-PROD-495 — a conta e a troca de empresa no celular, com o `Layout` montado (o proprietário: "quando eu clico no
 * meu usuário, abre o POP de configuração […] Essas coisas tem que ser tudo padrão").
 *   C1: tocar no usuário abre a folha "Conta": quem está na conta, as linhas em grupos, o tema com ✓ e o Sair.
 *   C2 (D-PROD-564): "Trocar empresa" abre um menu suspenso preso à linha, com ✓ na atual; escolher troca a empresa.
 *   C3: o título do cabeçalho se toca e abre a mesma lista.
 *   C4 (D-PROD-564): "Tema" abre um menu suspenso preso à linha; escolher troca o tema e a folha fica aberta.
 *   C5: no computador a folha não existe: o menu de sempre, preso ao botão.
 *   C6 (D-PROD-521): a folha da conta tem a pesquisa no alto, que filtra as linhas pelo nome, e o "Concluído".
 * D-PROD-521: no iPhone a conta também abre a folha da página (sem o pop-up do sistema da D-PROD-506).
 * D-PROD-529 (modelo A): o perfil no alto é uma linha que leva à Minha conta; "Sistema" e "Ajuda" em grupos, com os
 * ícones de uma cor só; o Tema é uma linha com o tema atual, que abre a escolha; o Sair fica no meio do último cartão.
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
    // D-PROD-521: no iPhone também abre a folha da página — o botão não leva menu do sistema e nada é registrado
    expect(botao.hasAttribute("data-topo-menu")).toBe(false);
    expect(botao.getAttribute("data-topo-simbolo")).toBe("person.crop.circle");
    expect(menuDoTopo("conta")).toBeNull();
    expect(screen.queryByTestId("folha-da-conta")).toBeNull();
    await clicar(botao);

    const conta = /** @type {HTMLElement} */ (folha("Conta"));
    expect(conta.classList.contains("mk-fm-folha")).toBe(true);
    const menu = screen.getByTestId("folha-da-conta");
    // D-PROD-529: quem está na conta, em cima, numa linha só dela que leva à Minha conta
    const perfil = /** @type {HTMLElement} */ (menu.querySelector('[data-item="minha-conta"]'));
    expect(perfil.classList.contains("is-perfil")).toBe(true);
    expect(perfil.querySelector(".mk-fm__avatar")?.textContent).toBeTruthy();
    expect(perfil.querySelector(".mk-fm__sub")?.textContent).toBe("Minha conta e organização");
    expect(perfil.closest(".mk-fm__grupo")?.querySelectorAll(".mk-fm__linha")).toHaveLength(1);
    // as linhas, em grupos: a empresa atual à direita, com a setinha
    await waitFor(() => expect(within(menu).getByRole("menuitem", { name: /Trocar empresa/ })).toBeTruthy());
    const empresa = within(menu).getByRole("menuitem", { name: /Trocar empresa/ });
    expect(empresa.querySelector(".mk-fm__valor")?.textContent).toBe("Retiro");
    // D-PROD-564: a linha abre um menu suspenso (a seta de subir e descer), não outra folha
    expect(empresa.querySelector(".mk-fm__seta--suspenso")).not.toBeNull();
    expect(empresa.getAttribute("aria-haspopup")).toBe("menu");
    // D-PROD-529/563: "Sistema" com a sincronização e o tema (o tema atual à direita); as Configurações Gerais
    // ficam no módulo Administração
    const sistema = /** @type {HTMLElement} */ (menu.querySelector('.mk-fm__secao[aria-label="Sistema"]'));
    expect([...sistema.querySelectorAll(".mk-fm__linha")].map((b) => b.getAttribute("data-item"))).toEqual(["sincronizacao", "tema"]);
    expect(within(menu).queryByRole("menuitem", { name: /Configurações Gerais/ })).toBeNull();
    const linhaTema = within(menu).getByRole("menuitem", { name: /Tema/ });
    expect(linhaTema.querySelector(".mk-fm__valor")?.textContent).toBe("Sistema");
    expect(linhaTema.querySelector(".mk-fm__seta--suspenso")).not.toBeNull();
    expect(within(menu).queryAllByRole("menuitemradio")).toHaveLength(0);
    // os ícones são de uma cor só: nenhum traz cor própria
    for (const icone of menu.querySelectorAll(".mk-fm__icone")) expect(/** @type {HTMLElement} */ (icone).getAttribute("style")).toBeNull();
    // o Sair, sozinho no último grupo, em vermelho, no meio e sem ícone
    const sair = within(menu).getByRole("menuitem", { name: "Sair" });
    expect(sair.classList.contains("is-destrutivo")).toBe(true);
    expect(sair.classList.contains("is-centro")).toBe(true);
    expect(sair.querySelector(".mk-fm__icone")).toBeNull();
    expect(sair.closest(".mk-fm__grupo")?.querySelectorAll(".mk-fm__linha")).toHaveLength(1);
    // D-PROD-521: o cabeçalho é o modelo único — título à esquerda e "Concluído" à direita, no lugar do ✕
    expect(conta.querySelector(".mk-sheet__head--concluir .mk-sheet__title")?.textContent).toBe("Conta");
    expect(within(conta).queryByRole("button", { name: /Fechar/ })).toBeNull();
    // o "Concluído" fecha (a folha desce e sai)
    await clicar(within(conta).getByTestId("folha-concluido"));
    await waitFor(() => expect(screen.queryByTestId("folha-da-conta")).toBeNull());
  });

  it("C1b: a folha traz 'Ajuda' com os links legais, e escolher abre a página pública (D-PROD-537); o iPhone abre a mesma folha", async () => {
    const abrir = vi.spyOn(window, "open").mockImplementation(() => null);
    await montar();
    // D-PROD-521: o iPhone não recebe mais a lista por um menu do sistema — abre esta mesma folha
    expect(menuDoTopo("conta")).toBeNull();
    await clicar(await screen.findByTestId("botao-da-conta"));
    const menu = screen.getByTestId("folha-da-conta");
    const secao = /** @type {HTMLElement} */ (menu.querySelector('.mk-fm__secao[aria-label="Ajuda"]'));
    expect(secao).not.toBeNull();
    expect([...secao.querySelectorAll(".mk-fm__linha")].map((b) => b.getAttribute("data-item"))).toEqual([
      "legal:privacidade",
      "legal:termos",
      "legal:suporte",
    ]);
    for (const nome of ["Política de Privacidade", "Termos de Uso", "Suporte"]) {
      const linha = within(menu).getByRole("menuitem", { name: nome });
      expect(linha.querySelector(".mk-fm__icone svg")).not.toBeNull();
    }
    // D-PROD-529: excluir a conta fica dentro da Minha conta
    expect(within(menu).queryByRole("menuitem", { name: "Excluir conta" })).toBeNull();
    // D-PROD-537: no site a página pública abre numa aba própria, e a folha fica aberta (fechar a página volta a ela)
    // D-PROD-563: a aba tem nome fixo e é reaproveitada a cada clique
    await clicar(within(menu).getByRole("menuitem", { name: "Suporte" }));
    expect(abrir).toHaveBeenCalledWith(`${window.location.origin}/suporte`, "mak-paginas-legais");
    expect(screen.getByTestId("folha-da-conta")).toBeTruthy();
    expect(screen.queryByTestId("pagina")).toBeTruthy();
    abrir.mockRestore();
  });

  it("C2: 'Trocar empresa' abre um menu suspenso preso à linha, com ✓ na atual; escolher troca a empresa", async () => {
    await montar();
    await clicar(await screen.findByTestId("botao-da-conta"));
    const menu = screen.getByTestId("folha-da-conta");
    await waitFor(() => expect(within(menu).getByRole("menuitem", { name: /Trocar empresa/ })).toBeTruthy());
    const linha = within(menu).getByRole("menuitem", { name: /Trocar empresa/ });
    await clicar(linha);

    // a folha da conta fica aberta e nenhuma outra folha abre
    expect(screen.getByTestId("folha-da-conta")).toBeTruthy();
    expect(folha("Trocar empresa")).toBeNull();
    expect(linha.getAttribute("aria-expanded")).toBe("true");
    const suspenso = await screen.findByTestId("suspenso-empresa");
    const opcoes = within(suspenso).getAllByRole("menuitemradio");
    expect(opcoes.map((o) => o.textContent)).toEqual(["Retiro", "Fazenda Boa Vista"]);
    expect(opcoes.filter((o) => o.getAttribute("aria-checked") === "true").map((o) => o.textContent)).toEqual(["Retiro"]);
    await clicar(/** @type {Element} */ (opcoes.find((o) => /Fazenda Boa Vista/.test(o.textContent || ""))));
    expect(localStorage.getItem("empresa_selecionada_id")).toBe("e2");
    await waitFor(() => expect(screen.queryByTestId("suspenso-empresa")).toBeNull());
    // a linha mostra a empresa nova
    await waitFor(() =>
      expect(within(screen.getByTestId("folha-da-conta")).getByRole("menuitem", { name: /Trocar empresa/ }).querySelector(".mk-fm__valor")?.textContent).toBe(
        "Fazenda Boa Vista",
      ),
    );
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

  it("C4: a linha do Tema abre um menu suspenso; escolher troca o tema e a folha fica aberta", async () => {
    await montar();
    await clicar(await screen.findByTestId("botao-da-conta"));
    const menu = screen.getByTestId("folha-da-conta");
    await clicar(within(menu).getByRole("menuitem", { name: /Tema/ }));
    expect(screen.getByTestId("folha-da-conta")).toBeTruthy();
    const escolha = await screen.findByTestId("suspenso-tema");
    const temas = within(escolha).getAllByRole("menuitemradio");
    expect(temas.map((t) => t.textContent)).toEqual(["Sistema", "Claro", "Escuro"]);
    expect(temas.filter((t) => t.getAttribute("aria-checked") === "true")).toHaveLength(1);
    await clicar(within(escolha).getByRole("menuitemradio", { name: "Escuro" }));
    expect(document.documentElement.getAttribute("data-tema")).toBe("escuro");
    await waitFor(() => expect(screen.queryByTestId("suspenso-tema")).toBeNull());
    // a linha do Tema diz Escuro, com a folha ainda aberta
    expect(within(screen.getByTestId("folha-da-conta")).getByRole("menuitem", { name: /Tema/ }).querySelector(".mk-fm__valor")?.textContent).toBe("Escuro");
  });

  it("C4b: a linha do perfil leva à Minha conta", async () => {
    await montar();
    await clicar(await screen.findByTestId("botao-da-conta"));
    await clicar(/** @type {Element} */ (screen.getByTestId("folha-da-conta").querySelector('[data-item="minha-conta"]')));
    expect(screen.queryByTestId("folha-da-conta")).toBeNull();
  });
});

describe("D-PROD-521 — a pesquisa e o 'Concluído' da folha da conta", () => {
  it("C6: a pesquisa no alto filtra as linhas pelo nome (sem acento) e diz 'Nada encontrado.'", async () => {
    await montar();
    await clicar(await screen.findByTestId("botao-da-conta"));
    const conta = /** @type {HTMLElement} */ (folha("Conta"));
    const menu = screen.getByTestId("folha-da-conta");
    const campo = /** @type {HTMLInputElement} */ (within(menu).getByTestId("folha-pesquisa"));
    expect(campo.getAttribute("placeholder")).toBe("Pesquisar na conta");
    expect(campo.getAttribute("aria-label")).toBe("Pesquisar na conta");
    // a pesquisa vem antes de tudo, em cima de quem está na conta
    expect(menu.firstElementChild?.contains(campo)).toBe(true);
    expect(menu.querySelector('[data-item="minha-conta"]')).not.toBeNull();
    // com a pesquisa, a folha já abre grande
    expect(conta.getAttribute("data-detent")).toBe("large");

    // "politica" (sem acento) acha "Política de Privacidade" e só ela
    await act(async () => {
      fireEvent.change(campo, { target: { value: "politica" } });
    });
    expect([...menu.querySelectorAll(".mk-fm__linha")].map((b) => b.textContent)).toEqual(["Política de Privacidade"]);
    expect(menu.querySelector('[data-item="minha-conta"]')).toBeNull();
    expect(within(menu).queryByText("Nada encontrado.")).toBeNull();

    // nada casa
    await act(async () => {
      fireEvent.change(campo, { target: { value: "zzz-nada" } });
    });
    expect(menu.querySelectorAll(".mk-fm__linha")).toHaveLength(0);
    expect(within(menu).getByText("Nada encontrado.")).toBeTruthy();

    // limpar a pesquisa devolve tudo
    await act(async () => {
      fireEvent.change(campo, { target: { value: "" } });
    });
    expect(within(menu).getByRole("menuitem", { name: "Sair" })).toBeTruthy();
    expect(menu.querySelector('[data-item="minha-conta"]')).not.toBeNull();

    // D-PROD-529: "minha conta" acha a linha do perfil pelo texto de baixo
    await act(async () => {
      fireEvent.change(campo, { target: { value: "minha conta" } });
    });
    expect([...menu.querySelectorAll(".mk-fm__linha")].map((b) => b.getAttribute("data-item"))).toEqual(["minha-conta"]);

    // escolher uma linha achada pela pesquisa age como sempre: o Tema abre o menu suspenso dele (D-PROD-564)
    await act(async () => {
      fireEvent.change(campo, { target: { value: "tema" } });
    });
    await clicar(within(menu).getByRole("menuitem", { name: /Tema/ }));
    expect(screen.getByTestId("folha-da-conta")).toBeTruthy();
    expect(await screen.findByTestId("suspenso-tema")).toBeTruthy();
  });

  it("C6b: o 'Concluído' fecha a folha, e ao abrir de novo a pesquisa volta vazia", async () => {
    await montar();
    await clicar(await screen.findByTestId("botao-da-conta"));
    const campo = /** @type {HTMLInputElement} */ (screen.getByTestId("folha-pesquisa"));
    await act(async () => {
      fireEvent.change(campo, { target: { value: "sair" } });
    });
    const concluido = within(/** @type {HTMLElement} */ (folha("Conta"))).getByTestId("folha-concluido");
    expect(concluido.textContent).toBe("Concluído");
    await clicar(concluido);
    await waitFor(() => expect(screen.queryByTestId("folha-da-conta")).toBeNull());
    await clicar(screen.getByTestId("botao-da-conta"));
    expect(/** @type {HTMLInputElement} */ (screen.getByTestId("folha-pesquisa")).value).toBe("");
    expect(within(screen.getByTestId("folha-da-conta")).getByRole("menuitem", { name: /Trocar empresa/ })).toBeTruthy();
  });
});

describe("D-PROD-495 — a conta no computador", () => {
  it("C5: o botão do usuário abre o menu de sempre, preso a ele; o botão da folha só existe no cabeçalho do celular", async () => {
    estado.largura = 1366;
    await montar();
    // o botão da folha mora no cabeçalho do celular (escondido no computador pela folha de estilos)
    expect((await screen.findByTestId("botao-da-conta")).closest(".mk-mhdr")).not.toBeNull();
    // no pé do menu lateral, a inicial e o nome abrem o menu; o tema fica no submenu "Tema"
    const doComputador = /** @type {HTMLElement} */ (
      [...document.querySelectorAll("button[aria-haspopup='menu'][data-testid='menu-do-usuario']")].find((b) => !b.closest(".mk-mhdr"))
    );
    expect(doComputador).toBeTruthy();
    expect(doComputador.closest(".mk-ml__pe")).not.toBeNull();
    expect(doComputador.querySelector(".mk-avatar-conta")).not.toBeNull();
    await act(async () => {
      fireEvent(doComputador, new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    });
    await act(async () => {
      fireEvent.keyDown(screen.getByTestId("conta-tema"), { key: "ArrowRight" });
    });
    expect(await screen.findByTestId("seletor-tema")).toBeTruthy();
    expect(screen.queryByTestId("folha-da-conta")).toBeNull();
  });
});
