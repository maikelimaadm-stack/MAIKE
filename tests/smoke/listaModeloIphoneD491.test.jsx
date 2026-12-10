/**
 * D-PROD-491 — o proprietário: "á vários botões ainda lista filtros etc que não estão no modelo do iphone […]
 * organize tudo todo o meu sistema". Escolha A ("Celular inteiro"): o celular todo (app do iPhone, Android e site no
 * celular) no modelo do iPhone; o computador fica como está. Entrega 1: a barra das listas.
 *
 *  L1. Celular: a busca fica larga e sempre à vista (sem a lupa que abre), acima dos filtros; sem Registro/Tabela/Cards
 *      e sem o ⚡ na linha da busca.
 *  L2. Celular: a lista publica um menu "⋯" para o cabeçalho: "Ver como" (Tabela, Lista, Registro, ✓ na atual; os
 *      cartões do celular são a lista em linhas, D-PROD-497), as ações da tela e as da lista; a escolha chama o mesmo
 *      código de antes.
 *  L3. O botão próprio da tela vai para o menu (ou para o botão flutuante) quando a tela o descreve; sem a descrição,
 *      continua na linha da busca.
 *  L4. Computador e edição: nada muda (sem menu no cabeçalho; Registro/Tabela/Cards e ⚡ na barra).
 *  L5. Cabeçalho: o "⋯" abre a folha de menu da página, igual no app do iPhone, no Android e no site (D-PROD-495: a
 *      barra do sistema do iPhone só mostra o botão e devolve o toque; o menu do aparelho saiu), com o mesmo ✓.
 *  L6. O desenho: busca cinza em cápsula, ⓧ à direita, antes dos filtros; o Layout põe o "⋯" no cabeçalho.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Paperclip } from "lucide-react";
import CadastroListaChrome from "@/components/cadastro/base1/CadastroListaChrome";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { MobileShellProvider, useMobileShellState } from "@/lib/mobileShellContext";
import { escolherNoMenuDaLista, itensDoMenuDaLista } from "@/components/cadastro/base1/menuDaListaCelular";
import MenuDaTelaNoTopo, { secoesDoMenu } from "@/components/navigation/MenuDaTelaNoTopo";
import { SIMBOLO_DO_ICONE, acionar, lerTopo, escolher } from "@/lib/nativo/topoNativoIos";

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

/** O menu "⋯" que a lista publica para o cabeçalho. */
const publicado = { menu: /** @type {any} */ (null), busca: /** @type {any} */ (null) };
function LeMenu() {
  const estado = useMobileShellState();
  publicado.menu = estado.menu ?? null;
  publicado.busca = estado.busca ?? null;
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
    onEdit: vi.fn(),
    onDuplicate: vi.fn(),
    onDelete: vi.fn(),
    onExportCsv: vi.fn(),
    onPrint: vi.fn(),
    onConfigureColumns: vi.fn(),
    searchValue: "",
    searchCommittedValue: "",
    onSearchChange: vi.fn(),
    onSearchApply: vi.fn(),
    searchPlaceholder: "Buscar…",
    ...extra,
  };
  const r = render(
    <MobileShellProvider>
      <LeMenu />
      <CadastroListaChrome {...BASE1_LISTA_INTEGRADA_VISUAL.chrome} {...props}>
        <div>conteúdo</div>
      </CadastroListaChrome>
    </MobileShellProvider>,
  );
  return { ...r, props };
}

/** @param {string} id */
const item = (id) =>
  (publicado.menu?.itens ?? []).flatMap((/** @type {any} */ s) => s.filhos ?? [s]).find((/** @type {any} */ i) => i.id === id);

describe("L1 — celular: a busca atrás da lupa do cabeçalho (D-PROD-507), acima dos filtros", () => {
  it("o campo só aparece com a lupa do cabeçalho; Cancelar limpa e fecha; sem Registro/Tabela/Cards e sem o ⚡ na página", () => {
    tela(true);
    const { props } = montar();
    expect(screen.queryByTestId("mk-busca-da-lista")).toBeNull();
    expect(publicado.busca).toMatchObject({ aberta: false, ativa: false });
    act(() => publicado.busca.alternar());
    const linha = screen.getByTestId("mk-busca-da-lista");
    expect(within(linha).getByPlaceholderText("Buscar…")).toBeTruthy();
    expect(publicado.busca.aberta).toBe(true);
    expect(screen.queryByLabelText("Abrir pesquisa")).toBeNull();
    fireEvent.click(within(linha).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("mk-busca-da-lista")).toBeNull();
    expect(props.onSearchApply).not.toHaveBeenCalled();
    for (const nome of ["Registro", "Tabela", "Lista", "Cartões", "Cards", "Mais opções"]) {
      expect(screen.queryByRole("button", { name: nome })).toBeNull();
    }
    // o + flutuante continua (D-PROD-464)
    expect(screen.getByTestId("mk-dial")).toBeTruthy();
  });

  it("a lupa fica à esquerda e o ⓧ de limpar à direita do texto, como no iPhone", () => {
    tela(true);
    const { props } = montar({ searchValue: "lote 7", searchCommittedValue: "lote 7", searchActive: true });
    const campo = screen.getByRole("search");
    const filhos = Array.from(campo.children);
    expect(filhos[0].tagName.toLowerCase()).toBe("svg");
    expect(filhos[1].tagName.toLowerCase()).toBe("input");
    expect(/** @type {HTMLInputElement} */ (filhos[1]).getAttribute("enterkeyhint")).toBe("search");
    const limpar = within(campo).getByRole("button", { name: "Limpar busca" });
    expect(filhos.indexOf(limpar)).toBe(2);
    fireEvent.click(limpar);
    expect(props.onSearchChange).toHaveBeenCalledWith("");
    expect(props.onSearchApply).toHaveBeenCalledWith("");
  });
});

describe("L2 — celular: o menu '⋯' da lista, descrito para o cabeçalho", () => {
  it("tabela: Ver como (✓ Tabela), exportar, imprimir e configurar colunas; anexos por último", () => {
    tela(true);
    montar();
    const secoes = publicado.menu.itens;
    expect(secoes.map((/** @type {any} */ s) => s.id)).toEqual(["secao:ver", "secao:lista"]);
    expect(secoes[0]).toMatchObject({ titulo: "Ver como", emLinha: true });
    expect(secoes[0].filhos).toEqual([
      { id: "ver:table", titulo: "Tabela", simbolo: "tablecells", marcado: true },
      { id: "ver:cards", titulo: "Lista", simbolo: "list.bullet", marcado: false },
      { id: "ver:record", titulo: "Registro", simbolo: "doc.text", marcado: false },
    ]);
    expect(secoes[1].filhos.map((/** @type {any} */ i) => i.titulo)).toEqual([
      "Exportar (CSV)",
      "Imprimir",
      "Configurar colunas",
      "Anexos",
    ]);
    expect(item("item:attach-info")).toMatchObject({ desativado: true, simbolo: "paperclip" });
    expect(item("item:attach-info").subtitulo).toBeUndefined();
    // o menu vai para a barra do sistema: nada que não seja texto
    expect(JSON.parse(JSON.stringify(publicado.menu.itens))).toEqual(publicado.menu.itens);
  });

  it("a escolha chama o mesmo código: forma de ver, exportar, imprimir, colunas", () => {
    tela(true);
    const { props } = montar();
    act(() => publicado.menu.aoEscolher("ver:cards"));
    expect(props.onViewModeChange).toHaveBeenCalledWith("cards");
    act(() => publicado.menu.aoEscolher("ver:table"));
    expect(props.onViewModeChange).toHaveBeenCalledTimes(1);
    act(() => publicado.menu.aoEscolher("item:export"));
    expect(props.onExportCsv).toHaveBeenCalledTimes(1);
    act(() => publicado.menu.aoEscolher("item:print"));
    expect(props.onPrint).toHaveBeenCalledTimes(1);
    act(() => publicado.menu.aoEscolher("item:cfg"));
    expect(props.onConfigureColumns).toHaveBeenCalledTimes(1);
    // item desativado não age
    act(() => publicado.menu.aoEscolher("item:attach-info"));
  });

  it("lista em linhas (D-PROD-497): ✓ em Lista; 'Campos da lista' no lugar de 'Configurar colunas'", () => {
    tela(true);
    /** A barra dos cartões da tela (recebe do chrome o aberto/fechado das janelas). */
    function BarraDosCartoes() {
      return null;
    }
    montar({ viewMode: "cards", cardsToolbar: <BarraDosCartoes /> });
    expect(item("ver:cards").marcado).toBe(true);
    expect(item("item:cfg")).toBeUndefined();
    expect(item("item:card-fields")).toMatchObject({ titulo: "Campos da lista", simbolo: "checklist" });
  });

  it("filtros ligados: 'Limpar filtros'; ações extras da tela com o símbolo do ícone delas", () => {
    tela(true);
    const anexos = vi.fn();
    const { props } = montar({
      onClearFilters: vi.fn(),
      filtersActive: true,
      additionalMoreActions: [
        { key: "anexos", label: "Anexos do lote", icon: <Paperclip className="h-4 w-4" />, onSelect: anexos },
        { key: "reativar", label: "Reativar parceiro", onSelect: vi.fn() },
        { key: "oculto", label: "Oculto", hidden: true, onSelect: vi.fn() },
      ],
    });
    const tela_ = publicado.menu.itens.find((/** @type {any} */ s) => s.id === "secao:tela");
    expect(tela_.filhos).toEqual([
      { id: "item:anexos", titulo: "Anexos do lote", simbolo: "paperclip" },
      { id: "item:reativar", titulo: "Reativar parceiro" },
    ]);
    expect(item("item:clear-filters")).toMatchObject({ titulo: "Limpar filtros", simbolo: "xmark.circle" });
    act(() => publicado.menu.aoEscolher("item:anexos"));
    expect(anexos).toHaveBeenCalledTimes(1);
    act(() => publicado.menu.aoEscolher("item:clear-filters"));
    expect(props.onClearFilters).toHaveBeenCalledTimes(1);
  });

  it("uma forma de ver só: sem a seção 'Ver como'", () => {
    expect(itensDoMenuDaLista({ formaDeVer: "table", formas: { table: true }, itens: [] })).toEqual([]);
    expect(escolherNoMenuDaLista("outro", {})).toBe(false);
  });

  it("registro em leitura: ✓ em Registro; Tabela volta para a lista", () => {
    tela(true);
    const { props } = montar({ viewMode: "record", recordMode: true, recordEditing: false });
    expect(item("ver:record").marcado).toBe(true);
    act(() => publicado.menu.aoEscolher("ver:table"));
    expect(props.onViewModeChange).toHaveBeenCalledWith("table");
  });
});

describe("L3 — o botão próprio da tela no celular", () => {
  it("descrito: sai da linha da busca e vai para o menu; desativado não age", () => {
    tela(true);
    const incluir = vi.fn();
    montar({
      extraToolbar: <button type="button">Incluir lista de referência</button>,
      extraToolbarNoMenu: [
        { key: "lista-referencia", label: "Incluir lista de referência", simbolo: "text.badge.plus", onSelect: incluir },
        { key: "outra", label: "Outra", disabled: true, onSelect: incluir },
      ],
    });
    expect(screen.queryByRole("button", { name: "Incluir lista de referência" })).toBeNull();
    expect(item("tela:lista-referencia")).toEqual({
      id: "tela:lista-referencia",
      titulo: "Incluir lista de referência",
      simbolo: "text.badge.plus",
    });
    act(() => publicado.menu.aoEscolher("tela:outra"));
    expect(incluir).not.toHaveBeenCalled();
    act(() => publicado.menu.aoEscolher("tela:lista-referencia"));
    expect(incluir).toHaveBeenCalledTimes(1);
  });

  it("ação do registro marcado: vai para a barra do modo de seleção, ao lado de Excluir (D-PROD-503)", () => {
    tela(true);
    const editarArea = vi.fn();
    montar({
      selectedCount: 1,
      onEdit: undefined,
      onDuplicate: undefined,
      extraToolbar: <button type="button">Editar ▾</button>,
      extraToolbarNoFlutuante: [{ key: "editar-mapa", label: "Editar área", icon: <span />, onSelect: editarArea }],
    });
    expect(screen.queryByRole("button", { name: "Editar ▾" })).toBeNull();
    expect(screen.queryByTestId("mk-dial")).toBeNull();
    const barra = screen.getByTestId("mk-selbar");
    const nomes = within(barra).queryAllByRole("button").map((b) => b.textContent?.trim());
    expect(nomes).toEqual(["Editar área", "Excluir"]);
    fireEvent.click(within(barra).getByRole("button", { name: "Editar área" }));
    expect(editarArea).toHaveBeenCalledTimes(1);
  });

  it("sem a descrição: o botão continua na linha da busca (nada some)", () => {
    tela(true);
    montar({ extraToolbar: <button type="button">Cadastrar no mapa</button> });
    expect(within(screen.getByTestId("mk-busca-da-lista")).getByRole("button", { name: "Cadastrar no mapa" })).toBeTruthy();
  });

  it("as três telas com botão próprio o descrevem", () => {
    expect(ler("src/pages/Culturas.jsx")).toMatch(/extraToolbarNoMenu=\{listaReferenciaNoMenu\}/);
    expect(ler("src/pages/Bebedouros.jsx")).toMatch(/extraToolbarNoMenu=\{inRecord \? \[\] : mapaNoMenu\}/);
    expect(ler("src/components/mapa/cadastro/TelaCadastroMapa.jsx")).toMatch(/extraToolbarNoFlutuante=\{alvoEdicao && !controller\.isEditing/);
    expect(ler("src/components/cadastro/base1/CadastroBase1Screen.jsx")).toMatch(/extraToolbarNoMenu=\{extraToolbarNoMenu\}[\s\S]*extraToolbarNoFlutuante=\{extraToolbarNoFlutuante\}/);
  });
});

describe("L4 — computador e edição: nada muda", () => {
  it("computador: Registro/Tabela/Cards e o ⚡ na barra; nenhum menu para o cabeçalho", () => {
    tela(false);
    montar();
    expect(screen.getByRole("button", { name: "Registro" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mais opções" })).toBeTruthy();
    expect(screen.queryByTestId("mk-busca-da-lista")).toBeNull();
    expect(publicado.menu).toBeNull();
  });

  it("celular, edição do registro: sem menu no cabeçalho (lá ficam ✕ e ✓)", () => {
    tela(true);
    montar({ viewMode: "record", recordMode: true, recordEditing: true, secondaryToolsLocked: true });
    expect(publicado.menu).toBeNull();
  });

  it("o menu sai do cabeçalho quando a lista fecha", () => {
    tela(true);
    const { unmount } = montar();
    expect(publicado.menu).not.toBeNull();
    function Sonda() {
      publicado.menu = useMobileShellState().menu ?? null;
      return null;
    }
    unmount();
    render(
      <MobileShellProvider>
        <Sonda />
      </MobileShellProvider>,
    );
    expect(publicado.menu).toBeNull();
  });
});

describe("L5 — o '⋯' do cabeçalho", () => {
  const itens = itensDoMenuDaLista({
    formaDeVer: "table",
    formas: { table: true, cards: true, record: true },
    itens: [{ key: "export", label: "Exportar (CSV)" }],
  });

  it("no iPhone: o ⚡ leva o símbolo e o menu do sistema; a escolha volta para a página (D-PROD-506)", async () => {
    const aoEscolher = vi.fn();
    const { container } = render(
      <div className="mk-mhdr">
        <button type="button" className="mk-mhdr__main">
          <span className="mk-mhdr__title">Lotes</span>
          <span className="mk-mhdr__sub">Fazenda</span>
        </button>
        <MenuDaTelaNoTopo menu={{ itens, aoEscolher }} />
      </div>,
    );
    const ancora = /** @type {HTMLElement} */ (container.querySelector(".mk-mhdr"));
    const botao = screen.getByRole("button", { name: "Mais opções" });
    expect(botao.getAttribute("data-topo-menu")).toBe("acoes-da-tela");
    expect(botao.getAttribute("data-topo-simbolo")).toBe("bolt.fill");
    const { descricao, alvos } = lerTopo(ancora);
    expect(descricao.direita).toHaveLength(1);
    expect(descricao.direita[0]).toMatchObject({ simbolo: "bolt.fill", rotulo: "Mais opções", menu: itens });
    expect(escolher(alvos, descricao.direita[0].id, "ver:cards")).toBe(true);
    expect(aoEscolher).toHaveBeenCalledWith("ver:cards");
  });

  it("no site e no Android: a mesma folha abre na página, com o título da seção e o ✓", () => {
    const aoEscolher = vi.fn();
    render(<MenuDaTelaNoTopo menu={{ itens, aoEscolher }} />);
    const botao = screen.getByRole("button", { name: "Mais opções" });
    fireEvent.click(botao);
    const menu = screen.getByTestId("menu-da-tela-itens");
    expect(within(menu).getByText("Ver como")).toBeTruthy();
    const tabela = within(menu).getByRole("menuitemradio", { name: /Tabela/ });
    expect(tabela.getAttribute("aria-checked")).toBe("true");
    expect(within(menu).getByRole("menuitemradio", { name: /Lista/ }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Exportar/ }));
    expect(aoEscolher).toHaveBeenCalledWith("item:export");
  });

  it("seções: cada grupo em linha vira uma seção; item solto, seção de um item", () => {
    expect(secoesDoMenu([{ id: "a", titulo: "A" }, { id: "s", titulo: "S", emLinha: true, filhos: [{ id: "b", titulo: "B" }] }])).toEqual([
      { id: "solto:a", titulo: "", itens: [{ id: "a", titulo: "A" }] },
      { id: "s", titulo: "S", itens: [{ id: "b", titulo: "B" }] },
    ]);
  });
});

describe("L6 — o desenho e o lugar", () => {
  const css = ler("src/styles/base1-design-ajustes.css");
  const tokens = ler("src/styles/ds-tokens.css");

  it("a busca é cinza, sem borda, em cápsula (as cores no Design System); o ⓧ à direita", () => {
    const ds = ler("src/styles/ds-campos.css");
    expect(ds).toMatch(/@media \(max-width: 639px\) \{\s*:where\(\.mk-v2-linha \.mg-search-pill\):not\(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3\),\s*:where\(\.mk-v2-linha \.mg-search-pill\):not\(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3\):focus-within \{\s*background: var\(--ds-busca-fundo\) !important;[^}]*border: 0 !important;\s*box-shadow: none !important;/);
    // a regra do celular vem depois da regra geral da busca (mesmo peso: vale a de baixo)
    expect(ds.indexOf(":where(.mk-v2-linha .mg-search-pill)")).toBeGreaterThan(ds.indexOf("/* ── 5. Busca única"));
    expect(css).toMatch(/\.mk-v2-linha \.mg-search-pill:not\(#mk-a\):not\(#mk-b\):not\(#mk-c\) \{[^}]*height: 40px !important;[^}]*border-radius: var\(--ds-r-pill\) !important;/);
    expect(css).toMatch(/\.mk-busca-limpar:not\(#mk-a\) \{/);
    expect(tokens).toMatch(/:root\{[\s\S]*--ds-busca-fundo:rgba\(118,118,128,\.12\);/);
    expect(tokens).toMatch(/\[data-tema="escuro"\]\{[\s\S]*--ds-busca-fundo:rgba\(118,118,128,\.24\);/);
  });

  it("a busca vem antes dos filtros", () => {
    expect(css).toMatch(/\.mg-shell--join-table > \.mk-v2-linha \{\s*order: 1;/);
    expect(css).toMatch(/\.b1-fr__faixa--cel:not\(#mk-a\) \{\s*order: 2;/);
  });

  it("no cabeçalho do celular os botões da direita ficam na mesma linha, quantos forem", () => {
    expect(ler("src/styles/base1-design.css")).toMatch(/body\.b1-tela \.mk-mhdr:has\(> \.mk-mhdr__acao\):not\(#mk-padrao\):not\(#mk-a\)\{grid-template-columns:44px minmax\(0, 1fr\);grid-auto-flow:column;grid-auto-columns:auto\}/);
  });

  it("o Layout põe o '⋯' no cabeçalho do celular, antes da sincronização e do usuário, sem menu do sistema (D-PROD-495)", () => {
    const layout = ler("src/Layout.jsx");
    expect(layout).not.toMatch(/useMenuDoTopo\(/);
    expect(layout).toMatch(/\{menuDaTela \? <MenuDaTelaNoTopo menu=\{menuDaTela\} \/> : null\}\s*<BotaoSincronizacao \/>\s*\{botaoDaConta\}/);
    // não aparece com Módulos aberto nem na edição do registro
    expect(layout).toMatch(/const menuDaTela = !mobileMenuOpen && !mobileRecord\?\.editing && shellMobile\.menu\?\.itens\?\.length/);
  });
});
