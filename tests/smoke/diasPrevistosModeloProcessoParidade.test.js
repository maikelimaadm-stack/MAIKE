/**
 * ATIVIDADES-B — dia previsto das etapas do Modelo de processo, e a paridade app ↔ servidor.
 *
 * A tela (src/domain/atividades/diasPrevistosModeloProcesso.js) mostra o "Dia X" de cada etapa e a duração prevista; o
 * servidor (backend/src/modules/modelosProcesso/diasPrevistos.js) devolve os mesmos números na lista. As duas cópias
 * têm de dar o MESMO resultado (o servidor não importa de src/). Mesmo padrão de leituraComoAjusteParidade.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import * as app from "@/domain/atividades/diasPrevistosModeloProcesso";

const srv = await import("../../backend/src/modules/modelosProcesso/diasPrevistos.js");

/** Reforma completa de pastagem: Dessecação, Calagem, Gradagem pesada, Gradagem niveladora, Adubação, Semeadura de capim, Vedação do pasto. */
const REFORMA = [0, 15, 15, 15, 5, 0, 0].map((dias_apos_anterior) => ({ dias_apos_anterior }));

describe("ATIVIDADES-B — dia previsto das etapas", () => {
  it("reforma completa de pastagem: 0, 15, 30, 45, 50, 50, 50 e duração 50", () => {
    expect(app.diasPrevistosDasEtapas(REFORMA)).toEqual([0, 15, 30, 45, 50, 50, 50]);
    expect(app.duracaoPrevista(REFORMA)).toBe(50);
  });

  it("a etapa 1 é sempre o dia 0, mesmo com dias gravados; sem etapa, duração 0", () => {
    expect(app.diasPrevistosDasEtapas([{ dias_apos_anterior: 9 }, { dias_apos_anterior: 3 }])).toEqual([0, 3]);
    expect(app.diasPrevistosDasEtapas([])).toEqual([]);
    expect(app.duracaoPrevista([])).toBe(0);
  });

  it("nulo, vazio, negativo, quebrado e texto contam 0", () => {
    const etapas = [{}, { dias_apos_anterior: null }, { dias_apos_anterior: undefined }, { dias_apos_anterior: -4 }, { dias_apos_anterior: 2.5 }, { dias_apos_anterior: "x" }, { dias_apos_anterior: 7 }];
    expect(app.diasPrevistosDasEtapas(etapas)).toEqual([0, 0, 0, 0, 0, 0, 7]);
  });
});

describe("ATIVIDADES-B — o app e o servidor dão o mesmo resultado", () => {
  it("exportam as mesmas funções", () => {
    expect(Object.keys(app).sort()).toEqual(Object.keys(srv).sort());
  });

  it("o código é o mesmo, fora o comentário do topo", () => {
    const semCabecalho = (caminho) => readFileSync(caminho, "utf8").replace(/^\/\*\*[\s\S]*?\*\/\n/, "");
    expect(semCabecalho("src/domain/atividades/diasPrevistosModeloProcesso.js")).toBe(
      semCabecalho("backend/src/modules/modelosProcesso/diasPrevistos.js"),
    );
  });

  it("mesmos números em várias entradas", () => {
    const entradas = [
      REFORMA,
      [],
      null,
      undefined,
      "x",
      [{ dias_apos_anterior: 365 }, { dias_apos_anterior: 365 }, { dias_apos_anterior: 1 }],
      [{ dias_apos_anterior: "15" }, { dias_apos_anterior: "15" }, { dias_apos_anterior: "" }],
      [null, { dias_apos_anterior: 3 }, undefined, { dias_apos_anterior: 0 }, { dias_apos_anterior: -1 }],
      [{ dias_apos_anterior: 1.5 }, { dias_apos_anterior: NaN }, { dias_apos_anterior: Infinity }, { dias_apos_anterior: 10 }],
    ];
    for (const etapas of entradas) {
      expect(app.diasPrevistosDasEtapas(etapas), JSON.stringify(etapas)).toEqual(srv.diasPrevistosDasEtapas(etapas));
      expect(app.duracaoPrevista(etapas), JSON.stringify(etapas)).toBe(srv.duracaoPrevista(etapas));
    }
  });
});
