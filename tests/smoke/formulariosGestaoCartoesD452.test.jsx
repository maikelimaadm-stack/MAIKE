/**
 * D-PROD-452 — o proprietário respondeu "Sim" a passar também o movimento de estoque, o lançamento financeiro e o
 * abastecimento de bens para o mesmo modelo dos lançamentos de lote (D-PROD-451).
 *
 *  C1. As três telas (e os campos do ajuste de inventário) agrupam os campos em cartões brancos com título
 *      (`CartaoForm`) sobre o fundo cinza (`mk-gf__cartoes`), sem o título de seção antigo com a linha (`SecaoForm`).
 *  C2. O `CartaoForm` desenha o título no cinza do card do lote (`mk-mv__card-tit`), a ação à direita, e o corpo
 *      continua sendo a grade Base1 (`mg-b1-form-grid`): campos, larguras e regras não mudam.
 *  C3. O CSS: o cartão ocupa a linha toda na grade de 4 colunas do computador; a escolha (`EscolhaSegmentada`)
 *      dentro do cartão vira a faixa cinza com a opção marcada em verde (#40de63), como no lote; as caixas que
 *      agrupam campos (item da compra, linha do rateio) também ocupam a linha toda. As opções quebram linha (nenhuma
 *      fica escondida) e, no computador, a escolha ocupa duas das quatro colunas.
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { CartaoForm } from "@/components/gestao/GestaoFormParts";

afterEach(() => cleanup());

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

const TELAS = [
  "src/components/patrimonio/FormularioAbastecimento.jsx",
  "src/components/estoque/TelaNovoMovimentoEstoque.jsx",
  "src/components/estoque/CamposAjusteEstoque.jsx",
  "src/components/financeiroGestao/FormularioLancamento.jsx",
];

describe("C1 — as telas que dependem de outro cadastro usam os cartões", () => {
  it.each(TELAS)("%s agrupa em CartaoForm e não usa mais o SecaoForm", (f) => {
    const src = ler(f);
    expect(src).toMatch(/<CartaoForm\b/);
    expect(src).not.toMatch(/<SecaoForm\b/);
    expect((src.match(/<CartaoForm\b/g) || []).length).toBe((src.match(/<\/CartaoForm>/g) || []).length);
  });

  it.each(TELAS.filter((f) => !f.endsWith("CamposAjusteEstoque.jsx")))("%s põe os cartões sobre o fundo cinza", (f) => {
    expect(ler(f)).toMatch(/mg-b1-form-grid mk-gf__cartoes/);
  });

  it("os títulos dos cartões de cada tela", () => {
    const titulos = (/** @type {string} */ f) => [...ler(f).matchAll(/<CartaoForm titulo="([^"]+)"/g)].map((m) => m[1]);
    expect(titulos("src/components/patrimonio/FormularioAbastecimento.jsx")).toEqual(["Máquina e Produto", "Abastecimento"]);
    expect(titulos("src/components/estoque/TelaNovoMovimentoEstoque.jsx")).toEqual(["Entrada", "Produtos", "Despesas", "Saída", "Produtos", "Transferência", "Produtos", "Edição"]);
    expect(titulos("src/components/estoque/CamposAjusteEstoque.jsx")).toEqual(["Ajuste de inventário", "Contagem"]);
    expect(titulos("src/components/financeiroGestao/FormularioLancamento.jsx")).toEqual(["Dados básicos", "Formas de pagamento"]);
  });
});

describe("C2 — CartaoForm", () => {
  it("cartão do lote com título, ação e a grade Base1 por dentro", () => {
    render(
      <CartaoForm titulo="Abastecimento" acao={<button type="button">Ação</button>} testId="c">
        <div className="col-span-12 md:col-span-6">
          <input aria-label="a" />
        </div>
      </CartaoForm>,
    );
    const cartao = screen.getByTestId("c");
    expect(cartao.tagName).toBe("SECTION");
    expect(cartao.className).toContain("col-span-12");
    expect(cartao.className).toContain("mk-mv__card");
    expect(cartao.className).toContain("mk-gf__cartao");
    const titulo = screen.getByRole("heading", { name: "Abastecimento" });
    expect(titulo.className).toContain("mk-mv__card-tit");
    expect(titulo.parentElement?.className).toContain("mk-lt__cartao-cab");
    expect(titulo.parentElement?.lastElementChild?.textContent).toBe("Ação");
    const grade = screen.getByLabelText("a").closest(".mk-gf__cartao-grade");
    expect(grade?.className).toContain("mg-b1-form-grid");
  });

  it("sem título nem ação, só o corpo", () => {
    const { container } = render(
      <CartaoForm testId="s">
        <span>corpo</span>
      </CartaoForm>,
    );
    expect(container.querySelector(".mk-lt__cartao-cab")).toBeNull();
    expect(screen.getByText("corpo").parentElement?.className).toContain("mk-gf__cartao-grade");
  });
});

describe("C3 — CSS dos cartões", () => {
  const css = ler("src/styles/lancamento-lote.css");
  it("fundo cinza e cartão na linha toda", () => {
    expect(css).toMatch(/\.cadastro-b1 \.mg-b1-form-grid\.mk-gf__cartoes:not\(#mk-padrao\):not\(#mk-b\) \{[^}]*background: var\(--ds-superficie-suave\)/);
    expect(css).toMatch(/@media \(min-width: 768px\)[\s\S]*\.mk-gf__cartoes:not\(#mk-padrao\):not\(#mk-b\) \{[^}]*background: transparent/);
    expect(css).toMatch(/@media \(min-width: 768px\)[\s\S]*border-radius: var\(--ds-r-card-desktop, 22px\)/);
    expect(css).toMatch(/\.mk-gf__cartoes > section\.mk-gf__cartao\.mk-lt__cartao:not\(#mk-padrao\):not\(#mk-b\) \{ grid-column: 1 \/ -1 !important; \}/);
  });
  it("escolha em faixa cinza com a marcada em verde", () => {
    expect(css).toMatch(/\.mk-gf__cartao \[role="radiogroup"\]:not\(#mk-padrao\) \{[^}]*background: var\(--ds-superficie-2\)/);
    expect(css).toMatch(/\[aria-checked="true"\]:not\(#mk-padrao\) \{[^}]*background: var\(--ds-acento\);[^}]*color: var\(--ds-acento-sobre\)/);
  });
  it("as opções quebram linha (nenhuma fica escondida) e, no computador, a escolha ocupa duas colunas", () => {
    expect(css).toMatch(/\.mk-gf__cartao \[role="radiogroup"\]:not\(#mk-padrao\) \{[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/\.mk-gf__cartao-grade > div:has\(> \[role="radiogroup"\]\)[^{]*\{\s*grid-column: span 2 \/ span 2 !important;/);
  });
  it("caixas que agrupam campos ocupam a linha toda", () => {
    expect(css).toMatch(/\.mk-gf__cartao-grade > :is\(\.col-span-12\.rounded-lg, \.col-span-12\.rounded-md\)[^{]*\{\s*grid-column: 1 \/ -1 !important;/);
  });
});
