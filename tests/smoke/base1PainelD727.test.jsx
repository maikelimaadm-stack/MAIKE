/**
 * D-PROD-727 — o visual do Início em todas as telas: o painel branco da casca, o fio no lugar da sombra e o corte único
 * do celular. O desenho em si é conferido por imagem (tests/visual).
 */
import { readFileSync, readdirSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import CadastroWorkspace from "@/components/cadastro/CadastroWorkspace";
import { CONSULTAS_DE_TELA } from "@/lib/tela/faixas";

const ler = (/** @type {string} */ f) => readFileSync(f, "utf8");
const PAINEL = ler("src/styles/mk-painel-telas.css").replace(/\/\*[\s\S]*?\*\//g, "");

describe("D-PROD-727 — o painel da tela", () => {
  it("toda tela entra no painel, menos o Mapa Geral", () => {
    expect(ler("src/Layout.jsx")).toContain('`${telaMapa ? "" : "mk-painel "}');
  });

  it("dentro do painel o cartão tem fio e não sombra", () => {
    for (const token of ["--ds-v10-s-card", "--ds-v10-s-tabela-card", "--mk-cartao-sombra", "--mk-cartao-fio"]) {
      expect(PAINEL, token).toContain(`${token}: var(--mk-painel-fio)`);
    }
    expect(PAINEL).toContain("--mk-painel-fio: 0 0 0 1px var(--ds-borda)");
    expect(PAINEL).not.toMatch(/!important|#[0-9a-f]{6}\b/i);
  });

  it("lista e telas simples mostram o mesmo título", () => {
    const { container, unmount } = render(<CadastroWorkspace title="Produtos" pageLayout="base1-list">lista</CadastroWorkspace>);
    expect(container.querySelector(".cadastro-b1--full-page > .b1-tb-titulo")?.textContent).toBe("Produtos");
    unmount();
    render(<CadastroWorkspace title="Configurações">ajustes</CadastroWorkspace>);
    expect(screen.getByRole("heading", { name: "Configurações" }).className).toContain("mk-painel__titulo");
  });

  it("as peças do celular e a casca trocam na mesma largura", () => {
    expect(CONSULTAS_DE_TELA.pecasDeCelular).toBe(CONSULTAS_DE_TELA.celular);
    const antigas = readdirSync("src/styles").filter((f) => /@media[^{]*\b(639|640)px/.test(ler(`src/styles/${f}`)));
    expect(antigas, "use 767/768").toEqual([]);
  });
});
