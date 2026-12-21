/**
 * D-PROD-656 — girar o tablet com um formulário aberto não apaga o que foi digitado.
 * Simula a rotação trocando a largura (matchMedia) com o formulário montado.
 */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, act, fireEvent } from "@testing-library/react";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import CadastroRapidoSheet from "@/components/common/CadastroRapidoSheet";

/** matchMedia controlável: largura e toque. */
function telaSimulada({ largura, toque }) {
  const estado = { largura, toque };
  const ouvintes = new Set();
  const casa = (q) => {
    if (q === "(pointer: coarse)") return estado.toque;
    let ok = true;
    const max = /max-width:\s*(\d+)px/.exec(q);
    const min = /min-width:\s*(\d+)px/.exec(q);
    if (max) ok = ok && estado.largura <= Number(max[1]);
    if (min) ok = ok && estado.largura >= Number(min[1]);
    return (max || min) ? ok : false;
  };
  vi.stubGlobal("matchMedia", (q) => ({
    get matches() { return casa(q); },
    media: q,
    addEventListener: (_e, fn) => ouvintes.add(fn),
    removeEventListener: (_e, fn) => ouvintes.delete(fn),
  }));
  return {
    girarPara(novaLargura) {
      act(() => {
        estado.largura = novaLargura;
        ouvintes.forEach((fn) => fn());
      });
    },
  };
}

const TABS = [{ id: "geral", label: "Geral" }, { id: "compra", label: "Compra" }];
const Registro = () => (
  <div className="cadastro-b1">
    <Base1PanelTabs
      tabs={TABS}
      value="geral"
      onChange={() => {}}
      renderPanel={(id) => <input aria-label={`campo-${id}`} defaultValue="" />}
    />
  </div>
);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("D-PROD-656 — girar o tablet", () => {
  it("registro com abas: no tablet, o que foi digitado fica ao girar de 820 para 1180 px", () => {
    const tela = telaSimulada({ largura: 820, toque: true });
    render(<Registro />);
    fireEvent.change(screen.getByLabelText("campo-geral"), { target: { value: "Nelore" } });
    tela.girarPara(1180);
    expect(screen.getByLabelText("campo-geral").value).toBe("Nelore");
    tela.girarPara(820);
    expect(screen.getByLabelText("campo-geral").value).toBe("Nelore");
  });

  it("no computador (sem toque), redimensionar a janela continua trocando seções por abas", () => {
    const tela = telaSimulada({ largura: 900, toque: false });
    const { container } = render(<Registro />);
    expect(container.querySelector(".b1-secoes")).toBeTruthy();
    tela.girarPara(1280);
    expect(container.querySelector(".b1-secoes")).toBeFalsy();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
  });

  it("cadastro rápido aberto: girar não remonta o formulário", () => {
    const tela = telaSimulada({ largura: 820, toque: true });
    render(
      <CadastroRapidoSheet open onClose={() => {}} title="Nova raça" formId="f">
        <form id="f"><input aria-label="nome" defaultValue="" /></form>
      </CadastroRapidoSheet>,
    );
    fireEvent.change(screen.getByLabelText("nome"), { target: { value: "Angus" } });
    tela.girarPara(1180);
    expect(screen.getByLabelText("nome").value).toBe("Angus");
  });
});
