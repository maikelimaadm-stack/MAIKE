/**
 * D-PROD-509 — o proprietário: os Módulos continuam em cards, "mas os ícones tem que ser diferente".
 *
 *  I1. Cada módulo tem um ícone só dele, e nenhum módulo repete o ícone de uma tela.
 *  I2. Cada tela tem um ícone só dele.
 *  I3. O nome do ícone no menu é o mesmo componente do celular (site e app iguais, R14).
 *  I4. Os Módulos continuam em cards: a grade mostra o ícone novo de cada módulo.
 */
import React from "react";
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import * as lucide from "lucide-react";
import MobileModulesView, { ICONE_MODULO, ICONE_TELA } from "@/components/navigation/MobileModulesView";
import { DEFAULT_MENU } from "@/lib/menuConfig";

describe("D-PROD-509 — ícones dos Módulos", () => {
  it("I1/I2: nenhum ícone repetido entre módulos e telas", () => {
    const modulos = Object.values(ICONE_MODULO);
    const telas = Object.values(ICONE_TELA);
    expect(new Set(modulos).size).toBe(modulos.length);
    expect(new Set(telas).size).toBe(telas.length);
    for (const icone of modulos) expect(telas).not.toContain(icone);
  });

  it("I3: o ícone de cada módulo no menu é o mesmo do celular", () => {
    for (const modulo of DEFAULT_MENU) {
      expect(lucide[/** @type {keyof typeof lucide} */ (modulo.icon)], modulo.id).toBeTruthy();
      expect(ICONE_MODULO[/** @type {keyof typeof ICONE_MODULO} */ (modulo.id)], modulo.id).toBe(lucide[/** @type {keyof typeof lucide} */ (modulo.icon)]);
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
});
