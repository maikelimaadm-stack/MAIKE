/**
 * D-PROD-440 (fatia 4 do cocho) — paridade das contas das PASSAGENS, do SALDO e do REAJUSTE.
 * D-PROD-441 (fatia 5): as medições só com a leitura fora da tolerância (`medicoesDasLeituras`).
 *
 * A tela (src/domain/suplementacao/{passagensDoCocho,saldoDoCocho,reajustePorMedicao}.js) mostra o
 * saldo e o nível; o servidor (backend/src/modules/suplementacaoEventos/, os mesmos nomes) grava as
 * passagens na movimentação, reajusta pela leitura e rateia no fechamento. As funções espelhadas
 * têm de dar o MESMO resultado nas duas versões (o servidor não importa de src/).
 */
import { describe, it, expect } from "vitest";
import * as appPassagens from "@/domain/suplementacao/passagensDoCocho";
import * as appSaldo from "@/domain/suplementacao/saldoDoCocho";
import * as appReajuste from "@/domain/suplementacao/reajustePorMedicao";

const srvPassagens = await import("../../backend/src/modules/suplementacaoEventos/passagensDoCocho.js");
const srvSaldo = await import("../../backend/src/modules/suplementacaoEventos/saldoDoCocho.js");
const srvReajuste = await import("../../backend/src/modules/suplementacaoEventos/reajustePorMedicao.js");

const D = { 0: "2027-06-01", 3: "2027-06-04", 5: "2027-06-06", 6: "2027-06-07", 7: "2027-06-08", 12: "2027-06-13" };
const linhaA = (extra = {}) => ({
  id: "linha-a", posicao_id: "pos-a", suplementacao_evento_id: "ev-1", data_lancamento: D[0],
  cabecas_na_area: 120, consumo_esperado_pv_lote_kg: 39.6, fator_consumo: 1, ...extra,
});
const BASE = { dia: D[0], kg: 420, origem: "abastecimento" };
const mud = (dia, posicao, delta, id, extra = {}) => ({ dia, posicao_id: posicao, delta, por: { tipo: "evento_rebanho", id }, ...extra });

/** Entradas da reconstrução: M1, M2 (leituras 280/220), M3, troca no mesmo cocho, pasto vazio 4 dias, linha antiga. */
const RECONSTRUCOES = {
  "M1": { mudancas: [mud(D[3], "pos-a", -120, "s"), mud(D[6], "pos-c", 100, "e")], medicoes: [BASE] },
  "M2 leitura 280": { mudancas: [mud(D[3], "pos-a", -120, "s"), mud(D[6], "pos-c", 100, "e")], medicoes: [BASE, { dia: D[5], kg: 280, origem: "leitura" }] },
  "M2 leitura 220": { mudancas: [mud(D[3], "pos-a", -120, "s"), mud(D[6], "pos-c", 100, "e")], medicoes: [BASE, { dia: D[5], kg: 220, origem: "leitura" }] },
  "M2 leitura 280 dentro (D-PROD-441)": { mudancas: [mud(D[3], "pos-a", -120, "s"), mud(D[6], "pos-c", 100, "e")], medicoes: [BASE, { dia: D[5], kg: 280, origem: "leitura", desvio_percentual: -5.048 }] },
  "M2 leitura 220 fora (D-PROD-441)": { mudancas: [mud(D[3], "pos-a", -120, "s"), mud(D[6], "pos-c", 100, "e")], medicoes: [BASE, { dia: D[5], kg: 220, origem: "leitura", desvio_percentual: -19.333 }] },
  "M3 saída parcial": { mudancas: [mud(D[3], "pos-a", -50, "s")], medicoes: [BASE] },
  "M4 teto (base 60)": { mudancas: [mud(D[3], "pos-a", -50, "s")], medicoes: [{ ...BASE, kg: 60 }] },
  "troca no mesmo cocho": { mudancas: [mud(D[3], "pos-a", -120, "t", { troca: true }), mud(D[3], "pos-a2", 120, "t", { troca: true })], medicoes: [BASE] },
  "pasto vazio 4 dias": { mudancas: [mud(D[3], "pos-a", -120, "s"), mud(D[7], "pos-c", 100, "e")], medicoes: [BASE] },
  "sai no dia em que entrou": { mudancas: [mud(D[6], "pos-c", 100, "e"), mud(D[6], "pos-c", -100, "s2")], medicoes: [BASE] },
  "mudança depois do fim fica fora": { mudancas: [mud(D[12], "pos-a", -120, "s")], medicoes: [BASE], fim: D[12] },
  "sem medição": { mudancas: [mud(D[3], "pos-a", -120, "s"), mud(D[6], "pos-c", 100, "e")], medicoes: [] },
};
const reconstruir = (mod, { mudancas, medicoes, fim = null }) =>
  mod.reconstruirPassagens({
    inicio: D[0], fim, linhasDoLancamento: [linhaA()], mudancas, esperados: { "pos-c": 0.3, "pos-a2": 0.33 }, fatores: { "pos-c": 1 }, medicoes,
  });
/** As passagens (do app) usadas nas contas de saldo/reajuste. */
const PASSAGENS = Object.fromEntries(Object.entries(RECONSTRUCOES).map(([nome, e]) => [nome, reconstruir(appPassagens, e).passagens]));

describe("passagensDoCocho — o app e o servidor dão o mesmo resultado", () => {
  it("linhaDoServidor e linhasParaContar (saída parcial, cancelada, ciclo antigo)", () => {
    const lanc = { id: "l1", suplementacao_evento_id: "ev", posicao_id: "p", cabecas_na_area: 120, consumo_esperado_pv_lote_kg: 39.6, passagem_chave: "l:l1", passagem_de: D[0], passagem_cabecas: 70, animal_dias_periodo: 840, consumo_por_cabeca_dia_kg: 0.275, consumo_total_lote_periodo_kg: 231 };
    const saiu = { id: "s1", suplementacao_evento_id: "ev", posicao_id: "p", cabecas_na_area: 50, consumo_esperado_pv_lote_kg: 16.5, passagem_chave: "l:l1|s:x", passagem_de: D[0], passagem_cabecas: 50, animal_dias_periodo: 150, consumo_por_cabeca_dia_kg: 0.33, consumo_total_lote_periodo_kg: 49.5 };
    const velha = { id: "v1", suplementacao_evento_id: "ev-velho", lote_id: "x", cabecas_na_area: 30 };
    for (const linhas of [[saiu, lanc], [lanc], [{ ...saiu, situacao: "cancelado" }, lanc, velha], [velha], [], null]) {
      expect(appPassagens.linhasParaContar(linhas), JSON.stringify(linhas)).toEqual(srvPassagens.linhasParaContar(linhas));
    }
    for (const l of [lanc, saiu, velha, { id: " a ", passagem_chave: "l:a" }, null]) expect(appPassagens.linhaDoServidor(l)).toBe(srvPassagens.linhaDoServidor(l));
  });

  it("exporta as mesmas funções e constantes", () => {
    expect(Object.keys(srvPassagens).sort()).toEqual(Object.keys(appPassagens).sort());
    expect(appPassagens.FIM_PASSAGEM).toEqual(srvPassagens.FIM_PASSAGEM);
    expect(appPassagens.ORIGEM_MEDICAO).toEqual(srvPassagens.ORIGEM_MEDICAO);
  });

  it("diasDaPassagem", () => {
    for (const e of [
      { de: D[0], ate: D[3] }, { de: D[6], ate: null, fimCiclo: D[12] }, { de: D[0], ate: D[12], fimCiclo: D[6] },
      { de: D[6], ate: D[3] }, { de: "x" }, { de: D[0] }, { de: "2027-02-30", ate: D[3] }, { de: "2027-06-01T10:00:00Z", ate: D[3] },
    ]) expect(appPassagens.diasDaPassagem(e), JSON.stringify(e)).toBe(srvPassagens.diasDaPassagem(e));
  });

  it("esperadoPorCabecaDaLinha e passagemDaLinha (nova e antiga, aberta e fechada)", () => {
    const linhas = [
      linhaA(), linhaA({ fator_consumo: null, consumo_total_lote_periodo_kg: 330 }), { cabecas_na_area: 0, consumo_esperado_pv_lote_kg: 39.6 }, {},
      linhaA({
        passagem_de: D[3], passagem_ate: D[6], passagem_cabecas: 50, passagem_esperado_cab_dia_kg: 0.33, passagem_fator: "0.9500",
        passagem_estimada: true, passagem_fim: "saiu", passagem_consumo_kg: 49.5, passagem_comecou_saldo_estimado: true, passagem_saldo_inicial_kg: 301.2,
        passagem_reajuste: { de_kg: 118.8, para_kg: 200, diferenca_kg: 81.2, dia: D[5], por: "leitura", ref_id: "l1" },
        passagem_aberta_por: { tipo: "evento_rebanho", id: "e1" }, passagem_fechada_por: { tipo: "evento_rebanho", id: "e2" }, passagem_chave: "e:pos-a:x",
      }),
    ];
    const eventos = [{ data_lancamento: D[0], dias_periodo: null }, { data_lancamento: D[0], dias_periodo: 12 }, null];
    for (const l of linhas) {
      expect(appPassagens.esperadoPorCabecaDaLinha(l)).toEqual(srvPassagens.esperadoPorCabecaDaLinha(l));
      for (const ev of eventos) expect(appPassagens.passagemDaLinha(l, ev)).toEqual(srvPassagens.passagemDaLinha(l, ev));
    }
  });

  it("esperadoDoGrupoKgDia", () => {
    const regras = [{ categoria_manejo_id: "bez", consome: false }, { categoria_manejo_id: "vaca", consome: true, percentual_pv: 0.15, g_cab_dia: 250 }];
    for (const e of [
      { formulacao: { base_consumo: "PV", percentual_pv_padrao: 0.1 }, cabecas: 120, pesoKg: 330 },
      { formulacao: { base_consumo: "G_CAB_DIA", consumo_objetivo_g_cab_dia: "300" }, cabecas: 100 },
      { formulacao: { base_consumo: "PV", percentual_pv_padrao: 0.1, regras }, categoriaManejoId: "bez", cabecas: 40, pesoKg: 150 },
      { formulacao: { base_consumo: "PV", percentual_pv_padrao: 0.1, regras }, categoriaManejoId: "vaca", cabecas: 40, pesoKg: 450 },
      { formulacao: { base_consumo: "G_CAB_DIA", consumo_objetivo_g_cab_dia: 300, regras }, categoriaManejoId: "vaca", cabecas: 40 },
      { formulacao: { base_consumo: "PV", percentual_pv_padrao: 0.1 }, cabecas: 40, pesoKg: null },
      { formulacao: null, cabecas: 40, pesoKg: 300 },
    ]) expect(appPassagens.esperadoDoGrupoKgDia(e), JSON.stringify(e)).toEqual(srvPassagens.esperadoDoGrupoKgDia(e));
  });

  it("consumoEstimadoDaSaida (M3 49,5; M4 20; sem saldo; saldo negativo; fator inválido)", () => {
    for (const e of [
      { cabecasSaindo: 120, esperadoCabDiaKg: 0.33, fator: 1, dias: 3, saldoDisponivelKg: 420 },
      { cabecasSaindo: 50, esperadoCabDiaKg: 0.33, fator: 1, dias: 3, saldoDisponivelKg: 420 },
      { cabecasSaindo: 50, esperadoCabDiaKg: 0.33, fator: 1, dias: 3, saldoDisponivelKg: 20 },
      { cabecasSaindo: 50, esperadoCabDiaKg: 0.33, fator: 0.8, dias: 3 },
      { cabecasSaindo: 50, esperadoCabDiaKg: 0.33, fator: -1, dias: 3, saldoDisponivelKg: -5 },
      { cabecasSaindo: "50", esperadoCabDiaKg: "0.33", fator: "1.0348", dias: "3", saldoDisponivelKg: "" },
    ]) expect(appPassagens.consumoEstimadoDaSaida(e), JSON.stringify(e)).toEqual(srvPassagens.consumoEstimadoDaSaida(e));
  });

  it("aplicarSaida e aplicarEntrada", () => {
    const abertura = [appPassagens.passagemDaLinha(linhaA(), { data_lancamento: D[0] })];
    for (const e of [
      { posicaoId: "pos-a", cabecas: 120, dia: D[3], fator: 1, saldoDisponivelKg: 420 },
      { posicaoId: "pos-a", cabecas: 50, dia: D[3], fator: 1, saldoDisponivelKg: 420 },
      { posicaoId: "pos-a", cabecas: 50, dia: D[3], fator: 1, saldoDisponivelKg: 20 },
      { posicaoId: "pos-a", cabecas: 120, dia: D[3], troca: true },
      { posicaoId: "pos-a", cabecas: 120, dia: D[0] },
      { posicaoId: "pos-x", cabecas: 10, dia: D[3] },
    ]) expect(appPassagens.aplicarSaida({ passagens: abertura, ...e }), JSON.stringify(e)).toEqual(srvPassagens.aplicarSaida({ passagens: abertura, ...e }));
    for (const e of [
      { posicaoId: "pos-c", cabecas: 100, dia: D[6], esperadoCabDiaKg: 0.3, fator: 1, saldoKg: 301.2, saldoMedido: false },
      { posicaoId: "pos-c", cabecas: 100, dia: D[6], esperadoCabDiaKg: 0.3, fator: 1, saldoKg: 220, saldoMedido: true },
      { posicaoId: "pos-a2", cabecas: 120, dia: D[3], esperadoCabDiaKg: 0.33, troca: true },
      { posicaoId: "", cabecas: 100, dia: D[6] },
    ]) expect(appPassagens.aplicarEntrada({ passagens: abertura, ...e }), JSON.stringify(e)).toEqual(srvPassagens.aplicarEntrada({ passagens: abertura, ...e }));
  });

  for (const [nome, e] of Object.entries(RECONSTRUCOES)) {
    it(`reconstruirPassagens: ${nome}`, () => {
      expect(reconstruir(appPassagens, e)).toEqual(reconstruir(srvPassagens, e));
      // Idempotente: com as anteriores iguais, não mudou.
      const primeira = reconstruir(appPassagens, e).passagens;
      const comAnteriores = (mod) => mod.reconstruirPassagens({
        inicio: D[0], fim: e.fim ?? null, linhasDoLancamento: [linhaA()], mudancas: e.mudancas, esperados: { "pos-c": 0.3, "pos-a2": 0.33 },
        fatores: { "pos-c": 1 }, medicoes: e.medicoes, anteriores: primeira,
      });
      expect(comAnteriores(appPassagens)).toEqual(comAnteriores(srvPassagens));
      expect(comAnteriores(srvPassagens).mudou).toBe(false);
    });
  }

  it("medicoesDasLeituras (D-PROD-441: só a leitura fora da tolerância é ponto medido)", () => {
    const leituras = [
      { dia: D[3], sobra_estimada_kg: 150, desvio_percentual: -26.753 },
      { dia: D[3], sobra_estimada_kg: 250, desvio_percentual: -5.108 },
      { dia: D[5], sobra_estimada_kg: 120, desvio_percentual: null },
      { dia: D[6], sobra_estimada_kg: 300, desvio_percentual: 15 },
      { dia: D[7], sobra_estimada_kg: null, desvio_percentual: 40 },
    ];
    for (const l of [leituras, [], null, [{ dia: D[3], sobra_estimada_kg: "60", desvio_percentual: "-15.001" }]]) {
      expect(appPassagens.medicoesDasLeituras(l), JSON.stringify(l)).toEqual(srvPassagens.medicoesDasLeituras(l));
    }
  });

  it("camposDaPassagem, baseDoEvento, fimDoCiclo, diaSeguinte, diasEntreDias", () => {
    for (const p of PASSAGENS.M1) expect(appPassagens.camposDaPassagem(p)).toEqual(srvPassagens.camposDaPassagem(p));
    for (const ev of [
      { quantidade_total_kg: 400, sobra_kg: 20 }, { quantidade_total_kg: 400, sobra_kg: 20, dias_periodo: 12 },
      { base_ciclo_kg: "420", dias_periodo: 12 }, { quantidade_total_kg: null }, null,
    ]) expect(appPassagens.baseDoEvento(ev)).toEqual(srvPassagens.baseDoEvento(ev));
    for (const ev of [{ data_lancamento: D[0], dias_periodo: 12 }, { data_lancamento: D[0] }, {}]) {
      expect(appPassagens.fimDoCiclo(ev)).toEqual(srvPassagens.fimDoCiclo(ev));
    }
    expect(appPassagens.diaSeguinte("2027-06-30")).toBe(srvPassagens.diaSeguinte("2027-06-30"));
    expect(appPassagens.diasEntreDias(D[0], D[12])).toBe(srvPassagens.diasEntreDias(D[0], D[12]));
  });
});

describe("saldoDoCocho — o app e o servidor dão o mesmo resultado", () => {
  it("exporta as mesmas funções e constantes do app (o servidor pode ter mais)", () => {
    for (const nome of Object.keys(appSaldo)) expect(typeof srvSaldo[nome], nome).toBe(typeof appSaldo[nome]);
    expect(appSaldo.DIAS_PASTO_VAZIO_LIMITE).toBe(srvSaldo.DIAS_PASTO_VAZIO_LIMITE);
  });

  for (const [nome, passagens] of Object.entries(PASSAGENS)) {
    it(`ritmo, trechos, saldo, presença e rateio: ${nome}`, () => {
      for (const dia of [D[0], "2027-06-03", D[3], D[5], D[6], D[7], "x"]) {
        expect(appSaldo.ritmoNoDia(passagens, dia), dia).toBe(srvSaldo.ritmoNoDia(passagens, dia));
        for (const pontoMedido of [null, { dia: D[5], kg: 220 }]) {
          const e = { baseKg: 420, pontoMedido, passagens, dia };
          expect(appSaldo.saldoEstimadoNoDia(e)).toEqual(srvSaldo.saldoEstimadoNoDia(e));
        }
      }
      const exceto = { baseKg: 420, passagens, dia: D[3], excetoPassagem: "linha-a" };
      expect(appSaldo.saldoEstimadoNoDia(exceto)).toEqual(srvSaldo.saldoEstimadoNoDia(exceto));
      for (const fim of [D[12], null]) {
        expect(appSaldo.trechosDeRitmo({ passagens, inicio: D[0], fim })).toEqual(srvSaldo.trechosDeRitmo({ passagens, inicio: D[0], fim }));
      }
      for (const vazioDias of [0, 2]) {
        const e = { passagens, inicio: D[0], fim: D[12], vazioDias };
        expect(appSaldo.presencaNoCiclo(e)).toEqual(srvSaldo.presencaNoCiclo(e));
        for (const sobraMedidaKg of [90, 0, 500]) {
          const r = { baseKg: 420, sobraMedidaKg, passagens, inicio: D[0], fim: D[12], vazioDias };
          expect(appSaldo.ratearCicloPelasPassagens(r)).toEqual(srvSaldo.ratearCicloPelasPassagens(r));
          // O divisor do g/cab/dia, do %PV e do custo por cabeça/dia, e as duas contas.
          for (const evento of [{}, { cabecas_nao_consomem: 5 }]) {
            const a = { rateio: appSaldo.ratearCicloPelasPassagens(r), evento };
            const animalDias = appSaldo.animalDiasDeConsumo(a);
            expect(animalDias).toBe(srvSaldo.animalDiasDeConsumo(a));
            if (animalDias === null) continue;
            for (const pesoMedioKg of [330.27, null]) {
              const c = { consumoKg: a.rateio.consumoCicloKg, animalDias, pesoMedioKg };
              expect(appSaldo.consumoPorAnimalDia(c)).toEqual(srvSaldo.consumoPorAnimalDia(c));
            }
          }
        }
      }
    });
  }

  it("os campos gravados na linha (passagem_*) leem igual ao normalizado", () => {
    const gravadas = PASSAGENS.M1.map((p) => ({ id: p.id, posicao_id: p.posicaoId, ...appPassagens.camposDaPassagem(p) }));
    const r = { baseKg: 420, sobraMedidaKg: 90, passagens: gravadas, inicio: D[0], fim: D[12] };
    expect(appSaldo.ratearCicloPelasPassagens(r)).toEqual(srvSaldo.ratearCicloPelasPassagens(r));
    for (const l of [...gravadas, { passagem_de: null }, { passagem_de: D[0], situacao: "cancelado" }, null]) {
      expect(appSaldo.linhaTemPassagem(l)).toBe(srvSaldo.linhaTemPassagem(l));
    }
  });

  it("saldoDoNivel", () => {
    const trechos = [{ de: D[0], ritmo_kg_dia: 39.6 }, { de: D[3], ritmo_kg_dia: 0 }, { de: D[6], ritmo_kg_dia: 30 }];
    const eventos = [
      { data_lancamento: D[0], quantidade_total_kg: 420, sobra_kg: 0, ritmo_trechos: trechos },
      { data_lancamento: D[0], quantidade_total_kg: 400, sobra_kg: 20, ritmo_trechos: trechos, saldo_ponto: { dia: D[5], kg: 220, origem: "leitura" } },
      { data_lancamento: D[0], quantidade_total_kg: 420, sobra_kg: 0 },
      { data_lancamento: D[0], quantidade_total_kg: 420, ritmo_trechos: [] },
      null,
    ];
    for (const evento of eventos) {
      for (const hoje of [D[0], D[5], D[6], D[12], "2027-07-30"]) {
        expect(appSaldo.saldoDoNivel({ evento, hoje }), `${hoje} ${JSON.stringify(evento)}`).toEqual(srvSaldo.saldoDoNivel({ evento, hoje }));
      }
    }
  });
});

describe("reajustePorMedicao — o app e o servidor dão o mesmo resultado", () => {
  it("exporta as mesmas funções e constantes", () => {
    expect(Object.keys(srvReajuste).sort()).toEqual(Object.keys(appReajuste).sort());
    expect(appReajuste.TOLERANCIA_REAJUSTE).toBe(srvReajuste.TOLERANCIA_REAJUSTE);
  });

  it("medicaoNoPastoVazio (o mesmo alvo nas duas versões)", () => {
    for (const [nome, passagens] of Object.entries(PASSAGENS)) {
      for (const dia of [D[0], D[3], D[5], D[6], D[7], D[12]]) {
        const a = appReajuste.medicaoNoPastoVazio({ passagens, dia });
        const s = srvReajuste.medicaoNoPastoVazio({ passagens, dia });
        expect(a.elegivel, `${nome} ${dia}`).toBe(s.elegivel);
        expect(a.alvos.map((p) => p.chave), `${nome} ${dia}`).toEqual(s.alvos.map((p) => p.chave));
      }
    }
  });

  it("reajusteDaPassagem e foraDaTolerancia (M2: 280 mantém; 220 → 200)", () => {
    for (const e of [
      { baseKg: 420, pontoMedidoKg: null, sobraMedidaKg: 280, saldoEstimadoKg: 301.2, outrosFechadosKg: 0, consumoEstimadoKg: 118.8 },
      { baseKg: 420, pontoMedidoKg: null, sobraMedidaKg: 220, saldoEstimadoKg: 301.2, outrosFechadosKg: 0, consumoEstimadoKg: 118.8 },
      { baseKg: 420, pontoMedidoKg: 300, sobraMedidaKg: 150, saldoEstimadoKg: 240, outrosFechadosKg: 20, consumoEstimadoKg: 60 },
      { baseKg: 420, sobraMedidaKg: 238.2, saldoEstimadoKg: 301.2, consumoEstimadoKg: 118.8 },
      { baseKg: 0, sobraMedidaKg: 10, saldoEstimadoKg: 50, consumoEstimadoKg: 5 },
      { baseKg: "420", sobraMedidaKg: "500", saldoEstimadoKg: "301.2", consumoEstimadoKg: "118.8" },
    ]) {
      expect(appReajuste.reajusteDaPassagem(e), JSON.stringify(e)).toEqual(srvReajuste.reajusteDaPassagem(e));
      expect(appReajuste.foraDaTolerancia(e), JSON.stringify(e)).toEqual(srvReajuste.foraDaTolerancia(e));
    }
  });

  it("dividirReajuste, relacaoDaPassagem e diasDaPassagemReajustada", () => {
    const a = PASSAGENS.M1.find((p) => p.posicaoId === "pos-a");
    const outra = { ...a, chave: "outra", de: "2027-06-02", cabecas: 40, esperadoCabDiaKg: 0.5, consumoKg: 40 };
    for (const [alvos, consumoNovoKg] of [[[a], 200], [[a, outra], 250], [[a, outra], 100], [[], 50], [[{ ...a, esperadoCabDiaKg: null }, { ...outra, esperadoCabDiaKg: null }], 180]]) {
      const norm = (r) => r.map((x) => ({ ...x, alvo: x.alvo?.chave }));
      expect(norm(appReajuste.dividirReajuste({ alvos, consumoNovoKg }))).toEqual(norm(srvReajuste.dividirReajuste({ alvos, consumoNovoKg })));
    }
    for (const p of [...PASSAGENS.M1, null]) {
      expect(appReajuste.relacaoDaPassagem({ consumoKg: 200, passagem: p })).toBe(srvReajuste.relacaoDaPassagem({ consumoKg: 200, passagem: p }));
      expect(appReajuste.diasDaPassagemReajustada(p)).toBe(srvReajuste.diasDaPassagemReajustada(p));
    }
  });
});
