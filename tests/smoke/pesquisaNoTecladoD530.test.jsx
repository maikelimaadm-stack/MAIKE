/**
 * D-PROD-530 — o proprietário: "consegue deixar ela em cima do teclado igual do iphone", "a pesquisa ela pode ficar
 * em cima do botão de tipo de visualização" e "eles tão andando pela tela toda".
 *
 *  T1. A pilha flutuante, de cima para baixo: a lupa, a troca de visualização, o ⚡ e o "+". A linha das ferramentas
 *      da lista fica só com os filtros rápidos.
 *  T2. (D-PROD-549) Rolar a lista para baixo recolhe a pilha; rolar para cima a traz de volta.
 *  T3. A lupa abre a barra de pesquisa em cima do teclado, com o foco no campo; a pilha sai enquanto ela está aberta.
 *  T4. Digitar filtra a lista direto: muda o texto a cada tecla e aplica depois da espera.
 *  T5. O "Cancelar" volta ao que estava aplicado quando a barra abriu e fecha.
 *  T6. O Enter aplica na hora e fecha; a lupa fica marcada.
 *  T7. A barra fica logo acima do teclado (a altura que a janela visível perdeu embaixo); sem teclado, no CSS.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import CadastroListaChrome from "@/components/cadastro/base1/CadastroListaChrome";
import { ESPERA_DA_PESQUISA_MS } from "@/components/cadastro/base1/BarraDePesquisaNoTeclado";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { MobileShellProvider } from "@/lib/mobileShellContext";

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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * A lista como a tela a usa: o texto do campo e o que está aplicado num estado; os espiões guardam cada chamada.
 * @param {{ inicial?: string, aplicado?: string, espioes: Record<string, any> }} p
 */
function Lista({ inicial = "", aplicado = "", espioes }) {
  const [valor, setValor] = React.useState(inicial);
  const [aplicada, setAplicada] = React.useState(aplicado);
  return (
    <MobileShellProvider>
      <CadastroListaChrome
        {...BASE1_LISTA_INTEGRADA_VISUAL.chrome}
        selectedCount={0}
        viewMode="cards"
        onViewModeChange={vi.fn()}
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
      >
        <div data-testid="corpo-da-lista" style={{ overflow: "auto" }}>
          conteúdo
        </div>
      </CadastroListaChrome>
    </MobileShellProvider>
  );
}

/** @param {{ inicial?: string, aplicado?: string }} [p] */
function montar(p = {}) {
  tela(true);
  const espioes = { mudar: vi.fn(), aplicar: vi.fn() };
  render(<Lista {...p} espioes={espioes} />);
  return espioes;
}

const lupa = () => screen.getByTestId("busca-da-tela");
const barra = () => screen.getByTestId("mk-pesquisa-teclado");
const campo = () => /** @type {HTMLInputElement} */ (screen.getByTestId("mk-pesquisa-teclado-campo"));

describe("T1 — a pilha: lupa, visualização, ⚡ e +", () => {
  it("de cima para baixo; a linha das ferramentas só com os filtros rápidos", () => {
    montar();
    const extras = screen.getByTestId("mk-dial-extras");
    const ids = Array.from(extras.querySelectorAll("[data-testid]"))
      .map((b) => b.getAttribute("data-testid"))
      .filter((id) => ["busca-da-tela", "troca-de-visualizacao", "menu-da-tela"].includes(/** @type {string} */ (id)));
    expect(ids).toEqual(["busca-da-tela", "troca-de-visualizacao", "menu-da-tela"]);
    expect(lupa().classList.contains("mk-dial__extra")).toBe(true);
    expect(lupa().getAttribute("aria-label")).toBe("Pesquisar");
    // o + embaixo da cápsula
    const base = /** @type {HTMLElement} */ (document.querySelector(".mk-dial__base"));
    expect(base.firstElementChild).toBe(extras);
    expect(base.lastElementChild?.classList.contains("mk-dial__fab")).toBe(true);
    // a linha das ferramentas: só os filtros rápidos
    const linha = screen.getByTestId("mk-ferramentas-da-lista");
    expect(within(linha).queryByTestId("busca-da-tela")).toBeNull();
    expect(linha.querySelector(".mk-ferr__btns")).toBeNull();
    expect(linha.querySelector("[data-b1-fr-slot]")).toBeTruthy();
  });
});

describe("T2 — a pilha some ao rolar para baixo e volta ao rolar para cima (D-PROD-549)", () => {
  it("rolar a lista para baixo recolhe a pilha e para cima a traz de volta", () => {
    montar();
    const corpo = screen.getByTestId("corpo-da-lista");
    corpo.scrollTop = 400;
    fireEvent.scroll(corpo);
    const dial = screen.getByTestId("mk-dial");
    expect(dial.classList.contains("is-recolhido")).toBe(true);
    corpo.scrollTop = 200;
    fireEvent.scroll(corpo);
    expect(dial.classList.contains("is-recolhido")).toBe(false);
  });
});

describe("T3 — a lupa abre a barra em cima do teclado", () => {
  it("com o foco no campo; sem folha; a pilha sai e volta ao fechar", () => {
    montar();
    expect(screen.queryByTestId("mk-pesquisa-teclado")).toBeNull();
    expect(screen.queryByRole("search")).toBeNull();
    fireEvent.click(lupa());
    expect(barra().getAttribute("role")).toBe("search");
    // fora da lista, direto no corpo da página
    expect(barra().parentElement).toBe(document.body);
    expect(document.activeElement).toBe(campo());
    expect(campo().getAttribute("inputmode")).toBe("search");
    expect(campo().getAttribute("enterkeyhint")).toBe("search");
    expect(campo().getAttribute("placeholder")).toBe("Buscar…");
    expect(screen.queryByRole("dialog", { name: "Pesquisar" })).toBeNull();
    expect(screen.queryByTestId("mk-dial")).toBeNull();
    fireEvent.keyDown(campo(), { key: "Escape" }); // D-PROD-564: sem o X redondo; o Esc cancela
    expect(screen.queryByTestId("mk-pesquisa-teclado")).toBeNull();
    expect(screen.getByTestId("mk-dial")).toBeTruthy();
  });
});

describe("T4 — digitar filtra a lista direto", () => {
  it("muda o texto a cada tecla e aplica depois da espera; o ⓧ limpa", () => {
    vi.useFakeTimers();
    const espioes = montar();
    fireEvent.click(lupa());
    fireEvent.change(campo(), { target: { value: "an" } });
    fireEvent.change(campo(), { target: { value: "ang" } });
    expect(espioes.mudar).toHaveBeenLastCalledWith("ang");
    expect(espioes.aplicar).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(ESPERA_DA_PESQUISA_MS);
    });
    expect(ESPERA_DA_PESQUISA_MS).toBe(200);
    expect(espioes.aplicar).toHaveBeenCalledTimes(1);
    expect(espioes.aplicar).toHaveBeenCalledWith("ang");
    // a barra continua aberta (sem tela nova) e a lupa já fica marcada
    expect(barra()).toBeTruthy();
    // o ⓧ limpa o texto e a lista volta inteira depois da espera
    fireEvent.click(within(barra()).getByRole("button", { name: "Limpar pesquisa" }));
    expect(espioes.mudar).toHaveBeenLastCalledWith("");
    act(() => {
      vi.advanceTimersByTime(ESPERA_DA_PESQUISA_MS);
    });
    expect(espioes.aplicar).toHaveBeenLastCalledWith("");
    expect(within(barra()).queryByRole("button", { name: "Limpar pesquisa" })).toBeNull();
  });
});

describe("T5 — o \"Cancelar\"", () => {
  it("volta ao que estava aplicado quando a barra abriu e fecha", () => {
    vi.useFakeTimers();
    const espioes = montar({ inicial: "angus", aplicado: "angus" });
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
    fireEvent.click(lupa());
    expect(campo().value).toBe("angus");
    fireEvent.change(campo(), { target: { value: "bra" } });
    act(() => {
      vi.advanceTimersByTime(ESPERA_DA_PESQUISA_MS);
    });
    expect(espioes.aplicar).toHaveBeenLastCalledWith("bra");
    fireEvent.keyDown(campo(), { key: "Escape" }); // D-PROD-564: sem o X redondo; o Esc cancela
    expect(espioes.mudar).toHaveBeenLastCalledWith("angus");
    expect(espioes.aplicar).toHaveBeenLastCalledWith("angus");
    expect(screen.queryByTestId("mk-pesquisa-teclado")).toBeNull();
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
    // a espera que ficou não aplica nada depois
    const chamadas = espioes.aplicar.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(ESPERA_DA_PESQUISA_MS * 2);
    });
    expect(espioes.aplicar.mock.calls.length).toBe(chamadas);
  });

  it("sem nada aplicado, o \"Cancelar\" tira o que foi digitado", () => {
    const espioes = montar();
    fireEvent.click(lupa());
    fireEvent.change(campo(), { target: { value: "can" } });
    fireEvent.keyDown(campo(), { key: "Escape" }); // D-PROD-564: sem o X redondo; o Esc cancela
    expect(espioes.mudar).toHaveBeenLastCalledWith("");
    expect(espioes.aplicar).toHaveBeenLastCalledWith("");
    expect(lupa().classList.contains("is-filter-on")).toBe(false);
  });
});

describe("T6 — o Enter", () => {
  it("aplica na hora e fecha; a lupa fica marcada", () => {
    vi.useFakeTimers();
    const espioes = montar();
    fireEvent.click(lupa());
    fireEvent.change(campo(), { target: { value: "can" } });
    fireEvent.keyDown(campo(), { key: "Enter" });
    expect(espioes.aplicar).toHaveBeenCalledTimes(1);
    expect(espioes.aplicar).toHaveBeenCalledWith("can");
    expect(screen.queryByTestId("mk-pesquisa-teclado")).toBeNull();
    expect(lupa().classList.contains("is-filter-on")).toBe(true);
    act(() => {
      vi.advanceTimersByTime(ESPERA_DA_PESQUISA_MS * 2);
    });
    expect(espioes.aplicar).toHaveBeenCalledTimes(1);
  });
});

describe("T7 — logo acima do teclado", () => {
  it("o pé da barra é a altura que a janela visível perdeu embaixo; sem teclado, o do CSS", () => {
    const janela = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0 });
    vi.stubGlobal("visualViewport", janela);
    // D-PROD-559: com a pesquisa aberta, a página volta ao lugar quando a janela visível desce (o jsdom não rola)
    const rolar = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    montar();
    fireEvent.click(lupa());
    expect(barra().style.bottom).toBe("");
    act(() => {
      janela.height = window.innerHeight - 300;
      janela.dispatchEvent(new Event("resize"));
    });
    expect(barra().style.bottom).toBe("300px");
    act(() => {
      janela.offsetTop = 40;
      janela.dispatchEvent(new Event("scroll"));
    });
    expect(barra().style.bottom).toBe("260px");
    expect(rolar).toHaveBeenCalledWith(0, 0);
    act(() => {
      janela.height = window.innerHeight;
      janela.offsetTop = 0;
      janela.dispatchEvent(new Event("resize"));
    });
    expect(barra().style.bottom).toBe("");
    const css = ler("src/styles/ds-celular-d521.css");
    expect(css).toMatch(
      /\.mk-pesquisa-teclado:not\([^)]*\) \{[^}]*position: fixed;[^}]*right: 12px;[^}]*bottom: calc\(74px \+ var\(--mk-tabbar-fundo\)\);[^}]*left: 12px;/,
    );
    // o campo em 16px: o iPhone não aproxima a tela
    expect(css).toMatch(/\.mk-pesquisa-teclado__campo:not\([^)]*\) \{[^}]*font-size: 16px;/);
  });

  it("no computador não há lupa na pilha nem barra", () => {
    tela(false);
    render(<Lista espioes={{ mudar: vi.fn(), aplicar: vi.fn() }} />);
    expect(screen.queryByTestId("busca-da-tela")).toBeNull();
    expect(screen.queryByTestId("mk-pesquisa-teclado")).toBeNull();
  });
});
