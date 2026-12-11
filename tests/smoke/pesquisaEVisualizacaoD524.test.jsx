/**
 * D-PROD-524 — o proprietário: "botão de pesquisa tem que abrir igual abre lá nos botões de configurar colunas […] se
 * for para iphone então vai ser o modelo deles padrão" e "referente o tipo de visualização ele não precisa abrir
 * listagem, ele só troca para os modelos […] toda vez que eu entrar no mobile ele sempre vai mostrar em card primeiro,
 * se eu clicar ele vai para tabela, se eu clicar de novo ele vai para registro".
 *
 *  S1. A lupa abre a folha "Pesquisar" (o padrão do "Configurar colunas"): o campo padrão com o foco e, embaixo, os
 *      registros que casam. Sem texto, "Digite para pesquisar"; sem resultado, "Nenhum registro encontrado".
 *  S2. O ✓ e o Enter aplicam e fecham; a lupa fica marcada; o "Limpar pesquisa" do ⚡ tira a pesquisa.
 *  S3. O ✕ descarta: volta ao que estava aplicado e fecha, sem aplicar.
 *  S4. Tocar num registro o escolhe (a tela decide); sem a escolha da tela, o rótulo vira a pesquisa.
 *  N1. No iPhone (app instalado com a lista do sistema): a folha do sistema com a barra de pesquisa da Apple; o
 *      "Filtrar" aplica, tocar num registro o escolhe, o "Cancelar" volta ao que estava aplicado.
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
const folha = () => screen.getByRole("dialog", { name: "Pesquisar" });
const semFolha = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "Pesquisar" })).toBeNull());
const campo = () => /** @type {HTMLInputElement} */ (within(screen.getByTestId("mk-pesquisa-campo")).getByRole("textbox"));
const digitar = (/** @type {string} */ texto) => fireEvent.change(campo(), { target: { value: texto } });
const linhas = () =>
  Array.from(folha().querySelectorAll(".mk-pesquisa__op")).map((b) =>
    Array.from(b.children).map((c) => c.textContent),
  );

/** Abre o ⚡ junto do Novo e devolve a folha dos itens. */
async function abrirRaio() {
  await act(async () => {
    fireEvent.click(within(screen.getByTestId("mk-dial-extras")).getByTestId("menu-da-tela"));
  });
  return screen.getByTestId("menu-da-tela-itens");
}

describe("S1 — a lupa abre a folha \"Pesquisar\", no padrão do \"Configurar colunas\"", () => {
  it("abre com o foco no campo padrão; sem texto pede para digitar; os registros que casam em linhas", async () => {
    tela(true);
    montar();
    expect(screen.queryByRole("dialog", { name: "Pesquisar" })).toBeNull();
    expect(lupa().getAttribute("aria-haspopup")).toBe("dialog");
    expect(lupa().getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(lupa());
    expect(folha().classList.contains("mk-pesquisa-sheet")).toBe(true);
    expect(folha().classList.contains("mk-config-sheet")).toBe(true);
    expect(lupa().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("mk-pesquisa-campo").classList.contains("mk-pill")).toBe(true);
    expect(campo().getAttribute("placeholder")).toBe("Buscar…");
    await waitFor(() => expect(document.activeElement).toBe(campo()));
    expect(within(folha()).getByText("Digite para pesquisar")).toBeTruthy();
    expect(linhas()).toEqual([]);

    digitar("ang");
    expect(linhas()).toEqual([
      ["Angus", "Lote 1"],
      ["Brangus", "Lote 2"],
    ]);
    expect(within(folha()).queryByText("Digite para pesquisar")).toBeNull();

    digitar("zebu");
    expect(linhas()).toEqual([]);
    expect(within(folha()).getByText("Nenhum registro encontrado")).toBeTruthy();
  });
});

describe("S2 — o ✓ e o Enter aplicam; a lupa marcada; o \"Limpar pesquisa\" do ⚡", () => {
  it("o ✓ aplica e fecha; a lupa fica marcada; o ⚡ ganha \"Limpar pesquisa\", que tira a pesquisa", async () => {
    tela(true);
    const { espioes } = montar();
    expect(lupa().classList.contains("is-filter-on")).toBe(false);
    // sem pesquisa aplicada, o ⚡ não tem "Limpar pesquisa"
    expect(within(await abrirRaio()).queryByRole("menuitem", { name: /Limpar pesquisa/ })).toBeNull();
    fireEvent.click(within(screen.getByRole("dialog", { name: "Mais opções" })).getByTestId("folha-concluido"));
    await waitFor(() => expect(screen.queryByTestId("menu-da-tela-itens")).toBeNull());

    fireEvent.click(lupa());
    digitar("bra");
    fireEvent.click(within(folha()).getByRole("button", { name: "Aplicar pesquisa" }));
    expect(espioes.aplicar).toHaveBeenCalledWith("bra");
    await semFolha();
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

  it("o Enter no campo aplica e fecha", async () => {
    tela(true);
    const { espioes } = montar();
    fireEvent.click(lupa());
    digitar("can");
    fireEvent.keyDown(campo(), { key: "Enter" });
    expect(espioes.aplicar).toHaveBeenCalledWith("can");
    await semFolha();
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
  });
});

describe("S3 — o ✕ descarta", () => {
  it("volta ao que estava aplicado e fecha, sem aplicar", async () => {
    tela(true);
    const { espioes } = montar({ inicial: "angus", aplicado: "angus" });
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
    fireEvent.click(lupa());
    expect(campo().value).toBe("angus");
    digitar("bra");
    fireEvent.click(within(folha()).getByRole("button", { name: "Fechar" }));
    await semFolha();
    expect(espioes.mudar).toHaveBeenLastCalledWith("angus");
    expect(espioes.aplicar).not.toHaveBeenCalled();
    fireEvent.click(lupa());
    expect(campo().value).toBe("angus");
  });

  it("sem mudança, o ✕ só fecha", async () => {
    tela(true);
    const { espioes } = montar();
    fireEvent.click(lupa());
    fireEvent.click(within(folha()).getByRole("button", { name: "Fechar" }));
    await semFolha();
    expect(espioes.mudar).not.toHaveBeenCalled();
    expect(espioes.aplicar).not.toHaveBeenCalled();
  });
});

describe("S4 — tocar num registro", () => {
  it("com a escolha da tela: chama a escolha com o registro e fecha", async () => {
    tela(true);
    const { espioes } = montar();
    fireEvent.click(lupa());
    digitar("ang");
    fireEvent.click(within(folha()).getByRole("option", { name: /Brangus/ }));
    expect(espioes.escolher).toHaveBeenCalledWith(REGISTROS[1]);
    expect(espioes.aplicar).not.toHaveBeenCalled();
    await semFolha();
  });

  it("sem a escolha da tela: o rótulo vira a pesquisa aplicada", async () => {
    tela(true);
    const { espioes } = montar({ comEscolha: false });
    fireEvent.click(lupa());
    digitar("can");
    fireEvent.click(within(folha()).getByRole("option", { name: /Canchim/ }));
    expect(espioes.mudar).toHaveBeenLastCalledWith("Canchim");
    expect(espioes.aplicar).toHaveBeenCalledWith("Canchim");
    await semFolha();
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
  });
});

describe("N1 — no iPhone, a folha do sistema com a barra de pesquisa da Apple", () => {
  /** @param {Omit<Parameters<typeof Lista>[0], "espioes">} [p] */
  async function abrirNoSistema(p) {
    tela(true);
    nativo.disponivel = true;
    const r = montar(p);
    await act(async () => {
      fireEvent.click(lupa());
    });
    return r;
  }

  it("o pedido: título \"Pesquisar\", pesquisa da página, \"Filtrar\", o texto atual e o teclado aberto; sem a folha da página", async () => {
    await abrirNoSistema({ inicial: "ang", aplicado: "" });
    expect(nativo.abrir).toHaveBeenCalledTimes(1);
    const pedido = nativo.abrir.mock.calls[0][0];
    expect(pedido).toMatchObject({
      titulo: "Pesquisar",
      remota: true,
      pesquisa: true,
      acao: "Filtrar",
      termo: "ang",
      focar: true,
      dica: "Buscar",
      multipla: false,
    });
    expect(pedido.opcoes).toEqual([
      { id: "a", rotulo: "Angus", detalhe: "Lote 1" },
      { id: "b", rotulo: "Brangus", detalhe: "Lote 2" },
    ]);
    expect(screen.queryByRole("dialog", { name: "Pesquisar" })).toBeNull();
    expect(screen.queryByTestId("mk-pesquisa-campo")).toBeNull();
    expect(lupa().getAttribute("aria-expanded")).toBe("true");
  });

  it("o texto digitado no sistema volta para a página, que manda os registros que casam", async () => {
    const { espioes } = await abrirNoSistema();
    expect(nativo.abrir.mock.calls[0][0].vazio).toBe("Digite para pesquisar");
    await act(async () => {
      nativo.ouvintes.aoPesquisar("can");
    });
    expect(espioes.mudar).toHaveBeenCalledWith("can");
    await waitFor(() =>
      expect(nativo.atualizar).toHaveBeenCalledWith(expect.objectContaining({ opcoes: [{ id: "c", rotulo: "Canchim" }] })),
    );
  });

  it("o \"Filtrar\" aplica o texto pesquisado e fecha", async () => {
    const { espioes } = await abrirNoSistema();
    await act(async () => {
      nativo.fim.resolver({ acao: true, termo: "bra" });
    });
    expect(espioes.aplicar).toHaveBeenCalledWith("bra");
    expect(espioes.mudar).not.toHaveBeenCalled();
    expect(lupa().getAttribute("aria-expanded")).toBe("false");
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
    expect(nativo.fechar).toHaveBeenCalled();
  });

  it("limpar a busca no sistema e tocar em \"Filtrar\" tira a pesquisa (não volta o texto anterior)", async () => {
    const { espioes } = await abrirNoSistema({ inicial: "angus", aplicado: "angus" });
    await act(async () => {
      nativo.fim.resolver({ acao: true, termo: "" });
    });
    expect(espioes.aplicar).toHaveBeenLastCalledWith("");
    expect(lupa().classList.contains("is-filter-on")).toBe(false);
  });

  it("tocar num registro chama a escolha da tela", async () => {
    const { espioes } = await abrirNoSistema({ inicial: "ang" });
    await act(async () => {
      nativo.fim.resolver({ ids: ["b"] });
    });
    expect(espioes.escolher).toHaveBeenCalledWith(REGISTROS[1]);
    expect(espioes.aplicar).not.toHaveBeenCalled();
    expect(espioes.mudar).not.toHaveBeenCalled();
    expect(lupa().getAttribute("aria-expanded")).toBe("false");
  });

  it("o \"Cancelar\" volta ao que estava aplicado, sem aplicar", async () => {
    const { espioes } = await abrirNoSistema({ inicial: "angus", aplicado: "angus" });
    expect(nativo.abrir.mock.calls[0][0].termo).toBe("angus");
    await act(async () => {
      nativo.ouvintes.aoPesquisar("bra");
    });
    await act(async () => {
      nativo.fim.resolver({ ids: [] });
    });
    expect(espioes.mudar).toHaveBeenLastCalledWith("angus");
    expect(espioes.aplicar).not.toHaveBeenCalled();
    expect(lupa().getAttribute("aria-expanded")).toBe("false");
  });

  it("o sistema recusou: a folha da página abre no lugar", async () => {
    await abrirNoSistema();
    await act(async () => {
      nativo.fim.recusar(new Error("ocupado"));
    });
    expect(folha().classList.contains("mk-pesquisa-sheet")).toBe(true);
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
