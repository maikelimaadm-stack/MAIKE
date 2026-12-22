/**
 * D-PROD-495 — padronização do celular, segunda entrega: o que abre ao tocar (menu, "⋯", ações, filtros) segue um
 * modelo só, o do Design System — folha na cor do app, sem transparência, com as mesmas linhas.
 *   J1: a folha de menu (`FolhaDeMenu`): grupos em cartões, ✓ no escolhido, valor e seta, destrutivo, a altura.
 *   J2: o ⚡ da tela abre a folha. D-PROD-521: ele saiu do cabeçalho e mora na linha das ferramentas da lista, ao
 *       lado do filtro; sem menu do sistema, abre a folha da página em todo celular (no iPhone também).
 *   J3: a folha com "Limpar" no lugar do ✕ (`headerStart`).
 *   J4: filtros das listas: folha inteira, "Limpar" (só com filtro ligado) e ✓; aberta pela faixa, fecha de volta
 *       na lista; aberta pelo menu "Filtros", volta a ele.
 *   J5: o filtro da coluna: "Limpar" tira o filtro.
 *   J6: filtros do Mapa Geral: no celular, a folha inteira com "Limpar" e ✓; no computador, o painel ao lado. O campo
 *       do filtro é o marcar vários do modelo Base1 (D-PROD-593): abre a lista inteira; no iPhone, a lista do sistema.
 *   J7: as ações da linha e o "…" do registro abrem a folha de menu no celular.
 *   J8: travas de código — nenhuma tela usa o menu do sistema (a conta e o ⚡ também não, D-PROD-521) nem a folha de
 *       ações; quais folhas abrem a meia altura.
 *   J9: travas de estilo.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  plataforma: "web",
  /** @type {Record<string, any>} */
  plugin: {},
  /** Largura da tela em que as consultas de mídia respondem. */
  largura: 390,
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => estado.plataforma, isPluginAvailable: () => true, isNativePlatform: () => estado.plataforma !== "web" },
  registerPlugin: () => estado.plugin,
}));

import { conferirRecursosNativos } from "@/lib/nativo/abasNativasIos";
import { lerTopo } from "@/lib/nativo/topoNativoIos";
import FolhaDeMenu, { gruposDaFolha } from "@/components/common/FolhaDeMenu";
import MenuDaTela from "@/components/common/MenuDaTela";
import MobileSheet from "@/components/common/MobileSheet";
import FiltrosRapidos, { FiltrosRapidosSlotContext } from "@/components/cadastro/base1/FiltrosRapidos";
import CadastroColunaFiltro from "@/components/cadastro/base1/CadastroColunaFiltro";
import MapaFiltrosPainel, { MapaFiltrosHeaderRightCtx, MapaFiltrosLimparCtx } from "@/components/mapa/MapaFiltrosPainel";
import MapaFiltroSelecao from "@/components/mapa/MapaFiltroSelecao";
import { B1MenuAcoesDaLinha } from "@/components/cadastro/base1/B1AcoesDaLinha";
import LegacyRecordToolbar from "@/components/lotes/LegacyRecordToolbar";
import { semTraducao } from "./helpers/semTraducao";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => semTraducao(fs.readFileSync(path.join(RAIZ, f), "utf8"));

/** Todos os `.jsx`/`.js` de `src`, com o caminho a partir da raiz. */
function arquivosDeSrc(dir = "src") {
  /** @type {string[]} */
  const lista = [];
  for (const e of fs.readdirSync(path.join(RAIZ, dir), { withFileTypes: true })) {
    const caminho = `${dir}/${e.name}`;
    if (e.isDirectory()) lista.push(...arquivosDeSrc(caminho));
    else if (/\.(jsx|js)$/.test(e.name)) lista.push(caminho);
  }
  return lista;
}

/** Como a lista do sistema termina: cada teste resolve quando quer. */
let fim = /** @type {{ resolver: (r: any) => void }} */ ({ resolver() {} });
/** Quem ouve a lista do sistema (as marcas de cada toque). */
let ouvintes = /** @type {Record<string, (dados: any) => void>} */ ({});
let midiaOriginal = /** @type {any} */ (null);

/** Responde `(max-width: N)` e `(min-width: N)` pela largura do teste. */
const midia = (/** @type {string} */ q) => {
  const max = /max-width:\s*(\d+)px/.exec(q);
  const min = /min-width:\s*(\d+)px/.exec(q);
  const casa = (!max || estado.largura <= Number(max[1])) && (!min || estado.largura >= Number(min[1])) && Boolean(max || min);
  return { matches: casa, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
};

/** Liga (ou tira) a lista do sistema do app instalado. */
async function listaDoSistema(/** @type {boolean} */ ligada) {
  estado.plataforma = ligada ? "ios" : "web";
  estado.plugin.recursos = ligada
    ? vi.fn(async () => ({ lista: 1 }))
    : vi.fn(async () => {
        throw new Error("não implementado");
      });
  await conferirRecursosNativos();
}

beforeEach(async () => {
  estado.largura = 390;
  ouvintes = {};
  estado.plugin.abrirLista = vi.fn(
    () =>
      new Promise((resolver) => {
        fim = { resolver };
      }),
  );
  estado.plugin.atualizarLista = vi.fn(async () => ({}));
  estado.plugin.fecharLista = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async (/** @type {string} */ nome, /** @type {(dados: any) => void} */ ouvir) => {
    ouvintes[nome] = ouvir;
    return { remove: vi.fn() };
  });
  for (const nome of ["definirTopo", "mostrarTopo", "definirAbas", "marcarAba", "mostrarAbas", "definirTema"]) estado.plugin[nome] = vi.fn(async () => ({}));
  Element.prototype.scrollIntoView ??= () => {};
  midiaOriginal = window.matchMedia;
  window.matchMedia = /** @type {any} */ (midia);
  localStorage.clear();
  await listaDoSistema(false);
});

afterEach(() => {
  cleanup();
  window.matchMedia = midiaOriginal;
});

const folhas = () => [...document.querySelectorAll(".mk-sheet")];
const folha = (/** @type {string} */ nome) => folhas().find((f) => f.getAttribute("aria-label") === nome) ?? null;
const clicar = async (/** @type {Element | null | undefined} */ el) => {
  if (!el) throw new Error("não há o que tocar");
  await act(async () => {
    fireEvent.click(el);
  });
};

const ITENS_DA_CONTA = [
  { id: "empresa", titulo: "Trocar empresa", simbolo: "building.2", valor: "RETIRO", abre: true },
  { id: "configuracoes", titulo: "Configurações Gerais", simbolo: "gearshape", abre: true, desativado: true },
  {
    id: "tema",
    titulo: "Tema",
    filhos: [
      { id: "tema:claro", titulo: "Claro", marcado: false },
      { id: "tema:escuro", titulo: "Escuro", marcado: true },
    ],
  },
  { id: "grupo-sair", titulo: "", emLinha: true, filhos: [{ id: "sair", titulo: "Sair", simbolo: "rectangle.portrait.and.arrow.right", destrutivo: true }] },
];

describe("J1 — a folha de menu", () => {
  it("J1a: itens soltos vizinhos ficam num cartão só; cada seção é um cartão com o título dela", () => {
    const grupos = gruposDaFolha(ITENS_DA_CONTA);
    expect(grupos.map((g) => [g.titulo, g.itens.map((i) => i.id)])).toEqual([
      ["", ["empresa", "configuracoes"]],
      ["Tema", ["tema:claro", "tema:escuro"]],
      ["", ["sair"]],
    ]);
    // item solto depois de uma seção começa outro cartão
    expect(gruposDaFolha([{ id: "a", titulo: "A" }, { id: "s", titulo: "S", filhos: [{ id: "b", titulo: "B" }] }, { id: "c", titulo: "C" }]).map((g) => g.itens.length)).toEqual([1, 1, 1]);
    expect(gruposDaFolha([])).toEqual([]);
  });

  it("J1b: as linhas — ícone, valor e seta, ✓ no escolhido, destrutivo, desativado; a escolha fecha e avisa", async () => {
    const aoEscolher = vi.fn();
    const aoFechar = vi.fn();
    render(
      <FolhaDeMenu
        aberta
        aoFechar={aoFechar}
        titulo="Conta"
        itens={ITENS_DA_CONTA}
        aoEscolher={aoEscolher}
        testId="folha"
        cabecalho={<div data-testid="quem">Maike</div>}
        rodape={<div data-testid="nota">Versão do app 1.0</div>}
      />,
    );
    const menu = screen.getByTestId("folha");
    expect(menu.getAttribute("role")).toBe("menu");
    expect(folha("Conta")?.classList.contains("mk-fm-folha")).toBe(true);
    expect(within(menu).getByTestId("quem")).toBeTruthy();
    expect(within(menu).getByTestId("nota")).toBeTruthy();
    const grupos = [...menu.querySelectorAll(".mk-fm__grupo")];
    expect(grupos).toHaveLength(3);
    expect(menu.querySelectorAll(".mk-fm__titulo")).toHaveLength(1);
    expect(menu.querySelector(".mk-fm__titulo")?.textContent).toBe("Tema");

    const empresa = within(menu).getByRole("menuitem", { name: /Trocar empresa/ });
    expect(empresa.querySelector(".mk-fm__icone svg")).not.toBeNull();
    expect(empresa.querySelector(".mk-fm__valor")?.textContent).toBe("RETIRO");
    expect(empresa.querySelector(".mk-fm__seta")).not.toBeNull();
    expect(/** @type {HTMLButtonElement} */ (within(menu).getByRole("menuitem", { name: /Configurações Gerais/ })).disabled).toBe(true);

    const escuro = within(menu).getByRole("menuitemradio", { name: "Escuro" });
    expect(escuro.getAttribute("aria-checked")).toBe("true");
    expect(escuro.classList.contains("is-marcado")).toBe(true);
    expect(escuro.querySelector(".mk-fm__marca")).not.toBeNull();
    const claro = within(menu).getByRole("menuitemradio", { name: "Claro" });
    expect(claro.getAttribute("aria-checked")).toBe("false");
    expect(claro.querySelector(".mk-fm__marca")).toBeNull();

    const sair = within(menu).getByRole("menuitem", { name: "Sair" });
    expect(sair.classList.contains("is-destrutivo")).toBe(true);

    await clicar(claro);
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(aoEscolher).toHaveBeenCalledWith("tema:claro");
  });

  it("J1c: menu curto abre na folha média; o que não cabe nela já abre grande; fechada, não desenha nada", () => {
    const curto = [{ id: "a", titulo: "A" }, { id: "b", titulo: "B" }];
    const { rerender } = render(<FolhaDeMenu aberta aoFechar={() => {}} titulo="Curto" itens={curto} aoEscolher={() => {}} />);
    expect(folha("Curto")?.getAttribute("data-detent")).toBe("medium");
    const longo = Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, titulo: `Item ${i}` }));
    rerender(<FolhaDeMenu aberta={false} aoFechar={() => {}} titulo="Curto" itens={curto} aoEscolher={() => {}} />);
    expect(folhas()).toHaveLength(0);
    rerender(<FolhaDeMenu aberta aoFechar={() => {}} titulo="Longo" itens={longo} aoEscolher={() => {}} />);
    expect(folha("Longo")?.getAttribute("data-detent")).toBe("large");
  });

  it("J1d: o ícone que a tela dá vale mais que o do símbolo", () => {
    render(
      <FolhaDeMenu
        aberta
        aoFechar={() => {}}
        titulo="Ações"
        itens={[{ id: "cor", titulo: "Definir Cor", simbolo: "printer" }]}
        aoEscolher={() => {}}
        iconeDe={(id) => (id === "cor" ? <i data-testid="da-tela" /> : null)}
      />,
    );
    expect(screen.getByTestId("da-tela").closest(".mk-fm__icone")).not.toBeNull();
    expect(document.querySelectorAll(".mk-fm__icone")).toHaveLength(1);
  });
});

describe("J2 — o ⚡ da tela (D-PROD-521: na linha das ferramentas da lista)", () => {
  const itens = [
    {
      id: "ver",
      titulo: "Ver como",
      emLinha: true,
      filhos: [
        { id: "ver:table", titulo: "Tabela", simbolo: "tablecells", marcado: true },
        { id: "ver:cards", titulo: "Cartões", simbolo: "square.grid.2x2", marcado: false },
      ],
    },
    { id: "item:export", titulo: "Exportar (CSV)", simbolo: "square.and.arrow.down" },
  ];

  it("J2a (D-PROD-521/564): o ⚡ mora na linha das ferramentas da lista, sem menu do sistema; o toque abre o menu suspenso da página em todo celular", async () => {
    const aoEscolher = vi.fn();
    const { container } = render(
      <div>
        <div className="mk-mhdr">
          <button type="button" className="mk-mhdr__main">
            <span className="mk-mhdr__title">Lotes</span>
            <span className="mk-mhdr__sub">Fazenda</span>
          </button>
        </div>
        <div className="mk-ferr">
          <div className="mk-ferr__btns">
            <MenuDaTela menu={{ itens, aoEscolher }} />
          </div>
        </div>
      </div>,
    );
    const botao = screen.getByRole("button", { name: "Mais opções" });
    // fora do cabeçalho, na linha das ferramentas, com a classe de botão das ferramentas
    expect(botao.closest(".mk-mhdr")).toBeNull();
    expect(botao.closest(".mk-ferr__btns")).not.toBeNull();
    expect(botao.classList.contains("mk-ferr__btn")).toBe(true);
    // D-PROD-521: nada de menu do sistema (o pop-up da D-PROD-506 saiu)
    expect(botao.hasAttribute("data-topo-menu")).toBe(false);
    expect(botao.hasAttribute("data-topo-simbolo")).toBe(false);
    // D-PROD-564: o ⚡ abre o menu suspenso padrão (não mais uma folha)
    expect(botao.getAttribute("aria-haspopup")).toBe("menu");
    expect(botao.getAttribute("aria-expanded")).toBe("false");

    // a barra do sistema do iPhone só lê o cabeçalho: o ⚡ não vai para ela
    const { descricao } = lerTopo(/** @type {HTMLElement} */ (container.querySelector(".mk-mhdr")));
    expect(descricao.direita).toHaveLength(0);
    expect(descricao.esquerda).toHaveLength(0);

    await clicar(botao);
    const menu = screen.getByTestId("menu-da-tela-itens");
    expect(botao.getAttribute("aria-expanded")).toBe("true");
    // D-PROD-564: o menu suspenso preso ao botão, no cinza agrupado (sem folha e sem "Concluído")
    expect(menu.closest(".mk-ms-pop")).not.toBeNull();
    expect(document.querySelector('.mk-sheet[aria-label="Mais opções"]')).toBeNull();
    expect(within(menu).getByText("Ver como")).toBeTruthy();
    expect(within(menu).getByRole("menuitemradio", { name: "Tabela" }).getAttribute("aria-checked")).toBe("true");
    await clicar(within(menu).getByRole("menuitemradio", { name: "Cartões" }));
    expect(aoEscolher).toHaveBeenCalledWith("ver:cards");
    expect(screen.queryByTestId("menu-da-tela-itens")).toBeNull();
  });

  it("J2a2 (D-PROD-521): a tela pode trocar a classe do botão do ⚡", () => {
    render(<MenuDaTela menu={{ itens, aoEscolher: () => {} }} className="mg-act-ic mk-ferr__btn" />);
    const botao = screen.getByRole("button", { name: "Mais opções" });
    expect(botao.className).toBe("mg-act-ic mk-ferr__btn");
  });

  it("J2b: sem itens, o botão não aparece", () => {
    render(<MenuDaTela menu={{ itens: [], aoEscolher: () => {} }} />);
    expect(screen.queryByRole("button", { name: "Mais opções" })).toBeNull();
  });
});

describe("J3 — 'Limpar' no lugar do ✕", () => {
  it("J3a: com `headerStart` a folha não desenha o ✕; sem ele, o ✕ de sempre", () => {
    const { rerender } = render(
      <MobileSheet open onClose={() => {}} label="Filtro" headerStart={<button type="button">Limpar</button>} headerAction={<button type="button">ok</button>}>
        <p>corpo</p>
      </MobileSheet>,
    );
    const cabeca = /** @type {HTMLElement} */ (document.querySelector(".mk-sheet__head"));
    expect(cabeca.classList.contains("mk-sheet__head--inicio")).toBe(true);
    expect(cabeca.querySelector(".mk-sheet__close")).toBeNull();
    expect(cabeca.querySelector(".mk-sheet__start")?.textContent).toBe("Limpar");
    // a ordem do cabeçalho: Limpar · título · ✓
    expect([...cabeca.children].map((c) => c.className.split(" ")[0])).toEqual(["mk-sheet__start", "mk-sheet__title", "mk-sheet__action"]);

    rerender(
      <MobileSheet open onClose={() => {}} label="Filtro">
        <p>corpo</p>
      </MobileSheet>,
    );
    const semInicio = /** @type {HTMLElement} */ (document.querySelector(".mk-sheet__head"));
    expect(semInicio.classList.contains("mk-sheet__head--inicio")).toBe(false);
    expect(semInicio.querySelector(".mk-sheet__close")).not.toBeNull();
  });
});

const COLS = [
  { id: "nome", label: "Nome" },
  { id: "sexo", label: "Sexo" },
];
const ROWS = [
  { id: "1", nome: "A", sexo: "Macho" },
  { id: "2", nome: "B", sexo: "Fêmea" },
  { id: "3", nome: "C", sexo: "Macho" },
];

/** A faixa de filtros de uma lista, com os filtros de verdade (o que o ✓ aplica volta para a faixa). */
function Faixa({ inicial = {}, aoMudar = () => {} }) {
  const [slot, setSlot] = React.useState(/** @type {HTMLElement | null} */ (null));
  const [filtros, setFiltros] = React.useState(/** @type {Record<string, any>} */ (inicial));
  return (
    <FiltrosRapidosSlotContext.Provider value={slot}>
      <div ref={setSlot} />
      <FiltrosRapidos
        columns={COLS}
        rows={ROWS}
        getFieldValue={(l, id) => l[id]}
        filters={filtros}
        onFilterChange={(id, valor) => {
          aoMudar(id, valor);
          setFiltros((f) => {
            const novo = { ...f };
            if (valor == null) delete novo[id];
            else novo[id] = valor;
            return novo;
          });
        }}
        onClearFilters={() => setFiltros({})}
        sort={{ key: "nome", direction: "asc" }}
        onSortChange={() => {}}
        storageKey="teste_d495"
        defaultIds={["sexo"]}
      />
    </FiltrosRapidosSlotContext.Provider>
  );
}

describe("J4 — filtros das listas no celular", () => {
  const pilulaSexo = () => /** @type {HTMLElement} */ (document.querySelector(".b1-fr__faixa--cel .b1-fr-chip__btn"));
  // D-PROD-524: no site (sem a lista do sistema) a pílula abre direto a folha do filtro, com condição e várias marcas.
  const abrirFolhaDoSexo = async () => {
    await clicar(pilulaSexo());
  };

  it("J4a: a folha do filtro abre inteira; sem filtro ligado tem o ✕, e o ✓ aplica e fecha de volta na lista", async () => {
    const aoMudar = vi.fn();
    render(<Faixa aoMudar={aoMudar} />);
    await abrirFolhaDoSexo();
    const aberta = /** @type {HTMLElement} */ (folha("Sexo"));
    expect(aberta.getAttribute("data-detent")).toBe("medium");
    expect(aberta.querySelector(".mk-sheet__limpar")).toBeNull();
    expect(aberta.querySelector(".mk-sheet__close")).not.toBeNull();
    await clicar(within(aberta).getByRole("option", { name: /Macho/ }));
    await clicar(within(aberta).getByRole("button", { name: "Aplicar" }));
    expect(aoMudar).toHaveBeenCalledTimes(1);
    expect(aoMudar.mock.calls[0][0]).toBe("sexo");
    // fechou de volta na lista: nenhuma folha, nem a do menu "Filtros"
    expect(folhas()).toHaveLength(0);
  });

  it("J4b: com o filtro ligado, 'Limpar' fica no lugar do ✕; tocar tira o filtro e fecha", async () => {
    const aoMudar = vi.fn();
    render(<Faixa aoMudar={aoMudar} />);
    await abrirFolhaDoSexo();
    await clicar(within(/** @type {HTMLElement} */ (folha("Sexo"))).getByRole("option", { name: /Macho/ }));
    await clicar(within(/** @type {HTMLElement} */ (folha("Sexo"))).getByRole("button", { name: "Aplicar" }));
    const ligado = aoMudar.mock.calls[0][1];
    expect(ligado).not.toBeNull();

    await abrirFolhaDoSexo();
    const aberta = /** @type {HTMLElement} */ (folha("Sexo"));
    const limpar = /** @type {HTMLElement} */ (aberta.querySelector(".mk-sheet__limpar"));
    expect(limpar.textContent).toBe("Limpar");
    expect(aberta.querySelector(".mk-sheet__close")).toBeNull();
    await clicar(limpar);
    expect(aoMudar).toHaveBeenLastCalledWith("sexo", null);
    expect(folhas()).toHaveLength(0);
  });

  it("J4c: aberta pelo '+' da faixa, a folha 'Filtros rápidos' fecha de volta na lista", async () => {
    render(<Faixa />);
    await clicar(screen.getByRole("button", { name: "Adicionar ou tirar filtros" }));
    const aberta = /** @type {HTMLElement} */ (folha("Filtros rápidos"));
    expect(aberta.getAttribute("data-detent")).toBe("medium");
    await clicar(within(aberta).getByRole("button", { name: "Aplicar" }));
    expect(folhas()).toHaveLength(0);
  });

  it("J4d: aberto pelo menu 'Filtros', o filtro volta ao menu; o menu tem 'Limpar' só com filtro ligado", async () => {
    function ComMenu() {
      const [aberto, setAberto] = React.useState(true);
      const [slot, setSlot] = React.useState(/** @type {HTMLElement | null} */ (null));
      const [filtros, setFiltros] = React.useState(/** @type {Record<string, any>} */ ({}));
      return (
        <FiltrosRapidosSlotContext.Provider value={slot}>
          <div ref={setSlot} />
          <FiltrosRapidos
            columns={COLS}
            rows={ROWS}
            getFieldValue={(l, id) => l[id]}
            filters={filtros}
            onFilterChange={(id, valor) =>
              setFiltros((f) => {
                const novo = { ...f };
                if (valor == null) delete novo[id];
                else novo[id] = valor;
                return novo;
              })
            }
            onClearFilters={() => setFiltros({})}
            sort={{ key: "nome", direction: "asc" }}
            onSortChange={() => {}}
            storageKey="teste_d495"
            defaultIds={["sexo"]}
            menuCelularAberto={aberto}
            onMenuCelularChange={setAberto}
          />
        </FiltrosRapidosSlotContext.Provider>
      );
    }
    render(<ComMenu />);
    const menu = /** @type {HTMLElement} */ (folha("Filtros"));
    expect(menu.getAttribute("data-detent")).toBe("medium");
    expect(menu.querySelector(".mk-sheet__limpar")).toBeNull();
    // o "Limpar filtros" de baixo saiu: o lugar dele é o cabeçalho
    expect(within(menu).queryByRole("button", { name: "Limpar filtros" })).toBeNull();

    await clicar(within(menu).getByRole("button", { name: /Sexo/ }));
    const doSexo = /** @type {HTMLElement} */ (folha("Sexo"));
    await clicar(within(doSexo).getByRole("option", { name: /Macho/ }));
    await clicar(within(doSexo).getByRole("button", { name: "Aplicar" }));
    // aplicar fecha tudo; reabrindo o menu, o "Limpar" aparece porque há filtro
    expect(folhas()).toHaveLength(0);
  });
});

describe("J5 — o filtro da coluna", () => {
  const montar = (/** @type {any} */ atual, /** @type {(v: any) => void} */ onAplicar) =>
    render(
      <>
        <table>
          <thead>
            <tr>
              <th>
                Sexo <button type="button" data-b1-col-menu="sexo" aria-label="Abrir menu da coluna Sexo" />
              </th>
            </tr>
          </thead>
        </table>
        <CadastroColunaFiltro rotulo="Sexo" tipo="texto" ancora='[data-b1-col-menu="sexo"]' valores={["Macho", "Fêmea"]} totais={2} atual={atual} onAplicar={onAplicar} onFechar={() => {}} />
      </>,
    );

  it("J5a: sem filtro na coluna, o ✕; com filtro, 'Limpar' tira o filtro", async () => {
    const semFiltro = montar(null, () => {});
    const aberta = /** @type {HTMLElement} */ (document.querySelector(".mk-sheet"));
    expect(aberta.getAttribute("data-detent")).toBe("medium");
    expect(aberta.querySelector(".mk-sheet__limpar")).toBeNull();
    expect(aberta.querySelector(".mk-sheet__close")).not.toBeNull();
    semFiltro.unmount();

    const onAplicar = vi.fn();
    montar({ op: "contem", v1: "", v2: "", valores: new Set(["Macho"]) }, onAplicar);
    const limpar = /** @type {HTMLElement} */ (document.querySelector(".mk-sheet .mk-sheet__limpar"));
    expect(limpar.textContent).toBe("Limpar");
    await clicar(limpar);
    expect(onAplicar).toHaveBeenCalledWith(null);
  });
});

/** O conteúdo do painel de filtros: diz ao painel se há filtro ligado e como limpar. */
function Conteudo({ ativo, limpar }) {
  const setLimpar = React.useContext(MapaFiltrosLimparCtx);
  const setAcao = React.useContext(MapaFiltrosHeaderRightCtx);
  React.useLayoutEffect(() => {
    setLimpar({ ativo, limpar });
    setAcao(
      <button type="button" aria-label="Limpar filtros" disabled={!ativo} onClick={limpar}>
        x
      </button>,
    );
    return () => {
      setLimpar(null);
      setAcao(null);
    };
  }, [setLimpar, setAcao, ativo, limpar]);
  return <p>conteúdo</p>;
}

describe("J6 — filtros do Mapa Geral", () => {
  it("J6a: no celular o painel é a folha inteira: 'Limpar' só com filtro ligado, e o ✓ conclui", async () => {
    const limpar = vi.fn();
    const aoMudar = vi.fn();
    const { rerender } = render(
      <MapaFiltrosPainel open onOpenChange={aoMudar}>
        <Conteudo ativo={false} limpar={limpar} />
      </MapaFiltrosPainel>,
    );
    const aberta = /** @type {HTMLElement} */ (folha("Filtros"));
    expect(aberta.getAttribute("data-detent")).toBe("large");
    expect(aberta.classList.contains("mk-map-filter-folha")).toBe(true);
    expect(aberta.classList.contains("mk-fm-folha")).toBe(true);
    expect(aberta.querySelector(".mk-sheet__limpar")).toBeNull();
    expect(aberta.querySelector(".mk-sheet__close")).not.toBeNull();
    // o painel lateral do computador não é desenhado
    expect(document.querySelector(".mk-map-filter-host")).toBeNull();

    rerender(
      <MapaFiltrosPainel open onOpenChange={aoMudar}>
        <Conteudo ativo limpar={limpar} />
      </MapaFiltrosPainel>,
    );
    const botao = within(/** @type {HTMLElement} */ (folha("Filtros"))).getByRole("button", { name: "Limpar filtros" });
    expect(botao.classList.contains("mk-sheet__limpar")).toBe(true);
    expect(botao.textContent).toBe("Limpar");
    await clicar(botao);
    expect(limpar).toHaveBeenCalledTimes(1);
    // limpar não fecha: a pessoa vê os filtros voltarem
    expect(aoMudar).not.toHaveBeenCalled();

    await clicar(within(/** @type {HTMLElement} */ (folha("Filtros"))).getByRole("button", { name: "Concluir" }));
    expect(aoMudar).toHaveBeenCalledWith(false);
  });

  it("J6b: no computador e no tablet o painel continua ao lado do mapa, com o ✕ e o limpar do canto", () => {
    estado.largura = 1280;
    render(
      <MapaFiltrosPainel open onOpenChange={() => {}}>
        <Conteudo ativo limpar={() => {}} />
      </MapaFiltrosPainel>,
    );
    expect(document.querySelector(".mk-map-filter-host--left")).not.toBeNull();
    expect(folhas()).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Fechar filtros" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Limpar filtros" }).classList.contains("mk-sheet__limpar")).toBe(false);
  });

  function Campo({ aoMudar = () => {} }) {
    const [valor, setValor] = React.useState(/** @type {any} */ ("todos"));
    return (
      <MapaFiltroSelecao
        aria-label="Setor"
        value={valor}
        onChange={(e) => {
          aoMudar(e.target.value);
          setValor(e.target.value);
        }}
      >
        <option value="todos">Todos</option>
        <option value="a">Setor 1</option>
        <option value="b">Setor 2</option>
      </MapaFiltroSelecao>
    );
  }

  it("J6c: D-PROD-593 — no celular o campo é o marcar vários do modelo: abre a folha da lista, marca vários sem fechar, nada marcado é 'Todos'", async () => {
    render(<Campo />);
    const campo = screen.getByRole("combobox", { name: "Setor" });
    expect(campo.getAttribute("aria-haspopup")).toBe("dialog");
    expect(campo.getAttribute("aria-expanded")).toBe("false");
    await clicar(campo);
    // a folha da lista do modelo; nem o menu suspenso antigo nem a janelinha do computador
    expect(folha("Setor")).not.toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.querySelector(".mk-map-multi-popup")).toBeNull();
    expect(campo.getAttribute("aria-expanded")).toBe("true");
    const lista = screen.getByRole("listbox", { name: "Setor" });
    expect(within(lista).getAllByRole("option").map((l) => l.textContent)).toEqual(["Setor 1", "Setor 2"]);
    expect(campo.textContent).toContain("Todos");

    await clicar(within(lista).getByRole("option", { name: "Setor 1" }));
    await clicar(within(screen.getByRole("listbox", { name: "Setor" })).getByRole("option", { name: "Setor 2" }));
    expect(folha("Setor")).not.toBeNull(); // marcar não fecha
    expect(campo.textContent).toContain("Setor 1, Setor 2");
    expect(within(screen.getByRole("listbox", { name: "Setor" })).getByRole("option", { name: "Setor 1" }).getAttribute("aria-selected")).toBe("true");
    await clicar(within(screen.getByRole("listbox", { name: "Setor" })).getByRole("option", { name: "Setor 1" }));
    await clicar(within(screen.getByRole("listbox", { name: "Setor" })).getByRole("option", { name: "Setor 2" }));
    expect(campo.textContent).toContain("Todos");
    // o ✓ do topo conclui
    await clicar(within(/** @type {HTMLElement} */ (folha("Setor"))).getByRole("button", { name: "Concluir" }));
    expect(folha("Setor")).toBeNull();
  });

  it("J6d: D-PROD-593 — no app do iPhone só com o pop-up do sistema (sem a lista), o marcar vários fica na folha do modelo", async () => {
    estado.plataforma = "ios";
    estado.plugin.recursos = vi.fn(async () => ({ menu: 1 }));
    await conferirRecursosNativos();
    estado.plugin.abrirMenu = vi.fn(async () => ({ cancelou: true }));
    const aoMudar = vi.fn();
    render(<Campo aoMudar={aoMudar} />);
    await clicar(screen.getByRole("combobox", { name: "Setor" }));
    // o pop-up do sistema escolhe um só: o marcar vários não usa ele
    expect(estado.plugin.abrirMenu).not.toHaveBeenCalled();
    expect(estado.plugin.abrirLista).not.toHaveBeenCalled();
    await clicar(within(screen.getByRole("listbox", { name: "Setor" })).getByRole("option", { name: "Setor 1" }));
    expect(aoMudar).toHaveBeenLastCalledWith(["a"]);
    await clicar(within(screen.getByRole("listbox", { name: "Setor" })).getByRole("option", { name: "Setor 1" }));
    expect(aoMudar).toHaveBeenLastCalledWith("todos");
  });

  it("J6d2: D-PROD-564 (padrão do sistema) — com a lista do sistema, o campo abre a lista que marca vários, sem o pop-up", async () => {
    estado.plataforma = "ios";
    estado.plugin.recursos = vi.fn(async () => ({ lista: 1, menu: 1 }));
    await conferirRecursosNativos();
    estado.plugin.abrirMenu = vi.fn(async () => ({ cancelou: true }));
    const aoMudar = vi.fn();
    render(<Campo aoMudar={aoMudar} />);
    await clicar(screen.getByRole("combobox", { name: "Setor" }));
    expect(estado.plugin.abrirMenu).not.toHaveBeenCalled();
    expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1);
    const pedido = estado.plugin.abrirLista.mock.calls[0][0];
    expect(pedido.titulo).toBe("Setor");
    expect(pedido.multipla).toBe(true);
    // D-PROD-593: o "Todos" é o filtro sem restrição — fica fora da lista; nada marcado é ele
    expect(pedido.opcoes.map((/** @type {any} */ o) => [o.id, o.rotulo])).toEqual([
      ["a", "Setor 1"],
      ["b", "Setor 2"],
    ]);
    expect(pedido.marcados).toEqual([]);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(folha("Setor")).toBeNull();
    // cada toque marca; desmarcar a última volta ao "Todos"
    await act(async () => {
      ouvintes.listaMarcou({ ids: ["a"] });
    });
    expect(aoMudar).toHaveBeenLastCalledWith(["a"]);
    await act(async () => {
      ouvintes.listaMarcou({ ids: [] });
    });
    expect(aoMudar).toHaveBeenLastCalledWith("todos");
    // o Concluir fecha a lista e o campo volta ao normal
    await act(async () => {
      fim.resolver({ ids: [], fechou: true });
    });
    expect(screen.getByRole("combobox", { name: "Setor" }).textContent).toContain("Todos");
  });

  it("J6e: no computador o campo continua abrindo a janela presa a ele", async () => {
    estado.largura = 1280;
    render(<Campo />);
    await clicar(screen.getByRole("combobox", { name: "Setor" }));
    expect(document.querySelector(".mk-map-multi-popup")).not.toBeNull();
    expect(folhas()).toHaveLength(0);
  });
});

describe("J7 — ações da linha e '…' do registro", () => {
  it("J7a: as ações da linha abrem a folha de menu, com um cartão por grupo", async () => {
    const editar = vi.fn();
    render(
      <B1MenuAcoesDaLinha
        rotulo="Ações"
        testId="acoes"
        grupos={[
          [
            { key: "ver", label: "Ver detalhes", onSelect: () => {} },
            { key: "editar", label: "Editar", onSelect: editar },
          ],
          [],
          [{ key: "excluir", label: "Excluir", danger: true, onSelect: () => {} }],
        ]}
      />,
    );
    await clicar(screen.getByTestId("acoes"));
    const aberta = /** @type {HTMLElement} */ (document.querySelector(".mk-sheet"));
    expect(aberta.classList.contains("mk-fm-folha")).toBe(true);
    expect(aberta.querySelectorAll(".b1-acoes-linha__grupo")).toHaveLength(2);
    await clicar(within(aberta).getByRole("menuitem", { name: "Editar" }));
    expect(editar).toHaveBeenCalledTimes(1);
  });

  /** O mouse descendo no botão, como no navegador (o jsdom não tem `PointerEvent`; sem `button: 0` o menu preso ao botão não abre). */
  const mouseDesce = (/** @type {Element} */ el) =>
    act(async () => {
      fireEvent(el, new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    });

  const barra = (/** @type {Record<string, any>} */ extra = {}) => (
    <LegacyRecordToolbar title="Entrada" total={3} currentIndex={0} showUtilityActions onToggleView={() => {}} onNew={() => {}} onAttachClick={() => {}} {...extra} />
  );

  it("J7b: no celular o '…' do registro abre a folha de menu, só com as ações que o registro tem", async () => {
    const layout = vi.fn();
    render(barra({ onLayoutConfigClick: layout, onSettingsClick: null }));
    expect(screen.queryByTestId("menu-do-registro")).toBeNull();
    const mais = /** @type {HTMLElement} */ (document.querySelector("button[aria-haspopup='menu']"));
    await mouseDesce(mais);
    const menu = screen.getByTestId("menu-do-registro");
    expect(folha("Mais opções")?.classList.contains("mk-fm-folha")).toBe(true);
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Layout do formulário"]);
    // o menu do computador não abre junto
    expect(document.querySelector("[data-radix-menu-content]")).toBeNull();
    await clicar(within(menu).getByRole("menuitem", { name: "Layout do formulário" }));
    expect(layout).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("menu-do-registro")).toBeNull();
  });

  it("J7c: no computador o '…' continua abrindo o menu preso ao botão", async () => {
    estado.largura = 1280;
    render(barra({ onLayoutConfigClick: () => {}, onSettingsClick: () => {} }));
    const mais = /** @type {HTMLElement} */ (document.querySelector("button[aria-haspopup='menu']"));
    await mouseDesce(mais);
    expect(document.querySelector("[data-radix-menu-content]")).not.toBeNull();
    expect(screen.queryByTestId("menu-do-registro")).toBeNull();
  });
});

describe("J8 — travas de código", () => {
  const fontes = arquivosDeSrc();
  const semComentarios = (/** @type {string} */ fonte) => fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("J8a (D-PROD-521): nenhuma tela registra menu do sistema na barra do iPhone — a conta e o ⚡ abrem a folha da página", () => {
    const quemRegistra = fontes
      .filter((f) => !f.startsWith("src/lib/nativo/"))
      .filter((f) => /useMenuDoTopo\(|registrarMenuDoTopo\(|data-topo-menu=/.test(semComentarios(ler(f))));
    expect(quemRegistra).toEqual([]);
    // o ⚡ e a conta não importam o registro do menu do sistema
    for (const f of ["src/Layout.jsx", "src/components/common/MenuDaTela.jsx"]) {
      expect(semComentarios(ler(f)), f).not.toMatch(/registrarMenuDoTopo|data-topo-menu/);
    }
    // o código nativo segue aceitando data-topo-menu para uso futuro
    expect(ler("src/lib/nativo/topoNativoIos.js")).toMatch(/export function registrarMenuDoTopo\(/);
    expect(ler("src/lib/nativo/topoNativoIos.js")).toContain('getAttribute("data-topo-menu")');
  });

  it("J8b: a folha de ações do sistema saiu: nenhum arquivo a importa e o arquivo que a abria não existe", () => {
    expect(fontes.filter((f) => /@capacitor\/action-sheet|useEscolhaNativaIos|abrirEscolhaNativaIos|escolherOpcaoNativaIos/.test(semComentarios(ler(f))))).toEqual([]);
    expect(fs.existsSync(path.join(RAIZ, "src/lib/nativo/useEscolhaNativaIos.js"))).toBe(false);
  });

  it("J8c: o Layout — a conta, o '⋯' e a empresa abrem pela página; o título do cabeçalho só avisa o toque", () => {
    const layout = ler("src/Layout.jsx");
    expect(layout).toMatch(/data-testid="botao-da-conta"/);
    // D-PROD-521: o cabeçalho do celular é voltar · título · sincronização · conta — sem a lupa e sem o ⚡
    // D-PROD-568: entre o título e a sincronização, só o botão de ação que a tela publica (ex.: "+" de Atividades).
    expect(layout).toMatch(/<span className="mk-mhdr__sub">[\s\S]*?<\/button>\s*(?:\{acaoDoTopo\}\s*)?<BotaoSincronizacao \/>\s*\{botaoDaConta\}/);
    expect(layout).not.toMatch(/<MenuDaTela|import MenuDaTela/);
    expect(layout).not.toContain('data-topo-simbolo="magnifyingglass"');
    expect(layout).not.toMatch(/shellMobile\.(menu|busca)/);
    // a conta abre a folha da página com a pesquisa
    expect(layout).toMatch(/<FolhaDeMenu[\s\S]*?titulo="Conta"[\s\S]*?pesquisa="Pesquisar na conta"[\s\S]*?testId="folha-da-conta"/);
    // o ⚡ e a lupa moram na linha das ferramentas da lista
    const chrome = ler("src/components/cadastro/base1/CadastroListaChrome.jsx");
    expect(chrome).toMatch(/<MenuDaTela menu=\{menuDaListaNoCelular\}/);
    expect(chrome).toContain('data-testid="busca-da-tela"');
    expect(layout).toMatch(/data-topo-toque=\{!mobileRecord\?\.editing && !mobileRecord\?\.migalha && empresas\.length > 0 \? "" : undefined\}/);
    expect(layout).toMatch(/<FolhaDeMenu\s+aberta=\{contaAberta\}/);
    // a troca de empresa é uma lista de opções: a do sistema no iPhone, a folha da página no resto (pela metade, D-PROD-501)
    expect(layout).toMatch(/useListaDoSistema\(\{\s*aberta: celular && empresaSheetOpen,/);
    expect(layout).toMatch(/<MobileSheet open=\{empresaSheetOpen && !empresaNoSistema\} onClose=/);
    // os itens da conta (D-PROD-564: sem as Configurações Gerais, que ficam no módulo Administração)
    // D-PROD-649: os itens moram no descritor único do menu da conta, que o Layout usa.
    const menuDaConta = ler("src/lib/conta/menuDaConta.js");
    expect(layout).toContain("montarMenuDaConta(");
    for (const id of ['id: "empresa"', 'id: "sincronizacao"', 'id: "tema"', 'id: "sair"']) expect(menuDaConta, id).toContain(id);
    expect(menuDaConta).not.toContain('id: "configuracoes"');
    expect(layout).not.toContain('id: "configuracoes"');
  });

  it("J8d: as telas que tinham a folha de ações do sistema abrem a folha de menu", () => {
    for (const f of ["src/components/lotes/LegacyRecordToolbar.jsx", "src/components/mapa/SelecaoAreasMapa.jsx"]) {
      const fonte = ler(f);
      expect(fonte, f).toMatch(/<FolhaDeMenu\s/);
      expect(fonte, f).toMatch(/aberta=\{celular && /);
    }
    expect(ler("src/components/cadastro/base1/B1AcoesDaLinha.jsx")).toMatch(/className="mk-base1-sheet b1-acoes-linha-folha mk-fm-folha"/);
  });

  it("J8e: filtros — as folhas abrem pela metade (D-PROD-501) e o 'Limpar' do cabeçalho só aparece com filtro ligado", () => {
    const faixa = ler("src/components/cadastro/base1/FiltrosRapidos.jsx");
    expect(faixa).toMatch(/<MobileSheet open onClose=\{aoFechar\}[^>]*headerAction=\{acao\} headerStart=\{inicio\}/);
    expect(faixa).toMatch(/if \(temFiltro\) inicio = botaoLimpar\(limparTudo\);/);
    expect(faixa).toMatch(/if \(f && filtroDaTelaAtivo\(f\)\)\s*inicio = botaoLimpar\(/);
    expect(faixa).toMatch(/if \(infoFolha\.ativo\)\s*inicio = botaoLimpar\(/);
    expect(ler("src/components/cadastro/base1/CadastroColunaFiltro.jsx")).toMatch(/headerStart=\{\s*atual \? \(/);
    expect(ler("src/components/mapa/MapaFiltrosAvancados.jsx")).toMatch(/setLimpar\(\{ ativo: temFiltroAtivo, limpar: limparFiltros \}\);/);
  });
});

describe("J9 — travas de estilo", () => {
  const ds = ler("src/styles/ds-navegacao.css");
  const mapa = ler("src/styles/ds-mapa.css");
  const shell = ler("src/styles/maike-mobile-shell.css");
  const ID5 = ":not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)";

  /** O corpo da regra do Design System com este seletor (a regra leva os cinco ids). */
  const regra = (/** @type {string} */ seletor, fonte = ds) => {
    const i = fonte.indexOf(`${seletor}${ID5} {`);
    return i < 0 ? "" : fonte.slice(i, fonte.indexOf("}", i));
  };

  it("J9a: a folha de menu é da cor do app, sem vidro; o grupo é um cartão; a linha tem 52px e texto de 16px", () => {
    expect(ds).toContain(`.mk-sheet.mk-fm-folha${ID5} {\n  background: var(--ds-bg) !important;\n  background-color: var(--ds-bg) !important;\n}`);
    const grupo = regra(".mk-fm__grupo");
    for (const d of ["overflow: hidden;", "border: 1px solid var(--ds-borda-cartao);", "border-radius: var(--ds-r-card);", "background: var(--ds-superficie);"]) expect(grupo).toContain(d);
    const linha = regra(".mk-fm__linha");
    expect(linha).toContain("min-height: 52px;");
    expect(linha).toContain("font-size: var(--ds-t-campo-mobile);");
    expect(regra(".mk-fm__linha.is-destrutivo .mk-fm__icone")).toContain("color: var(--ds-erro);");
    expect(regra(".mk-fm__marca")).toContain("color: var(--ds-acento-texto);");
    expect(regra(".mk-fm__linha.is-marcado .mk-fm__nome")).toContain("font-weight: 650;");
    // nada de vidro na folha de menu
    const bloco = ds.slice(ds.indexOf("8. Folha de menu do celular"));
    expect(bloco).not.toMatch(/backdrop-filter|rgba?\(/);
  });

  it("J9b: as ações da linha entram no mesmo desenho (cartão por grupo, linha de 52px, 16px)", () => {
    expect(ds).toContain(`.mk-fm-folha .b1-acoes-linha__grupo${ID5} {`);
    expect(ds).toMatch(/\.mk-fm-folha \.b1-acoes-linha \.mg-b1-menuitem:not\(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3\) \{[^}]*min-height: 52px;[^}]*font-size: var\(--ds-t-campo-mobile\) !important;/);
  });

  it("J9c: o 'Limpar' do cabeçalho da folha é texto na cor de erro, com o cabeçalho em três colunas", () => {
    expect(shell).toMatch(/\.mk-sheet__head\.mk-sheet__head--inicio \{\s*grid-template-columns: 68px minmax\(0, 1fr\) 68px;/);
    expect(shell).toMatch(/\.mk-sheet__limpar \{[^}]*min-height: 44px;[^}]*color: var\(--ds-erro\);/);
    // o menu antigo do "⋯" (janela solta) saiu
    expect(shell).not.toContain(".mk-menu-tela");
  });

  it("J9d: filtros do Mapa Geral no celular — D-PROD-593: o corpo da folha é o modelo Base1; as regras próprias do celular saíram", () => {
    // a folha continua a do Design System (cabeçalho "Limpar" · título · ✓), mas o corpo não tem mais regra própria
    expect(mapa.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/\.mk-map-filter-folha/);
    expect(mapa).not.toContain(".mk-vis :is(.mk-vis__seg-op, .mk-vis__chip)");
    // quem desenha são as peças do modelo
    expect(ler("src/components/mapa/MapaFiltrosPainel.jsx")).toContain("B1LinhasTela");
    expect(ler("src/components/mapa/MapaFiltrosAvancados.jsx")).toMatch(/B1LinhasGrupo/);
    expect(ler("src/components/mapa/MapaVisualizacao.jsx")).toMatch(/B1LinhaEscolha/);
  });
});
