/**
 * D-PROD-508 — o proprietário: "e botões de filtros também" (abrir como pop-up, no modelo do iPhone).
 *
 *  F1. iPhone: o botão de um filtro de coluna abre o pop-up do sistema preso a ele: "Todos", os valores (✓ no
 *      escolhido) e "Mais opções…"; escolher um valor filtra por ele, "Todos" tira o filtro, "Mais opções…" abre a folha.
 *  F2. iPhone: o botão de uma escolha única da tela abre o pop-up com as opções; a escolha chama o mesmo `onChange`.
 *  F3. D-PROD-523 — um modelo só: sem o pop-up do sistema (site, Android, app antigo) ou com ele falhando, a MESMA
 *      lista presa ao botão, desenhada pela página; nunca a folha antiga. Tocar de novo no botão com a lista aberta
 *      só fecha a lista (antes abria a folha antiga por baixo).
 *  F4. Período e listas longas continuam na folha.
 */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const nativo = vi.hoisted(() => ({
  ligado: true,
  resposta: /** @type {any} */ (null),
  pedidos: /** @type {any[]} */ ([]),
  responder: /** @type {(v: any) => void} */ (() => {}),
}));
vi.mock("@/lib/nativo/menuDoSistema", () => ({
  menuDoSistemaLigado: () => nativo.ligado,
  abrirMenuDoSistema: async (/** @type {any} */ botao, /** @type {any} */ pedido) => {
    nativo.pedidos.push({ botao, pedido });
    // "aberto": o pop-up do sistema fica na tela até o teste responder
    if (nativo.resposta === "aberto") return new Promise((r) => (nativo.responder = r));
    return nativo.resposta;
  },
}));

import FiltrosRapidos, { FiltrosDaTelaContext, FiltrosRapidosSlotContext } from "@/components/cadastro/base1/FiltrosRapidos";

const COLS = [
  { id: "nome", label: "Nome" },
  { id: "sexo", label: "Sexo" },
];
const ROWS = [
  { id: "1", nome: "A", sexo: "Macho" },
  { id: "2", nome: "B", sexo: "Fêmea" },
  { id: "3", nome: "C", sexo: "Macho" },
];

const telaDeCelular = () =>
  vi.stubGlobal("matchMedia", (/** @type {string} */ consulta) => ({
    matches: /max-width/.test(consulta),
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));

/** @param {{ filters?: any, onFilterChange?: any, daTela?: any[] }} p */
function Faixa({ filters = {}, onFilterChange = () => {}, daTela = [] }) {
  const [slot, setSlot] = React.useState(/** @type {HTMLElement | null} */ (null));
  return (
    <FiltrosDaTelaContext.Provider value={daTela}>
      <FiltrosRapidosSlotContext.Provider value={slot}>
        <div ref={setSlot} />
        <FiltrosRapidos
          columns={COLS}
          rows={ROWS}
          getFieldValue={(/** @type {any} */ l, /** @type {string} */ id) => l[id]}
          filters={filters}
          onFilterChange={onFilterChange}
          onClearFilters={() => {}}
          sort={{ key: "nome", direction: "asc" }}
          onSortChange={() => {}}
          storageKey="teste_d508"
          defaultIds={["sexo"]}
        />
      </FiltrosRapidosSlotContext.Provider>
    </FiltrosDaTelaContext.Provider>
  );
}

const folhaAberta = () => document.querySelector(".mk-sheet-root") !== null;

beforeEach(() => {
  localStorage.removeItem("teste_d508_filtrosRapidos");
  telaDeCelular();
  nativo.ligado = true;
  nativo.resposta = null;
  nativo.pedidos = [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("F1 — filtro de coluna no pop-up do sistema", () => {
  it("Todos, os valores em ordem e Mais opções…; escolher um valor filtra por ele", async () => {
    nativo.resposta = { id: "v:Macho" };
    const onFilterChange = vi.fn();
    render(<Faixa onFilterChange={onFilterChange} />);
    const botao = screen.getByRole("button", { name: /Sexo/ });
    fireEvent.click(botao);
    await waitFor(() => expect(onFilterChange).toHaveBeenCalled());
    const { pedido, botao: preso } = nativo.pedidos[0];
    expect(preso).toBe(botao);
    expect(pedido.titulo).toBe("Sexo");
    expect(pedido.opcoes.map((/** @type {any} */ o) => o.titulo)).toEqual(["Todos", "Fêmea", "Macho", "Mais opções…"]);
    expect(pedido.opcoes[0].marcado).toBe(true);
    const [id, novo] = onFilterChange.mock.calls[0];
    expect(id).toBe("sexo");
    expect([...novo.valores]).toEqual(["Macho"]);
    expect(folhaAberta()).toBe(false);
  });

  it("com um valor escolhido, ✓ nele; Todos tira o filtro", async () => {
    nativo.resposta = { id: "#todos" };
    const onFilterChange = vi.fn();
    render(<Faixa filters={{ sexo: { op: "", v1: "", v2: "", valores: new Set(["Fêmea"]) } }} onFilterChange={onFilterChange} />);
    fireEvent.click(/** @type {HTMLElement} */ (document.querySelector(".b1-fr__faixa--cel .b1-fr-chip.is-on .b1-fr-chip__btn")));
    await waitFor(() => expect(onFilterChange).toHaveBeenCalledWith("sexo", null));
    const marcados = nativo.pedidos[0].pedido.opcoes.filter((/** @type {any} */ o) => o.marcado).map((/** @type {any} */ o) => o.titulo);
    expect(marcados).toEqual(["Fêmea"]);
  });

  it("Mais opções… abre a folha com condição", async () => {
    nativo.resposta = { id: "#mais" };
    render(<Faixa />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    await waitFor(() => expect(folhaAberta()).toBe(true));
  });
});

describe("F1b — coluna de cor com valor vazio", () => {
  it("o vazio vira Sem informação, depois das cores", async () => {
    nativo.resposta = { cancelou: true };
    const colunas = [{ id: "nome", label: "Nome" }, { id: "cor", label: "Cor", cellKind: "cor", corNomes: { "#ff0000": "Vermelho" } }];
    const linhas = [{ id: "1", nome: "A", cor: "#FF0000" }, { id: "2", nome: "B", cor: "" }];
    function FaixaDeCor() {
      const [slot, setSlot] = React.useState(/** @type {HTMLElement | null} */ (null));
      return (
        <FiltrosRapidosSlotContext.Provider value={slot}>
          <div ref={setSlot} />
          <FiltrosRapidos
            columns={colunas}
            rows={linhas}
            getFieldValue={(/** @type {any} */ l, /** @type {string} */ id) => l[id]}
            filters={{}}
            onFilterChange={() => {}}
            onClearFilters={() => {}}
            sort={{ key: "nome", direction: "asc" }}
            onSortChange={() => {}}
            storageKey="teste_d508"
            defaultIds={["cor"]}
          />
        </FiltrosRapidosSlotContext.Provider>
      );
    }
    render(<FaixaDeCor />);
    fireEvent.click(screen.getByRole("button", { name: /Cor/ }));
    await waitFor(() => expect(nativo.pedidos).toHaveLength(1));
    const titulos = nativo.pedidos[0].pedido.opcoes.map((/** @type {any} */ o) => o.titulo);
    expect(titulos).toEqual(["Todos", "Vermelho", "Sem informação", "Mais opções…"]);
    expect(titulos.every((/** @type {string} */ t) => t.trim().length > 0)).toBe(true);
  });
});

describe("F2 — escolha única da tela no pop-up do sistema", () => {
  it("as opções com ✓ na atual; a escolha chama onChange", async () => {
    nativo.resposta = { id: "inativos" };
    const onChange = vi.fn();
    const daTela = [
      {
        id: "situacao",
        rotulo: "Situação",
        nome: "Situação",
        valor: "ativos",
        padrao: "ativos",
        onChange,
        opcoes: [
          { value: "ativos", label: "Ativos" },
          { value: "inativos", label: "Inativos" },
        ],
      },
    ];
    render(<Faixa daTela={daTela} />);
    fireEvent.click(screen.getByLabelText("Situação"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("inativos"));
    const { pedido } = nativo.pedidos[0];
    expect(pedido.opcoes).toEqual([
      { id: "ativos", titulo: "Ativos", marcado: true },
      { id: "inativos", titulo: "Inativos", marcado: false },
    ]);
  });
});

describe("F3/F4 — um modelo só: a lista presa ao botão (D-PROD-523)", () => {
  const listaDaPagina = () => screen.queryByTestId("b1-fr-lista-do-botao");

  it("site/Android: a mesma lista, desenhada pela página, sem a folha antiga", async () => {
    nativo.ligado = false;
    const onFilterChange = vi.fn();
    render(<Faixa onFilterChange={onFilterChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    expect(nativo.pedidos).toHaveLength(0);
    expect(folhaAberta()).toBe(false);
    const lista = /** @type {HTMLElement} */ (listaDaPagina());
    expect(lista).toBeTruthy();
    const linhas = Array.from(lista.querySelectorAll(".b1-fr-op__txt")).map((el) => el.textContent);
    expect(linhas).toEqual(["Todos", "Fêmea", "Macho", "Mais opções…"]);
    fireEvent.click(screen.getByRole("option", { name: /Macho/ }));
    const [id, novo] = onFilterChange.mock.calls[0];
    expect(id).toBe("sexo");
    expect([...novo.valores]).toEqual(["Macho"]);
    await waitFor(() => expect(listaDaPagina()).toBeNull());
    expect(folhaAberta()).toBe(false);
  });

  it("site/Android: Mais opções… abre a folha com condição", () => {
    nativo.ligado = false;
    render(<Faixa />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    fireEvent.click(screen.getByRole("option", { name: /Mais opções/ }));
    expect(folhaAberta()).toBe(true);
  });

  it("o pop-up do sistema falhou (null): a mesma lista da página, nunca a folha", async () => {
    nativo.resposta = null;
    render(<Faixa />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    await waitFor(() => expect(listaDaPagina()).toBeTruthy());
    expect(folhaAberta()).toBe(false);
  });

  it("iPhone: um segundo toque enquanto o pop-up está aberto não abre nada por baixo", async () => {
    nativo.resposta = "aberto";
    render(<Faixa />);
    const botao = screen.getByRole("button", { name: /Sexo/ });
    fireEvent.click(botao);
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(nativo.pedidos).toHaveLength(1);
    await act(async () => nativo.responder({ cancelou: true }));
    expect(folhaAberta()).toBe(false);
    expect(listaDaPagina()).toBeNull();
    // fechado o pop-up, o próximo toque abre de novo
    fireEvent.click(botao);
    expect(nativo.pedidos).toHaveLength(2);
  });

  it("site/Android: tocar de novo no botão com a lista aberta só fecha a lista", async () => {
    nativo.ligado = false;
    render(<Faixa />);
    const botao = screen.getByRole("button", { name: /Sexo/ });
    fireEvent.click(botao);
    expect(listaDaPagina()).toBeTruthy();
    // o Radix passa a ouvir o toque fora no próximo ciclo
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    fireEvent.pointerDown(botao);
    fireEvent.click(botao);
    await waitFor(() => expect(listaDaPagina()).toBeNull());
    expect(folhaAberta()).toBe(false);
  });

  it("período continua na folha", () => {
    const daTela = [{ id: "per", tipo: "periodo", rotulo: "Período", nome: "Período", de: "", ate: "", onChange: () => {} }];
    render(<Faixa daTela={daTela} />);
    fireEvent.click(screen.getByLabelText("Período"));
    expect(nativo.pedidos).toHaveLength(0);
    expect(folhaAberta()).toBe(true);
  });
});
