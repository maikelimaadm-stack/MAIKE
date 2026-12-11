/**
 * D-PROD-507 — o proprietário: "Antes do botão [⚡] … colocar um botão de pesquisa … vou clicar nele, ele fica
 * responsivo". No celular (app do iPhone, Android e site no celular) a busca da lista fica atrás de uma lupa.
 *
 * D-PROD-521 — a lupa sai do cabeçalho e vai para a linha das ferramentas da lista, ao lado do filtro (como no app
 * de referência); o toque abre a barra de pesquisa embaixo, acima do teclado, com o ✕ redondo à direita.
 *
 *  P1. Celular: sem busca aplicada, a lista não mostra o campo; a lupa está na linha das ferramentas, ao lado do
 *      filtro, e nada é publicado para o cabeçalho.
 *  P2. O toque na lupa abre a barra de baixo com o foco; o ✕ fecha sem mexer na busca quando não há texto.
 *  P3. Com busca aplicada a barra continua à vista e a lupa fica marcada; o ✕ limpa a busca e fecha.
 *  P4. Computador e edição do registro: nada de lupa nem de linha das ferramentas.
 *  P5. O Layout não tem mais a lupa nem o ⚡ no cabeçalho do celular; a lista não publica nem a busca nem o menu.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

describe("P1–P3 — celular: a lupa da linha das ferramentas abre a busca embaixo", () => {
  it("P1: sem busca aplicada, sem campo na página; a lupa ao lado do filtro; nada publicado para o cabeçalho", () => {
    tela(true);
    montar();
    expect(screen.queryByRole("search")).toBeNull();
    expect(screen.queryByTestId("mk-busca-da-lista")).toBeNull();
    const linha = screen.getByTestId("mk-ferramentas-da-lista");
    expect(linha.classList.contains("mk-ferr")).toBe(true);
    // os filtros rápidos à esquerda, os botões à direita
    expect(linha.firstElementChild?.hasAttribute("data-b1-fr-slot")).toBe(true);
    const botoes = /** @type {HTMLElement} */ (linha.querySelector(".mk-ferr__btns"));
    expect(botoes).toBeTruthy();
    const lupa = within(botoes).getByTestId("busca-da-tela");
    expect(lupa.getAttribute("aria-label")).toBe("Pesquisar");
    expect(lupa.getAttribute("aria-pressed")).toBe("false");
    expect(lupa.classList.contains("is-filter-on")).toBe(false);
    expect(lido.busca).toBeNull();
    expect(lido.menu).toBeNull();
  });

  it("P2: o toque abre a pesquisa no topo com o foco; o Cancelar fecha sem aplicar nada", () => {
    tela(true);
    const { props } = montar();
    fireEvent.click(screen.getByTestId("busca-da-tela"));
    const barra = screen.getByTestId("mk-busca-da-lista");
    expect(barra.classList.contains("mk-busca-topo")).toBe(true);
    // D-PROD-523: a pesquisa fica no lugar da linha do filtro (a linha esconde, mas fica montada)
    expect(screen.getByTestId("mk-ferramentas-da-lista").classList.contains("is-com-busca")).toBe(true);
    const campo = within(within(barra).getByRole("search")).getByPlaceholderText("Buscar…");
    expect(document.activeElement).toBe(campo);
    expect(screen.getByTestId("busca-da-tela").getAttribute("aria-pressed")).toBe("true");
    // "Cancelar" em cápsula ao lado do campo, como no app de referência (D-PROD-523)
    const fechar = within(barra).getByTestId("mk-busca-cancelar");
    expect(fechar.textContent).toBe("Cancelar");
    fireEvent.click(fechar);
    expect(screen.getByTestId("mk-ferramentas-da-lista").classList.contains("is-com-busca")).toBe(false);
    expect(screen.queryByRole("search")).toBeNull();
    expect(props.onSearchChange).not.toHaveBeenCalled();
    expect(props.onSearchApply).not.toHaveBeenCalled();
    // um segundo toque na lupa abre de novo; um terceiro fecha
    fireEvent.click(screen.getByTestId("busca-da-tela"));
    expect(screen.getByRole("search")).toBeTruthy();
    fireEvent.click(screen.getByTestId("busca-da-tela"));
    expect(screen.queryByRole("search")).toBeNull();
  });

  it("P3: com busca aplicada a pesquisa fica à vista e a lupa marcada; o Cancelar limpa e fecha", () => {
    tela(true);
    const { props } = montar({ searchValue: "lote 7", searchCommittedValue: "lote 7", searchActive: true });
    const barra = screen.getByTestId("mk-busca-da-lista");
    expect(within(barra).getByRole("search")).toBeTruthy();
    const lupa = screen.getByTestId("busca-da-tela");
    expect(lupa.getAttribute("aria-pressed")).toBe("true");
    expect(lupa.classList.contains("is-filter-on")).toBe(true);
    fireEvent.click(within(barra).getByRole("button", { name: "Cancelar" }));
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
    expect(screen.queryByTestId("mk-busca-da-lista")).toBeNull();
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
    expect(layout).toMatch(/className="mk-mhdr__main"[\s\S]*?<\/button>\s*<BotaoSincronizacao \/>\s*\{botaoDaConta\}/);
  });

  it("a lista não publica a busca nem o menu para o cabeçalho", () => {
    const chrome = ler("src/components/cadastro/base1/CadastroListaChrome.jsx");
    expect(chrome).not.toMatch(/usePublishBuscaDaTela\(/);
    expect(chrome).not.toMatch(/usePublishMenuDaTela\(/);
    expect(chrome).toMatch(/data-testid="busca-da-tela"/);
    expect(chrome).toMatch(/data-testid="mk-busca-da-lista"/);
  });

  it("o desenho da linha e da pesquisa no topo está no Design System do celular", () => {
    expect(ler("src/index.css")).toMatch(/@import "\.\/styles\/ds-celular-d521\.css";/);
    const css = ler("src/styles/ds-celular-d521.css");
    expect(css).toMatch(/\.mk-ferr__btns:not\(/);
    // D-PROD-523: a pesquisa no topo, no lugar da linha do filtro, com o "Cancelar" ao lado
    expect(css).toMatch(/\.cadastro-b1 \.mk-ferr\.is-com-busca:not\([^)]*\) \{\s*display: none;/);
    expect(css).toMatch(/\.mk-busca-topo__campo:not\([^)]*\) \{[^}]*border-radius: var\(--ds-r-pill\);/);
    expect(css).toMatch(/\.mk-busca-topo__cancelar:not\([^)]*\) \{[^}]*border-radius: var\(--ds-r-pill\);/);
    expect(css).not.toMatch(/mk-busca-baixo/);
  });
});
