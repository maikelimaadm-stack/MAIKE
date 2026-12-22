/**
 * D-PROD-564 — as listas do Base1 num padrão só, no computador, no site do celular e no app (R14).
 *
 *  P1. Toda janela que abre uma lista é cinza agrupada, com grupos brancos e linhas finas (o jeito da folha da conta),
 *      sem vidro.
 *  P2. A pílula do filtro ligado mostra só o nome (e a contagem com mais de um valor), não os valores escolhidos.
 *  P3. A condição do filtro (contém, igual, maior…) abre o menu suspenso padrão, sem a faixa grossa.
 *  P4. O ⚡ "Mais opções" abre o menu suspenso padrão: o do aparelho quando ele existe, senão o da página.
 *  P5. "Campos da lista/dos cartões" em seções agrupadas, com o ✓ alinhado à direita.
 *  P6. A barra do modo de seleção saiu; as ações dos marcados ficam no ⚡ (e no botão flutuante).
 *  P7. A pesquisa: o ✓ ou o Enter aplicam e recolhem; sem o X fora do campo (o de limpar fica dentro).
 *  P8. O "⋯" do cabeçalho da tabela abre o mesmo menu suspenso.
 *  P9. A pesquisa das janelas de filtro no jeito do sistema; texto de 17px no celular e 14px no computador.
 *  P10. Tabela com a linha cinza suave entre as linhas e em volta.
 *  P11. Caixa de marcar com um formato só; toque de 44px no celular.
 *  P12. O voltar é só o ‹, com o nome "Voltar".
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const sistema = vi.hoisted(() => ({ ligado: false, resposta: /** @type {any} */ (null), pedidos: /** @type {any[]} */ ([]) }));
vi.mock("@/lib/nativo/menuDoSistema", async (original) => {
  const real = /** @type {Record<string, any>} */ (await original());
  return {
    ...real,
    menuDoSistemaLigado: () => sistema.ligado,
    abrirMenuDoSistema: async (/** @type {any} */ botao, /** @type {any} */ pedido) => {
      sistema.pedidos.push(pedido);
      return sistema.ligado ? sistema.resposta : null;
    },
  };
});

import MenuDaTela from "@/components/common/MenuDaTela";
import CadastroListaChrome from "@/components/cadastro/base1/CadastroListaChrome";
import CadastroSearchPill from "@/components/cadastro/base1/CadastroSearchPill";
import BarraDePesquisaNoTeclado from "@/components/cadastro/base1/BarraDePesquisaNoTeclado";
import CadastroWorkspaceHeader from "@/components/cadastro/base1/CadastroWorkspaceHeader";
import { ConfiguracaoCamposCardsB1Dialog } from "@/components/cadastro/base1/ConfiguracaoCardsB1Dialogs";
import FiltrosRapidos, { FiltrosRapidosSlotContext } from "@/components/cadastro/base1/FiltrosRapidos";
import { itensDoMenuDaLista, escolherNoMenuDaLista } from "@/components/cadastro/base1/menuDaListaCelular";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { MobileShellProvider } from "@/lib/mobileShellContext";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const CSS = ler("src/styles/mk-listas-padrao.css");
/** O corpo da primeira regra que começa com o seletor. */
const regra = (/** @type {string} */ seletor) => {
  const i = CSS.indexOf(seletor);
  expect(i, seletor).toBeGreaterThan(-1);
  return CSS.slice(i, CSS.indexOf("}", i));
};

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
  sistema.ligado = false;
  sistema.resposta = null;
  sistema.pedidos = [];
});

const ITENS = [
  { id: "secao:ver", titulo: "Ver como", emLinha: true, filhos: [{ id: "ver:table", titulo: "Tabela", simbolo: "tablecells", marcado: true }, { id: "ver:cards", titulo: "Lista", simbolo: "list.bullet", marcado: false }] },
  { id: "secao:lista", titulo: "", emLinha: true, filhos: [{ id: "item:export", titulo: "Exportar", simbolo: "square.and.arrow.up" }, { id: "item:apagar", titulo: "Excluir", simbolo: "trash", destrutivo: true }] },
];

describe("P1 — janelas cinzas agrupadas, sem vidro", () => {
  it("o arquivo entra no index.css antes de ds-legado.css (que continua o último)", () => {
    const idx = ler("src/index.css");
    const a = idx.indexOf('"./styles/mk-listas-padrao.css"');
    expect(a).toBeGreaterThan(idx.indexOf('"./styles/base1-iphone-d503.css"'));
    expect(a).toBeLessThan(idx.indexOf('"./styles/ds-legado.css"'));
  });
  it("menus suspensos, janelas da faixa e folhas do celular: fundo --ds-bg, sem desfoque", () => {
    const r = regra(":is(\n  .mk-ms-pop,");
    for (const sel of [".mk-ms-pop", ".mk-menu-preso", ".mk-sel-pop.b1-lista-pop.b1-fr-pop", ".mk-sheet.mk-base1-sheet", ".mk-sheet.mk-config-sheet"]) {
      expect(r).toContain(sel);
    }
    expect(r).toMatch(/background: var\(--ds-bg\) !important/);
    expect(r).toMatch(/backdrop-filter: none !important/);
  });
  it("os grupos são brancos e arredondados; a linha fina entre os itens", () => {
    const g = regra(".mk-ms__grupo:not(");
    expect(g).toMatch(/background: var\(--ds-superficie\)/);
    expect(g).toMatch(/border-radius: var\(--mk-lp-raio-grupo\)/);
    expect(regra(".mk-ms__linha + .mk-ms__linha:not(")).toMatch(/background: var\(--ds-linha\)/);
    expect(regra(":is(.mk-sel-pop.b1-fr-pop, .mk-sheet.mk-base1-sheet) .b1-fr-lista:not(")).toMatch(/background: var\(--ds-superficie\) !important/);
  });
  it("só tokens: nenhuma cor escrita à mão", () => {
    expect(CSS.replace(/url\("data:[^"]*"\)/g, "")).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);
  });
});

describe("P2 — a pílula ligada mostra só o nome", () => {
  function Faixa({ filters }) {
    const [slot, setSlot] = React.useState(null);
    return (
      <FiltrosRapidosSlotContext.Provider value={slot}>
        <div ref={setSlot} />
        <FiltrosRapidos
          columns={[{ id: "sexo", label: "Sexo" }, { id: "nome", label: "Nome" }]}
          rows={[{ id: "1", sexo: "Macho", nome: "A" }, { id: "2", sexo: "Fêmea", nome: "B" }]}
          getFieldValue={(l, id) => l[id]}
          filters={filters}
          onFilterChange={() => {}}
          onClearFilters={() => {}}
          sort={{ key: "nome", direction: "asc" }}
          onSortChange={() => {}}
          storageKey="teste_p2"
          defaultIds={["sexo"]}
        />
      </FiltrosRapidosSlotContext.Provider>
    );
  }
  afterEach(() => localStorage.removeItem("teste_p2_filtrosRapidos"));

  it("um valor: só o nome; dois valores: o nome e a contagem", () => {
    tela(false);
    const { rerender } = render(<Faixa filters={{ sexo: { op: "", v1: "", v2: "", valores: new Set(["Macho"]) } }} />);
    const pilula = screen.getByRole("button", { name: "Sexo: filtrado" });
    expect(pilula.textContent).toBe("Sexo");
    expect(screen.queryByText("Macho")).toBeNull();
    rerender(<Faixa filters={{ sexo: { op: "", v1: "", v2: "", valores: new Set(["Macho", "Fêmea"]) } }} />);
    expect(screen.getByRole("button", { name: "Sexo: filtrado" }).querySelector(".b1-fr-chip__n")?.textContent).toBe("2");
  });
  it("o código não desenha mais o valor dentro da pílula", () => {
    expect(ler("src/components/cadastro/base1/FiltrosRapidos.jsx")).not.toMatch(/b1-fr-chip__val/);
  });
});

describe("P3 — a condição no menu suspenso padrão", () => {
  it("usa o menu preso ao campo (o do aparelho primeiro) e não tem a lista embutida nem a faixa grossa", () => {
    const src = ler("src/components/cadastro/base1/FiltrosRapidos.jsx");
    expect(src).toMatch(/<MenuPresoAoCampo[\s\S]*?testId="b1-fr-condicoes"/);
    expect(src).not.toMatch(/b1-fr-regra__lista|b1-fr-cond-ativa/);
  });
});

describe("P4 — o ⚡ abre o menu suspenso padrão", () => {
  it("sem o do aparelho: o menu da página, preso ao botão, com seções, ✓ à esquerda (D-PROD-568) e destrutivo em vermelho", async () => {
    const aoEscolher = vi.fn();
    render(<MenuDaTela menu={{ itens: ITENS, aoEscolher }} />);
    const botao = screen.getByRole("button", { name: "Mais opções" });
    expect(botao.getAttribute("aria-haspopup")).toBe("menu");
    await act(async () => fireEvent.click(botao));
    const menu = screen.getByTestId("menu-da-tela-itens");
    expect(menu.getAttribute("role")).toBe("menu");
    expect(menu.closest(".mk-ms-pop")).not.toBeNull();
    expect(document.querySelector(".mk-sheet")).toBeNull();
    const tabela = within(menu).getByRole("menuitemradio", { name: "Tabela" });
    expect(tabela.firstElementChild?.querySelector(".mk-ms__marca")).not.toBeNull();
    expect(within(menu).getByRole("menuitem", { name: "Excluir" }).classList.contains("is-destrutivo")).toBe(true);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Exportar" }));
    expect(aoEscolher).toHaveBeenCalledWith("item:export");
  });
  it("com o do aparelho: pergunta a ele e não desenha o da página", async () => {
    sistema.ligado = true;
    sistema.resposta = { id: "item:export" };
    const aoEscolher = vi.fn();
    render(<MenuDaTela menu={{ itens: ITENS, aoEscolher }} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Mais opções" })));
    expect(sistema.pedidos).toHaveLength(1);
    expect(sistema.pedidos[0].opcoes.map((/** @type {any} */ o) => o.id)).toEqual(["ver:table", "ver:cards", "item:export", "item:apagar"]);
    expect(aoEscolher).toHaveBeenCalledWith("item:export");
    expect(screen.queryByTestId("menu-da-tela-itens")).toBeNull();
  });
});

describe("P5 — campos da lista em seções agrupadas", () => {
  const COLUNAS = [
    { id: "nome", label: "Nome" },
    { id: "peso", label: "Peso" },
    { id: "brinco", label: "Brinco" },
  ];
  it("os escolhidos na ordem deles; os outros em ordem alfabética; marcar move e aplica", () => {
    tela(false);
    const aoAplicar = vi.fn();
    render(<ConfiguracaoCamposCardsB1Dialog open onFechar={() => {}} columns={COLUNAS} value={["peso"]} onAplicar={aoAplicar} onRestaurar={() => {}} />);
    const janela = screen.getByTestId("b1-cards-fields-dialog");
    const secoes = within(janela).getAllByRole("region");
    expect(secoes.map((s) => s.getAttribute("aria-label"))).toEqual(["No cartão (1 de 3)", "Outros campos"]);
    expect(within(secoes[1]).getAllByRole("checkbox").map((c) => c.textContent)).toEqual(["Brinco", "Nome"]);
    expect(within(secoes[0]).getByRole("checkbox", { name: "Peso" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(secoes[1]).getByRole("checkbox", { name: "Nome" }));
    expect(within(janela).getByRole("region", { name: "No cartão (2 de 3)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pronto" }));
    expect(aoAplicar).toHaveBeenCalledWith(["peso", "nome"]);
  });
  it("o ✓ fica à direita do nome", () => {
    const src = ler("src/components/cadastro/base1/ConfiguracaoCardsB1Dialogs.jsx");
    expect(src).toMatch(/mk-cfg-linha__nome[\s\S]*mk-cfg-linha__marca/);
  });
});

describe("P6 — sem a barra do modo de seleção; as ações dos marcados no ⚡", () => {
  it("o menu da lista começa com a seção dos marcados, e a escolha volta para a ação", () => {
    const itens = itensDoMenuDaLista({
      selecao: [{ key: "duplicar", label: "Duplicar" }, { key: "excluir", label: "Excluir", destrutivo: true }],
      tituloDaSelecao: "2 selecionados",
    });
    expect(itens[0]).toMatchObject({ id: "secao:selecao", titulo: "2 selecionados" });
    expect(itens[0].filhos?.map((f) => f.id)).toEqual(["sel:duplicar", "sel:excluir"]);
    const aoSelecao = vi.fn();
    expect(escolherNoMenuDaLista("sel:excluir", { aoSelecao })).toBe(true);
    expect(aoSelecao).toHaveBeenCalledWith("excluir");
  });
  it("celular com uma linha marcada: nada de barra embaixo; o ⚡ mostra Editar, Duplicar e Excluir", async () => {
    tela(true);
    const onDelete = vi.fn();
    render(
      <MobileShellProvider>
        <CadastroListaChrome
          {...BASE1_LISTA_INTEGRADA_VISUAL.chrome}
          selectedCount={1}
          viewMode="table"
          onViewModeChange={vi.fn()}
          recordModeAvailable
          cardsModeAvailable
          onNew={vi.fn()}
          onEdit={vi.fn()}
          onDuplicate={vi.fn()}
          onDelete={onDelete}
          searchValue=""
          searchCommittedValue=""
          onSearchChange={vi.fn()}
          onSearchApply={vi.fn()}
        >
          <div>conteúdo</div>
        </CadastroListaChrome>
      </MobileShellProvider>,
    );
    expect(screen.queryByTestId("mk-selbar")).toBeNull();
    expect(document.body.classList.contains("mk-com-selbar")).toBe(false);
    await act(async () => fireEvent.click(within(screen.getByTestId("mk-dial-extras")).getByTestId("menu-da-tela")));
    const menu = screen.getByTestId("menu-da-tela-itens");
    const grupo = within(menu).getAllByRole("group")[0];
    expect(within(grupo).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Editar", "Duplicar", "Excluir"]);
    fireEvent.click(within(grupo).getByRole("menuitem", { name: "Excluir" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
  it("o componente da barra saiu", () => {
    expect(fs.existsSync(path.join(RAIZ, "src/components/cadastro/base1/CadastroBarraSelecao.jsx"))).toBe(false);
  });
});

describe("P7 — a pesquisa aplica e recolhe", () => {
  it("computador: o ✓ aplica e avisa para recolher; sem o Cancelar do lado de fora", () => {
    const onApply = vi.fn();
    const onDone = vi.fn();
    render(<CadastroSearchPill value="ang" onChange={() => {}} onApply={onApply} onDone={onDone} suggestions={[]} />);
    const campo = screen.getByPlaceholderText("Buscar…");
    fireEvent.focus(campo);
    expect(screen.queryByRole("button", { name: "Cancelar" })).toBeNull();
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(onApply).toHaveBeenCalledWith("ang");
    expect(onDone).toHaveBeenCalledTimes(1);
  });
  it("celular: sem o X redondo fora; sair do campo aplica e fecha; o ⓧ de limpar fica dentro", () => {
    const aoFechar = vi.fn();
    const aoAplicar = vi.fn();
    render(<BarraDePesquisaNoTeclado aberta aoFechar={aoFechar} valor="bra" aoMudar={() => {}} aoAplicar={aoAplicar} />);
    expect(screen.queryByTestId("mk-pesquisa-teclado-cancelar")).toBeNull();
    expect(screen.getByRole("button", { name: "Limpar pesquisa" }).closest(".mk-pesquisa-teclado__pilula")).not.toBeNull();
    fireEvent.blur(screen.getByRole("searchbox"));
    expect(aoAplicar).toHaveBeenCalledWith("bra");
    expect(aoFechar).toHaveBeenCalled();
  });
});

describe("P8 — o ⋯ do cabeçalho da tabela no menu suspenso", () => {
  it("a grade usa o MenuSuspenso, não mais o popover com a lista própria", () => {
    const grid = ler("src/components/cadastro/base1/Base1Grid.jsx");
    expect(grid).toMatch(/<MenuSuspenso[\s\S]*?className=\{cn\("th-menu"/);
    expect(grid).not.toMatch(/MenuList|B1Popover/);
  });
});

describe("P9 — pesquisa e texto das janelas de filtro", () => {
  it("cápsula cinza, sem borda e sem sombra, com a lupa", () => {
    const r = regra(":is(.mk-sel-pop.b1-fr-pop, .mk-sheet.mk-base1-sheet) .b1-pq:not(");
    expect(r).toMatch(/background: var\(--ds-busca-fundo\) !important/);
    expect(r).toMatch(/border: 0 !important/);
    expect(r).toMatch(/box-shadow: none !important/);
    expect(CSS).toMatch(/\.b1-pq:not\([^)]*\)::before \{[^}]*mask:/);
  });
  it("17px no celular, 14px no computador (só a largura decide)", () => {
    expect(CSS).toMatch(/:root \{\s*--mk-lp-texto: 14px;/);
    expect(CSS).toMatch(/@media \(max-width: 767px\) \{\s*:root \{\s*--mk-lp-texto: 17px;/);
    expect(CSS).not.toMatch(/data-ds-interacao-host/);
  });
});

describe("P10 — linhas da tabela", () => {
  it("linha cinza suave entre as linhas e em volta da tabela", () => {
    expect(regra(":is(.cadastro-b1, body.b1-tela) .mg-grid-wrap:not(")).toMatch(/border: 1px solid var\(--ds-linha\) !important/);
    expect(regra(":is(.cadastro-b1, body.b1-tela) .mg-grid tbody tr:not(.mg-grid-virt-spacer) > td:not(")).toMatch(/border-bottom: 1px solid var\(--ds-linha\) !important/);
  });
});

describe("P11 — a caixa de marcar com um formato só", () => {
  it("quadrado arredondado; ligada, verde cheia com o ✓ escuro", () => {
    const r = regra(":is(.cadastro-b1, body.b1-tela) .mg-check:not(");
    expect(r).toMatch(/border-radius: 5px !important/);
    expect(r).toMatch(/border: 1\.5px solid var\(--ds-borda-hover\) !important/);
    expect(regra(":is(.cadastro-b1, body.b1-tela) :is(.mg-check.is-checked")).toMatch(/background: var\(--ds-acento\) !important/);
    expect(CSS).toMatch(/\.mg-check:not\([^)]*\) svg \{[^}]*color: var\(--ds-acento-sobre\) !important/);
  });
  it("no celular e no tablet o toque pega 44px em volta da caixa de 18px; a regra redonda saiu", () => {
    // D-PROD-725: medidas escritas (uma caixa de marcar não estica só com o `inset`), e vale também no tablet.
    expect(CSS).toMatch(/@media \(max-width: 767px\), \(pointer: coarse\) \{[^}]*\.mg-check \.mg-check__input:not\([^)]*\) \{\s*inset: calc\(\(100% - 44px\) \/ 2\) auto auto calc\(\(100% - 44px\) \/ 2\);\s*width: 44px;\s*height: 44px;/);
    expect(ler("src/styles/base1-iphone-d503.css")).not.toMatch(/\.mg-check[^{]*\{[^}]*border-radius: 50%/);
  });
});

describe("P12 — o voltar é só o ‹", () => {
  it("o cabeçalho da tela de cadastro: ícone só, à esquerda, com o nome Voltar", () => {
    const onBack = vi.fn();
    render(<CadastroWorkspaceHeader title="Lotes" isDetail onBack={onBack} />);
    const voltar = screen.getByRole("button", { name: "Voltar" });
    expect(voltar.textContent).toBe("");
    expect(voltar.querySelector("svg")).toBeTruthy();
    fireEvent.click(voltar);
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
