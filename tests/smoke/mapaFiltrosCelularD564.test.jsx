/**
 * D-PROD-564 — Mapa Geral no celular: os filtros de áreas viram menus suspensos e o "mostrar no mapa" vira chaves.
 *
 * C1: no celular cada filtro é um campo que abre um menu preso a ele; escolher uma opção atualiza o filtro (o
 *     mesmo valor de antes: lista de marcadas, ou o "Todos" sem restrição) e o menu continua aberto.
 * C2: lista longa: o menu ganha a pesquisa no alto.
 * C3: "mostrar no mapa": cada camada é uma chave (papel `switch`) com o nome visível; tocar troca `aria-checked`
 *     e chama quem liga a camada.
 * C4: `ui/chave` sozinha: troca e avisa o valor novo; o nome (label) também troca; desativada não troca; botão de
 *     verdade (Espaço/Enter), alvo de 44px na linha.
 * C5: CSS: a chave é a do interruptor único (mola, estica ao pressionar, verde do acento, cinza do trilho) e o
 *     movimento para com `prefers-reduced-motion`; mk-chave.css só com tokens; nada pergunta pela plataforma (R14).
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import MapaFiltrosAvancados from "@/components/mapa/MapaFiltrosAvancados";
import MapaFiltroSelecao from "@/components/mapa/MapaFiltroSelecao";
import { MapaFiltrosHeaderRightCtx } from "@/components/mapa/MapaFiltrosPainel";
import Chave from "@/components/ui/chave";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

let midiaOriginal = /** @type {any} */ (null);
beforeEach(() => {
  midiaOriginal = window.matchMedia;
  // Celular (390px): toda consulta de largura máxima casa.
  window.matchMedia = /** @type {any} */ (
    (/** @type {string} */ q) => ({ matches: /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  );
  Element.prototype.scrollIntoView ??= () => {};
});
afterEach(() => {
  cleanup();
  window.matchMedia = midiaOriginal;
});

const tocar = async (/** @type {Element} */ el) => {
  await act(async () => {
    fireEvent.click(el);
  });
};

/** O painel de filtros do mapa com estado de verdade nas camadas e no tipo de cultura. */
function Painel({ aoCultura = vi.fn(), aoLotes = vi.fn() }) {
  const [cultura, setCultura] = React.useState(/** @type {any} */ ("todas"));
  const [lotes, setLotes] = React.useState(true);
  const nada = () => {};
  return (
    <MapaFiltrosHeaderRightCtx.Provider value={nada}>
      <MapaFiltrosAvancados
        showAreas showNomesAreas showHectaresAreas showPontos showLinhas showAlertas showUserLocation
        showLotes={lotes}
        setShowLotes={(f) => {
          aoLotes();
          setLotes(f);
        }}
        filtroCategoria="todas" setFiltroCategoria={nada}
        filtroIdentificador="todos" setFiltroIdentificador={nada}
        filtroStatus="todos" setFiltroStatus={nada}
        filtroSistema="todos" setFiltroSistema={nada}
        filtroAlertaTipo="todos" setFiltroAlertaTipo={nada}
        filtroPesoMin={null} setFiltroPesoMin={nada}
        filtroPesoMax={null} setFiltroPesoMax={nada}
        filtroSetor="todos" setFiltroSetor={nada}
        filtroTipoCultura={cultura}
        setFiltroTipoCultura={(v) => {
          aoCultura(v);
          setCultura(v);
        }}
        filtroTipoPastagem="todas" setFiltroTipoPastagem={nada}
        setores={[{ id: "s1", nome: "SETOR 1" }]}
        foco="lotes"
        mostrarCores={false}
      />
    </MapaFiltrosHeaderRightCtx.Provider>
  );
}

describe("D-PROD-564 — filtros do mapa no celular em menus suspensos", () => {
  it("C1: cada filtro é um campo de menu; escolher atualiza o filtro e o menu fica aberto", async () => {
    const aoCultura = vi.fn();
    render(<Painel aoCultura={aoCultura} />);
    for (const nome of ["Setor", "Tipo de Cultura", "Tipo de Pastagem", "Categoria", "Sistema Produtivo", "Identificador", "Alertas", "Tipo de Alerta"]) {
      const campo = screen.getByRole("combobox", { name: nome });
      expect(campo.getAttribute("aria-haspopup"), nome).toBe("menu");
      expect(campo.getAttribute("aria-expanded"), nome).toBe("false");
    }
    // nada de caixas de marcar nem folha inteira
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);

    const campo = screen.getByRole("combobox", { name: "Tipo de Cultura" });
    expect(campo.textContent).toContain("Todas");
    await tocar(campo);
    expect(document.querySelector(".mk-sheet")).toBeNull();
    const menu = screen.getByRole("menu", { name: "Tipo de Cultura" });
    expect(within(menu).getAllByRole("menuitemcheckbox").map((i) => i.textContent)).toEqual(["Todas", "Pastagem", "Agricultura", "Reserva", "APP", "Infraestrutura"]);

    await tocar(within(menu).getByRole("menuitemcheckbox", { name: "Pastagem" }));
    expect(aoCultura).toHaveBeenLastCalledWith(["Pastagem"]);
    expect(campo.textContent).toContain("Pastagem");
    await tocar(within(screen.getByRole("menu", { name: "Tipo de Cultura" })).getByRole("menuitemcheckbox", { name: "Reserva" }));
    expect(aoCultura).toHaveBeenLastCalledWith(["Pastagem", "Reserva"]);
    expect(campo.textContent).toContain("2 selecionados");
    const aberto = screen.getByRole("menu", { name: "Tipo de Cultura" });
    expect(within(aberto).getByRole("menuitemcheckbox", { name: "Reserva" }).getAttribute("aria-checked")).toBe("true");
    expect(within(aberto).getByRole("menuitemcheckbox", { name: "Todas" }).getAttribute("aria-checked")).toBe("false");

    // desmarcar a última volta ao "Todas"; o "Todas" também limpa
    await tocar(within(aberto).getByRole("menuitemcheckbox", { name: "Todas" }));
    expect(aoCultura).toHaveBeenLastCalledWith("todas");
    expect(campo.textContent).toContain("Todas");
  });

  it("C2: lista longa ganha a pesquisa no menu", async () => {
    const aoMudar = vi.fn();
    render(
      <MapaFiltroSelecao value="todos" onChange={(e) => aoMudar(e.target.value)} aria-label="Identificador">
        <option value="todos">Todos</option>
        {Array.from({ length: 10 }, (_, i) => (
          <option key={i} value={`ID${i}`}>{`Lote ${i}`}</option>
        ))}
      </MapaFiltroSelecao>,
    );
    await tocar(screen.getByRole("combobox", { name: "Identificador" }));
    const busca = screen.getByRole("searchbox", { name: "Pesquisar Identificador" });
    await act(async () => {
      fireEvent.change(busca, { target: { value: "lote 7" } });
    });
    const itens = within(screen.getByRole("menu", { name: "Identificador" })).getAllByRole("menuitemcheckbox");
    expect(itens.map((i) => i.textContent)).toEqual(["Todos", "Lote 7"]);
    await tocar(itens[1]);
    expect(aoMudar).toHaveBeenLastCalledWith(["ID7"]);
  });
});

describe("D-PROD-564 — mostrar no mapa em chaves", () => {
  it("C3: cada camada é uma chave com o nome visível; tocar troca e liga a camada", async () => {
    const aoLotes = vi.fn();
    render(<Painel aoLotes={aoLotes} />);
    const chaves = screen.getAllByRole("switch");
    expect(chaves.map((c) => c.getAttribute("aria-label"))).toEqual(["Mapa de Áreas", "Detalhes Áreas", "Hectares", "Pontos Referência", "Lotes", "Linhas (cercas, rios)", "Alertas", "Localização"]);
    const lotes = screen.getByRole("switch", { name: "Lotes" });
    expect(lotes.tagName).toBe("BUTTON");
    expect(lotes.getAttribute("type")).toBe("button");
    expect(lotes).toHaveClass("mk-chave");
    expect(lotes.getAttribute("aria-checked")).toBe("true");
    // o nome aparece na linha, ao lado da chave
    const linha = /** @type {HTMLElement} */ (lotes.closest(".mk-chave-linha"));
    expect(linha).toHaveClass("mk-map-layer-row");
    expect(within(linha).getByText("Lotes")).toBeTruthy();

    await tocar(lotes);
    expect(aoLotes).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("switch", { name: "Lotes" }).getAttribute("aria-checked")).toBe("false");
    // o toque no nome também troca
    await tocar(within(linha).getByText("Lotes"));
    expect(aoLotes).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("switch", { name: "Lotes" }).getAttribute("aria-checked")).toBe("true");
  });

  it("C4: ui/chave troca, avisa o valor novo e respeita o desativado", async () => {
    const aoMudar = vi.fn();
    function Uma({ disabled = false }) {
      const [on, setOn] = React.useState(false);
      return (
        <Chave
          id="camada-x"
          label="Camada X"
          data-testid="chave-x"
          checked={on}
          disabled={disabled}
          onCheckedChange={(v) => {
            aoMudar(v);
            setOn(v);
          }}
        />
      );
    }
    const { unmount } = render(<Uma />);
    const chave = screen.getByTestId("chave-x");
    expect(chave.getAttribute("role")).toBe("switch");
    expect(chave.id).toBe("camada-x");
    expect(screen.getByRole("switch", { name: "Camada X" })).toBe(chave);
    expect(chave.querySelector(".mk-chave__bola")).not.toBeNull();
    await tocar(chave);
    expect(aoMudar).toHaveBeenLastCalledWith(true);
    expect(chave.getAttribute("aria-checked")).toBe("true");
    await tocar(screen.getByText("Camada X"));
    expect(aoMudar).toHaveBeenLastCalledWith(false);
    expect(chave.getAttribute("aria-checked")).toBe("false");
    unmount();

    aoMudar.mockClear();
    render(<Uma disabled />);
    const parada = screen.getByTestId("chave-x");
    expect(parada).toBeDisabled();
    await tocar(parada);
    expect(aoMudar).not.toHaveBeenCalled();
    expect(parada.closest(".mk-chave-linha")).toHaveClass("is-desativada");
  });

  it("C5: o desenho e o movimento: mola, estica ao pressionar, cores do sistema e movimento reduzido", () => {
    const toggles = ler("src/styles/mk-toggles.css");
    expect(toggles).toMatch(/--mk-toggle-track: var\(--ds-acento/);
    expect(toggles).toMatch(/--mk-toggle-track: var\(--ds-trilho/);
    expect(toggles).toMatch(/--mk-toggle-mola: cubic-bezier\(/);
    expect(toggles).toMatch(/--mk-toggle-thumb-press: calc\(var\(--mk-toggle-thumb-w\) \* 1\.26\)/);
    expect(toggles).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\.mk-chave[^{]*\{ transition: none !important; animation: none !important; \}/);

    const css = ler("src/styles/mk-chave.css");
    expect(css).toMatch(/\.mk-chave-linha:not\(#mk-chave\) \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.mk-mapa-menu \.mk-mapa-menu__item:not\(#mk-chave\) \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*transition: none;/);
    // só tokens: nenhuma cor escrita à mão
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);

    for (const f of ["src/components/ui/chave.jsx", "src/components/mapa/MapaFiltroSelecao.jsx"]) {
      const fonte = ler(f);
      expect(fonte, f).toContain("@/styles/mk-chave.css");
      // R14: nada pergunta pela plataforma; o sistema decide em `menuDoSistema`
      expect(fonte, f).not.toMatch(/getPlatform|ehIos|isNativePlatform/);
    }
    expect(ler("src/components/ui/chave.jsx")).toContain('import ChaveDoSistema from "@/components/common/ChaveDoSistema"');
  });
});
