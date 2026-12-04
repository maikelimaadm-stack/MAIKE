/**
 * D-PROD-441 (fatia 5 do cocho) — paridade da LEITURA como AJUSTE.
 *
 * A tela (src/domain/suplementacao/leituraComoAjuste.js) avalia a leitura e manda o escore, o desvio e o
 * motivo; o servidor (backend/src/modules/leiturasCocho/leituraComoAjuste.js) recusa o motivo que falta ou
 * é do lado errado e decide se a leitura gravada é ponto medido. As funções espelhadas têm de dar o MESMO
 * resultado nas duas versões (o servidor não importa de src/). Mesmo padrão de passagensDoCochoParidade.
 */
import { describe, it, expect } from "vitest";
import * as app from "@/domain/suplementacao/leituraComoAjuste";

const srv = await import("../../backend/src/modules/leiturasCocho/leituraComoAjuste.js");

const D = { 0: "2027-06-01", 3: "2027-06-04", 5: "2027-06-06", 7: "2027-06-08", 12: "2027-06-13" };
const HOJE = "2027-06-15";
const UM_GRUPO = [{ id: "p1", posicaoId: "pos-a", de: D[0], ate: null, cabecas: 200, esperadoCabDiaKg: 0.314, fator: 1 }];
/** Gravadas na linha (`passagem_*`), uma saiu no dia 3 com consumo fixo e outra entrou no dia 5. */
const GRAVADAS = [
  { id: "l1", posicao_id: "pos-a", passagem_de: D[0], passagem_ate: D[3], passagem_cabecas: 120, passagem_esperado_cab_dia_kg: 0.33, passagem_fator: "1.0000", passagem_estimada: true, passagem_fim: "saiu", passagem_consumo_kg: 118.8 },
  { id: "l2", posicao_id: "pos-c", passagem_de: D[5], passagem_ate: null, passagem_cabecas: 100, passagem_esperado_cab_dia_kg: 0.3, passagem_fator: 1.1 },
];

describe("leituraComoAjuste — o app e o servidor dão o mesmo resultado", () => {
  it("exporta as mesmas funções e constantes", () => {
    expect(Object.keys(srv).sort()).toEqual(Object.keys(app).sort());
    expect(app.SITUACAO_LEITURA).toEqual(srv.SITUACAO_LEITURA);
    expect(app.MOTIVOS_MENOS).toEqual(srv.MOTIVOS_MENOS);
    expect(app.MOTIVOS_MAIS).toEqual(srv.MOTIVOS_MAIS);
    expect(app.ROTULO_MOTIVO).toEqual(srv.ROTULO_MOTIVO);
  });

  it("esperadoNaLeitura (L1 dia 3, L2 com ponto, L3 dia 7, máx 0, pasto vazio, ponto depois do dia, entradas ruins)", () => {
    const entradas = [];
    for (const passagens of [UM_GRUPO, GRAVADAS, [], null]) {
      for (const pontoMedido of [null, { dia: D[3], kg: 150 }, { dia: D[3], kg: "150" }, { dia: D[7], kg: 60 }, { dia: "x", kg: 10 }]) {
        for (const dia of [D[0], D[3], D[5], D[7], D[12], "2027-02-30"]) {
          for (const baseKg of [462, "462", null]) entradas.push({ baseKg, inicio: D[0], pontoMedido, passagens, dia });
        }
      }
    }
    for (const e of entradas) expect(app.esperadoNaLeitura(e), JSON.stringify(e)).toEqual(srv.esperadoNaLeitura(e));
  });

  it("avaliarLeitura (L1 250/150/400, L3 60, bordas de ±15%, sem ciclo, sem ritmo)", () => {
    const casos = [
      { sobraKg: 250, esperadoKg: 273.6, baseKg: 462, ritmoKgDia: 62.8, dia: D[3] },
      { sobraKg: 150, esperadoKg: 273.6, baseKg: 462, ritmoKgDia: 62.8, dia: D[3] },
      { sobraKg: 400, esperadoKg: 273.6, baseKg: 462, ritmoKgDia: 62.8, dia: D[3] },
      { sobraKg: 100, esperadoKg: 273.6, baseKg: 462, ritmoKgDia: 62.8, dia: D[3] },
      { sobraKg: 60, esperadoKg: 22.4, baseKg: 462, ritmoKgDia: 62.8, dia: D[7] },
      { sobraKg: 273.6 + 69.3, esperadoKg: 273.6, baseKg: 462, ritmoKgDia: 62.8, dia: D[3] },
      { sobraKg: 273.6 - 69.3, esperadoKg: 273.6, baseKg: 462, ritmoKgDia: 62.8, dia: D[3] },
      { sobraKg: 343, esperadoKg: 273.6, baseKg: 462, ritmoKgDia: 62.8, dia: D[3] },
      { sobraKg: 0, esperadoKg: null, baseKg: null, ritmoKgDia: null, dia: D[3] },
      { sobraKg: 50, esperadoKg: null, baseKg: null, ritmoKgDia: null, dia: D[3] },
      { sobraKg: 50, esperadoKg: 30, baseKg: 462, ritmoKgDia: 0, dia: D[3] },
      { sobraKg: 50, esperadoKg: 30, baseKg: 0, ritmoKgDia: 10, dia: D[3] },
      { sobraKg: "150", esperadoKg: "273.6", baseKg: "462", ritmoKgDia: "62.8", dia: D[3] },
      { sobraKg: 150, esperadoKg: 273.6, baseKg: 462, ritmoKgDia: 62.8, dia: "2027-12-31" },
    ];
    for (const e of casos) expect(app.avaliarLeitura(e), JSON.stringify(e)).toEqual(srv.avaliarLeitura(e));
  });

  it("passagensDosTrechos e situacaoDoDesvio (extras exportados pelo módulo)", () => {
    for (const t of [
      [{ de: D[0], ritmo_kg_dia: 62.8 }],
      [{ de: D[3], ritmo_kg_dia: 0 }, { de: D[0], ritmo_kg_dia: 39.6 }, { de: D[5], ritmoKgDia: "30" }],
      [{ de: "x", ritmo_kg_dia: 10 }, { de: D[0], ritmo_kg_dia: -5 }],
      [],
      null,
    ]) expect(app.passagensDosTrechos(t), JSON.stringify(t)).toEqual(srv.passagensDosTrechos(t));
    for (const d of [-26.753, 27.359, -5.108, 15, -15, 15.001, -15.001, null, "", "-26.753", "x"]) {
      expect(app.situacaoDoDesvio(d), String(d)).toBe(srv.situacaoDoDesvio(d));
    }
  });

  it("escoreDaLeitura e estruturaDaLeitura", () => {
    for (const daParaDias of [null, 0, 1, 2, 6]) {
      for (const situacao of ["DENTRO", "MENOS", "MAIS"]) {
        for (const sobraKg of [0, 50, 400]) {
          const e = { daParaDias, situacao, sobraKg };
          expect(app.escoreDaLeitura(e), JSON.stringify(e)).toBe(srv.escoreDaLeitura(e));
        }
      }
    }
    for (const c of ["NADA", "LIMPAR", "CONSERTAR", null, undefined, "x"]) expect(app.estruturaDaLeitura(c), String(c)).toBe(srv.estruturaDaLeitura(c));
  });

  it("validarLeitura (aceita e cada recusa)", () => {
    const av = (sobraKg, esperadoKg = 273.6) => app.avaliarLeitura({ sobraKg, esperadoKg, baseKg: 462, ritmoKgDia: 62.8, dia: D[3] });
    const base = { sobraKg: 150, dia: D[3], hoje: HOJE, cochoPrecisa: "NADA", motivo: "PASTO_FRACO", avaliacao: av(150) };
    const casos = [
      base,
      { ...base, motivo: "OUTRO" },
      { ...base, motivo: null },
      { ...base, motivo: "PASTO_BOM" },
      { ...base, sobraKg: 400, motivo: "GADO_SAIU", avaliacao: av(400) },
      { ...base, sobraKg: 400, motivo: "PASTO_FRACO", avaliacao: av(400) },
      { ...base, sobraKg: 250, motivo: null, avaliacao: av(250) },
      { ...base, sobraKg: null },
      { ...base, sobraKg: "" },
      { ...base, sobraKg: -1 },
      { ...base, sobraKg: "abc" },
      { ...base, dia: "2027-06-16" },
      { ...base, dia: "2027-02-30" },
      { ...base, dia: HOJE },
      { ...base, cochoPrecisa: "LIMPAR" },
      { ...base, cochoPrecisa: "CONSERTAR" },
      { ...base, cochoPrecisa: "QUEBRADO" },
    ];
    for (const e of casos) expect(app.validarLeitura(e), JSON.stringify(e)).toEqual(srv.validarLeitura(e));
  });

  it("leituraEhPontoMedido (sem kg, com desvio dentro/fora/borda, da fatia 4 sem desvio)", () => {
    for (const l of [
      { sobra_estimada_kg: null, escore: "ADEQUADO", acesso: "BOM", estrutura: "BOA" },
      { escore: "ADEQUADO" },
      { sobra_estimada_kg: 150, desvio_percentual: -26.753 },
      { sobra_estimada_kg: 400, desvio_percentual: 27.359 },
      { sobra_estimada_kg: 250, desvio_percentual: -5.108 },
      { sobra_estimada_kg: 342.9, desvio_percentual: 15 },
      { sobra_estimada_kg: 343, desvio_percentual: 15.022 },
      { sobra_estimada_kg: 280, desvio_percentual: null },
      { sobra_estimada_kg: 280 },
      { sobra_estimada_kg: "150", desvio_percentual: "-26.753" },
      null,
    ]) expect(app.leituraEhPontoMedido(l), JSON.stringify(l)).toBe(srv.leituraEhPontoMedido(l));
  });
});
