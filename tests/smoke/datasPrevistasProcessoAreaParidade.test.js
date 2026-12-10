/**
 * ATIVIDADES-C/D — datas previstas e andamento do Processo na área, e a paridade app ↔ servidor.
 *
 * A tela (src/domain/atividades/datasPrevistasProcessoArea.js) mostra a data prevista de cada etapa, o fim previsto, o
 * atraso e a próxima etapa (fatia D: reprogramados pelo que foi feito e pelo hoje da fazenda); o servidor (backend/src/modules/processosArea/datasPrevistas.js) devolve os mesmos valores na lista.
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
});

/** A Reforma com a situação de cada etapa: [situacao, data_conclusao]. */
const comSituacao = (...lista) => REFORMA.map((e, i) => ({ ...e, situacao: lista[i]?.[0] ?? "PENDENTE", data_conclusao: lista[i]?.[1] ?? null }));
const resumo = (a, etapas) => etapas.map((e, i) => [e.ordem, e.situacao, e.situacao === "FEITA" ? e.data_conclusao : a.etapas[i].data_prevista, a.etapas[i].atraso_dias]);

describe("ATIVIDADES-D — andamento: os dois cenários do proprietário", () => {
  it("cenário 1: Dessecação terminou em 08/01/2027; hoje = 08/01/2027", () => {
    const etapas = comSituacao(["FEITA", "2027-01-08"]);
    const a = app.andamentoDoProcesso("2027-01-05", etapas, "2027-01-08");
    expect(resumo(a, etapas)).toEqual([
      [1, "FEITA", "2027-01-08", null],
      [2, "PENDENTE", "2027-01-23", null],
      [3, "PENDENTE", "2027-02-07", null],
      [4, "PENDENTE", "2027-02-22", null],
      [5, "PENDENTE", "2027-02-27", null],
      [6, "PENDENTE", "2027-02-27", null],
      [7, "PENDENTE", "2027-02-27", null],
    ]);
    expect([a.proxima_indice, a.fim_previsto, a.atraso_dias]).toEqual([1, "2027-02-27", 0]);
  });

  it("cenário 2: Calagem ainda não feita; hoje = 30/01/2027 (atrasada 7 dias empurra as seguintes)", () => {
    const etapas = comSituacao(["FEITA", "2027-01-08"]);
    const a = app.andamentoDoProcesso("2027-01-05", etapas, "2027-01-30");
    expect(resumo(a, etapas).slice(1)).toEqual([
      [2, "PENDENTE", "2027-01-23", 7],
      [3, "PENDENTE", "2027-02-14", null],
      [4, "PENDENTE", "2027-03-01", null],
      [5, "PENDENTE", "2027-03-06", null],
      [6, "PENDENTE", "2027-03-06", null],
      [7, "PENDENTE", "2027-03-06", null],
    ]);
    expect([a.proxima_indice, a.fim_previsto, a.atraso_dias]).toEqual([1, "2027-03-06", 7]);
  });
});

describe("ATIVIDADES-D — andamento: regras", () => {
  it("PULADA não conta os dias; EM_ANDAMENTO atrasada também empurra; FEITA usa a data real", () => {
    const etapas = comSituacao(["FEITA", "2027-01-05"], ["PULADA"], ["EM_ANDAMENTO"]);
    const a = app.andamentoDoProcesso("2027-01-05", etapas, "2027-02-01");
    // Sem a Calagem, a Gradagem pesada fica 15 dias depois da Dessecação (20/01) e está atrasada 12 dias.
    expect(a.etapas.slice(0, 4)).toEqual([
      { data_prevista: "2027-01-05", atraso_dias: null },
      { data_prevista: "2027-01-20", atraso_dias: null },
      { data_prevista: "2027-01-20", atraso_dias: 12 },
      { data_prevista: "2027-02-16", atraso_dias: null },
    ]);
    expect(a.proxima_indice).toBe(2);
  });

  it("prevista igual a hoje não é atraso; sem hoje (fazenda sem fuso) não empurra nem atrasa", () => {
    expect(app.andamentoDoProcesso("2027-01-05", comSituacao(), "2027-01-05").atraso_dias).toBe(0);
    const sem = app.andamentoDoProcesso("2027-01-05", comSituacao(), null);
    expect(sem.etapas.map((e) => e.data_prevista)).toEqual(app.datasPrevistasDasEtapas("2027-01-05", REFORMA));
    expect(sem.atraso_dias).toBe(0);
  });

  it("CONCLUIDO mostra a data real (a maior conclusão); todas puladas → sem próxima e sem fim", () => {
    const feitas = comSituacao(...REFORMA.map((_, i) => (i === 5 ? ["PULADA"] : ["FEITA", `2027-02-${String(10 + i).padStart(2, "0")}`])));
    expect(app.andamentoDoProcesso("2027-01-05", feitas, "2027-03-01", "CONCLUIDO")).toMatchObject({ proxima_indice: null, fim_previsto: "2027-02-16", atraso_dias: 0 });
    const puladas = comSituacao(...REFORMA.map(() => ["PULADA"]));
    expect(app.andamentoDoProcesso("2027-01-05", puladas, "2027-03-01")).toMatchObject({ proxima_indice: null, fim_previsto: null, atraso_dias: 0 });
  });

  it("diasEntre: dias corridos, negativo para trás, null com data inválida", () => {
    expect([app.diasEntre("2027-01-23", "2027-01-30"), app.diasEntre("2027-03-01", "2027-02-28"), app.diasEntre("x", "2027-01-01")]).toEqual([7, -1, null]);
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
    const listas = [
      REFORMA,
      [],
      null,
      [{ dias_apos_anterior: 365 }, { dias_apos_anterior: 365 }],
      [null, { dias_apos_anterior: "15" }],
      comSituacao(["FEITA", "2027-01-08"]),
      comSituacao(["FEITA", "2027-01-08"], ["PULADA"], ["EM_ANDAMENTO"]),
      comSituacao(...REFORMA.map(() => ["PULADA"])),
      comSituacao(...REFORMA.map((_, i) => ["FEITA", `2027-02-${String(10 + i).padStart(2, "0")}`])),
    ];
    for (const inicio of inicios) {
      for (const etapas of listas) {
        const rotulo = `${inicio} ${JSON.stringify(etapas)}`;
        expect(app.datasPrevistasDasEtapas(inicio, etapas), rotulo).toEqual(srv.datasPrevistasDasEtapas(inicio, etapas));
        expect(app.fimPrevisto(inicio, etapas), rotulo).toBe(srv.fimPrevisto(inicio, etapas));
        for (const hoje of [null, "2027-01-05", "2027-01-30", "2028-03-01", "x"]) {
          for (const situacao of ["ABERTO", "CONCLUIDO"]) {
            expect(app.andamentoDoProcesso(inicio, etapas, hoje, situacao), `${rotulo} ${hoje} ${situacao}`).toEqual(
              srv.andamentoDoProcesso(inicio, etapas, hoje, situacao),
            );
          }
        }
      }
    }
  });
});
