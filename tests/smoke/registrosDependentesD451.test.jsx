/**
 * D-PROD-451 — o proprietário: "a gente resolveu o modelo e o estilo dos campos dos lançamentos dos lotes; vamos ter
 * que fazer em tarefas etc. e nos outros também — todos os registros que dependem de outro".
 *
 *  R1. Os registros abertos a partir de outro (tarefa, abastecimento e leitura do cocho, transferência do depósito,
 *      bebedouro, medição de forragem, identificador e editar informação do grupo) usam o cartão branco dos
 *      lançamentos de lote (`Cartao`), sem a caixa antiga `mk-ll__item` com título em maiúsculas.
 *  R2. O `Cartao` desenha o título no cinza do "Categorias" da Pesagem (`mk-mv__card-tit`) e a ação à direita;
 *      a `Nota` é o texto de apoio (cinza) ou o alerta (amarelo).
 *  R3. A tarefa fica em quatro cartões: Tarefa, Local, Responsáveis e prazo, Fotos.
 *  R4. O − e o + do contador de dias do cocho têm largura própria (antes viravam "−..").
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { ContadorDias } from "@/components/suplementacao/PassoEncontrouCocho";

afterEach(() => cleanup());

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

const DEPENDENTES = [
  "src/components/mapa/FormularioTarefaMapa.jsx",
  "src/components/suplementacao/FormularioLancamentoSuplementacao.jsx",
  "src/components/suplementacao/PassoEncontrouCocho.jsx",
  "src/components/suplementacao/FormularioLeituraCocho.jsx",
  "src/components/mapa/FormularioTransferenciaDeposito.jsx",
  "src/components/bebedouros/FormularioLancamentoBebedouro.jsx",
  "src/components/pastagem/FormularioMedicaoForragem.jsx",
  "src/components/lotes/IdentificadorGrupoForm.jsx",
  "src/components/lotes/EditarInformacaoPosicaoForm.jsx",
];

describe("R1 — registros dependentes no cartão dos lançamentos de lote", () => {
  it.each(DEPENDENTES)("%s usa o Cartao e não a caixa antiga", (f) => {
    const src = ler(f);
    expect(src).toMatch(/<Cartao\b/);
    expect(src).toMatch(/from "@\/components\/lotes\/LancLotePadrao"/);
    expect(src).not.toMatch(/mk-ll__item(-titulo|-head)?"/);
    // Cada cartão aberto é fechado.
    expect((src.match(/<Cartao\b/g) || []).length).toBe((src.match(/<\/Cartao>/g) || []).length);
  });
});

describe("R2 — Cartao e Nota", () => {
  it("título no cinza do card, ação à direita, campos empilhados", () => {
    const { container } = render(
      <Cartao titulo="Local" acao={<button type="button">Ação</button>} testId="c">
        <input aria-label="a" />
        <input aria-label="b" />
      </Cartao>,
    );
    const cartao = screen.getByTestId("c");
    expect(cartao.tagName).toBe("SECTION");
    expect(cartao.classList.contains("mk-mv__card")).toBe(true);
    expect(container.querySelector(".mk-lt__cartao-cab .mk-mv__card-tit")?.textContent).toBe("Local");
    expect(container.querySelector(".mk-lt__cartao-cab button")?.textContent).toBe("Ação");
    expect(container.querySelector(".mk-lt__cartao-corpo")?.children).toHaveLength(2);
  });

  it("sem título nem ação, só o corpo", () => {
    const { container } = render(<Cartao><span>x</span></Cartao>);
    expect(container.querySelector(".mk-lt__cartao-cab")).toBeNull();
  });

  it("Nota cinza e Nota de alerta", () => {
    render(<><Nota testId="n1">apoio</Nota><Nota alerta testId="n2">cuidado</Nota></>);
    expect(screen.getByTestId("n1").className).toBe("mk-lt__nota");
    expect(screen.getByTestId("n2").className).toBe("mk-lt__nota mk-lt__nota--alerta");
  });
});

describe("R3 — tarefa em quatro cartões", () => {
  it("Tarefa, Local, Responsáveis e prazo, Fotos — nessa ordem", () => {
    const src = ler("src/components/mapa/FormularioTarefaMapa.jsx");
    const titulos = [...src.matchAll(/<Cartao titulo="([^"]+)"/g)].map((m) => m[1]);
    expect(titulos).toEqual(["Tarefa", "Local", "Responsáveis e prazo", "Fotos"]);
  });
});

describe("R4 — contador de dias", () => {
  it("o − e o + com a classe de largura própria", () => {
    render(<ContadorDias rotulo="Volto ao cocho em quantos dias?" valor="7" onChange={vi.fn()} min={1} max={30} />);
    for (const nome of ["Diminuir", "Aumentar"]) {
      expect(screen.getByRole("button", { name: nome }).classList.contains("mk-lt__contador-bt")).toBe(true);
    }
    const css = ler("src/styles/lancamento-lote.css");
    expect(css).toMatch(/\.mk-lt__contador-bt:not\(#mk-padrao\) \{[^}]*width: 36px/);
    expect(css).toMatch(/\.mk-lt__cartao-corpo \{[^}]*gap: 8px/);
  });
});
