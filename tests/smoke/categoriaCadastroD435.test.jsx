// @vitest-environment jsdom
/**
 * D-PROD-435 — a categoria que aparece é a do CADASTRO (Categoria de Manejo),
 * uma vez só: nome do grupo sem o pasto e sem a categoria oficial repetida;
 * lançamentos agrupados por categoria do cadastro; Entrada com uma escolha só.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { categoriaDoGrupo, nomeDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { agruparPorCategoria, idsDosGrupos, mesmaFaixaParcial } from "@/components/lotes/LancLotePadrao";
import LinhasDaEntrada from "@/components/lotes/LinhasDaEntrada";

afterEach(cleanup);

const grupo = (extra = {}) => ({
  id: "p1", modelo: "pasto_categoria", nome: "KM - 16 · Garrote 13 a 24 meses", categoria: "Garrote 13 a 24 meses",
  categoria_manejo_id: "g", categoria_manejo_nome: "GARROTE 13 A 24 MESES", sexo: "Macho", quantidade_cabecas: 20, ...extra,
});

describe("nomeDoGrupo / categoriaDoGrupo", () => {
  it("grupo do modelo novo: só a categoria do cadastro (sem pasto, sem a oficial)", () => {
    expect(nomeDoGrupo(grupo())).toBe("GARROTE 13 A 24 MESES");
    expect(categoriaDoGrupo(grupo())).toBe("GARROTE 13 A 24 MESES");
  });

  it("com identificador: categoria · sigla", () => {
    expect(nomeDoGrupo(grupo({ identificador_sigla: "AZ" }))).toBe("GARROTE 13 A 24 MESES · AZ");
    expect(nomeDoGrupo(grupo({ identificador_nome: "Brinco" }))).toBe("GARROTE 13 A 24 MESES · Brinco");
  });

  it("sem categoria do cadastro: cai na oficial; sem nada: 'Sem categoria'", () => {
    expect(nomeDoGrupo(grupo({ categoria_manejo_nome: null }))).toBe("Garrote 13 a 24 meses");
    expect(nomeDoGrupo({ modelo: "pasto_categoria" })).toBe("Sem categoria");
  });

  it("lote antigo (sem modelo) mantém o nome dele", () => {
    expect(nomeDoGrupo({ nome: "L-2026-008", categoria: "BOI", categoria_manejo_nome: "Recria" })).toBe("L-2026-008");
    expect(categoriaDoGrupo({ nome: "L-2026-008", categoria: "BOI", categoria_manejo_nome: "Recria" })).toBe("BOI");
  });
});

describe("agruparPorCategoria (lançamentos)", () => {
  const mamando = grupo({ id: "a", categoria: "Bezerro 0 a 12 meses", categoria_manejo_id: "m", categoria_manejo_nome: "BEZERRO MAMANDO", quantidade_cabecas: 8 });
  const desmama = grupo({ id: "b", categoria: "Bezerro 0 a 12 meses", categoria_manejo_id: "d", categoria_manejo_nome: "BEZERRO 09 A 12 MESES", quantidade_cabecas: 5 });
  const desmama2 = { ...desmama, id: "c", quantidade_cabecas: 2 };

  it("uma linha por categoria do cadastro, mesmo com a mesma oficial por trás", () => {
    const g = agruparPorCategoria([mamando, desmama, desmama2]);
    expect(g.map((x) => [x.nome, x.categoria, x.total])).toEqual([
      ["BEZERRO 09 A 12 MESES", "Bezerro 0 a 12 meses", 7],
      ["BEZERRO MAMANDO", "Bezerro 0 a 12 meses", 8],
    ]);
    expect(idsDosGrupos(g)).toEqual(["b", "c", "a"]);
  });

  it("duas linhas da mesma oficial com baixa parcial: pede lançar separado", () => {
    const g = agruparPorCategoria([mamando, desmama]);
    expect(mesmaFaixaParcial(g, (x) => x.total)).toBeNull();
    expect(mesmaFaixaParcial(g, (x) => (x.nome === "BEZERRO MAMANDO" ? 3 : x.total))).toEqual(["BEZERRO 09 A 12 MESES", "BEZERRO MAMANDO"]);
  });
});

describe("Entrada de animais: uma escolha de categoria", () => {
  it("colunas: Categoria (do cadastro) e Sexo; sem a categoria oficial à parte", () => {
    render(<LinhasDaEntrada linhas={[{ chave: "1", categoria_manejo_id: "d", categoria: "Bezerro 0 a 12 meses", categoria_manejo_nome: "BEZERRO 09 A 12 MESES", sexo: "Macho" }]}
      categoriasManejo={[{ id: "d", nome: "BEZERRO 09 A 12 MESES", sexo: "Macho", idade_minima_meses: 9, idade_maxima_meses: 12 }]} />);
    const cab = screen.getAllByRole("columnheader").map((th) => th.textContent).filter(Boolean);
    expect(cab.slice(0, 2)).toEqual(["Categoria", "Sexo"]);
    expect(cab.filter((c) => /Categoria/.test(c))).toHaveLength(1);
    expect(screen.queryByDisplayValue("Bezerro 0 a 12 meses")).toBeNull();
  });

  it("somente leitura mostra a categoria do cadastro", () => {
    render(<LinhasDaEntrada somenteLeitura linhas={[{ chave: "1", categoria: "Bezerro 0 a 12 meses", categoria_manejo_nome: "BEZERRO 09 A 12 MESES", sexo: "Macho", cabecas: 5 }]} />);
    const linha = screen.getByTestId("linha-da-entrada");
    expect(linha.textContent).toContain("BEZERRO 09 A 12 MESES");
    expect(linha.textContent).not.toContain("Bezerro 0 a 12 meses");
  });
});
