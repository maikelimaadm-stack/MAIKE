// @vitest-environment jsdom
/**
 * D-PROD-569 — os lançamentos do Mapa Geral e do Manejo no mesmo desenho dos cadastros:
 * o formulário entra no escopo `.cadastro-b1` (linhas agrupadas do D-PROD-532 no celular),
 * escolhas viram campo de escolha (menu suspenso) e a chave é uma linha própria no celular.
 */
import React from "react";
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import FormularioMorte from "@/components/lotes/FormularioMorte";
import FormularioNascimento from "@/components/lotes/FormularioNascimento";
import FormularioPesagem from "@/components/lotes/FormularioPesagem";

afterEach(cleanup);

const LOTES = [
  { id: "l1", categoria: "Boi 25 a 36 meses", sexo: "Macho", quantidade_cabecas: 150 },
  { id: "l2", categoria: "Vaca + 36 meses", sexo: "Fêmea", quantidade_cabecas: 40 },
];

describe("D-PROD-569 — lançamentos no padrão do cadastro", () => {
  it("C1: o formulário de lançamento fica no escopo do cadastro (.cadastro-b1)", () => {
    render(<FormularioPesagem lote={LOTES} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    const form = document.querySelector("form");
    expect(form?.classList.contains("mk-ll")).toBe(true);
    expect(form?.classList.contains("cadastro-b1")).toBe(true);
  });

  it("C2: Morte — a causa é campo de escolha, não botões", () => {
    render(<FormularioMorte lote={LOTES} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByLabelText(/^Causa/).getAttribute("role")).toBe("combobox");
    expect(screen.queryByRole("radiogroup", { name: "Causa" })).toBeNull();
  });

  it("C3: Nascimento — sexo e categoria da mãe são campos de escolha", () => {
    render(<FormularioNascimento lote={LOTES} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByLabelText(/^Sexo/).getAttribute("role")).toBe("combobox");
    expect(screen.getByLabelText(/^Categoria da mãe/).getAttribute("role")).toBe("combobox");
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("C4: no celular a chave é linha própria e o par de campos fica um embaixo do outro", () => {
    const css = readFileSync("src/styles/lancamento-lote.css", "utf8");
    const bloco = css.slice(css.indexOf("D-PROD-569"));
    expect(bloco).toMatch(/@media \(max-width: 767px\)/);
    expect(bloco).toMatch(/\.mk-ll\.cadastro-b1 :is\(\.mk-pes__todos, \.mk-mv__todos\)/);
    expect(bloco).toMatch(/\.mk-mv__card--linha \{ flex-direction: column/);
    expect(bloco).toMatch(/\.mk-lt__par \{ grid-template-columns: minmax\(0, 1fr\)/);
  });
});
