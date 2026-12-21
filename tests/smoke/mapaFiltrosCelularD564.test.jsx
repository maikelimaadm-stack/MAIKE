/**
 * D-PROD-564 — Mapa Geral no celular: os filtros de áreas viram menus suspensos e o "mostrar no mapa" vira chaves.
 *
 * C1: no celular cada filtro é o marcar vários do modelo Base1 (D-PROD-593: `B1MultiSelecao` dentro da linha do
 *     cartão); marcar atualiza o filtro (o mesmo valor de antes: lista de marcadas, ou o "Todos" sem restrição) e a
 *     folha continua aberta.
 * C2: a lista tem a pesquisa do modelo no alto.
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
function Painel({ aoCultura = vi.fn(), aoLotes = vi.fn(), foco = "lotes" }) {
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
        foco={foco}
        mostrarCores={false}
      />
    </MapaFiltrosHeaderRightCtx.Provider>
  );
}

describe("D-PROD-564 / D-PROD-593 — filtros do mapa no celular no marcar vários do modelo", () => {
  it("C1: cada filtro é o marcar vários do modelo; marcar atualiza o filtro (lista ou 'Todos') e a folha fica aberta", async () => {
    const aoCultura = vi.fn();
    const confereCampos = (/** @type {string[]} */ nomes) => {
      for (const nome of nomes) {
        const campo = screen.getByRole("combobox", { name: nome });
        expect(campo.getAttribute("aria-haspopup"), nome).toBe("dialog");
        expect(campo.getAttribute("aria-expanded"), nome).toBe("false");
        // dentro da linha do modelo, no cartão do grupo
        expect(campo.closest("[data-b1-linha]"), nome).not.toBeNull();
        expect(campo.closest(".b1l-grupo"), nome).not.toBeNull();
      }
      // nada de caixas de marcar soltas nem menu suspenso antigo
      expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
      expect(document.querySelector(".mk-mapa-menu")).toBeNull();
    };
    // aba Lotes: o Setor (filtro geral) e os filtros dos lotes; D-PROD-642: cultura e pastagem ficam só na aba Áreas
    render(<Painel aoCultura={aoCultura} />);
    confereCampos(["Setor", "Categoria", "Sistema Produtivo", "Identificador", "Alertas", "Tipo de Alerta"]);
    expect(screen.queryByRole("combobox", { name: "Tipo de Cultura" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Tipo de Pastagem" })).toBeNull();
    cleanup();

    // aba Áreas: setor, uso da área, pastagem e ocupação, no mesmo marcar vários
    render(<Painel aoCultura={aoCultura} foco="areas" />);
    confereCampos(["Setor", "Tipo de Cultura", "Tipo de Pastagem", "Ocupação"]);
    expect(screen.queryByRole("combobox", { name: "Categoria" })).toBeNull();

    const campo = screen.getByRole("combobox", { name: "Tipo de Cultura" });
    expect(campo.textContent).toContain("Todas");
    await tocar(campo);
    const lista = screen.getByRole("listbox", { name: "Tipo de Cultura" });
    expect(lista.closest(".mk-sheet")).not.toBeNull();
    // "Todas" é o filtro sem restrição: fora da lista
    expect(within(lista).getAllByRole("option").map((i) => i.textContent)).toEqual(["Pastagem", "Agricultura", "Reserva", "App", "Infraestrutura"]);

    await tocar(within(lista).getByRole("option", { name: "Pastagem" }));
    expect(aoCultura).toHaveBeenLastCalledWith(["Pastagem"]);
    expect(campo.textContent).toContain("Pastagem");
    await tocar(within(screen.getByRole("listbox", { name: "Tipo de Cultura" })).getByRole("option", { name: "Reserva" }));
    expect(aoCultura).toHaveBeenLastCalledWith(["Pastagem", "Reserva"]);
    expect(campo.textContent).toContain("Pastagem, Reserva");
    const aberta = screen.getByRole("listbox", { name: "Tipo de Cultura" });
    expect(within(aberta).getByRole("option", { name: "Reserva" }).getAttribute("aria-selected")).toBe("true");

    // desmarcar a última volta ao "Todas"
    await tocar(within(aberta).getByRole("option", { name: "Pastagem" }));
    await tocar(within(screen.getByRole("listbox", { name: "Tipo de Cultura" })).getByRole("option", { name: "Reserva" }));
    expect(aoCultura).toHaveBeenLastCalledWith("todas");
    expect(campo.textContent).toContain("Todas");
  });

  it("C2: a lista tem a pesquisa do modelo no alto", async () => {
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
    const busca = screen.getByLabelText("Pesquisar identificador");
    await act(async () => {
      fireEvent.change(busca, { target: { value: "lote 7" } });
    });
    const itens = within(screen.getByRole("listbox", { name: "Identificador" })).getAllByRole("option");
    expect(itens.map((i) => i.textContent)).toEqual(["Lote 7"]);
    await tocar(itens[0]);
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
    // D-PROD-593: o nome aparece na linha do modelo (a chave dentro da linha), no cartão "Mostrar no mapa"
    const linha = /** @type {HTMLElement} */ (lotes.closest("[data-b1-linha]"));
    expect(linha).not.toBeNull();
    expect(linha.closest(".b1l-grupo")).not.toBeNull();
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
    // D-PROD-593: o menu suspenso dos filtros do mapa saiu (o campo é o marcar vários do modelo)
    expect(css).not.toContain(".mk-mapa-menu");
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^@]*transition: none;/);
    // só tokens: nenhuma cor escrita à mão
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(/i);

    expect(ler("src/components/ui/chave.jsx")).toContain("@/styles/mk-chave.css");
    expect(ler("src/components/mapa/MapaFiltroSelecao.jsx")).toContain("@/components/cadastro/base1/B1MultiSelecao");
    for (const f of ["src/components/ui/chave.jsx", "src/components/mapa/MapaFiltroSelecao.jsx"]) {
      const fonte = ler(f);
      // R14: nada pergunta pela plataforma; o sistema decide em `menuDoSistema`
      expect(fonte, f).not.toMatch(/getPlatform|ehIos|isNativePlatform/);
    }
    expect(ler("src/components/ui/chave.jsx")).toContain('import ChaveDoSistema from "@/components/common/ChaveDoSistema"');
  });
});
