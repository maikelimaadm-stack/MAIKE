/**
 * D-PROD-447 — o proprietário: "nos cards e na tabela o botão fica de um jeito […] na visualização de registro fica de
 * outro jeito […] tem que ficar a mesma formatação".
 *
 *  B1. Celular, tabela, cards e registro em leitura: a mesma barra — a linha da busca e o botão flutuante (Novo,
 *      Editar, Duplicar, Excluir). Nenhum botão de ação solto na barra antiga. Registro/Tabela/Cartões estão uma vez
 *      só, no menu "⋯" do cabeçalho (D-PROD-491), não mais na linha da busca.
 *  B2. Celular, registro em edição: a barra própria da edição continua (o botão flutuante não aparece).
 *  B3. Computador: tabela, cards e registro com os mesmos botões de ação na barra.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import CadastroListaChrome from "@/components/cadastro/base1/CadastroListaChrome";
import { MobileShellProvider, useMobileShellState } from "@/lib/mobileShellContext";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";

/** @param {boolean} celular */
const tela = (celular) =>
  vi.stubGlobal("matchMedia", (consulta) => ({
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

/** O menu "⋯" que a lista publica para o cabeçalho (D-PROD-491). */
const menu = { atual: /** @type {any} */ (null), busca: /** @type {any} */ (null) };
function LeMenu() {
  const estado = useMobileShellState();
  menu.atual = estado.menu ?? null;
  menu.busca = estado.busca ?? null;
  return null;
}

/** @param {{ viewMode: string, recordMode?: boolean, recordEditing?: boolean }} p */
const montar = ({ viewMode, recordMode = false, recordEditing = false }) =>
  render(
    <MobileShellProvider>
    <LeMenu />
    <CadastroListaChrome
      {...BASE1_LISTA_INTEGRADA_VISUAL.chrome}
      selectedCount={1}
      viewMode={viewMode}
      onViewModeChange={vi.fn()}
      recordMode={recordMode}
      recordEditing={recordEditing}
      recordModeAvailable
      cardsModeAvailable
      onNew={vi.fn()}
      onEdit={vi.fn()}
      onDuplicate={vi.fn()}
      onDelete={vi.fn()}
      searchValue=""
      searchCommittedValue=""
      onSearchChange={vi.fn()}
      onSearchApply={vi.fn()}
      searchPlaceholder="Buscar…"
    >
      <div>conteúdo</div>
    </CadastroListaChrome>
    </MobileShellProvider>,
  );

/** O que a tela mostra de botões de ação: na barra antiga e no botão flutuante. */
const acoes = () => {
  const barra = screen.getByTestId("b1-toolbar");
  const naBarra = ["Editar", "Duplicar", "Excluir"].filter((n) => within(barra).queryByRole("button", { name: n }));
  const dial = screen.queryByTestId("mk-dial");
  const noDial = dial ? within(dial).queryAllByRole("button").map((b) => b.textContent.trim() || b.getAttribute("aria-label")) : [];
  const selbar = screen.queryByTestId("mk-selbar");
  const naSelecao = selbar ? within(selbar).queryAllByRole("button").map((b) => b.textContent.trim()) : [];
  return { naBarra, dial: Boolean(dial), noDial, naSelecao, linhaBusca: Boolean(document.querySelector(".mk-v2-linha")) };
};

describe("B1 — celular: tabela, cards e registro em leitura com a mesma barra", () => {
  for (const [nome, props, lista] of [
    ["tabela", { viewMode: "table" }, true],
    ["cards", { viewMode: "cards" }, true],
    ["registro em leitura", { viewMode: "record", recordMode: true, recordEditing: false }, false],
  ]) {
    it(nome, () => {
      tela(true);
      montar(props);
      const a = acoes();
      // D-PROD-507: a busca fica atrás da lupa do cabeçalho; o toque abre a linha do campo.
      expect(a.linhaBusca).toBe(false);
      expect(menu.busca?.aberta).toBe(false);
      act(() => menu.busca.alternar());
      expect(acoes().linhaBusca).toBe(true);
      expect(a.naBarra).toEqual([]);
      if (lista) {
        // Na lista, marcar mostra a barra do modo de seleção embaixo, e o "+" sai de cena (D-PROD-503).
        expect(a.dial).toBe(false);
        expect(a.naSelecao).toEqual(["Editar", "Duplicar", "Excluir"]);
        expect(screen.getByTestId("mk-selbar").textContent).toContain("1 selecionado");
      } else {
        expect(a.naSelecao).toEqual([]);
        expect(a.dial).toBe(true);
        expect(a.noDial).toEqual(["Excluir", "Duplicar", "Editar", "Novo", "Ações"]);
      }
      // Registro/Tabela/Lista uma vez só: no menu "⋯" do cabeçalho, não na página (D-PROD-491). No celular os
      // cartões são a lista em linhas, e o menu a chama de "Lista" (D-PROD-497).
      expect(screen.queryAllByRole("button", { name: "Registro" })).toHaveLength(0);
      const ver = menu.atual?.itens?.find((/** @type {any} */ i) => i.id === "secao:ver");
      expect(ver?.filhos.map((/** @type {any} */ f) => f.titulo)).toEqual(["Tabela", "Lista", "Registro"]);
    });
  }
});

describe("B2 — celular: a edição do registro mantém a barra própria", () => {
  it("sem botão flutuante e sem a linha da busca", () => {
    tela(true);
    montar({ viewMode: "record", recordMode: true, recordEditing: true });
    const a = acoes();
    expect(a.dial).toBe(false);
    expect(a.linhaBusca).toBe(false);
  });
});

describe("B3 — computador: os mesmos botões de ação na tabela, nos cards e no registro", () => {
  for (const [nome, props] of [
    ["tabela", { viewMode: "table" }],
    ["cards", { viewMode: "cards" }],
    ["registro em leitura", { viewMode: "record", recordMode: true, recordEditing: false }],
  ]) {
    it(nome, () => {
      tela(false);
      montar(props);
      const a = acoes();
      expect(a.dial).toBe(false);
      expect(a.naBarra).toEqual(["Editar", "Duplicar", "Excluir"]);
    });
  }
});
