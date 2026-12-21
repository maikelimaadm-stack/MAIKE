/**
 * D-PROD-447 — o proprietário: "nos cards e na tabela o botão fica de um jeito […] na visualização de registro fica de
 * outro jeito […] tem que ficar a mesma formatação".
 *
 *  B1. Celular, tabela, cards e registro em leitura: a mesma barra — a pilha flutuante (lupa, visualização e ⚡,
 *      D-PROD-530) e o botão flutuante (Novo, Editar, Duplicar, Excluir). Nenhum botão de ação solto na barra antiga.
 *      A forma de ver tem um botão só, em cima do Novo, que troca direto a cada toque (D-PROD-524).
 *  B2. Celular, registro em edição: a barra própria da edição continua (o botão flutuante não aparece).
 *  B3. Computador: tabela, cards e registro com os mesmos botões de ação na barra.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

/** O que a lista deixaria para o cabeçalho (D-PROD-521: nada — a lupa e o ⚡ ficam na linha das ferramentas). */
const cabecalho = { menu: /** @type {any} */ (null), busca: /** @type {any} */ (null) };
function LeCabecalho() {
  const estado = useMobileShellState();
  cabecalho.menu = estado.menu ?? null;
  cabecalho.busca = estado.busca ?? null;
  return null;
}

/** @param {{ viewMode: string, recordMode?: boolean, recordEditing?: boolean }} p */
const montar = ({ viewMode, recordMode = false, recordEditing = false }) =>
  render(
    <MobileShellProvider>
    <LeCabecalho />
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
  // D-PROD-641: no computador e no tablet a barra é a da tabela (b1-tabela-barra), nos três modos
  const barra = screen.queryByTestId("b1-tabela-barra") ?? screen.getByTestId("b1-toolbar");
  const naBarra = ["Editar", "Duplicar", "Excluir"].filter((n) => within(barra).queryByRole("button", { name: n }));
  const dial = screen.queryByTestId("mk-dial");
  const noDial = dial ? within(dial).queryAllByRole("button").map((b) => b.textContent.trim() || b.getAttribute("aria-label")) : [];
  const selbar = screen.queryByTestId("mk-selbar");
  const naSelecao = selbar ? within(selbar).queryAllByRole("button").map((b) => b.textContent.trim()) : [];
  // D-PROD-524: a troca de visualização diz no nome a forma atual e a seguinte ("Visualização: Tabela. Tocar…")
  const nomes = noDial.map((n) => (n?.startsWith("Visualização:") ? "Visualização" : n));
  return { naBarra, dial: Boolean(dial), noDial: nomes, naSelecao, barraDaPesquisa: Boolean(screen.queryByTestId("mk-pesquisa-teclado")) };
};

describe("B1 — celular: tabela, cards e registro em leitura com a mesma barra", () => {
  for (const [nome, props, lista, forma] of [
    ["tabela", { viewMode: "table" }, true, "table"],
    ["cards", { viewMode: "cards" }, true, "cards"],
    ["registro em leitura", { viewMode: "record", recordMode: true, recordEditing: false }, false, "record"],
  ]) {
    it(nome, async () => {
      tela(true);
      montar(props);
      const a = acoes();
      // D-PROD-530: a busca fica atrás da lupa no alto da pilha flutuante; o toque abre a barra em cima do teclado.
      expect(a.barraDaPesquisa).toBe(false);
      // na lista a linha das ferramentas só com os filtros rápidos; no registro a linha saiu
      const linha = screen.queryByTestId("mk-ferramentas-da-lista");
      expect(Boolean(linha)).toBe(lista);
      if (linha) expect(Boolean(linha.querySelector("[data-b1-fr-slot]"))).toBe(true);
      const lupa = within(screen.getByTestId("mk-dial-extras")).getByTestId("busca-da-tela");
      expect(lupa.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(lupa);
      expect(acoes().barraDaPesquisa).toBe(true);
      // aberta a barra, a pilha sai
      expect(acoes().dial).toBe(false);
      fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" }); // D-PROD-564: o Esc cancela
      await waitFor(() => expect(acoes().barraDaPesquisa).toBe(false));
      expect(cabecalho.busca).toBeNull();
      expect(cabecalho.menu).toBeNull();
      expect(a.naBarra).toEqual([]);
      if (lista) {
        // D-PROD-564: a barra do modo de seleção saiu. Com uma linha marcada, Editar, Duplicar e Excluir ficam no
        // botão flutuante (como no registro) e no ⚡ ("Mais opções"); o toque na linha continua abrindo o registro.
        expect(screen.queryByTestId("mk-selbar")).toBeNull();
        expect(a.naSelecao).toEqual([]);
        expect(a.noDial).toEqual(["Excluir", "Duplicar", "Editar", "Novo", "Pesquisar", "Visualização", "Mais opções", "Ações"]);
      } else {
        expect(a.naSelecao).toEqual([]);
        expect(a.dial).toBe(true);
        // D-PROD-522: o ⚡ fica junto do botão de Novo
        // D-PROD-523: no registro também o botão de visualização, para voltar à lista
        // D-PROD-530: a lupa no alto da pilha
        expect(a.noDial).toEqual(["Excluir", "Duplicar", "Editar", "Novo", "Pesquisar", "Visualização", "Mais opções", "Ações"]);
      }
      // A forma de ver uma vez só: o botão de visualização, em cima do botão de Novo, e não no ⚡ (D-PROD-524). No
      // celular os cartões são a lista em linhas, e o botão a chama de "Lista" (D-PROD-497).
      expect(screen.queryAllByRole("button", { name: "Registro" })).toHaveLength(0);
      fireEvent.click(within(screen.getByTestId("mk-dial-extras")).getByTestId("menu-da-tela"));
      expect(within(screen.getByTestId("menu-da-tela-itens")).queryByRole("group", { name: "Ver como" })).toBeNull();
      const troca = within(screen.getByTestId("mk-dial-extras")).getByTestId("troca-de-visualizacao");
      expect(troca.getAttribute("data-forma")).toBe(forma);
      expect(screen.queryByTestId("menu-de-visualizacao")).toBeNull();
    });
  }
});

describe("B2 — celular: a edição do registro mantém a barra própria", () => {
  it("sem botão flutuante, sem a linha das ferramentas e sem a lupa da pesquisa", () => {
    tela(true);
    montar({ viewMode: "record", recordMode: true, recordEditing: true });
    const a = acoes();
    expect(a.dial).toBe(false);
    expect(a.barraDaPesquisa).toBe(false);
    expect(screen.queryByTestId("busca-da-tela")).toBeNull();
    expect(screen.queryByTestId("mk-ferramentas-da-lista")).toBeNull();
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
