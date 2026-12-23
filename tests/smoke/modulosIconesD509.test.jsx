/**
 * D-PROD-509 — o proprietário: os Módulos continuam em cards, "mas os ícones tem que ser diferente".
 *
 *  I1. Cada módulo tem um ícone só dele (D-PROD-565: as telas vão só com texto).
 *  I3. O nome do ícone no menu é o mesmo componente do celular (site e app iguais, R14).
 *  I4. Os Módulos continuam em cards: a grade mostra o ícone novo de cada módulo.
 */
import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MobileModulesView, { ICONE_MODULO } from "@/components/navigation/MobileModulesView";
import { nomeDoIcone } from "@/lib/icones/iconesDoSistema";
import { DEFAULT_MENU } from "@/lib/menuConfig";

describe("D-PROD-509 — ícones dos Módulos", () => {
  // D-PROD-565: ícone só nos módulos (as telas vão só com texto); cada módulo continua com um ícone só dele.
  it("I1: nenhum ícone repetido entre os módulos", () => {
    const modulos = Object.values(ICONE_MODULO);
    expect(new Set(modulos).size).toBe(modulos.length);
  });

  it("I3: o nome do ícone no menu é o do componente da biblioteca", () => {
    for (const modulo of DEFAULT_MENU) {
      expect(nomeDoIcone(ICONE_MODULO[/** @type {keyof typeof ICONE_MODULO} */ (modulo.id)]), modulo.id).toBe(modulo.icon);
    }
  });

  it("I4: a grade de cards mostra um ícone por módulo", () => {
    const { container } = render(
      <MemoryRouter>
        <MobileModulesView
          menuItems={DEFAULT_MENU}
          moduloId={null}
          onModulo={() => {}}
          moduloAtualId={null}
          paginaAtualUrl={null}
          onAbrirTela={() => {}}
        />
      </MemoryRouter>,
    );
    const cards = container.querySelectorAll(".mk-mods__tile");
    expect(cards.length).toBe(DEFAULT_MENU.length);
    for (const card of cards) expect(card.querySelector(".mk-mods__badge svg")).toBeTruthy();
  });

  it("a busca de tela acha sem o acento e sem ligar para maiúscula", () => {
    render(
      <MemoryRouter>
        <MobileModulesView
          menuItems={[{ id: "financeiro", title: "Financeiro", submenu: [{ id: "a", title: "Lançamentos", url: "A" }, { id: "b", title: "Contas", url: "B" }] }]}
          moduloId={null}
          onModulo={() => {}}
          moduloAtualId={null}
          paginaAtualUrl={null}
          onAbrirTela={() => {}}
        />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("Buscar tela"), { target: { value: " LANCAmentos" } });
    expect(screen.getByRole("link", { name: /Lançamentos/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Contas/ })).toBeNull();
  });
});
