/**
 * D-PROD-491 — o proprietário: "á vários botões ainda lista filtros etc que não estão no modelo do iphone […]
 * organize tudo todo o meu sistema". Escolha A ("Celular inteiro"): o celular todo (app do iPhone, Android e site no
 * celular) num modelo só; o computador fica como está. Entrega 1: a barra das listas.
 *
 * D-PROD-521 — a lupa e o ⚡ saem do cabeçalho e vão para a linha das ferramentas da lista, ao lado do filtro (como
 * no app de referência); a busca abre embaixo, acima do teclado; o ⚡ abre a folha da página em todo celular.
 *
 *  L1. Celular: a busca fica atrás da lupa da linha das ferramentas e abre na barra de baixo; sem Registro/Tabela/
 *      Cards soltos na página; o ⚡ uma vez só, na linha das ferramentas.
 *  L2. Celular: a lista entrega ao ⚡ da linha um menu: "Ver como" (Tabela, Lista, Registro, ✓ na atual; os cartões
 *      do celular são a lista em linhas, D-PROD-497), as ações da tela e as da lista; a escolha chama o mesmo código
 *      de antes. Nada vai para o cabeçalho.
 *  L3. O botão próprio da tela vai para o menu (ou para o botão flutuante) quando a tela o descreve; sem a descrição,
 *      continua numa linha própria da lista.
 *  L4. Computador e edição: nada muda (sem a linha das ferramentas; Registro/Tabela/Cards e ⚡ na barra).
 *  L5. O ⚡: abre a folha de menu da página, igual no app do iPhone, no Android e no site (D-PROD-521: sem o pop-up
 *      do sistema), com o mesmo ✓ e o "Concluído" à direita do título.
 *  L6. O desenho: busca em cápsula, ⓧ à direita; a barra de baixo fixa; o cabeçalho sem a lupa e sem o ⚡.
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
import MenuDaTela, { secoesDoMenu } from "@/components/common/MenuDaTela";

/**
 * O menu que a lista entrega ao ⚡ da linha das ferramentas (D-PROD-521): o ⚡ continua o de verdade; a sonda só
 * guarda o que ele recebeu, para conferir a descrição do menu (seções, ✓, símbolos) sem depender do desenho.
 */
const entregue = vi.hoisted(() => ({ menu: /** @type {any} */ (null), ver: /** @type {any} */ (null) }));
vi.mock("@/components/common/MenuDaTela", async (importOriginal) => {
  const real = /** @type {any} */ (await importOriginal());
  const { createElement } = await import("react");
  return {
    ...real,
    default: (/** @type {any} */ props) => {
      // D-PROD-523: o botão de visualização (Tabela, Lista, Registro) e o ⚡ são dois menus junto do Novo
      if (props.testId === "menu-de-visualizacao") entregue.ver = props.menu;
      else entregue.menu = props.menu;
      return createElement(real.default, props);
    },
  };
});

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
  entregue.menu = null;
  entregue.ver = null;
});

/** O que a lista deixaria para o cabeçalho (D-PROD-521: nada — a lupa e o ⚡ ficam na linha das ferramentas). */
const cabecalho = { menu: /** @type {any} */ (null), busca: /** @type {any} */ (null) };
function LeCabecalho() {
  const estado = useMobileShellState();
  cabecalho.menu = estado.menu ?? null;
  cabecalho.busca = estado.busca ?? null;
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
      <LeCabecalho />
      <CadastroListaChrome {...BASE1_LISTA_INTEGRADA_VISUAL.chrome} {...props}>
        <div>conteúdo</div>
      </CadastroListaChrome>
    </MobileShellProvider>,
  );
  return { ...r, props };
}

/** @param {string} id */
const doVer = (id) =>
  (entregue.ver?.itens ?? []).flatMap((/** @type {any} */ s) => s.filhos ?? [s]).find((/** @type {any} */ i) => i.id === id);
/** @param {string} id */
const item = (id) =>
  (entregue.menu?.itens ?? []).flatMap((/** @type {any} */ s) => s.filhos ?? [s]).find((/** @type {any} */ i) => i.id === id);

describe("L1 — celular: a busca atrás da lupa da linha das ferramentas (D-PROD-507/521), na barra de baixo", () => {
  it("o campo só aparece com a lupa, no topo; o Cancelar fecha; sem Registro/Tabela/Cards na página e o ⚡ uma vez só, junto do Novo", () => {
    tela(true);
    const { props } = montar();
    expect(screen.queryByTestId("mk-busca-da-lista")).toBeNull();
    const ferramentas = screen.getByTestId("mk-ferramentas-da-lista");
    fireEvent.click(within(ferramentas).getByTestId("busca-da-tela"));
    const barra = screen.getByTestId("mk-busca-da-lista");
    expect(within(barra).getByPlaceholderText("Buscar…")).toBeTruthy();
    // D-PROD-523: a pesquisa fica no topo, no lugar da linha do filtro; a barra de baixo fica onde está
    expect(ferramentas.classList.contains("is-com-busca")).toBe(true);
    expect(document.body.classList.contains("mk-busca-aberta")).toBe(false);
    expect(within(ferramentas).getByTestId("busca-da-tela").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByLabelText("Abrir pesquisa")).toBeNull();
    fireEvent.click(within(barra).getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByTestId("mk-busca-da-lista")).toBeNull();
    expect(ferramentas.classList.contains("is-com-busca")).toBe(false);
    expect(props.onSearchApply).not.toHaveBeenCalled();
    for (const nome of ["Registro", "Tabela", "Lista", "Cartões", "Cards"]) {
      expect(screen.queryByRole("button", { name: nome })).toBeNull();
    }
    const raios = screen.getAllByRole("button", { name: "Mais opções" });
    expect(raios).toHaveLength(1);
    // D-PROD-522/523: o ⚡ e o botão de visualização ficam em cima do botão de Novo, não na linha do filtro
    const extras = screen.getByTestId("mk-dial-extras");
    expect(extras.contains(raios[0])).toBe(true);
    expect(ferramentas.contains(raios[0])).toBe(false);
    const ver = within(extras).getByTestId("menu-de-visualizacao");
    expect(ver.getAttribute("aria-label")).toBe("Visualização");
    // a visualização vem primeiro (em cima), o ⚡ depois
    expect(Array.from(extras.querySelectorAll("button")).indexOf(ver)).toBe(0);
    expect(within(ferramentas).queryByTestId("menu-de-visualizacao")).toBeNull();
    // nada vai para o cabeçalho
    expect(cabecalho.busca).toBeNull();
    expect(cabecalho.menu).toBeNull();
    // o + flutuante continua (D-PROD-464)
    expect(screen.getByTestId("mk-dial")).toBeTruthy();
  });

  it("o botão de visualização: Tabela, Lista e Registro, em cima do botão de Novo (D-PROD-523)", () => {
    tela(true);
    const { props } = montar();
    expect(entregue.ver.itens).toEqual([
      {
        id: "secao:ver",
        titulo: "Ver como",
        emLinha: true,
        filhos: [
          { id: "ver:table", titulo: "Tabela", simbolo: "tablecells", marcado: true },
          { id: "ver:cards", titulo: "Lista", simbolo: "list.bullet", marcado: false },
          { id: "ver:record", titulo: "Registro", simbolo: "doc.text", marcado: false },
        ],
      },
    ]);
    fireEvent.click(within(screen.getByTestId("mk-dial-extras")).getByTestId("menu-de-visualizacao"));
    const folha = screen.getByTestId("menu-de-visualizacao-itens");
    expect(within(folha).getByRole("menuitemradio", { name: /Tabela/ }).getAttribute("aria-checked")).toBe("true");
    expect(within(folha).getByRole("menuitemradio", { name: /Registro/ })).toBeTruthy();
    act(() => entregue.ver.aoEscolher("ver:cards"));
    expect(props.onViewModeChange).toHaveBeenCalledWith("cards");
    act(() => entregue.ver.aoEscolher("ver:record"));
    expect(props.onViewModeChange).toHaveBeenCalledWith("record");
    // a forma atual não chama de novo
    act(() => entregue.ver.aoEscolher("ver:table"));
    expect(props.onViewModeChange).toHaveBeenCalledTimes(2);
  });

  it("sem os cartões: Tabela e Registro; no registro, o ✓ em Registro e a Tabela volta para a lista", () => {
    tela(true);
    montar({ cardsModeAvailable: false });
    expect(doVer("ver:cards")).toBeUndefined();
    expect(doVer("ver:table")).toBeTruthy();
    expect(doVer("ver:record")).toBeTruthy();
    cleanup();
    const noRegistro = montar({ viewMode: "record", recordMode: true, recordEditing: false });
    const linha = screen.getByTestId("mk-ferramentas-da-lista");
    expect(linha.querySelector(".mk-ferr__vazio")).toBeTruthy();
    const extras = screen.getByTestId("mk-dial-extras");
    expect(within(extras).getByTestId("menu-de-visualizacao")).toBeTruthy();
    expect(within(extras).getByTestId("menu-da-tela")).toBeTruthy();
    expect(doVer("ver:record").marcado).toBe(true);
    act(() => entregue.ver.aoEscolher("ver:table"));
    expect(noRegistro.props.onViewModeChange).toHaveBeenCalledWith("table");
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

describe("L2 — celular: o menu do ⚡ da lista, descrito na linha das ferramentas", () => {
  it("tabela: o ⚡ sem os tipos de visualização; exportar, imprimir e configurar colunas; anexos por último", () => {
    tela(true);
    montar();
    expect(cabecalho.menu).toBeNull();
    const secoes = entregue.menu.itens;
    // D-PROD-523: os tipos de visualização saíram do ⚡ (ficam no botão de visualização)
    expect(secoes.map((/** @type {any} */ s) => s.id)).toEqual(["secao:lista"]);
    expect(item("ver:table")).toBeUndefined();
    expect(secoes[0].filhos.map((/** @type {any} */ i) => i.titulo)).toEqual([
      "Exportar (CSV)",
      "Imprimir",
      "Configurar colunas",
      "Anexos",
    ]);
    expect(item("item:attach-info")).toMatchObject({ desativado: true, simbolo: "paperclip" });
    expect(item("item:attach-info").subtitulo).toBeUndefined();
    // o menu é descrito só com texto (a folha desenha os ícones pelos símbolos)
    expect(JSON.parse(JSON.stringify(entregue.menu.itens))).toEqual(entregue.menu.itens);
    // e o ⚡ junto do Novo abre a folha sem "Ver como"
    fireEvent.click(within(screen.getByTestId("mk-dial-extras")).getByTestId("menu-da-tela"));
    const folha = screen.getByTestId("menu-da-tela-itens");
    expect(within(folha).queryByRole("menuitemradio", { name: /Tabela/ })).toBeNull();
  });

  it("a escolha chama o mesmo código: exportar, imprimir, colunas", () => {
    tela(true);
    const { props } = montar();
    act(() => entregue.menu.aoEscolher("item:export"));
    expect(props.onExportCsv).toHaveBeenCalledTimes(1);
    act(() => entregue.menu.aoEscolher("item:print"));
    expect(props.onPrint).toHaveBeenCalledTimes(1);
    act(() => entregue.menu.aoEscolher("item:cfg"));
    expect(props.onConfigureColumns).toHaveBeenCalledTimes(1);
    // item desativado não age
    act(() => entregue.menu.aoEscolher("item:attach-info"));
  });

  it("lista em linhas (D-PROD-497): ✓ em Lista; 'Campos da lista' no lugar de 'Configurar colunas'", () => {
    tela(true);
    /** A barra dos cartões da tela (recebe do chrome o aberto/fechado das janelas). */
    function BarraDosCartoes() {
      return null;
    }
    montar({ viewMode: "cards", cardsToolbar: <BarraDosCartoes /> });
    expect(doVer("ver:cards").marcado).toBe(true);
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
    const tela_ = entregue.menu.itens.find((/** @type {any} */ s) => s.id === "secao:tela");
    expect(tela_.filhos).toEqual([
      { id: "item:anexos", titulo: "Anexos do lote", simbolo: "paperclip" },
      { id: "item:reativar", titulo: "Reativar parceiro" },
    ]);
    expect(item("item:clear-filters")).toMatchObject({ titulo: "Limpar filtros", simbolo: "xmark.circle" });
    act(() => entregue.menu.aoEscolher("item:anexos"));
    expect(anexos).toHaveBeenCalledTimes(1);
    act(() => entregue.menu.aoEscolher("item:clear-filters"));
    expect(props.onClearFilters).toHaveBeenCalledTimes(1);
  });

  it("uma forma de ver só: sem a seção 'Ver como'", () => {
    expect(itensDoMenuDaLista({ formaDeVer: "table", formas: { table: true }, itens: [] })).toEqual([]);
    expect(escolherNoMenuDaLista("outro", {})).toBe(false);
  });

  it("registro em leitura: o ⚡ sem 'Ver como'", () => {
    tela(true);
    montar({ viewMode: "record", recordMode: true, recordEditing: false });
    expect(item("ver:record")).toBeUndefined();
    expect(doVer("ver:record").marcado).toBe(true);
  });
});

describe("L3 — o botão próprio da tela no celular", () => {
  it("descrito: sai da página e vai para o menu do ⚡; desativado não age", () => {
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
    act(() => entregue.menu.aoEscolher("tela:outra"));
    expect(incluir).not.toHaveBeenCalled();
    act(() => entregue.menu.aoEscolher("tela:lista-referencia"));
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
    // o "+" sai; só a cápsula da troca e do ⚡ fica, acima da barra de seleção (D-PROD-522)
    expect(document.querySelector(".mk-dial__fab")).toBeNull();
    const barra = screen.getByTestId("mk-selbar");
    const nomes = within(barra).queryAllByRole("button").map((b) => b.textContent?.trim());
    expect(nomes).toEqual(["Editar área", "Excluir"]);
    fireEvent.click(within(barra).getByRole("button", { name: "Editar área" }));
    expect(editarArea).toHaveBeenCalledTimes(1);
  });

  it("sem a descrição: o botão continua numa linha própria da lista (nada some)", () => {
    tela(true);
    montar({ extraToolbar: <button type="button">Cadastrar no mapa</button> });
    const linha = /** @type {HTMLElement} */ (document.querySelector(".mk-v2-linha"));
    expect(linha).toBeTruthy();
    expect(within(linha).getByRole("button", { name: "Cadastrar no mapa" })).toBeTruthy();
    // não entra na linha das ferramentas nem na barra da busca
    expect(within(screen.getByTestId("mk-ferramentas-da-lista")).queryByRole("button", { name: "Cadastrar no mapa" })).toBeNull();
    expect(screen.queryByTestId("mk-busca-da-lista")).toBeNull();
  });

  it("as três telas com botão próprio o descrevem", () => {
    expect(ler("src/pages/Culturas.jsx")).toMatch(/extraToolbarNoMenu=\{listaReferenciaNoMenu\}/);
    expect(ler("src/pages/Bebedouros.jsx")).toMatch(/extraToolbarNoMenu=\{inRecord \? \[\] : mapaNoMenu\}/);
    expect(ler("src/components/mapa/cadastro/TelaCadastroMapa.jsx")).toMatch(/extraToolbarNoFlutuante=\{alvoEdicao && !controller\.isEditing/);
    expect(ler("src/components/cadastro/base1/CadastroBase1Screen.jsx")).toMatch(/extraToolbarNoMenu=\{extraToolbarNoMenu\}[\s\S]*extraToolbarNoFlutuante=\{extraToolbarNoFlutuante\}/);
  });
});

describe("L4 — computador e edição: nada muda", () => {
  it("computador: Registro/Tabela/Cards e o ⚡ na barra; sem a linha das ferramentas do celular", () => {
    tela(false);
    montar();
    expect(screen.getByRole("button", { name: "Registro" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mais opções" })).toBeTruthy();
    expect(screen.queryByTestId("mk-busca-da-lista")).toBeNull();
    expect(screen.queryByTestId("mk-ferramentas-da-lista")).toBeNull();
    expect(screen.queryByTestId("menu-da-tela")).toBeNull();
    expect(entregue.menu).toBeNull();
    expect(cabecalho.menu).toBeNull();
  });

  it("celular, edição do registro: sem o ⚡ e sem a linha das ferramentas (no cabeçalho ficam ✕ e ✓)", () => {
    tela(true);
    montar({ viewMode: "record", recordMode: true, recordEditing: true, secondaryToolsLocked: true });
    expect(entregue.menu).toBeNull();
    expect(cabecalho.menu).toBeNull();
    expect(screen.queryByTestId("mk-ferramentas-da-lista")).toBeNull();
    expect(screen.queryByTestId("menu-da-tela")).toBeNull();
  });

  it("o ⚡ sai com a lista; nada fica no cabeçalho", () => {
    tela(true);
    const { unmount } = montar();
    expect(screen.getByTestId("menu-da-tela")).toBeTruthy();
    expect(cabecalho.menu).toBeNull();
    unmount();
    expect(screen.queryByTestId("menu-da-tela")).toBeNull();
    expect(screen.queryByTestId("mk-ferramentas-da-lista")).toBeNull();
  });
});

describe("L5 — o ⚡ da linha das ferramentas", () => {
  const itens = itensDoMenuDaLista({
    formaDeVer: "table",
    formas: { table: true, cards: true, record: true },
    itens: [{ key: "export", label: "Exportar (CSV)" }],
  });

  it("um modelo só (D-PROD-521): sem o pop-up do sistema do iPhone; a classe da linha das ferramentas", () => {
    const aoEscolher = vi.fn();
    const { rerender } = render(<MenuDaTela menu={{ itens, aoEscolher }} />);
    const botao = screen.getByRole("button", { name: "Mais opções" });
    expect(botao.getAttribute("data-testid")).toBe("menu-da-tela");
    expect(botao.hasAttribute("data-topo-menu")).toBe(false);
    expect(botao.hasAttribute("data-topo-simbolo")).toBe(false);
    expect(botao.className).toBe("mk-ferr__btn");
    rerender(<MenuDaTela menu={{ itens, aoEscolher }} className="mg-act-ic mk-ferr__btn" />);
    expect(screen.getByTestId("menu-da-tela").className).toBe("mg-act-ic mk-ferr__btn");
    expect(ler("src/components/common/MenuDaTela.jsx")).not.toMatch(/registrarMenuDoTopo/);
  });

  it("sem itens: sem o ⚡", () => {
    render(<MenuDaTela menu={{ itens: [], aoEscolher: vi.fn() }} />);
    expect(screen.queryByTestId("menu-da-tela")).toBeNull();
  });

  it("em todo celular: a mesma folha abre na página, com o título da seção, o ✓ e o Concluído", () => {
    const aoEscolher = vi.fn();
    render(<MenuDaTela menu={{ itens, aoEscolher }} />);
    const botao = screen.getByRole("button", { name: "Mais opções" });
    fireEvent.click(botao);
    const menu = screen.getByTestId("menu-da-tela-itens");
    expect(within(menu).getByText("Ver como")).toBeTruthy();
    const tabela = within(menu).getByRole("menuitemradio", { name: /Tabela/ });
    expect(tabela.getAttribute("aria-checked")).toBe("true");
    expect(within(menu).getByRole("menuitemradio", { name: /Lista/ }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(within(menu).getByRole("menuitem", { name: /Exportar/ }));
    expect(aoEscolher).toHaveBeenCalledWith("item:export");
    expect(screen.queryByTestId("menu-da-tela-itens")).toBeNull();
    // o cabeçalho da folha: o título à esquerda e o "Concluído" à direita (no lugar do ✕), que fecha
    fireEvent.click(botao);
    const folha = /** @type {HTMLElement} */ (screen.getByRole("dialog", { name: "Mais opções" }));
    const cabecalhoDaFolha = /** @type {HTMLElement} */ (folha.querySelector(".mk-sheet__head--concluir"));
    expect(cabecalhoDaFolha.firstElementChild?.textContent).toBe("Mais opções");
    const concluido = within(cabecalhoDaFolha).getByTestId("folha-concluido");
    expect(concluido.textContent).toBe("Concluído");
    expect(cabecalhoDaFolha.lastElementChild).toBe(concluido);
    expect(within(folha).queryByRole("button", { name: "Fechar" })).toBeNull();
    fireEvent.click(concluido);
    expect(screen.queryByTestId("menu-da-tela-itens")).toBeNull();
    expect(aoEscolher).toHaveBeenCalledTimes(1);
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

  it("a linha das ferramentas e a pesquisa no topo, no Design System do celular", () => {
    const d521 = ler("src/styles/ds-celular-d521.css");
    expect(ler("src/index.css")).toMatch(/@import "\.\/styles\/ds-celular-d521\.css";/);
    expect(d521).toMatch(/\.cadastro-b1 \.mk-ferr:not\(/);
    expect(d521).toMatch(/\.mk-ferr__btns:not\(/);
    expect(d521).toMatch(/\.mk-busca-topo__campo:not\([^)]*\) \{[^}]*border-radius: var\(--ds-r-pill\);/);
    expect(d521).toMatch(/\.mk-busca-topo__cancelar:not\([^)]*\) \{[^}]*border-radius: var\(--ds-r-pill\);/);
  });

  it("o cabeçalho do celular sem a lupa e sem o ⚡: voltar, título, sincronização e a conta (D-PROD-521)", () => {
    const layout = ler("src/Layout.jsx");
    expect(layout).not.toMatch(/useMenuDoTopo\(/);
    expect(layout).not.toMatch(/<MenuDaTela/);
    expect(layout).not.toMatch(/registrarMenuDoTopo/);
    expect(layout).not.toMatch(/shellMobile\.(menu|busca)/);
    expect(layout).toMatch(/className="mk-mhdr__main"[\s\S]*?<\/button>\s*<BotaoSincronizacao \/>\s*\{botaoDaConta\}/);
  });
});
