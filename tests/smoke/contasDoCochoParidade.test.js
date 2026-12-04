/**
 * D-PROD-438 (fatia 2 do cocho) — paridade das contas do fator do grupo.
 *
 * A tela (src/domain/suplementacao/contasDoCocho.js) mostra as contas na hora; o servidor
 * (backend/src/modules/suplementacaoEventos/contasDoCocho.js) aprende e grava o fator no fechamento do ciclo.
 * As funções espelhadas têm de dar o MESMO resultado nas duas versões.
 */
import { describe, it, expect } from "vitest";
import * as app from "@/domain/suplementacao/contasDoCocho";

const servidor = await import("../../backend/src/modules/suplementacaoEventos/contasDoCocho.js");

const CASOS_DIAS_DE_CONSUMO = [
  { nome: "E2: 7 dias, vazio 2", e: { diasPeriodo: 7, vazioDias: 2 } },
  { nome: "sem vazio", e: { diasPeriodo: 7 } },
  { nome: "vazio e sem grupo", e: { diasPeriodo: 10, vazioDias: 3, diasSemGrupo: 2 } },
  { nome: "tudo vazio: no mínimo 1", e: { diasPeriodo: 3, vazioDias: 5 } },
  { nome: "texto e nulos", e: { diasPeriodo: "8", vazioDias: null, diasSemGrupo: "" } },
  { nome: "dias inválidos", e: { diasPeriodo: "abc" } },
  { nome: "vazio negativo não soma dias", e: { diasPeriodo: 7, vazioDias: -2 } },
];

const CASOS_RELACAO = [2.4, 0.1, 1.16666666, 350 / 300, 0.8333333, 1.5, 0.5, 1, 0, -1, null, undefined, "", "1,2", "0.87", Number.NaN];

const CASOS_ALFA = [
  { nome: "ciclo todo", e: { diasPresente: 5, diasConsumo: 5 } },
  { nome: "E11: 2 de 8", e: { diasPresente: 2, diasConsumo: 8 } },
  { nome: "presente ausente = ciclo todo", e: { diasConsumo: 8 } },
  { nome: "presente acima do ciclo", e: { diasPresente: 12, diasConsumo: 8 } },
  { nome: "presente negativo", e: { diasPresente: -1, diasConsumo: 8 } },
  { nome: "sem dias de consumo", e: { diasPresente: 2, diasConsumo: null } },
];

const CASOS_APRENDER = [
  { nome: "E2: fator 1, rel 1,166667 (6 casas), 5 de 5", e: { fator: 1, relacao: 1.166667, diasPresente: 5, diasConsumo: 5 } },
  { nome: "E2 com a rel crua 350 ÷ 300", e: { fator: 1, relacao: 350 / 300, diasConsumo: 5 } },
  { nome: "E10 ciclo 1", e: { fator: 1, relacao: 0.6, diasConsumo: 7 } },
  { nome: "E10 ciclo 2", e: { fator: 0.8, relacao: 0.6, diasConsumo: 7 } },
  { nome: "E10 ciclo 3", e: { fator: 0.7, relacao: 0.6, diasConsumo: 7 } },
  { nome: "E11: 2 de 8, rel 0,60", e: { fator: 1, relacao: 0.6, diasPresente: 2, diasConsumo: 8 } },
  { nome: "E7: rel 2,40 limitada", e: { fator: 1, relacao: 2.4, diasConsumo: 7 } },
  { nome: "E7: rel 0,10 limitada", e: { fator: 1, relacao: 0.1, diasConsumo: 7 } },
  { nome: "fator nulo = 1", e: { fator: null, relacao: 1.3, diasConsumo: 7 } },
  { nome: "fator em texto (Decimal do banco)", e: { fator: "0.9500", relacao: "1.1", diasConsumo: 6 } },
  { nome: "sem relação: não muda", e: { fator: 0.85, relacao: null, diasConsumo: 7 } },
];

const CASOS_PODE = [
  { relacao: 1.1 },
  { relacao: null },
  { relacao: null, compartilhado: true },
  { relacao: 0.9, compartilhado: true },
  { relacao: 0.9, diasPastoVazio: 4 },
  { relacao: 0.9, diasPastoVazio: 4, leituraNaChegada: true },
  { relacao: 0.9, diasPastoVazio: 3 },
  { relacao: "", diasPastoVazio: 10 },
];

const GRUPOS = [
  { id: "a", fator: 1, presenteNoFechamento: true },
  { id: "b", fator: "0.7000", diasPresente: 2, presenteNoFechamento: true },
  { id: "c", fator: null },
  { id: "d", fator: 1.2, presenteNoFechamento: false },
];

const CASOS_FECHAMENTO = [
  { nome: "aprende", e: { grupos: GRUPOS, relacao: 1.166667, diasConsumo: 5 } },
  { nome: "sem esperado", e: { grupos: GRUPOS, relacao: null, diasConsumo: 5 } },
  { nome: "compartilhado sem relação", e: { grupos: GRUPOS, relacao: null, diasConsumo: 5, compartilhado: true } },
  { nome: "pasto vazio", e: { grupos: GRUPOS, relacao: 0.6, diasConsumo: 8, diasPastoVazio: 5 } },
  { nome: "pasto vazio com leitura na chegada", e: { grupos: GRUPOS, relacao: 0.6, diasConsumo: 8, diasPastoVazio: 5, leituraNaChegada: true } },
  { nome: "sem grupos", e: { grupos: [], relacao: 1, diasConsumo: 7 } },
  { nome: "grupos inválidos", e: { grupos: null, relacao: 1, diasConsumo: 7 } },
];

const CASOS_TRANSFERENCIA = [
  { nome: "E9: 100 cab 0,65 entram em 50 cab 1,10", e: { destino: { cabecas: 50, fator: 1.1 }, chegando: { cabecas: 100, fator: 0.65 } } },
  { nome: "destino vazio: fica o de quem chega", e: { destino: { cabecas: 0, fator: 1.1 }, chegando: { cabecas: 30, fator: 0.8 } } },
  { nome: "ninguém chega", e: { destino: { cabecas: 40, fator: 0.9 }, chegando: { cabecas: 0, fator: 0.6 } } },
  { nome: "fatores nulos = 1", e: { destino: { cabecas: 20, fator: null }, chegando: { cabecas: 20, fator: 0.6 } } },
  { nome: "texto", e: { destino: { cabecas: "10", fator: "1.2000" }, chegando: { cabecas: "30", fator: "0.8" } } },
  { nome: "sem destino", e: { destino: undefined, chegando: { cabecas: 10, fator: 0.9 } } },
];

describe("contasDoCocho — o app e o servidor dão o mesmo resultado", () => {
  it("exporta as mesmas constantes", () => {
    for (const nome of ["FATOR_PADRAO", "RELACAO_MIN", "RELACAO_MAX", "ALFA_BASE", "MARGEM_SEM_SOBRA", "DIAS_PASTO_VAZIO_SEM_APRENDER"]) {
      expect(app[nome], nome).toBe(servidor[nome]);
    }
    expect(app.ORIGEM_SUGESTAO).toEqual(servidor.ORIGEM_SUGESTAO);
  });

  for (const { nome, e } of CASOS_DIAS_DE_CONSUMO) {
    it(`diasDeConsumo: ${nome}`, () => {
      expect(app.diasDeConsumo(/** @type {any} */ (e))).toBe(servidor.diasDeConsumo(/** @type {any} */ (e)));
    });
  }

  it("limitarRelacao: mesmas relações", () => {
    for (const r of CASOS_RELACAO) expect(app.limitarRelacao(r), String(r)).toBe(servidor.limitarRelacao(r));
  });

  for (const { nome, e } of CASOS_ALFA) {
    it(`alfaDoGrupo: ${nome}`, () => {
      expect(app.alfaDoGrupo(/** @type {any} */ (e))).toBe(servidor.alfaDoGrupo(/** @type {any} */ (e)));
    });
  }

  for (const { nome, e } of CASOS_APRENDER) {
    it(`aprenderFator: ${nome}`, () => {
      expect(app.aprenderFator(/** @type {any} */ (e))).toBe(servidor.aprenderFator(/** @type {any} */ (e)));
    });
  }

  it("podeAprender: mesmas decisões", () => {
    for (const e of CASOS_PODE) expect(app.podeAprender(/** @type {any} */ (e)), JSON.stringify(e)).toEqual(servidor.podeAprender(/** @type {any} */ (e)));
  });

  for (const { nome, e } of CASOS_FECHAMENTO) {
    it(`aprenderFatoresDoFechamento: ${nome}`, () => {
      expect(app.aprenderFatoresDoFechamento(/** @type {any} */ (e))).toEqual(servidor.aprenderFatoresDoFechamento(/** @type {any} */ (e)));
    });
  }

  for (const { nome, e } of CASOS_TRANSFERENCIA) {
    it(`fatorNaTransferencia: ${nome}`, () => {
      expect(app.fatorNaTransferencia(/** @type {any} */ (e))).toBe(servidor.fatorNaTransferencia(/** @type {any} */ (e)));
    });
  }

  it("os números dos exemplos (E2, E7, E9, E10, E11) saem iguais no servidor", () => {
    // E2: rel 350 ÷ 300 a 6 casas (Emenda 1) → fator 1,0833 (com a rel a 4 casas daria 1,0834)
    expect(servidor.limitarRelacao(350 / 300)).toBe(1.166667);
    expect(servidor.aprenderFator({ fator: 1, relacao: 350 / 300, diasConsumo: 5 })).toBe(1.0833);
    expect(servidor.limitarRelacao(2.4)).toBe(1.5);
    expect(servidor.limitarRelacao(0.1)).toBe(0.5);
    expect(servidor.fatorNaTransferencia({ destino: { cabecas: 50, fator: 1.1 }, chegando: { cabecas: 100, fator: 0.65 } })).toBe(0.8);
    let fator = 1;
    const ciclos = [];
    for (let i = 0; i < 3; i += 1) {
      fator = servidor.aprenderFator({ fator, relacao: 0.6, diasConsumo: 7 });
      ciclos.push(fator);
    }
    expect(ciclos).toEqual([0.8, 0.7, 0.65]);
    expect(servidor.alfaDoGrupo({ diasPresente: 2, diasConsumo: 8 })).toBe(0.125);
    expect(servidor.aprenderFator({ fator: 1, relacao: 0.6, diasPresente: 2, diasConsumo: 8 })).toBe(0.95);
    expect(servidor.diasDeConsumo({ diasPeriodo: 7, vazioDias: 2 })).toBe(5);
  });
});
