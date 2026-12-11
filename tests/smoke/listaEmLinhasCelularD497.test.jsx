/**
 * D-PROD-497 — padronização do celular, quarta entrega: a lista de registros em linhas, no modelo do aparelho.
 * O proprietário: "ajustar minha tabela no modelo do iPhone".
 *
 *   L1. Até 639px os registros são linhas: o nome, o detalhe embaixo, o valor à direita e a setinha; sem selo e sem
 *       caixa de marcar; à esquerda, o ponto na cor do registro, que vira o visto quando a linha é marcada (D-PROD-525).
 *   L2. O detalhe: os campos escolhidos com "·"; vazio fica de fora; número, data e Sim/Não vão com o rótulo; o
 *       código vai por último; a célula que a tela desenha (a etiqueta de situação) entra desenhada.
 *   L3. O valor à direita: a primeira coluna de número entre os campos escolhidos, com o rótulo dela; não repete no
 *       detalhe.
 *   L4. Os gestos: tocar marca, dois toques abrem, a setinha abre com um toque (sem marcar); teclado.
 *   L5. Um bloco por grupo; o corpo desenhado pela tela; as ações da linha.
 *   L6. No computador nada muda: cartões com selo e caixa de marcar.
 *   L7. O menu chama a forma de "Lista" e o item de "Campos da lista".
 *   L8. Toda tela de lista abre em linhas no celular; sair do registro volta para a forma em que a pessoa estava.
 *   L9. A folha `ds-lista-celular.css`: toda dentro do corte do celular, cinco ids, só tokens, nada transparente.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { Base1Cards } from "@/components/cadastro/base1/Base1Cards";
import { ConfiguracaoCamposCardsB1Dialog } from "@/components/cadastro/base1/ConfiguracaoCardsB1Dialogs";
import { FORMAS_DE_VER, ROTULO_NO_CELULAR, itensDoMenuDaLista } from "@/components/cadastro/base1/menuDaListaCelular";
import { ICONE_DO_SIMBOLO } from "@/components/common/FolhaDeMenu";
import { formaInicialDaLista, useCadastroListaChromeState } from "@/hooks/useCadastroListaChromeState";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");
const semComentario = (/** @type {string} */ css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const CINCO_IDS = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";
const FOLHA = "src/styles/ds-lista-celular.css";
/** Espaço que não quebra: "Rótulo valor" curto não parte no meio. */
const NB = " ";

/** A tela na largura do celular (até 639px) ou do computador. */
const tela = (/** @type {boolean} */ celular) =>
  vi.stubGlobal("matchMedia", (/** @type {string} */ consulta) => ({
    matches: celular ? /max-width/.test(consulta) : /min-width/.test(consulta),
    media: consulta,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));

// O ambiente de teste não tem `scrollIntoView` (a lista rola até o registro marcado por fora).
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const COLUNAS = [
  { id: "numero", label: "Código" },
  { id: "nome", label: "Nome" },
  { id: "pasto", label: "Pasto" },
  { id: "categoria", label: "Categoria" },
  { id: "entrada", label: "Entrada" },
  { id: "qtd", label: "Qtd.", align: "right" },
  { id: "peso", label: "Peso médio", filterKind: "num" },
  { id: "confinado", label: "Confinado" },
  { id: "situacao", label: "Situação" },
];

const LOTES = [
  { id: "a", numero: 101, nome: "RECRIA 01", pasto: "Pasto da Sede", categoria: "", entrada: "12/03/2026", qtd: "85", peso: "312,5", confinado: "Não", situacao: "Ativo" },
  { id: "b", numero: 102, nome: "ENGORDA 02", pasto: "Retiro Novo", categoria: "Boi gordo", entrada: "–", qtd: "", peso: "480,0", confinado: "Sim", situacao: "Cancelado" },
];

/**
 * @param {Record<string, any>} [extra]
 * @param {string[]} [selecionados]
 */
function montar(extra = {}, selecionados = []) {
  const props = {
    rows: LOTES,
    columns: COLUNAS,
    fields: ["pasto", "categoria", "entrada", "qtd", "peso", "confinado"],
    perRow: /** @type {1} */ (1),
    selected: new Set(selecionados),
    onSelectClick: vi.fn(),
    onOpen: vi.fn(),
    getFieldValue: (/** @type {any} */ r, /** @type {string} */ c) => String(r[c] ?? ""),
    titleColId: "nome",
    codeColId: "numero",
    ...extra,
  };
  const r = render(<Base1Cards {...props} />);
  return { ...r, props };
}

const linhas = () => screen.getAllByTestId("b1-card");
const detalheDe = (/** @type {HTMLElement} */ linha) => within(linha).getByTestId("b1-linha-detalhe").textContent;

describe("L1 — celular: os registros em linhas", () => {
  it("cada registro é uma linha da lista: nome, detalhe, valor à direita e a setinha", () => {
    tela(true);
    montar();
    const lista = screen.getByTestId("b1-linhas");
    expect(lista.classList.contains("ds-lista")).toBe(true);
    expect(lista.getAttribute("role")).toBe("listbox");
    expect(linhas()).toHaveLength(2);
    const [primeira] = linhas();
    expect(primeira.classList.contains("ds-linha")).toBe(true);
    expect(primeira.getAttribute("role")).toBe("option");
    expect(primeira.querySelector(".ds-linha__nome")?.textContent).toBe("RECRIA 01");
    expect(within(primeira).getByTestId("b1-linha-detalhe")).toBeTruthy();
    expect(within(primeira).getByTestId("b1-linha-valor")).toBeTruthy();
    expect(within(primeira).getByRole("button", { name: "Abrir RECRIA 01" })).toBeTruthy();
  });

  it("sem o selo, sem a caixa de marcar e sem o cartão solto", () => {
    tela(true);
    const { container } = montar();
    expect(screen.queryByTestId("b1-card-avatar")).toBeNull();
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    expect(screen.queryByLabelText(/^Selecionar /)).toBeNull();
    expect(container.querySelector(".b1-card")).toBeNull();
    expect(container.querySelector(".mg-b1-card__fields")).toBeNull();
  });

  it("D-PROD-525: a marca à esquerda é o ponto na cor do registro; marcada, vira o visto verde", () => {
    tela(true);
    montar({ avatar: (/** @type {any} */ r) => (r.id === "a" ? { texto: "R", cor: "rgb(37, 99, 235)" } : null) }, ["b"]);
    const [primeira, segunda] = linhas();
    const marca = within(primeira).getByTestId("b1-linha-marca");
    expect(marca.getAttribute("aria-hidden")).toBe("true");
    expect(primeira.firstElementChild).toBe(marca);
    const ponto = /** @type {HTMLElement} */ (marca.querySelector(".ds-linha__ponto"));
    expect(ponto.style.backgroundColor).toBe("rgb(37, 99, 235)");
    expect(marca.querySelector(".ds-linha__visto")).toBeNull();
    const marcaB = within(segunda).getByTestId("b1-linha-marca");
    expect(marcaB.querySelector(".ds-linha__visto svg")).toBeTruthy();
    expect(marcaB.querySelector(".ds-linha__ponto")).toBeNull();
  });

  it("a etiqueta de inativo fica ao lado do nome", () => {
    tela(true);
    montar({ isInactive: (/** @type {any} */ r) => r.id === "b" });
    const [ativa, inativa] = linhas();
    expect(ativa.querySelector(".ds-linha__titulo .b1-tag-inativo")).toBeNull();
    expect(inativa.querySelector(".ds-linha__titulo .b1-tag-inativo")?.textContent).toBe("Inativo");
  });

  it("carregando e vazio continuam com o aviso de sempre", () => {
    tela(true);
    const { unmount } = montar({ rows: [], loading: true });
    expect(screen.getByRole("status").textContent).toBe("Carregando…");
    unmount();
    const limpar = vi.fn();
    montar({ rows: [], onClearFilters: limpar, emptyText: "Nenhum lote" });
    expect(screen.getByText("Nenhum lote")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(limpar).toHaveBeenCalledTimes(1);
  });
});

describe("L2 — o detalhe embaixo do nome", () => {
  it("os campos escolhidos com '·'; número, data e Sim/Não com o rótulo; o código por último", () => {
    tela(true);
    montar();
    const [primeira, segunda] = linhas();
    // "qtd" é o valor à direita; categoria vazia fica de fora
    expect(detalheDe(primeira)).toBe(
      ["Pasto da Sede", `Entrada${NB}12/03/2026`, `Peso${NB}médio${NB}312,5`, `Confinado${NB}Não`, `Código${NB}101`].join(" · "),
    );
    // sem a entrada ("–" não diz nada): não aparece
    expect(detalheDe(segunda)).toBe(
      ["Retiro Novo", "Boi gordo", `Peso${NB}médio${NB}480,0`, `Confinado${NB}Sim`, `Código${NB}102`].join(" · "),
    );
  });

  it("rótulo com valor comprido quebra normalmente (sem os espaços que não quebram)", () => {
    tela(true);
    montar({
      rows: [{ id: "a", numero: 1, nome: "LOTE", observacao: "2026-03-12 2026-04-12 2026-05-12" }],
      columns: [...COLUNAS, { id: "observacao", label: "Datas" }],
      fields: ["observacao"],
    });
    expect(detalheDe(linhas()[0])).toBe(`Datas 2026-03-12 2026-04-12 2026-05-12 · Código${NB}1`);
  });

  it("sem nenhum campo escolhido, o detalhe é o código; sem código e sem campo, não há detalhe", () => {
    tela(true);
    const { unmount } = montar({ fields: [] });
    expect(detalheDe(linhas()[0])).toBe(`Código${NB}101`);
    unmount();
    montar({ fields: [], columns: [{ id: "nome", label: "Nome" }], codeColId: undefined });
    expect(within(linhas()[0]).queryByTestId("b1-linha-detalhe")).toBeNull();
  });

  it("a célula que a tela desenha (a etiqueta de situação) entra desenhada, como na tabela", () => {
    tela(true);
    const renderCell = (/** @type {any} */ r, /** @type {string} */ c) =>
      c === "situacao" ? <span data-testid={`selo-${r.id}`} className="selo">{r.situacao}</span> : String(r[c] ?? "") || "–";
    montar({ fields: ["pasto", "situacao"], renderCell });
    const [primeira, segunda] = linhas();
    const selo = within(primeira).getByTestId("selo-a");
    expect(selo.textContent).toBe("Ativo");
    expect(selo.closest(".ds-linha__desenho")).toBeTruthy();
    expect(selo.closest('[data-testid="b1-linha-detalhe"]')).toBeTruthy();
    expect(detalheDe(primeira)).toBe(`Pasto da Sede · Ativo · Código${NB}101`);
    expect(within(segunda).getByTestId("selo-b").textContent).toBe("Cancelado");
  });

  it("as outras etiquetas que a tela desenha viram texto (a linha não fica carregada)", () => {
    tela(true);
    const renderCell = (/** @type {any} */ r, /** @type {string} */ c) =>
      c === "pasto" || c === "peso" ? <b data-testid={`${c}-${r.id}`}>{r[c]}</b> : String(r[c] ?? "") || "–";
    montar({ fields: ["qtd", "pasto", "peso"], renderCell });
    expect(within(linhas()[0]).queryByTestId("pasto-a")).toBeNull();
    expect(within(linhas()[0]).queryByTestId("peso-a")).toBeNull();
    expect(detalheDe(linhas()[0])).toBe(`Pasto da Sede · Peso${NB}médio${NB}312,5 · Código${NB}101`);
  });

  it("a situação do motor (o ponto de Ativo) entra desenhada", () => {
    tela(true);
    const renderCell = (/** @type {any} */ r, /** @type {string} */ c) =>
      c === "confinado" ? <i data-testid={`conf-${r.id}`}>{r.confinado}</i> : String(r[c] ?? "") || "–";
    montar({ columns: COLUNAS.map((c) => (c.id === "confinado" ? { ...c, cellKind: "situacao" } : c)), fields: ["confinado"], renderCell });
    expect(within(linhas()[0]).getByTestId("conf-a").closest(".ds-linha__desenho")?.textContent).toBe(`Confinado${NB}Não`);
  });

  it("o subtítulo da tela (quando ela tem) abre o detalhe e ocupa o lugar do código", () => {
    tela(true);
    montar({ fields: ["pasto"], subtitle: (/** @type {any} */ r) => `Lote nº ${r.numero}` });
    expect(detalheDe(linhas()[0])).toBe("Lote nº 101 · Pasto da Sede");
  });
});

describe("L3 — o valor à direita", () => {
  it("é a primeira coluna de número entre os campos escolhidos, com o rótulo dela; não repete no detalhe", () => {
    tela(true);
    montar();
    const valor = within(linhas()[0]).getByTestId("b1-linha-valor");
    expect(valor.querySelector(".ds-linha__numero")?.textContent).toBe("85");
    expect(valor.querySelector(".ds-linha__rotulo")?.textContent).toBe("Qtd.");
    expect(detalheDe(linhas()[0])).not.toContain("Qtd.");
  });

  it("coluna de número é a que a tabela alinha à direita ou a que filtra como número", () => {
    tela(true);
    montar({ fields: ["pasto", "peso", "qtd"] });
    const valor = within(linhas()[0]).getByTestId("b1-linha-valor");
    expect(valor.textContent).toBe("312,5Peso médio");
    expect(detalheDe(linhas()[0])).toContain(`Qtd.${NB}85`);
  });

  it("registro sem o número não mostra o bloco do valor; lista sem coluna de número, nenhum mostra", () => {
    tela(true);
    const { unmount } = montar();
    expect(within(linhas()[1]).queryByTestId("b1-linha-valor")).toBeNull();
    unmount();
    montar({ fields: ["pasto", "categoria"] });
    expect(screen.queryAllByTestId("b1-linha-valor")).toHaveLength(0);
  });

  it("o valor entra desenhado pela tela quando ela desenha a célula", () => {
    tela(true);
    const renderCell = (/** @type {any} */ r, /** @type {string} */ c) =>
      c === "qtd" ? <strong data-testid={`qtd-${r.id}`}>{r.qtd} cab.</strong> : String(r[c] ?? "") || "–";
    montar({ renderCell });
    expect(within(within(linhas()[0]).getByTestId("b1-linha-valor")).getByTestId("qtd-a").textContent).toBe("85 cab.");
  });
});

describe("L4 — os gestos", () => {
  it("clique na linha marca (o mouse troca a seleção); a linha marcada leva a classe e o aria", () => {
    tela(true);
    const { props } = montar({}, ["b"]);
    const [primeira, segunda] = linhas();
    expect(segunda.classList.contains("is-selected")).toBe(true);
    expect(segunda.getAttribute("aria-selected")).toBe("true");
    expect(primeira.getAttribute("aria-selected")).toBe("false");
    fireEvent.click(primeira);
    expect(props.onSelectClick).toHaveBeenCalledWith("a", { ctrl: false, shift: false });
    expect(props.onOpen).not.toHaveBeenCalled();
  });

  it("no toque, cada toque marca ou desmarca (multisseleção) e dois toques seguidos abrem", () => {
    tela(true);
    const { props } = montar();
    const [primeira, segunda] = linhas();
    const toque = (/** @type {HTMLElement} */ el) => {
      const evento = new MouseEvent("click", { bubbles: true, cancelable: true });
      Object.defineProperty(evento, "pointerType", { value: "touch" });
      fireEvent(el, evento);
    };
    toque(segunda);
    expect(props.onSelectClick).toHaveBeenLastCalledWith("b", { ctrl: true, shift: false });
    expect(props.onOpen).not.toHaveBeenCalled();
    toque(primeira);
    toque(primeira);
    expect(props.onOpen).toHaveBeenCalledTimes(1);
    expect(props.onOpen).toHaveBeenCalledWith(LOTES[0]);
    // o segundo toque abriu: não marcou de novo
    expect(props.onSelectClick).toHaveBeenCalledTimes(2);
  });

  it("a setinha abre o registro com um toque e não marca a linha", () => {
    tela(true);
    const { props } = montar();
    const seta = within(linhas()[1]).getByTestId("b1-linha-abrir");
    expect(seta.tagName).toBe("BUTTON");
    expect(seta.getAttribute("type")).toBe("button");
    expect(seta.getAttribute("aria-label")).toBe("Abrir ENGORDA 02");
    fireEvent.click(seta);
    expect(props.onOpen).toHaveBeenCalledTimes(1);
    expect(props.onOpen).toHaveBeenCalledWith(LOTES[1]);
    expect(props.onSelectClick).not.toHaveBeenCalled();
    fireEvent.doubleClick(seta);
    expect(props.onOpen).toHaveBeenCalledTimes(1);
  });

  it("lista que não abre registro não tem setinha", () => {
    tela(true);
    montar({ onOpen: undefined });
    expect(screen.queryAllByTestId("b1-linha-abrir")).toHaveLength(0);
  });

  it("teclado: Enter abre, Espaço marca; na setinha a linha não responde por ela", () => {
    tela(true);
    const { props } = montar();
    const [primeira] = linhas();
    expect(primeira.getAttribute("tabindex")).toBe("0");
    fireEvent.keyDown(primeira, { key: "Enter" });
    expect(props.onOpen).toHaveBeenCalledWith(LOTES[0]);
    fireEvent.keyDown(primeira, { key: " " });
    expect(props.onSelectClick).toHaveBeenCalledWith("a", { ctrl: false, shift: false });
    props.onOpen.mockClear();
    props.onSelectClick.mockClear();
    const seta = within(primeira).getByTestId("b1-linha-abrir");
    fireEvent.keyDown(seta, { key: "Enter" });
    fireEvent.keyDown(seta, { key: " " });
    expect(props.onOpen).not.toHaveBeenCalled();
    expect(props.onSelectClick).not.toHaveBeenCalled();
  });

  it("duplo clique do mouse na linha abre", () => {
    tela(true);
    const { props } = montar();
    fireEvent.doubleClick(linhas()[0]);
    expect(props.onOpen).toHaveBeenCalledWith(LOTES[0]);
  });
});

describe("L5 — blocos, corpo da tela e ações da linha", () => {
  it("sem grupos, um bloco só com todas as linhas", () => {
    tela(true);
    const { container } = montar();
    const blocos = container.querySelectorAll(".ds-lista__bloco");
    expect(blocos).toHaveLength(1);
    expect(within(/** @type {HTMLElement} */ (blocos[0])).getAllByTestId("b1-card")).toHaveLength(2);
    expect(screen.queryByTestId("b1-card-separador")).toBeNull();
  });

  it("com grupos, cada faixa abre um bloco novo", () => {
    tela(true);
    const tres = [...LOTES, { ...LOTES[0], id: "c", numero: 103, nome: "RECRIA 03", pasto: "Retiro Novo" }];
    const separador = (/** @type {any} */ r, /** @type {any} */ anterior) => (!anterior || anterior.pasto !== r.pasto ? <h3>{r.pasto}</h3> : null);
    const { container } = montar({ rows: tres, separador });
    const faixas = screen.getAllByTestId("b1-card-separador");
    expect(faixas.map((f) => f.textContent)).toEqual(["Pasto da Sede", "Retiro Novo"]);
    expect(faixas[0].classList.contains("ds-lista__faixa")).toBe(true);
    const blocos = [...container.querySelectorAll(".ds-lista__bloco")];
    expect(blocos.map((b) => b.querySelectorAll('[data-testid="b1-card"]').length)).toEqual([1, 2]);
    // a faixa vem antes do bloco dela
    expect(faixas[1].nextElementSibling).toBe(blocos[1]);
  });

  it("o corpo desenhado pela tela ocupa o lugar do texto; a linha continua marcando e abrindo", () => {
    tela(true);
    const corpo = (/** @type {any} */ r) => <div data-testid={`corpo-${r.id}`}>{r.nome} — saldo</div>;
    const { props } = montar({ corpo });
    const [primeira] = linhas();
    const caixa = within(primeira).getByTestId("b1-card-corpo");
    expect(caixa.classList.contains("ds-linha__corpo")).toBe(true);
    expect(within(caixa).getByTestId("corpo-a").textContent).toBe("RECRIA 01 — saldo");
    expect(within(primeira).queryByTestId("b1-linha-detalhe")).toBeNull();
    expect(within(primeira).queryByTestId("b1-linha-valor")).toBeNull();
    fireEvent.click(primeira);
    expect(props.onSelectClick).toHaveBeenCalledWith("a", { ctrl: false, shift: false });
    fireEvent.click(within(primeira).getByTestId("b1-linha-abrir"));
    expect(props.onOpen).toHaveBeenCalledWith(LOTES[0]);
  });

  it("as ações da linha (⚡) ficam antes da setinha e não marcam a linha", () => {
    tela(true);
    const acao = vi.fn();
    const renderAcoesDaLinha = (/** @type {any} */ r) => (
      <button type="button" data-testid={`acoes-${r.id}`} onClick={() => acao(r.id)}>
        Ações
      </button>
    );
    const { props } = montar({ renderAcoesDaLinha });
    const [primeira] = linhas();
    const botao = within(primeira).getByTestId("acoes-a");
    expect(botao.closest(".ds-linha__acoes")).toBeTruthy();
    expect(botao.closest(".ds-linha__acoes")?.nextElementSibling).toBe(within(primeira).getByTestId("b1-linha-abrir"));
    fireEvent.click(botao);
    expect(acao).toHaveBeenCalledWith("a");
    expect(props.onSelectClick).not.toHaveBeenCalled();
    expect(props.onOpen).not.toHaveBeenCalled();
  });
});

describe("L6 — computador: nada muda", () => {
  it("cartões com o selo, a caixa de marcar e os campos com rótulo; nenhuma linha", () => {
    tela(false);
    const { container, props } = montar();
    expect(screen.queryByTestId("b1-linhas")).toBeNull();
    expect(container.querySelector(".ds-linha")).toBeNull();
    expect(screen.queryAllByTestId("b1-linha-abrir")).toHaveLength(0);
    const cartoes = linhas();
    expect(cartoes).toHaveLength(2);
    expect(cartoes[0].classList.contains("b1-card")).toBe(true);
    expect(within(cartoes[0]).getByTestId("b1-card-avatar").textContent).toBe("REC");
    expect(cartoes[0].querySelector(".mg-b1-card__title")?.textContent).toBe("RECRIA 01");
    expect(cartoes[0].querySelector(".mg-b1-card__sub")?.textContent).toBe("Código 101");
    expect([...cartoes[0].querySelectorAll(".mg-b1-card__label")].map((r) => r.textContent)).toEqual([
      "Pasto",
      "Categoria",
      "Entrada",
      "Qtd.",
      "Peso médio",
      "Confinado",
    ]);
    fireEvent.click(within(cartoes[0]).getByLabelText("Selecionar RECRIA 01"));
    expect(props.onSelectClick).toHaveBeenCalledWith("a", { ctrl: true, shift: false });
  });
});

describe("L7 — o menu e a janela chamam a forma pelo que ela é", () => {
  it("'Ver como': Tabela, Lista, Registro — a lista com o símbolo dela", () => {
    expect(FORMAS_DE_VER.map((f) => [f.valor, f.titulo, f.simbolo])).toEqual([
      ["table", "Tabela", "tablecells"],
      ["cards", "Lista", "list.bullet"],
      ["record", "Registro", "doc.text"],
    ]);
    // a folha de menu da página sabe desenhar o símbolo
    expect(ICONE_DO_SIMBOLO["list.bullet"]).toBeTruthy();
    const itens = itensDoMenuDaLista({ formaDeVer: "cards", formas: { table: true, cards: true, record: true } });
    const ver = itens.find((i) => i.id === "secao:ver");
    expect(ver?.filhos?.map((f) => [f.titulo, f.marcado])).toEqual([
      ["Tabela", false],
      ["Lista", true],
      ["Registro", false],
    ]);
  });

  it("'Campos dos cartões' aparece no celular como 'Campos da lista'", () => {
    expect(ROTULO_NO_CELULAR["card-fields"]).toBe("Campos da lista");
    const itens = itensDoMenuDaLista({ formaDeVer: "cards", itens: [{ key: "card-fields", label: "Campos dos cartões" }] });
    const todos = itens.flatMap((i) => i.filhos ?? [i]);
    expect(todos.find((i) => i.id === "item:card-fields")).toMatchObject({ titulo: "Campos da lista", simbolo: "checklist" });
  });

  it.each([
    [true, "Campos da lista"],
    [false, "Campos dos cartões"],
  ])("a janela dos campos: no celular (%s) o título é '%s'", (celular, titulo) => {
    tela(celular);
    render(
      <ConfiguracaoCamposCardsB1Dialog
        open
        onFechar={() => {}}
        columns={COLUNAS}
        value={["pasto"]}
        onAplicar={() => {}}
        onRestaurar={() => {}}
      />,
    );
    expect(screen.getByRole("dialog", { name: titulo })).toBeTruthy();
    expect(screen.getByTestId("b1-cards-fields-dialog")).toBeTruthy();
  });
});

describe("L8 — a forma em que a lista abre e para onde o registro volta", () => {
  it("no celular toda lista abre em linhas; no computador, em tabela", () => {
    tela(true);
    expect(formaInicialDaLista()).toBe("cards");
    expect(renderHook(() => useCadastroListaChromeState()).result.current.viewMode).toBe("cards");
    tela(false);
    expect(formaInicialDaLista()).toBe("table");
    expect(renderHook(() => useCadastroListaChromeState()).result.current.viewMode).toBe("table");
  });

  it("a tela que pede uma forma continua mandando", () => {
    tela(true);
    expect(renderHook(() => useCadastroListaChromeState({ initialViewMode: "table" })).result.current.viewMode).toBe("table");
  });

  it("sair do registro volta para a lista em linhas (antes, sempre para a tabela)", () => {
    tela(true);
    const { result } = renderHook(() => useCadastroListaChromeState());
    act(() => result.current.setViewMode("record"));
    expect(result.current.viewMode).toBe("record");
    const aoSair = vi.fn();
    act(() => result.current.handleViewModeChange("list", { onExitRecord: aoSair }));
    expect(aoSair).toHaveBeenCalledTimes(1);
    expect(result.current.viewMode).toBe("cards");
    act(() => result.current.setViewMode("record"));
    act(() => result.current.exitRecordView());
    expect(result.current.viewMode).toBe("cards");
  });

  it("quem estava na tabela volta para a tabela", () => {
    tela(true);
    const { result } = renderHook(() => useCadastroListaChromeState());
    act(() => result.current.handleViewModeChange("table"));
    expect(result.current.viewMode).toBe("table");
    act(() => result.current.setViewMode("record"));
    act(() => result.current.handleViewModeChange("list"));
    expect(result.current.viewMode).toBe("table");
    act(() => result.current.handleViewModeChange("cards"));
    act(() => result.current.setViewMode("record"));
    act(() => result.current.exitRecordView());
    expect(result.current.viewMode).toBe("cards");
  });

  it("os dois voltares do registro pedem 'list' (não 'table')", () => {
    const tela1 = ler("src/components/cadastro/base1/CadastroBase1Screen.jsx");
    const chrome = ler("src/components/cadastro/base1/CadastroListaChrome.jsx");
    expect(tela1).toMatch(/onRecordBack=\{c\.isEditing \? c\.cancelForm : \(\) => c\.onViewModeChange\("list"\)\}/);
    expect(chrome).toMatch(/onBack: onRecordBack \?\? \(\(\) => onViewModeChange\?\.\("list"\)\)/);
    expect(`${tela1}\n${chrome}`).not.toMatch(/onViewModeChange\??\.?\("table"\)/);
  });
});

describe("L9 — a folha das linhas", () => {
  /** Os blocos de primeiro nível de um CSS: `{ cabeca, corpo }`. */
  function blocosDeCima(/** @type {string} */ css) {
    /** @type {{ cabeca: string, corpo: string }[]} */
    const blocos = [];
    let fundo = 0;
    let inicio = 0;
    let cabeca = "";
    for (let i = 0; i < css.length; i += 1) {
      if (css[i] === "{") {
        if (fundo === 0) {
          cabeca = css.slice(inicio, i).trim();
          inicio = i + 1;
        }
        fundo += 1;
      } else if (css[i] === "}") {
        fundo -= 1;
        if (fundo === 0) {
          blocos.push({ cabeca, corpo: css.slice(inicio, i) });
          inicio = i + 1;
        }
      }
    }
    return blocos;
  }
  const folha = semComentario(ler(FOLHA));
  const blocos = blocosDeCima(folha);
  const todas = blocos.flatMap((b) =>
    [...b.corpo.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ seletor: m[1].trim().replace(/\s+/g, " "), corpo: m[2], midia: b.cabeca })),
  );
  const regra = (/** @type {string} */ seletor) => todas.find((r) => r.seletor === seletor);

  it("importada depois dos botões do celular e antes do vidro; a última continua a do legado", () => {
    const imports = [...ler("src/index.css").matchAll(/@import\s+"([^"]+)"/g)].map((m) => m[1]);
    const i = (/** @type {string} */ f) => imports.indexOf(`./styles/${f}`);
    expect(i("ds-lista-celular.css")).toBeGreaterThan(i("ds-botoes-celular.css"));
    expect(i("ds-lista-celular.css")).toBeLessThan(i("ds-vidro.css"));
    expect(imports.at(-1)).toBe("./styles/ds-legado.css");
  });

  it("tudo dentro do corte do celular (no computador a folha não tem regra nenhuma)", () => {
    expect(blocos.length).toBeGreaterThan(0);
    for (const b of blocos) {
      expect(b.cabeca).toMatch(/^@media \(max-width: 639px\)( and \(prefers-reduced-motion: reduce\))?$/);
    }
    expect(folha.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "").trim()).toBe("");
  });

  it("toda regra leva os cinco ids", () => {
    expect(todas.length).toBeGreaterThan(20);
    for (const r of todas) expect(r.seletor).toContain(CINCO_IDS);
  });

  it("sem cor literal, sem gradiente e sem inset: só tokens", () => {
    expect(folha).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?![-\w])|rgba?\(|hsla?\(/);
    expect(folha).not.toMatch(/gradient\(/);
    expect(folha).not.toMatch(/\binset\b/);
    for (const r of todas) {
      for (const m of r.corpo.matchAll(/(?<![\w-])(?:background|background-color|color|border-color):\s*([^;]+);/g)) {
        expect(m[1].trim(), r.seletor).toMatch(/^(var\(--ds-[\w-]+\)|transparent)( !important)?$/);
      }
    }
  });

  it("nada transparente: sem opacidade e sem desfoque; só a setinha não tem fundo próprio", () => {
    expect(folha).not.toMatch(/(?<![\w-])opacity:/);
    expect(folha).not.toMatch(/backdrop-filter/);
    const semFundo = todas.filter((r) => /(?<![\w-])background(-color)?:\s*transparent/.test(r.corpo)).map((r) => r.seletor);
    expect(semFundo).toEqual([`:where(.ds-linha__abrir)${CINCO_IDS}`]);
  });

  it("o bloco: cartão do sistema, cantos redondos, o conteúdo cortado nos cantos", () => {
    const bloco = regra(`:where(.ds-lista__bloco)${CINCO_IDS}`);
    expect(bloco?.corpo).toMatch(/border-radius: var\(--ds-r-card\)/);
    expect(bloco?.corpo).toMatch(/background: var\(--ds-superficie\)/);
    expect(bloco?.corpo).toMatch(/border: 1px solid var\(--ds-borda-cartao\)/);
    expect(bloco?.corpo).toMatch(/overflow: hidden/);
  });

  it("a linha: altura de toque, fio entre as linhas recuado à esquerda", () => {
    const linha = regra(`:where(.ds-linha)${CINCO_IDS}`);
    expect(linha?.corpo).toMatch(/min-height: 64px/);
    expect(linha?.corpo).toMatch(/background: var\(--ds-superficie\)/);
    const fio = regra(`:where(.ds-linha + .ds-linha)${CINCO_IDS}::before`);
    expect(fio?.corpo).toMatch(/left: 16px/);
    expect(fio?.corpo).toMatch(/height: 1px/);
    expect(fio?.corpo).toMatch(/background: var\(--ds-linha\)/);
  });

  it("marcada: fundo verde claro cheio e o visto verde na marca (D-PROD-525); apertada: o cinza do sistema", () => {
    expect(regra(`:where(.ds-linha.is-selected)${CINCO_IDS}`)?.corpo).toMatch(/background: var\(--ds-acento-anel\)/);
    expect(regra(`:where(.ds-linha.is-selected)${CINCO_IDS}::after`)).toBeUndefined();
    const visto = regra(`:where(.ds-linha__visto)${CINCO_IDS}`);
    expect(visto?.corpo).toMatch(/background: var\(--ds-acento\)/);
    expect(visto?.corpo).toMatch(/color: var\(--ds-acento-sobre\)/);
    expect(regra(`:where(.ds-linha__ponto)${CINCO_IDS}`)?.corpo).toMatch(/width: 10px/);
    expect(regra(`:where(.ds-linha):active:not(.is-selected)${CINCO_IDS}`)?.corpo).toMatch(/background: var\(--ds-superficie-2\)/);
  });

  it("o nome numa linha só; o detalhe numa linha só (D-PROD-525); o valor não espreme o nome", () => {
    const nome = regra(`:where(.ds-linha__nome)${CINCO_IDS}`);
    expect(nome?.corpo).toMatch(/text-overflow: ellipsis/);
    expect(nome?.corpo).toMatch(/white-space: nowrap/);
    const detalhe = regra(`:where(.ds-linha__detalhe)${CINCO_IDS}`);
    expect(detalhe?.corpo).toMatch(/-webkit-line-clamp: 1/);
    expect(detalhe?.corpo).toMatch(/color: var\(--ds-texto-2\)/);
    const valor = regra(`:where(.ds-linha__valor)${CINCO_IDS}`);
    expect(valor?.corpo).toMatch(/max-width: 46%/);
    expect(valor?.corpo).toMatch(/align-items: flex-end/);
    expect(regra(`:where(.ds-linha__numero)${CINCO_IDS}`)?.corpo).toMatch(/font-variant-numeric: tabular-nums/);
    expect(regra(`:where(.ds-linha__numero.is-falta)${CINCO_IDS}`)?.corpo).toMatch(/color: var\(--ds-erro\)/);
  });

  it("a setinha é um alvo de toque de 44px", () => {
    const seta = regra(`:where(.ds-linha__abrir)${CINCO_IDS}`);
    expect(seta?.corpo).toMatch(/width: 44px !important/);
    expect(seta?.corpo).toMatch(/height: 44px !important/);
    expect(seta?.corpo).toMatch(/color: var\(--ds-texto-3\) !important/);
    expect(regra(`:where(.ds-linha__abrir):active${CINCO_IDS}`)?.corpo).toMatch(/background: var\(--ds-anel-neutro\) !important/);
  });

  it("menos movimento: a linha não anima", () => {
    const reduzido = todas.filter((r) => /prefers-reduced-motion/.test(r.midia));
    expect(reduzido.map((r) => r.seletor)).toEqual([`:where(.ds-linha)${CINCO_IDS}`]);
    expect(reduzido[0].corpo).toMatch(/transition: none/);
  });

  it("os tokens que a folha usa existem", () => {
    const tokens = ler("src/styles/ds-tokens.css");
    const usados = new Set([...folha.matchAll(/var\((--ds-[\w-]+)\)/g)].map((m) => m[1]));
    expect(usados.size).toBeGreaterThan(10);
    for (const t of usados) expect(tokens, t).toMatch(new RegExp(`${t}\\s*:`));
  });
});

describe("as telas com linha própria", () => {
  it("Produtos: a linha do celular usa as peças da lista (nome, detalhe, estoque à direita)", () => {
    const fonte = ler("src/components/produtos/TabelaProdutos.jsx");
    expect(fonte).toMatch(/cardsBody=\{celular \? ProdutoLinhaCelular : undefined\}/);
    for (const classe of ["ds-linha__conteudo", "ds-linha__texto", "ds-linha__titulo", "ds-linha__nome", "ds-linha__detalhe", "ds-linha__valor", "ds-linha__numero", "ds-linha__rotulo"]) {
      expect(fonte, classe).toContain(classe);
    }
    // o estoque zerado ou baixo continua em vermelho, pela classe da lista (sem cor fixa)
    expect(fonte).toMatch(/ds-linha__numero\$\{status === "ok" \? "" : " is-falta"\}/);
    expect(fonte).not.toMatch(/SELO_CORES|corSeloCategoria|ProdutoCardCelular/);
  });

  it("o desenho antigo do cartão de produto saiu do CSS (só ficam as etiquetas)", () => {
    const css = semComentario(ler("src/styles/base1-design-ajustes.css"));
    expect(css).not.toMatch(/\.mk-pcard__(topo|selo|meio|nome|sub|fim|rot|estoque|campos|campo|val)\b/);
    expect(css).toMatch(/\.mk-pcard__tag\b/);
  });
});
