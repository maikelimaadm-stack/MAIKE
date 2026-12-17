/**
 * D-PROD-168 / D-PROD-171 — pedidos do proprietário:
 *  - no celular, só o menu da coluna da tabela ("⋮": filtro avançado, autoajustar, congelar, ocultar) abre como
 *    "Mais opções" (a janela flutuante); os filtros (funil "Filtros", pílulas, filtro do campo e da coluna) continuam
 *    nas folhas de baixo do celular, como antes da D-PROD-168 (D-PROD-171 revoga essa parte dela);
 *  - nas listas de marcar vários a caixa de marcar aparece À DIREITA, com o ✓ dentro quando marcada;
 *  - campos de marcar vários usam a lista do Sistema Produtivo (`B1MultiSelecao`), que aceita `{ value, label }`.
 */
import React from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import FiltrosRapidos, { FiltrosRapidosSlotContext } from "@/components/cadastro/base1/FiltrosRapidos";
import FiltroPorCampo from "@/components/cadastro/base1/FiltroPorCampo";
import CadastroColunaFiltro from "@/components/cadastro/base1/CadastroColunaFiltro";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import MapaFiltroSelecao from "@/components/mapa/MapaFiltroSelecao";

const COLS = [
  { id: "nome", label: "Nome" },
  { id: "sexo", label: "Sexo" },
];
const ROWS = [
  { id: "1", nome: "A", sexo: "Macho" },
  { id: "2", nome: "B", sexo: "Fêmea" },
  { id: "3", nome: "C", sexo: "Macho" },
];

/** Tela de celular (390px): toda consulta de largura máxima casa. */
const telaDeCelular = () =>
  vi.stubGlobal("matchMedia", (consulta) => ({
    matches: /max-width/.test(consulta),
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));

function Faixa() {
  const [slot, setSlot] = React.useState(null);
  return (
    <FiltrosRapidosSlotContext.Provider value={slot}>
      <div ref={setSlot} />
      <FiltrosRapidos
        columns={COLS}
        rows={ROWS}
        getFieldValue={(l, id) => l[id]}
        filters={{}}
        onFilterChange={() => {}}
        onClearFilters={() => {}}
        sort={{ key: "nome", direction: "asc" }}
        onSortChange={() => {}}
        storageKey="teste_celular"
        defaultIds={["sexo"]}
      />
    </FiltrosRapidosSlotContext.Provider>
  );
}

const semFolhaDeBaixo = () => expect(document.querySelector(".mk-sheet-root")).toBeNull();

beforeEach(() => {
  localStorage.removeItem("teste_celular_filtrosRapidos");
  telaDeCelular();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.removeItem("teste_celular_filtrosRapidos");
});

describe("celular: só o menu da coluna abre como 'Mais opções'; os filtros ficam nas folhas", () => {
  it("exibe a faixa de filtros rápidos do celular (.b1-fr__faixa--cel)", () => {
    render(<Faixa />);
    expect(document.querySelector(".b1-fr__faixa--cel")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Adicionar ou tirar filtros" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sexo/ })).toBeTruthy();
  });

  it("'Filtrar por campo' abre na folha de baixo", () => {
    const ancora = /** @type {DOMRect} */ ({ left: 20, right: 60, top: 100, bottom: 136, width: 40, height: 36, x: 20, y: 100, toJSON() {} });
    render(<FiltroPorCampo colunas={COLS} filtros={{}} ancora={ancora} onEscolher={() => {}} onFechar={() => {}} />);
    expect(document.querySelector(".mk-sheet-root")).not.toBeNull();
    expect(document.querySelector(".fpc--pop")).toBeNull();
  });

  it("o filtro do cabeçalho da coluna abre na folha de baixo", () => {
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
        <CadastroColunaFiltro
          rotulo="Sexo"
          tipo="texto"
          ancora='[data-b1-col-menu="sexo"]'
          valores={["Macho", "Fêmea"]}
          totais={2}
          atual={null}
          onAplicar={() => {}}
          onFechar={() => {}}
        />
      </>,
    );
    expect(document.querySelector(".mk-sheet-root")).not.toBeNull();
    expect(document.querySelector(".b1-col-pop")).toBeNull();
  });

  it("código: o menu da coluna não usa a folha (abre como 'Mais opções'); os filtros usam", () => {
    const ler = (p) => readFileSync(join(process.cwd(), p), "utf8");
    expect(ler("src/components/cadastro/base1/Base1Grid.jsx")).not.toMatch(/MobileSheet|useCelular/);
    for (const arquivo of ["FiltrosRapidos.jsx", "FiltroPorCampo.jsx", "CadastroColunaFiltro.jsx"]) {
      expect(ler(`src/components/cadastro/base1/${arquivo}`), arquivo).toMatch(/MobileSheet/);
    }
    expect(ler("src/components/cadastro/base1/CadastroBase1Grade.jsx")).toMatch(/menuCelularAberto=\{menuFiltrosCelular\}/);
  });
});

describe("caixa de marcar à direita", () => {
  it("janela do filtro: 'Todos' e cada valor têm a caixa; Ordenar continua só com o ✓", () => {
    vi.unstubAllGlobals(); // desktop: a faixa de pílulas aparece
    render(<Faixa />);
    fireEvent.click(screen.getByRole("button", { name: /Sexo/ }));
    const opcoes = within(screen.getByRole("dialog", { name: "Sexo" })).getAllByRole("option");
    expect(opcoes.map((o) => o.querySelector(".b1-fr-op__txt")?.textContent)).toEqual(["Todos", "Fêmea", "Macho"]);
    for (const o of opcoes) {
      const caixa = o.querySelector(".b1-fr-box");
      expect(caixa).not.toBeNull();
      expect(caixa).not.toHaveClass("b1-fr-box--unica");
    }
  });

  it("CSS: a caixa vai para o fim da linha (order), com borda e o ✓ branco no verde quando marcada", () => {
    const css = readFileSync(join(process.cwd(), "src/styles/base1-design-ajustes.css"), "utf8");
    const regra = css.slice(css.indexOf("body.b1-tela .b1-fr-op .b1-fr-box:not(.b1-fr-box--unica)"));
    expect(regra.slice(0, regra.indexOf("}"))).toMatch(/order:\s*9;[\s\S]*width:\s*18px;[\s\S]*border:\s*1\.5px solid var\(--ds-borda-forte\)/);
    expect(css).toMatch(/\.b1-fr-op\[aria-selected="true"\] \.b1-fr-box:not\(\.b1-fr-box--unica\)[^{]*\{[^}]*background:\s*var\(--ds-acento\)[^}]*color:\s*var\(--ds-acento-sobre\)/);
    const unificado = readFileSync(join(process.cwd(), "src/styles/mk-unificado.css"), "utf8");
    expect(unificado).toMatch(/\.mk-map-multi-options label:not\(#mk-a\):not\(#mk-b\) \{[^}]*justify-content:\s*space-between/);
  });

  it("campo de marcar vários: lista com o texto e a caixa à direita; aceita { value, label }", () => {
    const onChange = vi.fn();
    const opcoes = [
      { value: "fornecedor", label: "Fornecedor" },
      { value: "cliente", label: "Cliente" },
      { value: "outros", label: "Outros" },
    ];
    render(<B1MultiSelecao rotulo="Papéis do parceiro" opcoes={opcoes} valor={["outros", "fornecedor"]} onChange={onChange} />);
    const campo = screen.getByRole("combobox", { name: "Papéis do parceiro" });
    // D-PROD-593: no celular o campo é o valor de escolha do modelo (botão), não uma caixa de texto
    expect(campo.textContent).toBe("Fornecedor, Outros"); // na ordem da lista
    fireEvent.click(campo);
    const folha = screen.getByRole("dialog", { name: "Papéis do parceiro" });
    // a lista do modelo de marcar várias: o texto e a caixa quadrada à direita (verde, com o ✓, quando marcada)
    const lista = within(folha).getByRole("listbox", { name: "Papéis do parceiro" });
    expect(lista.getAttribute("aria-multiselectable")).toBe("true");
    const linhas = within(lista).getAllByRole("option");
    expect(linhas.map((l) => [l.firstElementChild?.className, l.lastElementChild?.className])).toEqual([
      ["b1l__txt", "b1l__caixa is-on"],
      ["b1l__txt", "b1l__caixa"],
      ["b1l__txt", "b1l__caixa is-on"],
    ]);
    expect(linhas[0].querySelector(".b1l__caixa svg")).not.toBeNull();
    expect(linhas[1].querySelector(".b1l__caixa svg")).toBeNull();
    expect(within(lista).getByRole("option", { name: "Fornecedor" }).getAttribute("aria-selected")).toBe("true");
    expect(within(lista).getByRole("option", { name: "Cliente" }).getAttribute("aria-selected")).toBe("false");
    fireEvent.click(within(lista).getByRole("option", { name: "Cliente" }));
    expect(onChange).toHaveBeenCalledWith(["fornecedor", "cliente", "outros"]);
  });

  it("filtros do mapa (D-PROD-593): o marcar vários do modelo — a lista da folha, caixa à direita e sem o 'Todos'", () => {
    render(
      <MapaFiltroSelecao value={["cria"]} onChange={() => {}} aria-label="Sistema">
        <option value="todos">Todos</option>
        <option value="cria">Cria</option>
        <option value="recria">Recria</option>
      </MapaFiltroSelecao>,
    );
    const campo = screen.getByRole("combobox", { name: "Sistema" });
    expect(campo.getAttribute("aria-haspopup")).toBe("dialog");
    fireEvent.click(campo);
    // o menu suspenso antigo saiu
    expect(screen.queryByRole("menu")).toBeNull();
    const linhas = within(screen.getByRole("listbox", { name: "Sistema" })).getAllByRole("option");
    // "Todos" é o filtro sem restrição: não entra na lista (nada marcado = Todos)
    expect(linhas.map((l) => l.textContent)).toEqual(["Cria", "Recria"]);
    for (const l of linhas) {
      expect(l.firstElementChild).toHaveClass("b1l__txt");
      expect(l.lastElementChild).toHaveClass("b1l__caixa");
    }
    expect(linhas.map((l) => l.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    expect(linhas[0].querySelector(".b1l__caixa svg")).not.toBeNull();
    expect(linhas[1].querySelector(".b1l__caixa svg")).toBeNull();
  });
});
