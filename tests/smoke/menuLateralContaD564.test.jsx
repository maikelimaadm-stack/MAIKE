/**
 * D-PROD-564 — menu lateral do computador, a conta (celular e computador) e os ícones das gestões.
 * O proprietário: "nos meus modelos mobile você precisa organizar da forma que falamos e também o menu lateral a
 * mesma coisa, já aproveite e faça uma reorganização dos menus, ícones melhores das minhas gestões, e a parte de conta".
 *
 *   L1: o menu lateral mostra os módulos (ícone, nome, setinha) que abrem e fecham; o módulo da tela aberta começa
 *       aberto, com a tela marcada; as telas vêm em grupos ("Rotina", "Cadastros"); cada link passa por aoClicarMenu.
 *   L2: o botão do pé recolhe o menu num trilho de ícones (nome no title) e guarda a escolha em 'menu_oculto'.
 *   L3: no Layout, o menu lateral substitui o menu de cima (sem o olho) e mostra só o que as permissões liberam.
 *       A empresa e o nome da tela ficam no topo; a conta, no pé do menu lateral.
 *   C1: a folha da conta do celular não tem Configurações Gerais; Trocar empresa e Tema abrem menus suspensos.
 *   D1: o menu do avatar do computador: nome e e-mail, Minha conta, Trocar empresa (submenu com ✓), Sincronização,
 *       Tema e Ajuda (submenus), Sair em vermelho; sem Configurações Gerais.
 *   I1: ícones únicos nos módulos (D-PROD-565: telas só com texto); o nome no menu é o do componente da biblioteca.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as lucide from "lucide-react";
import { DEFAULT_MENU, flattenMenuPages, gruposDeTelas } from "@/lib/menuConfig";
import NavegacaoLateral from "@/components/navigation/NavegacaoLateral";
import { ICONE_MODULO } from "@/components/navigation/MobileModulesView";
import { nomeDoIcone } from "@/lib/icones/iconesDoSistema";
import IconeGado from "@/lib/icones/IconeGado";

const estado = vi.hoisted(() => ({ largura: 390 }));

vi.mock("@/apis/_core/nativeHttpClient.js", () => ({ nativeRequest: vi.fn(async () => []) }));
vi.mock("@/services/sessionService", async (importOriginal) => {
  const real = /** @type {Record<string, any>} */ (await importOriginal());
  const admin = { id: "u-smoke", login: "smoke", email: "smoke@fazenda", nome: "Smoke", full_name: "Smoke Teste", administrador_fazenda: true };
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
      { id: "e1", apelido: "Retiro" },
      { id: "e2", nome: "Fazenda Boa Vista" },
    ],
  };
});

const clicar = (/** @type {Element} */ el) =>
  act(async () => {
    fireEvent.click(el);
  });
const tecla = (/** @type {Element} */ el, /** @type {string} */ key) =>
  act(async () => {
    fireEvent.keyDown(el, { key });
  });

async function montarLayout(pagina = "CadastroLotes") {
  const { default: Layout } = await import("@/Layout");
  const { AuthProvider } = await import("@/lib/AuthContext");
  const { BootSplashProvider } = await import("@/lib/bootSplashContext");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[`/${pagina.toLowerCase()}`]}>
        <QueryClientProvider client={client}>
          <AuthProvider>
            <BootSplashProvider>
              <Routes>
                <Route
                  path="*"
                  element={
                    <Layout currentPageName={pagina}>
                      <div data-testid="pagina">tela</div>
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

/** @param {Partial<React.ComponentProps<typeof NavegacaoLateral>>} props */
function montarMenu(props = {}) {
  const aoClicarMenu = vi.fn();
  const aoRecolher = vi.fn();
  const aoBuscar = vi.fn();
  const utils = render(
    <MemoryRouter>
      <NavegacaoLateral
        menuItems={DEFAULT_MENU}
        paginaAtualUrl="LancarAtividade"
        moduloAtualId="manejo"
        naInicio={false}
        urlInicio="/inicio"
        recolhido={false}
        aoRecolher={aoRecolher}
        aoBuscar={aoBuscar}
        aoClicarMenu={aoClicarMenu}
        {...props}
      />
    </MemoryRouter>,
  );
  return { ...utils, aoClicarMenu, aoRecolher, aoBuscar };
}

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

describe("D-PROD-564 — menu lateral do computador", () => {
  it("L1: módulos que abrem e fecham, com ícone; o da tela aberta começa aberto, com a tela marcada e em grupos", async () => {
    const { aoClicarMenu, aoBuscar } = montarMenu();
    const nav = screen.getByRole("navigation", { name: "Menu lateral" });
    const grupos = [...nav.querySelectorAll("button.mk-ml__grupo")];
    expect(grupos.map((b) => b.getAttribute("data-modulo"))).toEqual(DEFAULT_MENU.map((m) => m.id));
    for (const botao of grupos) {
      expect(botao.querySelector("svg"), botao.getAttribute("data-modulo") || "").not.toBeNull();
      expect(botao.querySelector(".mk-ml__chev")).not.toBeNull();
    }
    // só o módulo da tela aberta começa aberto
    const manejo = /** @type {HTMLElement} */ (nav.querySelector('[data-modulo="manejo"]'));
    expect(manejo.getAttribute("aria-expanded")).toBe("true");
    expect(grupos.filter((b) => b.getAttribute("aria-expanded") === "true")).toHaveLength(1);
    expect([...nav.querySelectorAll(".mk-ml__telas:not([hidden])")].map((t) => t.id)).toEqual(["mk-ml-manejo"]);
    // a tela aberta marcada; as telas do Manejo em "Rotina" e "Cadastros", Rotina primeiro
    const telas = /** @type {HTMLElement} */ (document.getElementById("mk-ml-manejo"));
    const ativa = /** @type {HTMLElement} */ (telas.querySelector('[aria-current="page"]'));
    expect(ativa.textContent).toBe("Atividades");
    expect(ativa.getAttribute("data-active")).toBe("true");
    expect([...telas.querySelectorAll('[role="group"]')].map((g) => g.getAttribute("aria-label"))).toEqual(["Rotina", "Cadastros"]);
    const rotina = /** @type {HTMLElement} */ (telas.querySelector('[role="group"][aria-label="Rotina"]'));
    expect([...rotina.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Entrada de animais", "Atividades", "Planejamento", "Bebedouros"]);
    for (const link of telas.querySelectorAll("a")) expect(link.querySelector("svg")).toBeNull(); // D-PROD-565: tela só com texto
    // abrir e fechar
    const mapa = /** @type {HTMLElement} */ (nav.querySelector('[data-modulo="mapa"]'));
    await clicar(mapa);
    expect(mapa.getAttribute("aria-expanded")).toBe("true");
    expect(within(/** @type {HTMLElement} */ (document.getElementById("mk-ml-mapa"))).getByRole("link", { name: "Mapa Geral" })).toBeTruthy();
    await clicar(mapa);
    expect(mapa.getAttribute("aria-expanded")).toBe("false");
    expect(/** @type {HTMLElement} */ (document.getElementById("mk-ml-mapa")).hidden).toBe(true);
    expect(within(nav).queryByRole("link", { name: "Mapa Geral" })).toBeNull();
    // todo link passa pela trava do Layout
    await clicar(within(telas).getByRole("link", { name: "Setores" }));
    expect(aoClicarMenu).toHaveBeenCalledWith(expect.anything(), "/cadastrosetores");
    // Início e Buscar telas
    expect(within(nav).getByRole("link", { name: "Início" })).toBeTruthy();
    await clicar(screen.getByTestId("menu-lateral-buscar"));
    expect(aoBuscar).toHaveBeenCalled();
  });

  it("L2: recolhido, vira trilho de ícones (nome no title), sem as telas abertas; o botão do pé alterna", async () => {
    const { aoRecolher, unmount } = montarMenu();
    expect(screen.getByTestId("menu-lateral").getAttribute("data-recolhido")).toBe("false");
    const recolher = screen.getByTestId("menu-lateral-recolher");
    expect(recolher.getAttribute("aria-label")).toBe("Recolher menu lateral");
    await clicar(recolher);
    expect(aoRecolher).toHaveBeenCalledTimes(1);
    unmount();

    montarMenu({ recolhido: true });
    const lateral = screen.getByTestId("menu-lateral");
    expect(lateral.getAttribute("data-recolhido")).toBe("true");
    expect(lateral.classList.contains("mk-ml--recolhido")).toBe(true);
    expect(screen.getByTestId("menu-lateral-recolher").getAttribute("aria-label")).toBe("Expandir menu lateral");
    const grupos = [...lateral.querySelectorAll("button.mk-ml__grupo")];
    expect(grupos).toHaveLength(DEFAULT_MENU.length);
    for (const botao of grupos) {
      expect(botao.getAttribute("title")).toBeTruthy();
      expect(botao.querySelector("svg")).not.toBeNull();
      // recolhido, o módulo não abre no lugar: abre um menu ao lado
      expect(botao.getAttribute("aria-haspopup")).toBe("menu");
      expect(botao.querySelector(".mk-ml__chev")).toBeNull();
    }
    expect(lateral.querySelector(".mk-ml__telas")).toBeNull();
    // o módulo recolhido abre as telas num menu ao lado
    const manejo = /** @type {HTMLElement} */ (lateral.querySelector('[data-modulo="manejo"]'));
    await tecla(manejo, "Enter");
    const flutuante = await screen.findByTestId("menu-lateral-flutuante-manejo");
    expect(within(flutuante).getByRole("menuitem", { name: "Entrada de animais" })).toBeTruthy();
  });

  it("L3: no Layout, o menu lateral no lugar do menu de cima, sem o olho; o recolher fica guardado", async () => {
    estado.largura = 1280;
    await montarLayout();
    const lateral = await screen.findByTestId("menu-lateral");
    expect(document.querySelector("nav.mk-topnav")).toBeNull();
    expect(screen.queryByRole("button", { name: /ocultar menu principal|mostrar menu principal/i })).toBeNull();
    // o administrador vê os seis módulos; a tela aberta (Entrada de animais) marcada
    await waitFor(() => expect(lateral.querySelectorAll("button.mk-ml__grupo")).toHaveLength(DEFAULT_MENU.length));
    expect(lateral.querySelector('[aria-current="page"]')?.textContent).toBe("Entrada de animais");
    // a empresa e a tela aberta no topo (um seletor só); a conta no pé do menu
    const topo = screen.getByTestId("topo-computador");
    expect(within(topo).getByTestId("topo-tela").textContent).toBe("Entrada de animais");
    expect(within(lateral).queryByRole("button", { name: /Trocar empresa/ })).toBeNull();
    const empresa = within(topo).getByTestId("topo-empresa");
    expect(empresa.textContent).toBe("Retiro");
    await tecla(empresa, "Enter");
    const lista = await screen.findByTestId("topo-empresas");
    expect(within(lista).getByRole("menuitemcheckbox", { name: "Retiro" }).getAttribute("aria-checked")).toBe("true");
    await clicar(within(lista).getByRole("menuitemcheckbox", { name: "Fazenda Boa Vista" }));
    await waitFor(() => expect(within(topo).getByTestId("topo-empresa").textContent).toBe("Fazenda Boa Vista"));
    expect(localStorage.getItem("empresa_selecionada_id")).toBe("e2");
    expect(lateral.querySelector(".mk-ml__pe [data-testid='menu-do-usuario']")).not.toBeNull();
    await clicar(screen.getByTestId("menu-lateral-recolher"));
    expect(localStorage.getItem("menu_oculto")).toBe("true");
    expect(lateral.getAttribute("data-recolhido")).toBe("true");
    await clicar(screen.getByTestId("menu-lateral-recolher"));
    expect(localStorage.getItem("menu_oculto")).toBe("false");
  });
});

describe("D-PROD-564 — a conta", () => {
  it("C1: a folha do celular sem Configurações Gerais; Trocar empresa e Tema abrem menus suspensos presos à linha", async () => {
    await montarLayout();
    await clicar(await screen.findByTestId("botao-da-conta"));
    const menu = screen.getByTestId("folha-da-conta");
    expect(within(menu).queryByRole("menuitem", { name: /Configurações Gerais/ })).toBeNull();
    expect(menu.querySelector('[data-item="configuracoes"]')).toBeNull();
    // o perfil no alto, a sincronização e a ajuda continuam
    expect(menu.querySelector('[data-item="minha-conta"]')).not.toBeNull();
    expect(menu.querySelector('[data-item="sincronizacao"]')).not.toBeNull();
    expect(menu.querySelector('[data-item="legal:suporte"]')).not.toBeNull();
    expect(within(menu).getByRole("menuitem", { name: "Sair" }).classList.contains("is-destrutivo")).toBe(true);

    await waitFor(() => expect(menu.querySelector('[data-item="empresa"]')).not.toBeNull());
    await clicar(/** @type {Element} */ (menu.querySelector('[data-item="empresa"]')));
    const empresas = await screen.findByTestId("suspenso-empresa");
    expect(within(empresas).getByRole("menuitemradio", { name: "Retiro" }).getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector('.mk-sheet[aria-label="Trocar empresa"]')).toBeNull();
    await clicar(within(empresas).getByRole("menuitemradio", { name: "Retiro" }));
    await waitFor(() => expect(screen.queryByTestId("suspenso-empresa")).toBeNull());

    await clicar(/** @type {Element} */ (menu.querySelector('[data-item="tema"]')));
    const temas = await screen.findByTestId("suspenso-tema");
    expect(within(temas).getAllByRole("menuitemradio").map((o) => o.textContent)).toEqual(["Sistema", "Claro", "Escuro"]);
    await clicar(within(temas).getByRole("menuitemradio", { name: "Claro" }));
    expect(document.documentElement.getAttribute("data-tema")).toBe("claro");
    expect(screen.getByTestId("folha-da-conta")).toBeTruthy();
  });

  it("D1: o menu do avatar do computador tem os submenus Trocar empresa, Tema e Ajuda, e não Configurações Gerais", async () => {
    estado.largura = 1280;
    await montarLayout();
    const avatares = await screen.findAllByTestId("menu-do-usuario");
    const avatar = avatares[avatares.length - 1];
    expect(avatar.querySelector(".mk-avatar-conta")?.textContent).toBe("S");
    expect(avatar.querySelector(".mk-ml__conta-nome")?.textContent).toBe("Smoke Teste");
    await tecla(avatar, "Enter");
    const conteudo = await screen.findByTestId("menu-do-usuario-conteudo");
    expect(conteudo.textContent).toContain("Smoke Teste");
    expect(conteudo.textContent).toContain("smoke@fazenda");
    expect(within(conteudo).queryByText(/Configurações Gerais/)).toBeNull();
    expect(within(conteudo).getByRole("menuitem", { name: "Minha conta" })).toBeTruthy();
    expect(within(conteudo).getByRole("menuitem", { name: /Sincronização/ })).toBeTruthy();
    const sair = within(conteudo).getByRole("menuitem", { name: "Sair" });
    expect(sair.className).toContain("text-red-600");
    const nomes = [...conteudo.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent?.trim());
    // D-PROD-650: "Configurações" logo abaixo da Minha conta.
    expect(nomes.slice(0, 6)).toEqual(["Minha conta", "Configurações", "Trocar empresa", "Sincronização", "TemaSistema", "Ajuda"]);
    expect(nomes[nomes.length - 1]).toBe("Sair");

    // Trocar empresa: submenu com ✓ na atual
    const trocar = screen.getByTestId("conta-trocar-empresa");
    expect(trocar.getAttribute("aria-haspopup")).toBe("menu");
    await tecla(trocar, "ArrowRight");
    const lista = await screen.findByTestId("submenu-empresas");
    expect(within(lista).getByRole("menuitemcheckbox", { name: "Retiro" }).getAttribute("aria-checked")).toBe("true");
    expect(within(lista).getByRole("menuitemcheckbox", { name: "Fazenda Boa Vista" }).getAttribute("aria-checked")).toBe("false");

    // Tema e Ajuda são submenus
    for (const id of ["conta-tema", "conta-ajuda"]) expect(screen.getByTestId(id).getAttribute("aria-haspopup"), id).toBe("menu");
  });
});

describe("D-PROD-564 — ícones e ordem do menu", () => {
  // D-PROD-565: ícone só nos módulos, nas ações e nos status (biblioteca única); telas só com texto.
  it("I1: ícones únicos nos módulos; o nome no menu é o mesmo componente; o gado no Manejo", () => {
    const modulos = Object.values(ICONE_MODULO);
    expect(new Set(modulos).size).toBe(modulos.length);
    for (const modulo of DEFAULT_MENU) {
      expect(nomeDoIcone(ICONE_MODULO[/** @type {keyof typeof ICONE_MODULO} */ (modulo.id)])).toBe(modulo.icon);
    }
    expect(ICONE_MODULO.manejo).toBe(IconeGado);
    expect(ICONE_MODULO["gestao-rural"]).toBe(lucide.Banknote);
    expect(ICONE_MODULO.mapa).toBe(lucide.Map);
  });

  it("I2: as telas do dia a dia primeiro, os grupos contíguos; ids e urls continuam os mesmos", () => {
    const manejo = /** @type {any} */ (DEFAULT_MENU.find((m) => m.id === "manejo"));
    expect(manejo.submenu.slice(0, 3).map((/** @type {any} */ t) => t.url)).toEqual(["CadastroLotes", "LancarAtividade", "ProcessosArea"]);
    for (const modulo of DEFAULT_MENU) {
      const titulos = gruposDeTelas(/** @type {any[]} */ (modulo.submenu)).map((g) => g.titulo);
      expect(new Set(titulos).size, modulo.id).toBe(titulos.length);
    }
    // o `secao` não muda a lista que as permissões e a busca usam
    const paginas = flattenMenuPages(DEFAULT_MENU);
    for (const p of paginas) expect(Object.keys(p).sort()).toEqual(["icon", "id", "moduleId", "moduleTitle", "title", "url"]);
  });
});
