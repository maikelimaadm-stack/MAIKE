/**
 * D-PROD-524 — o proprietário: "botão de pesquisa tem que abrir igual abre lá nos botões de configurar colunas […] se
 * for para iphone então vai ser o modelo deles padrão" e "referente o tipo de visualização ele não precisa abrir
 * listagem, ele só troca para os modelos […] toda vez que eu entrar no mobile ele sempre vai mostrar em card primeiro,
 * se eu clicar ele vai para tabela, se eu clicar de novo ele vai para registro".
 *
 * D-PROD-530 — a folha "Pesquisar" saiu: a lupa abre a barra em cima do teclado (ver `pesquisaNoTecladoD530.test.jsx`).
 *
 *  S1. A lupa abre a barra em cima do teclado, com o foco no campo; a lista filtra enquanto se digita.
 *  S2. O Enter aplica e fecha; a lupa fica marcada; o "Limpar pesquisa" do ⚡ tira a pesquisa.
 *  S3. O "Cancelar" volta ao que estava aplicado quando a barra abriu e fecha.
 *  S4. A barra não abre a lista de registros: a própria lista filtra.
 *  N1. No app do iPhone também é a barra da página (a folha do sistema não abre mais para a pesquisa).
 *  V1. A troca da visualização é um botão: a cada toque vai direto para a forma seguinte, sem abrir lista
 *      (Lista → Tabela → Registro → Lista…); só as formas que a tela tem; com uma forma só, sem o botão.
 *  V2. O celular abre a lista em cartões (`formaInicialDaLista`); o computador, em tabela.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

/** O app do iPhone: os testes ligam a lista do sistema e resolvem a folha quando querem. */
const nativo = vi.hoisted(() => ({
  disponivel: false,
  /** @type {{ resolver: (r: any) => void, recusar: (e: any) => void }} */
  fim: { resolver() {}, recusar() {} },
  /** @type {any} */
  ouvintes: null,
  abrir: /** @type {any} */ (null),
  atualizar: /** @type {any} */ (null),
  fechar: /** @type {any} */ (null),
}));

vi.mock("@/lib/nativo/abasNativasIos", async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  return {
    ...real,
    listaDoSistemaDisponivel: () => nativo.disponivel,
    abrirListaNativa: (/** @type {any} */ pedido) => nativo.abrir(pedido),
    atualizarListaNativa: (/** @type {any} */ troca) => nativo.atualizar(troca),
    fecharListaNativa: () => nativo.fechar(),
    ouvirListaNativa: async (/** @type {any} */ h) => {
      nativo.ouvintes = h;
      return () => {};
    },
  };
});

import CadastroListaChrome from "@/components/cadastro/base1/CadastroListaChrome";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { MobileShellProvider } from "@/lib/mobileShellContext";
import { formaInicialDaLista } from "@/hooks/useCadastroListaChromeState";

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

beforeEach(() => {
  nativo.disponivel = false;
  nativo.ouvintes = null;
  nativo.abrir = vi.fn(
    () =>
      new Promise((resolver, recusar) => {
        nativo.fim = { resolver, recusar };
      }),
  );
  nativo.atualizar = vi.fn(async () => {});
  nativo.fechar = vi.fn(async () => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const REGISTROS = [
  { id: "a", label: "Angus", secondary: "Lote 1" },
  { id: "b", label: "Brangus", secondary: "Lote 2" },
  { id: "c", label: "Canchim" },
];

/**
 * A lista como a tela a usa: o texto do campo, o que está aplicado e a forma de ver ficam num estado; os espiões
 * guardam cada chamada.
 * @param {{ inicial?: string, aplicado?: string, forma?: 'cards'|'table'|'record', comEscolha?: boolean,
 *   espioes: Record<string, any>, extra?: Record<string, any> }} p
 */
function Lista({ inicial = "", aplicado = "", forma = "cards", comEscolha = true, espioes, extra = {} }) {
  const [valor, setValor] = React.useState(inicial);
  const [aplicada, setAplicada] = React.useState(aplicado);
  const [ver, setVer] = React.useState(forma);
  const termo = valor.trim().toLowerCase();
  const sugestoes = termo ? REGISTROS.filter((r) => r.label.toLowerCase().includes(termo)) : [];
  return (
    <MobileShellProvider>
      <CadastroListaChrome
        {...BASE1_LISTA_INTEGRADA_VISUAL.chrome}
        selectedCount={0}
        viewMode={ver}
        recordMode={ver === "record"}
        recordEditing={false}
        onViewModeChange={(/** @type {any} */ v) => {
          espioes.ver(v);
          setVer(v);
        }}
        recordModeAvailable
        cardsModeAvailable
        onNew={vi.fn()}
        searchValue={valor}
        searchCommittedValue={aplicada}
        onSearchChange={(/** @type {string} */ v) => {
          espioes.mudar(v);
          setValor(v);
        }}
        onSearchApply={(/** @type {string | undefined} */ v) => {
          espioes.aplicar(v);
          setAplicada(v ?? valor);
        }}
        searchPlaceholder="Buscar…"
        searchSuggestions={sugestoes}
        onSearchSuggestionPick={comEscolha ? espioes.escolher : undefined}
        {...extra}
      >
        <div>conteúdo</div>
      </CadastroListaChrome>
    </MobileShellProvider>
  );
}

/** @param {Omit<Parameters<typeof Lista>[0], "espioes">} [p] */
function montar(p = {}) {
  const espioes = { ver: vi.fn(), mudar: vi.fn(), aplicar: vi.fn(), escolher: vi.fn() };
  const r = render(<Lista {...p} espioes={espioes} />);
  return { ...r, espioes };
}

const lupa = () => screen.getByTestId("busca-da-tela");
const barra = () => screen.getByTestId("mk-pesquisa-teclado");
const semBarra = () => expect(screen.queryByTestId("mk-pesquisa-teclado")).toBeNull();
const campo = () => /** @type {HTMLInputElement} */ (screen.getByTestId("mk-pesquisa-teclado-campo"));
const digitar = (/** @type {string} */ texto) => fireEvent.change(campo(), { target: { value: texto } });

/** Abre o ⚡ junto do Novo e devolve o menu dos itens. */
async function abrirRaio() {
  await act(async () => {
    fireEvent.click(within(screen.getByTestId("mk-dial-extras")).getByTestId("menu-da-tela"));
  });
  return screen.getByTestId("menu-da-tela-itens");
}

describe("S1 — D-PROD-530: a lupa abre a barra em cima do teclado (a folha \"Pesquisar\" saiu)", () => {
  it("abre com o foco no campo; sem folha; a lista filtra enquanto se digita", async () => {
    tela(true);
    const { espioes } = montar();
    semBarra();
    expect(lupa().getAttribute("aria-haspopup")).toBeNull();
    expect(lupa().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(lupa());
    expect(screen.queryByRole("dialog", { name: "Pesquisar" })).toBeNull();
    expect(barra().getAttribute("role")).toBe("search");
    expect(campo().getAttribute("placeholder")).toBe("Buscar…");
    expect(document.activeElement).toBe(campo());
    digitar("ang");
    expect(espioes.mudar).toHaveBeenLastCalledWith("ang");
    await waitFor(() => expect(espioes.aplicar).toHaveBeenLastCalledWith("ang"));
    // a barra continua aberta: nada de tela nova
    expect(barra()).toBeTruthy();
  });
});

describe("S2 — o Enter aplica; a lupa marcada; o \"Limpar pesquisa\" do ⚡", () => {
  it("o Enter aplica e fecha; a lupa fica marcada; o ⚡ ganha \"Limpar pesquisa\", que tira a pesquisa", async () => {
    tela(true);
    const { espioes } = montar();
    expect(lupa().classList.contains("is-filter-on")).toBe(false);
    // sem pesquisa aplicada, o ⚡ não tem "Limpar pesquisa"
    expect(within(await abrirRaio()).queryByRole("menuitem", { name: /Limpar pesquisa/ })).toBeNull();
    // D-PROD-564: o ⚡ é um menu suspenso; o Esc fecha sem escolher
    fireEvent.keyDown(screen.getByTestId("menu-da-tela-itens"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("menu-da-tela-itens")).toBeNull());

    fireEvent.click(lupa());
    digitar("bra");
    fireEvent.keyDown(campo(), { key: "Enter" });
    expect(espioes.aplicar).toHaveBeenCalledWith("bra");
    semBarra();
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
    expect(lupa().getAttribute("aria-expanded")).toBe("false");

    const itens = await abrirRaio();
    await act(async () => {
      fireEvent.click(within(itens).getByRole("menuitem", { name: /Limpar pesquisa/ }));
    });
    expect(espioes.mudar).toHaveBeenLastCalledWith("");
    expect(espioes.aplicar).toHaveBeenLastCalledWith("");
    expect(lupa().classList.contains("is-filter-on")).toBe(false);
  });

  it("tela que só marca searchActive (sem o valor aplicado) também ganha \"Limpar pesquisa\"", async () => {
    tela(true);
    const { espioes } = montar({ extra: { searchActive: true, searchCommittedValue: "" } });
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
    const itens = await abrirRaio();
    await act(async () => {
      fireEvent.click(within(itens).getByRole("menuitem", { name: /Limpar pesquisa/ }));
    });
    expect(espioes.mudar).toHaveBeenLastCalledWith("");
    expect(espioes.aplicar).toHaveBeenLastCalledWith("");
  });
});

describe("S3 — o \"Cancelar\" volta ao que estava aplicado", () => {
  it("volta ao aplicado quando a barra abriu e fecha", () => {
    tela(true);
    const { espioes } = montar({ inicial: "angus", aplicado: "angus" });
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
    fireEvent.click(lupa());
    expect(campo().value).toBe("angus");
    digitar("bra");
    fireEvent.keyDown(campo(), { key: "Escape" }); // D-PROD-564: sem o X redondo; o Esc cancela
    semBarra();
    expect(espioes.mudar).toHaveBeenLastCalledWith("angus");
    expect(espioes.aplicar).toHaveBeenLastCalledWith("angus");
    fireEvent.click(lupa());
    expect(campo().value).toBe("angus");
  });
});

describe("S4 — a barra não abre a lista de registros", () => {
  it("a própria lista filtra: nenhum registro para tocar na barra", () => {
    tela(true);
    const { espioes } = montar();
    fireEvent.click(lupa());
    digitar("ang");
    expect(within(barra()).queryAllByRole("option")).toHaveLength(0);
    expect(espioes.escolher).not.toHaveBeenCalled();
  });
});

describe("N1 — no iPhone também é a barra da página (a folha do sistema saiu, D-PROD-530)", () => {
  it("com a lista do sistema ligada, a lupa não abre a folha do sistema: abre a barra em cima do teclado", async () => {
    tela(true);
    nativo.disponivel = true;
    montar({ inicial: "ang" });
    await act(async () => {
      fireEvent.click(lupa());
    });
    expect(nativo.abrir).not.toHaveBeenCalled();
    expect(barra()).toBeTruthy();
    expect(campo().value).toBe("ang");
    // aberta a barra, a pilha flutuante (com a lupa) sai
    expect(screen.queryByTestId("busca-da-tela")).toBeNull();
  });
});

describe("V1 — a troca da visualização vai direto para a forma seguinte, sem abrir lista", () => {
  const troca = () => within(screen.getByTestId("mk-dial-extras")).getByTestId("troca-de-visualizacao");

  it("as três formas: Lista → Tabela → Registro → Lista; o ícone e o nome são os da forma atual", () => {
    tela(true);
    const { espioes } = montar({ forma: "cards" });
    expect(troca().classList.contains("mk-dial__extra")).toBe(true);
    expect(troca().getAttribute("data-forma")).toBe("cards");
    expect(troca().getAttribute("aria-label")).toBe("Visualização: Lista. Tocar troca para Tabela");
    expect(troca().getAttribute("title")).toBe("Ver como Tabela");
    expect(troca().querySelector("svg")).toBeTruthy();
    const icones = [troca().querySelector("svg")?.getAttribute("class")];

    fireEvent.click(troca());
    expect(espioes.ver).toHaveBeenLastCalledWith("table");
    expect(troca().getAttribute("data-forma")).toBe("table");
    expect(troca().getAttribute("aria-label")).toBe("Visualização: Tabela. Tocar troca para Registro");
    icones.push(troca().querySelector("svg")?.getAttribute("class"));

    fireEvent.click(troca());
    expect(espioes.ver).toHaveBeenLastCalledWith("record");
    expect(troca().getAttribute("data-forma")).toBe("record");
    expect(troca().getAttribute("aria-label")).toBe("Visualização: Registro. Tocar troca para Lista");
    icones.push(troca().querySelector("svg")?.getAttribute("class"));

    fireEvent.click(troca());
    expect(espioes.ver).toHaveBeenLastCalledWith("cards");
    expect(troca().getAttribute("data-forma")).toBe("cards");
    expect(espioes.ver.mock.calls.map((c) => c[0])).toEqual(["table", "record", "cards"]);
    // um ícone para cada forma
    expect(new Set(icones).size).toBe(3);
    // nenhuma lista de formas abre
    expect(screen.queryByTestId("menu-de-visualizacao")).toBeNull();
    expect(screen.queryByTestId("troca-de-visualizacao-itens")).toBeNull();
  });

  it("sem os cartões: Tabela → Registro → Tabela", () => {
    tela(true);
    const { espioes } = montar({ forma: "table", extra: { cardsModeAvailable: false } });
    expect(troca().getAttribute("data-forma")).toBe("table");
    fireEvent.click(troca());
    expect(troca().getAttribute("data-forma")).toBe("record");
    fireEvent.click(troca());
    expect(troca().getAttribute("data-forma")).toBe("table");
    expect(espioes.ver.mock.calls.map((c) => c[0])).toEqual(["record", "table"]);
  });

  it("sem o registro: Lista → Tabela → Lista", () => {
    tela(true);
    const { espioes } = montar({ forma: "cards", extra: { recordModeAvailable: false } });
    fireEvent.click(troca());
    fireEvent.click(troca());
    expect(espioes.ver.mock.calls.map((c) => c[0])).toEqual(["table", "cards"]);
  });

  it("uma forma só (ou sem a troca da tela): sem o botão", () => {
    tela(true);
    montar({ forma: "table", extra: { cardsModeAvailable: false, recordModeAvailable: false } });
    expect(screen.queryByTestId("troca-de-visualizacao")).toBeNull();
    cleanup();
    montar({ forma: "table", extra: { onViewModeChange: undefined } });
    expect(screen.queryByTestId("troca-de-visualizacao")).toBeNull();
  });

  it("o ⚡ não tem mais \"Ver como\"", async () => {
    tela(true);
    montar({ forma: "table" });
    const itens = await abrirRaio();
    expect(within(itens).queryByText("Ver como")).toBeNull();
    expect(within(itens).queryAllByRole("menuitemradio")).toHaveLength(0);
  });

  it("no computador: sem o botão de visualização do celular", () => {
    tela(false);
    montar({ forma: "table" });
    expect(screen.queryByTestId("troca-de-visualizacao")).toBeNull();
    expect(screen.queryByTestId("busca-da-tela")).toBeNull();
  });
});

describe("V2 — a forma em que a lista abre", () => {
  it("o celular abre em cartões; o computador, em tabela", () => {
    tela(true);
    expect(formaInicialDaLista()).toBe("cards");
    tela(false);
    expect(formaInicialDaLista()).toBe("table");
  });
});
