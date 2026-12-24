/** D-PROD-868 — a lista comprida aparece aos poucos no celular (e nos cartões): abre com 60, cresce perto do fim, e o que conta é a lista inteira. */
import React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Base1Cards } from "@/components/cadastro/base1/Base1Cards";
import QuadroDoModulo from "@/components/makStudio/QuadroDoModulo";

const estado = vi.hoisted(() => ({ celular: true }));
vi.mock("@/components/common/MobileSheet", async (original) => ({ ...(await original()), useCelular: () => estado.celular }));

const linhas = Array.from({ length: 400 }, (_, i) => ({ id: `r${i}`, nome: `Registro ${i}` }));
let olhos = [];
const chegarAoFim = () => act(() => { const vivos = olhos.filter((o) => o.vivo); vivos.forEach((o) => o.avisar([{ isIntersecting: true }])); });
const lista = (props = {}) => (
  <Base1Cards rows={linhas} columns={[{ id: "nome", label: "Nome" }]} fields={["nome"]} perRow={3} selected={new Set()} onSelectClick={() => {}} onOpen={() => {}} getFieldValue={(r, id) => r[id]} {...props} />
);
const quantas = () => screen.getAllByTestId("b1-card").length;

beforeEach(() => {
  olhos = [];
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("IntersectionObserver", class { constructor(avisar) { this.avisar = avisar; this.vivo = true; olhos.push(this); } observe() {} disconnect() { this.vivo = false; } });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); estado.celular = true; });

describe("a lista", () => {
  for (const celular of [true, false]) {
    it(`abre com 60 e cresce até acabar (${celular ? "celular" : "cartões no computador"})`, () => {
      estado.celular = celular;
      render(lista());
      expect(quantas()).toBe(60);
      for (const esperado of [160, 260, 360, 400]) { chegarAoFim(); expect(quantas()).toBe(esperado); }
      expect(screen.queryByTestId("b1-lista-continua")).toBeNull();
      expect(olhos.some((o) => o.vivo)).toBe(false);
    });
  }
  it("ao voltar de um registro lá de baixo, ele está na lista; marcar todos não desenha todos", () => {
    const { unmount } = render(lista({ selected: new Set(["r300"]) }));
    expect(screen.getByText("Registro 300")).toBeTruthy();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    unmount();
    render(lista({ selected: new Set(linhas.map((r) => r.id)) }));
    expect(quantas()).toBe(60);
  });
  it("lista curta e aparelho sem o observador: tudo de uma vez", () => {
    const { unmount } = render(lista({ rows: linhas.slice(0, 60) }));
    expect([quantas(), screen.queryByTestId("b1-lista-continua")]).toEqual([60, null]);
    unmount();
    vi.stubGlobal("IntersectionObserver", undefined);
    render(lista());
    expect(quantas()).toBe(400);
  });
});

it("o quadro abre com 20 por coluna no celular e 50 no computador, e a conta é da coluna inteira", () => {
  const definicao = { formato: 1, tipo: "modulo", nome: "X", titulo: ["c_n"], campos: [{ id: "c_n", tipo: "texto_curto", rotulo: "Nome" }, { id: "c_e", tipo: "lista", rotulo: "Etapa", opcoes: [{ id: "o_a", rotulo: "A" }] }] };
  const registros = Array.from({ length: 130 }, (_, i) => ({ id: `q${i}`, titulo: `T${i}`, situacao: "aberto", valores: { c_n: `T${i}`, c_e: "o_a" } }));
  for (const [celular, esperado] of [[true, 20], [false, 50]]) {
    estado.celular = celular;
    const { unmount } = render(<QuadroDoModulo definicao={definicao} lista={{ colunas: definicao.campos, totais: [] }} campoId="c_e" linhas={registros} marcados={new Set()} aoMarcar={() => {}} aoAbrir={() => {}} destinos={() => []} aoMover={async () => {}} vazio="nada" />);
    expect(screen.getAllByTestId("quadro-cartao").length).toBe(esperado);
    expect(screen.getByTestId("quadro-conta-o_a").textContent).toBe("130");
    unmount();
  }
});
