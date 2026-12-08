/**
 * ATIVIDADES-C — datas previstas do Processo na área, e a paridade app ↔ servidor.
 *
 * A tela (src/domain/atividades/datasPrevistasProcessoArea.js) mostra a data prevista de cada etapa, o fim previsto e a
 * próxima etapa; o servidor (backend/src/modules/processosArea/datasPrevistas.js) devolve os mesmos valores na lista.
 * As duas cópias têm de dar o MESMO resultado (o servidor não importa de src/).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import * as app from "@/domain/atividades/datasPrevistasProcessoArea";

const srv = await import("../../backend/src/modules/processosArea/datasPrevistas.js");

/** Reforma completa de pastagem. */
const REFORMA = [
  ["Dessecação", 0],
  ["Calagem", 15],
  ["Gradagem pesada", 15],
  ["Gradagem niveladora", 15],
  ["Adubação", 5],
  ["Semeadura de capim", 0],
  ["Vedação do pasto", 0],
].map(([tipo_atividade_nome, dias_apos_anterior], i) => ({ ordem: i + 1, tipo_atividade_nome, dias_apos_anterior }));

describe("ATIVIDADES-C — datas previstas", () => {
  it("reforma completa de pastagem começando em 05/01/2027", () => {
    expect(app.datasPrevistasDasEtapas("2027-01-05", REFORMA)).toEqual([
      "2027-01-05", "2027-01-20", "2027-02-04", "2027-02-19", "2027-02-24", "2027-02-24", "2027-02-24",
    ]);
    expect(app.fimPrevisto("2027-01-05", REFORMA)).toBe("2027-02-24");
    expect(app.proximaEtapa("2027-01-05", REFORMA)).toMatchObject({ ordem: 1, tipo_atividade_nome: "Dessecação", data_prevista: "2027-01-05" });
  });

  it("dias corridos: vira o mês, o ano e passa por fevereiro (com e sem bissexto)", () => {
    expect(app.somarDiasCorridos("2027-01-31", 15)).toBe("2027-02-15");
    expect(app.somarDiasCorridos("2026-12-25", 10)).toBe("2027-01-04");
    expect(app.somarDiasCorridos("2027-02-28", 1)).toBe("2027-03-01");
    expect(app.somarDiasCorridos("2028-02-28", 1)).toBe("2028-02-29");
    expect(app.somarDiasCorridos("2028-02-29", 365)).toBe("2029-02-28");
    expect(app.somarDiasCorridos("2027-03-31", 0)).toBe("2027-03-31");
  });

  it("data inválida não vira data: null", () => {
    for (const d of ["2027-02-30", "2027-13-01", "05/01/2027", "", null, undefined, 20270105]) {
      expect(app.somarDiasCorridos(d, 1), String(d)).toBeNull();
    }
    expect(app.datasPrevistasDasEtapas("x", REFORMA.slice(0, 2))).toEqual([null, null]);
    expect(app.fimPrevisto("2027-01-05", [])).toBeNull();
  });

  it("a etapa 1 é sempre o dia 0; dias nulos, negativos, quebrados e texto contam 0", () => {
    const etapas = [{ dias_apos_anterior: 9 }, {}, { dias_apos_anterior: -4 }, { dias_apos_anterior: 2.5 }, { dias_apos_anterior: "x" }, { dias_apos_anterior: 7 }];
    expect(app.datasPrevistasDasEtapas("2027-01-05", etapas)).toEqual(["2027-01-05", "2027-01-05", "2027-01-05", "2027-01-05", "2027-01-05", "2027-01-12"]);
  });

  it("mudar a data de início recalcula todas as datas", () => {
    expect(app.datasPrevistasDasEtapas("2027-01-10", REFORMA)[1]).toBe("2027-01-25");
    expect(app.fimPrevisto("2027-01-10", REFORMA)).toBe("2027-03-01");
  });

  it("próxima etapa: pula as feitas (pronto para a próxima fatia) e é null quando todas estão feitas", () => {
    expect(app.proximaEtapa("2027-01-05", REFORMA, [1, 2])).toMatchObject({ ordem: 3, data_prevista: "2027-02-04" });
    expect(app.proximaEtapa("2027-01-05", REFORMA, ["1"])).toMatchObject({ ordem: 2 });
    expect(app.proximaEtapa("2027-01-05", REFORMA, [1, 2, 3, 4, 5, 6, 7])).toBeNull();
    expect(app.proximaEtapa("2027-01-05", [])).toBeNull();
  });
});

describe("ATIVIDADES-C — o app e o servidor dão o mesmo resultado", () => {
  it("exportam as mesmas funções", () => {
    expect(Object.keys(app).sort()).toEqual(Object.keys(srv).sort());
  });

  it("o código é o mesmo, fora o comentário do topo", () => {
    const semCabecalho = (caminho) => readFileSync(caminho, "utf8").replace(/^\/\*\*[\s\S]*?\*\/\n/, "");
    expect(semCabecalho("src/domain/atividades/datasPrevistasProcessoArea.js")).toBe(
      semCabecalho("backend/src/modules/processosArea/datasPrevistas.js"),
    );
  });

  it("mesmos valores em várias entradas", () => {
    const inicios = ["2027-01-05", "2027-01-31", "2028-02-28", "2026-12-31", "x", null];
    const listas = [REFORMA, [], null, [{ dias_apos_anterior: 365 }, { dias_apos_anterior: 365 }], [null, { dias_apos_anterior: "15" }]];
    for (const inicio of inicios) {
      for (const etapas of listas) {
        const rotulo = `${inicio} ${JSON.stringify(etapas)}`;
        expect(app.datasPrevistasDasEtapas(inicio, etapas), rotulo).toEqual(srv.datasPrevistasDasEtapas(inicio, etapas));
        expect(app.fimPrevisto(inicio, etapas), rotulo).toBe(srv.fimPrevisto(inicio, etapas));
        expect(app.proximaEtapa(inicio, etapas), rotulo).toEqual(srv.proximaEtapa(inicio, etapas));
      }
    }
  });
});
