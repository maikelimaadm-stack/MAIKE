/**
 * D-PROD-508 → D-PROD-524 — o proprietário: os botões de filtro abrem no mesmo modelo da pesquisa e do "Configurar
 * colunas": a folha. No iPhone (app instalado) a escolha simples é a lista do sistema, a folha da Apple.
 *
 *  F1. iPhone: o botão de um filtro de coluna abre a lista do sistema: "Todos" e os valores (marca no escolhido) e a
 *      ação "Mais opções"; escolher um valor filtra por ele, "Todos" tira o filtro, "Mais opções" abre a folha com condição.
 *  F2. iPhone: o botão de uma escolha única da tela abre a lista do sistema com as opções; a escolha chama `onChange`.
 *  F3. Site/Android: o toque abre direto a folha da página do filtro (nunca a lista presa ao botão). O sistema recusou:
 *      a folha da página no lugar. Um segundo toque com a lista ou a folha aberta não abre outra.
 *  F4. Período (da tela) e data (da coluna) vão direto à folha da página.
 */
import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";

const nativo = vi.hoisted(() => ({
  ligado: true,
  /** "aberto": a lista do sistema fica na tela até o teste responder; "recusa": o sistema recusa. */
  resposta: /** @type {any} */ (null),
  pedidos: /** @type {any[]} */ ([]),
  responder: /** @type {(v: any) => void} */ (() => {}),
}));
vi.mock("@/lib/nativo/abasNativasIos", async (original) => ({
  .../** @type {any} */ (await original()),
  listaDoSistemaDisponivel: () => nativo.ligado,
  corDaAbaAtiva: () => "",
  abrirListaNativa: (/** @type {any} */ pedido) => {
    nativo.pedidos.push(pedido);
    if (nativo.resposta === "aberto") return new Promise((r) => (nativo.responder = r));
    if (nativo.resposta === "recusa") return Promise.reject(new Error("outra janela aberta"));
    return Promise.resolve(nativo.resposta);
  },
  atualizarListaNativa: async () => ({}),
  fecharListaNativa: async () => ({}),
  ouvirListaNativa: async () => () => {},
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

describe("F1 — iPhone: filtro de coluna na lista do sistema (D-PROD-524)", () => {
  it("Todos e os valores em ordem, marca em Todos e a ação Mais opções; escolher um valor filtra por ele", async () => {
    nativo.resposta = { ids: ["v:Macho"] };
    const onFilterChange = vi.fn();
    render(<Faixa onFilterChange={onFilterChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    await waitFor(() => expect(onFilterChange).toHaveBeenCalled());
    expect(nativo.pedidos).toHaveLength(1);
    const pedido = nativo.pedidos[0];
    expect(pedido.titulo).toBe("Sexo");
    expect(pedido.opcoes).toEqual([
      { id: "#todos", rotulo: "Todos" },
      { id: "v:Fêmea", rotulo: "Fêmea" },
      { id: "v:Macho", rotulo: "Macho" },
    ]);
    expect(pedido.marcados).toEqual(["#todos"]);
    expect(pedido.acao).toBe("Mais opções");
    expect(pedido.multipla).toBe(false);
    const [id, novo] = onFilterChange.mock.calls[0];
    expect(id).toBe("sexo");
    expect([...novo.valores]).toEqual(["Macho"]);
    expect(folhaAberta()).toBe(false);
  });

  it("com um valor escolhido, a marca nele; Todos tira o filtro", async () => {
    nativo.resposta = { ids: ["#todos"] };
    const onFilterChange = vi.fn();
    render(<Faixa filters={{ sexo: { op: "", v1: "", v2: "", valores: new Set(["Fêmea"]) } }} onFilterChange={onFilterChange} />);
    fireEvent.click(/** @type {HTMLElement} */ (document.querySelector(".b1-fr__faixa--cel .b1-fr-chip.is-on .b1-fr-chip__btn")));
    await waitFor(() => expect(onFilterChange).toHaveBeenCalledWith("sexo", null));
    expect(nativo.pedidos[0].marcados).toEqual(["v:Fêmea"]);
  });

  it("Mais opções abre a folha da página com condição", async () => {
    nativo.resposta = { acao: true };
    const onFilterChange = vi.fn();
    render(<Faixa onFilterChange={onFilterChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    await waitFor(() => expect(folhaAberta()).toBe(true));
    expect(document.querySelector('.mk-sheet[aria-label="Sexo"]')).not.toBeNull();
    expect(onFilterChange).not.toHaveBeenCalled();
  });

  it("cancelar só fecha: nada filtra, nenhuma folha", async () => {
    nativo.resposta = { cancelou: true };
    const onFilterChange = vi.fn();
    render(<Faixa onFilterChange={onFilterChange} />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    await waitFor(() => expect(nativo.pedidos).toHaveLength(1));
    await act(async () => {});
    expect(onFilterChange).not.toHaveBeenCalled();
    expect(folhaAberta()).toBe(false);
  });
});

describe("F1b — coluna de cor com valor vazio", () => {
  it("o nome da cor e o vazio como Sem informação, depois das cores", async () => {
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
    const rotulos = nativo.pedidos[0].opcoes.map((/** @type {any} */ o) => o.rotulo);
    expect(rotulos).toEqual(["Todos", "Vermelho", "Sem informação"]);
    expect(rotulos.every((/** @type {string} */ t) => t.trim().length > 0)).toBe(true);
  });
});

const SITUACAO = (/** @type {any} */ onChange) => [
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

describe("F2 — iPhone: escolha única da tela na lista do sistema (D-PROD-524)", () => {
  it("as opções com a marca na atual; a escolha chama onChange", async () => {
    nativo.resposta = { ids: ["inativos"] };
    const onChange = vi.fn();
    render(<Faixa daTela={SITUACAO(onChange)} />);
    fireEvent.click(screen.getByLabelText("Situação"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("inativos"));
    const pedido = nativo.pedidos[0];
    expect(pedido.titulo).toBe("Situação");
    expect(pedido.opcoes).toEqual([
      { id: "ativos", rotulo: "Ativos" },
      { id: "inativos", rotulo: "Inativos" },
    ]);
    expect(pedido.marcados).toEqual(["ativos"]);
    expect(pedido.acao).toBeUndefined();
    expect(folhaAberta()).toBe(false);
  });
});

describe("F3/F4 — a folha da página: site/Android, recusa do sistema, período e data (D-PROD-524)", () => {
  const listaPresaAoBotao = () => screen.queryByTestId("b1-fr-lista-do-botao");

  it("site/Android: o filtro de coluna abre direto a folha do filtro, sem a lista presa ao botão", () => {
    nativo.ligado = false;
    render(<Faixa />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    expect(nativo.pedidos).toHaveLength(0);
    expect(listaPresaAoBotao()).toBeNull();
    expect(document.querySelector('.mk-sheet[aria-label="Sexo"]')).not.toBeNull();
  });

  it("site/Android: a escolha única da tela abre direto a folha do filtro", () => {
    nativo.ligado = false;
    const onChange = vi.fn();
    render(<Faixa daTela={SITUACAO(onChange)} />);
    fireEvent.click(screen.getByLabelText("Situação"));
    expect(nativo.pedidos).toHaveLength(0);
    expect(listaPresaAoBotao()).toBeNull();
    expect(document.querySelector('.mk-sheet[aria-label="Situação"]')).not.toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("iPhone: o sistema recusou → a folha da página do filtro abre no lugar", async () => {
    nativo.resposta = "recusa";
    render(<Faixa />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    await waitFor(() => expect(document.querySelector('.mk-sheet[aria-label="Sexo"]')).not.toBeNull());
    expect(nativo.pedidos).toHaveLength(1);
    expect(listaPresaAoBotao()).toBeNull();
  });

  it("iPhone: um segundo toque com a lista do sistema aberta não abre outra", async () => {
    nativo.resposta = "aberto";
    render(<Faixa />);
    const botao = screen.getByRole("button", { name: /Sexo/ });
    fireEvent.click(botao);
    await waitFor(() => expect(nativo.pedidos).toHaveLength(1));
    fireEvent.click(botao);
    fireEvent.click(botao);
    await act(async () => {});
    expect(nativo.pedidos).toHaveLength(1);
    expect(folhaAberta()).toBe(false);
    await act(async () => nativo.responder({ cancelou: true }));
    expect(folhaAberta()).toBe(false);
    // fechada a lista, o próximo toque abre de novo
    fireEvent.click(botao);
    await waitFor(() => expect(nativo.pedidos).toHaveLength(2));
  });

  it("site/Android: um segundo toque com a folha aberta não abre outra", () => {
    nativo.ligado = false;
    render(<Faixa />);
    const botao = screen.getByRole("button", { name: /Sexo/ });
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(document.querySelectorAll(".mk-sheet")).toHaveLength(1);
  });

  it("período vai direto à folha, também no iPhone", () => {
    const daTela = [{ id: "per", tipo: "periodo", rotulo: "Período", nome: "Período", de: "", ate: "", onChange: () => {} }];
    render(<Faixa daTela={daTela} />);
    fireEvent.click(screen.getByLabelText("Período"));
    expect(nativo.pedidos).toHaveLength(0);
    expect(folhaAberta()).toBe(true);
  });

  it("coluna de data vai direto à folha, também no iPhone", () => {
    const colunas = [{ id: "nome", label: "Nome" }, { id: "nasc", label: "Nascimento", filterKind: "data" }];
    const linhas = [{ id: "1", nome: "A", nasc: "2024-01-02" }, { id: "2", nome: "B", nasc: "2024-03-04" }];
    function FaixaDeData() {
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
            defaultIds={["nasc"]}
          />
        </FiltrosRapidosSlotContext.Provider>
      );
    }
    render(<FaixaDeData />);
    fireEvent.click(screen.getByRole("button", { name: /Nascimento/ }));
    expect(nativo.pedidos).toHaveLength(0);
    expect(folhaAberta()).toBe(true);
  });
});
