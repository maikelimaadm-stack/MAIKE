/**
 * D-PROD-507 — o proprietário: "Antes do botão [⚡] … colocar um botão de pesquisa … vou clicar nele, ele fica
 * responsivo". No celular (app do iPhone, Android e site no celular) a busca da lista fica atrás de uma lupa.
 *
 * D-PROD-521 — a lupa sai do cabeçalho e vai para a linha das ferramentas da lista, ao lado do filtro (como no app
 * de referência); o toque abre a barra de pesquisa embaixo, acima do teclado, com o ✕ redondo à direita.
 *
 * D-PROD-524 — a lupa não abre mais a barra no topo: abre a folha "Pesquisar", no mesmo padrão do "Configurar
 * colunas" (no iPhone, a folha do sistema; ver `pesquisaEVisualizacaoD524.test.jsx`).
 *
 * D-PROD-530 — a lupa sai da linha das ferramentas e vai para o alto da pilha flutuante, em cima da troca de
 * visualização; o toque abre a barra em cima do teclado (ver `pesquisaNoTecladoD530.test.jsx`).
 *
 *  P1. Celular: sem busca aplicada, a lista não mostra o campo; a lupa está no alto da pilha flutuante, a linha das
 *      ferramentas fica só com o filtro, e nada é publicado para o cabeçalho.
 *  P2. O toque na lupa abre a barra em cima do teclado com o foco no campo; o "Cancelar" fecha sem mudar a busca.
 *  P3. Com busca aplicada a lupa fica marcada e nenhuma barra fica aberta; o "Limpar pesquisa" do ⚡ tira a busca.
 *  P4. Computador e edição do registro: nada de lupa nem de linha das ferramentas.
 *  P5. O Layout não tem mais a lupa nem o ⚡ no cabeçalho do celular; a lista não publica nem a busca nem o menu.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import CadastroListaChrome from "@/components/cadastro/base1/CadastroListaChrome";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { MobileShellProvider, useMobileShellState } from "@/lib/mobileShellContext";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

/** @param {boolean} celular */
const tela = (celular) =>
  vi.stubGlobal("matchMedia", (/** @type {string} */ consulta) => ({
    matches: celular ? /max-width/.test(consulta) : /min-width/.test(consulta),
    media: consulta,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** O que a lista deixaria para o cabeçalho (D-PROD-521: nada — a lupa e o ⚡ ficam na própria lista). */
const lido = { busca: /** @type {any} */ (null), menu: /** @type {any} */ (null) };
function LeCabecalho() {
  const estado = useMobileShellState();
  lido.busca = estado.busca ?? null;
  lido.menu = estado.menu ?? null;
  return null;
}

/** @param {Record<string, any>} [extra] */
function montar(extra = {}) {
  const props = {
    selectedCount: 0,
    viewMode: "table",
    onViewModeChange: vi.fn(),
    recordModeAvailable: true,
    cardsModeAvailable: true,
    onNew: vi.fn(),
    searchValue: "",
    searchCommittedValue: "",
    onSearchChange: vi.fn(),
    onSearchApply: vi.fn(),
    searchPlaceholder: "Buscar…",
    ...extra,
  };
  const r = render(
    <MobileShellProvider>
      <LeCabecalho />
      <CadastroListaChrome {...BASE1_LISTA_INTEGRADA_VISUAL.chrome} {...props}>
        <div>conteúdo</div>
      </CadastroListaChrome>
    </MobileShellProvider>,
  );
  return { ...r, props };
}

describe("P1–P3 — celular: a lupa da pilha abre a barra em cima do teclado (D-PROD-530)", () => {
  it("P1: sem busca aplicada, sem campo na página; a lupa no alto da pilha; nada publicado para o cabeçalho", () => {
    tela(true);
    montar();
    expect(screen.queryByRole("search")).toBeNull();
    expect(screen.queryByTestId("mk-pesquisa-teclado")).toBeNull();
    const linha = screen.getByTestId("mk-ferramentas-da-lista");
    expect(linha.classList.contains("mk-ferr")).toBe(true);
    // a linha só com os filtros rápidos
    expect(linha.firstElementChild?.hasAttribute("data-b1-fr-slot")).toBe(true);
    expect(linha.children).toHaveLength(1);
    const extras = screen.getByTestId("mk-dial-extras");
    const lupa = within(extras).getByTestId("busca-da-tela");
    expect(extras.querySelector("button")).toBe(lupa);
    expect(lupa.getAttribute("aria-label")).toBe("Pesquisar");
    expect(lupa.getAttribute("aria-expanded")).toBe("false");
    expect(lupa.classList.contains("is-filter-on")).toBe(false);
    expect(lido.busca).toBeNull();
    expect(lido.menu).toBeNull();
  });

  it("P2: o toque abre a barra em cima do teclado com o foco no campo; o \"Cancelar\" fecha sem mudar a busca", async () => {
    tela(true);
    const { props } = montar();
    fireEvent.click(screen.getByTestId("busca-da-tela"));
    const barra = screen.getByRole("search");
    expect(barra.getAttribute("data-testid")).toBe("mk-pesquisa-teclado");
    expect(screen.queryByRole("dialog", { name: "Pesquisar" })).toBeNull();
    const campo = within(barra).getByPlaceholderText("Buscar…");
    await waitFor(() => expect(document.activeElement).toBe(campo));
    // a linha do filtro continua no lugar; a pilha sai enquanto a barra está aberta
    expect(screen.getByTestId("mk-ferramentas-da-lista")).toBeTruthy();
    expect(screen.queryByTestId("mk-dial")).toBeNull();
    fireEvent.keyDown(campo, { key: "Escape" }); // D-PROD-564: sem o X redondo; o Esc cancela
    expect(screen.queryByRole("search")).toBeNull();
    expect(screen.getByTestId("busca-da-tela").getAttribute("aria-expanded")).toBe("false");
    // o "Cancelar" volta ao que estava aplicado (nada): a busca continua vazia
    expect(props.onSearchChange).toHaveBeenLastCalledWith("");
    expect(props.onSearchApply).toHaveBeenLastCalledWith("");
    // um novo toque na lupa abre de novo
    fireEvent.click(screen.getByTestId("busca-da-tela"));
    expect(screen.getByRole("search")).toBeTruthy();
  });

  it("P3: com busca aplicada a lupa fica marcada e nenhuma barra aberta; o \"Limpar pesquisa\" do ⚡ tira a busca", async () => {
    tela(true);
    const { props } = montar({ searchValue: "lote 7", searchCommittedValue: "lote 7", searchActive: true });
    expect(screen.queryByRole("search")).toBeNull();
    const lupa = screen.getByTestId("busca-da-tela");
    expect(lupa.getAttribute("aria-expanded")).toBe("false");
    expect(lupa.classList.contains("is-filter-on")).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByTestId("menu-da-tela"));
    });
    const itens = screen.getByTestId("menu-da-tela-itens");
    await act(async () => {
      fireEvent.click(within(itens).getByRole("menuitem", { name: /Limpar pesquisa/ }));
    });
    expect(props.onSearchChange).toHaveBeenCalledWith("");
    expect(props.onSearchApply).toHaveBeenCalledWith("");
  });
});

describe("P4 — computador e edição: sem a lupa da linha das ferramentas", () => {
  it("computador", () => {
    tela(false);
    montar();
    expect(screen.queryByTestId("mk-ferramentas-da-lista")).toBeNull();
    expect(screen.queryByTestId("busca-da-tela")).toBeNull();
    expect(screen.queryByRole("dialog", { name: "Pesquisar" })).toBeNull();
    expect(lido.busca).toBeNull();
  });

  it("edição do registro", () => {
    tela(true);
    montar({ viewMode: "record", recordMode: true, recordEditing: true });
    expect(screen.queryByTestId("mk-ferramentas-da-lista")).toBeNull();
    expect(screen.queryByTestId("busca-da-tela")).toBeNull();
    expect(lido.busca).toBeNull();
  });
});

describe("P5 — o cabeçalho do celular sem a lupa e sem o ⚡", () => {
  it("o Layout: voltar, título, sincronização e a conta", () => {
    const layout = ler("src/Layout.jsx");
    expect(layout).not.toMatch(/data-topo-simbolo="magnifyingglass"/);
    expect(layout).not.toMatch(/buscaDaTela/);
    expect(layout).not.toMatch(/<MenuDaTela/);
    // D-PROD-568: entre o título e a sincronização, só o botão de ação que a tela publica (ex.: "+" de Atividades).
    expect(layout).toMatch(/className="mk-mhdr__main"[\s\S]*?<\/button>\s*(?:\{acaoDoTopo\}\s*)?<BotaoSincronizacao \/>\s*\{botaoDaConta\}/);
  });

  it("a lista não publica a busca nem o menu para o cabeçalho", () => {
    const chrome = ler("src/components/cadastro/base1/CadastroListaChrome.jsx");
    expect(chrome).not.toMatch(/usePublishBuscaDaTela\(/);
    expect(chrome).not.toMatch(/usePublishMenuDaTela\(/);
    expect(chrome).toMatch(/data-testid="busca-da-tela"/);
    // D-PROD-530: a lupa abre a barra em cima do teclado; a folha "Pesquisar" e a barra no topo saíram
    expect(chrome).toMatch(/<BarraDePesquisaNoTeclado/);
    expect(chrome).not.toMatch(/FolhaDePesquisa/);
    expect(chrome).not.toMatch(/mk-busca-da-lista|mk-busca-topo|is-com-busca/);
  });

  it("o desenho da linha e da barra de pesquisa está no Design System do celular", () => {
    expect(ler("src/index.css")).toMatch(/@import "\.\/styles\/ds-celular-d521\.css";/);
    const css = ler("src/styles/ds-celular-d521.css");
    expect(css).toMatch(/\.mk-ferr__btns:not\(/);
    // D-PROD-530: a barra em cima do teclado; a folha "Pesquisar", a barra no topo e a de baixo antiga saíram
    expect(css).toMatch(/\.mk-pesquisa-teclado:not\([^)]*\) \{[^}]*position: fixed;/);
    expect(css).not.toMatch(/mk-pesquisa__op/);
    expect(css).not.toMatch(/mk-busca-topo|is-com-busca|mk-busca-baixo/);
  });
});
