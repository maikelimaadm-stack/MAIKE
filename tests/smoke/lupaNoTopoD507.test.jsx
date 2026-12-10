/**
 * D-PROD-507 — o proprietário: "Antes do botão [⚡] … colocar um botão de pesquisa … vou clicar nele, ele fica
 * responsivo". No celular (app do iPhone, Android e site no celular) a busca da lista sai da página e vira a lupa do
 * cabeçalho, antes do ⚡; o toque abre o campo no alto da lista, como no iPhone, com "Cancelar" à direita.
 *
 *  P1. Celular: sem busca aplicada, a lista não mostra o campo; publica a lupa para o cabeçalho.
 *  P2. O toque na lupa abre o campo com o foco; "Cancelar" fecha sem mexer na busca quando não há texto.
 *  P3. Com busca aplicada o campo continua à vista e a lupa fica marcada; "Cancelar" limpa a busca e fecha.
 *  P4. Computador e edição do registro: nada de lupa publicada.
 *  P5. O Layout põe a lupa antes do ⚡, com o símbolo do sistema (a barra do iPhone mostra o mesmo botão).
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

const lido = { busca: /** @type {any} */ (null) };
function LeBusca() {
  lido.busca = useMobileShellState().busca ?? null;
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
      <LeBusca />
      <CadastroListaChrome {...BASE1_LISTA_INTEGRADA_VISUAL.chrome} {...props}>
        <div>conteúdo</div>
      </CadastroListaChrome>
    </MobileShellProvider>,
  );
  return { ...r, props };
}

describe("P1–P3 — celular: a lupa do cabeçalho abre a busca", () => {
  it("P1: sem busca aplicada, sem campo na página e a lupa publicada", () => {
    tela(true);
    montar();
    expect(screen.queryByRole("search")).toBeNull();
    expect(lido.busca).toMatchObject({ aberta: false, ativa: false });
  });

  it("P2: o toque abre o campo com o foco; Cancelar fecha sem aplicar nada", () => {
    tela(true);
    const { props } = montar();
    act(() => lido.busca.alternar());
    const campo = within(screen.getByRole("search")).getByPlaceholderText("Buscar…");
    expect(document.activeElement).toBe(campo);
    expect(lido.busca.aberta).toBe(true);
    fireEvent.click(screen.getByTestId("mk-busca-cancelar"));
    expect(screen.queryByRole("search")).toBeNull();
    expect(props.onSearchChange).not.toHaveBeenCalled();
    expect(props.onSearchApply).not.toHaveBeenCalled();
    // um segundo toque na lupa abre de novo
    act(() => lido.busca.alternar());
    expect(screen.getByRole("search")).toBeTruthy();
  });

  it("P3: com busca aplicada o campo fica à vista; Cancelar limpa e fecha", () => {
    tela(true);
    const { props } = montar({ searchValue: "lote 7", searchCommittedValue: "lote 7", searchActive: true });
    expect(screen.getByRole("search")).toBeTruthy();
    expect(lido.busca).toMatchObject({ aberta: true, ativa: true });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(props.onSearchChange).toHaveBeenCalledWith("");
    expect(props.onSearchApply).toHaveBeenCalledWith("");
  });
});

describe("P4 — computador e edição: sem lupa no cabeçalho", () => {
  it("computador", () => {
    tela(false);
    montar();
    expect(lido.busca).toBeNull();
  });

  it("edição do registro", () => {
    tela(true);
    montar({ viewMode: "record", recordMode: true, recordEditing: true });
    expect(lido.busca).toBeNull();
  });
});

describe("P5 — o Layout põe a lupa antes do ⚡", () => {
  it("botão com o símbolo do sistema, antes do menu da tela", () => {
    const layout = ler("src/Layout.jsx");
    const lupa = layout.indexOf('data-topo-simbolo="magnifyingglass"');
    expect(lupa).toBeGreaterThan(0);
    expect(lupa).toBeLessThan(layout.indexOf("<MenuDaTelaNoTopo menu={menuDaTela} />"));
    expect(layout).toMatch(/onClick=\{buscaDaTela\.alternar\}/);
  });
});
