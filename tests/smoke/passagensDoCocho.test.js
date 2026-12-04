/**
 * D-PROD-440 — cocho, fatia 4: as PASSAGENS do cocho, o saldo que fica aberto e o reajuste pela
 * medição no pasto vazio (módulos puros do app).
 *
 * Os números saem dos exemplos da missão e têm de bater EXATAMENTE:
 *  C4-M1  base 420; A (39,6 kg/dia, fator 1) sai no dia 3 → A = 118,8 (estimado), saldo 301,2;
 *         dias 3–6 sem gado (ritmo 0, nível parado); dia 6 entra C (30 kg/dia) com 301,2 (começou com
 *         saldo estimado); dia 12 abastece, sobra medida 90 → C = 211,2; rel 330 ÷ 298,8 = 1,1044;
 *         9 dias de consumo; só C aprende: α = 0,5 × 6/9 → fator 1,0348
 *  C4-M2  leitura no dia 5 (pasto vazio): 280 → mantém (|21,2| ≤ 63); 220 → A = 200 (+81,2), C entra com 220
 *  C4-M3  120 cab (39,6 kg/dia), 50 saem no dia 3 → passagem dos 50 = 49,5; os 70 continuam
 *  C4-M4  teto: saldo 20, a saída daria 49,5 → fecha 20
 *  C5-P  D-PROD-441 (fatia 5): só a leitura FORA da tolerância é ponto medido (a de dentro não entra
 *         nas medições; a da fatia 4, sem desvio gravado, continua ponto)
 *  C4-R1..R6 recusas e bordas: quem saiu não aprende; pasto vazio > 3 dias sem leitura na chegada →
 *         ninguém aprende; troca dentro do mesmo cocho não fecha estimada (decisão 5); o dia da
 *         movimentação conta no destino; linha antiga sem `passagem_de` é normalizada
 *
 * As contas da fatia 2 (dias de consumo, α, aprender, limitar a relação) já têm teste em
 * contasDoCocho.test.js: aqui elas só entram encadeadas com as passagens.
 */
import { describe, it, expect } from "vitest";
import {
  FIM_PASSAGEM,
  diasDaPassagem,
  passagemDaLinha,
  esperadoPorCabecaDaLinha,
  esperadoDoGrupoKgDia,
  consumoEstimadoDaSaida,
  aplicarSaida,
  aplicarEntrada,
  reconstruirPassagens,
  medicoesDasLeituras,
} from "@/domain/suplementacao/passagensDoCocho";
import {
  ritmoNoDia,
  trechosDeRitmo,
  saldoEstimadoNoDia,
  presencaNoCiclo,
  ratearCicloPelasPassagens,
  saldoDoNivel,
  linhaTemPassagem,
} from "@/domain/suplementacao/saldoDoCocho";
import { TOLERANCIA_REAJUSTE, medicaoNoPastoVazio, reajusteDaPassagem, relacaoDaPassagem } from "@/domain/suplementacao/reajustePorMedicao";
import { aprenderFatoresDoFechamento, podeAprender } from "@/domain/suplementacao/contasDoCocho";

/** Dia 0 do ciclo e os dias da missão. */
const D = { 0: "2027-06-01", 3: "2027-06-04", 4: "2027-06-05", 5: "2027-06-06", 6: "2027-06-07", 7: "2027-06-08", 12: "2027-06-13" };
const EVENTO = "ev-1";
/** A: 120 cab × 0,33 kg/cab/dia = 39,6 kg/dia; C: 100 cab × 0,30 = 30 kg/dia. */
const linhaA = (extra = {}) => ({
  id: "linha-a", posicao_id: "pos-a", suplementacao_evento_id: EVENTO, data_lancamento: D[0],
  cabecas_na_area: 120, consumo_esperado_pv_lote_kg: 39.6, fator_consumo: 1, ...extra,
});
const BASE = { dia: D[0], kg: 420, origem: "abastecimento" };
const sai = (dia, posicao, delta, id) => ({ dia, posicao_id: posicao, delta, por: { tipo: "evento_rebanho", id } });

/** M1 pela reconstrução (como o servidor monta): A sai no dia 3, C entra no dia 6. */
const passagensM1 = (medicoes = [BASE], diaEntrada = D[6]) =>
  reconstruirPassagens({
    inicio: D[0],
    linhasDoLancamento: [linhaA()],
    mudancas: [sai(D[3], "pos-a", -120, "mov-saida"), sai(diaEntrada, "pos-c", 100, "mov-entrada")],
    esperados: { "pos-c": 0.3 },
    fatores: { "pos-c": 1 },
    medicoes,
  }).passagens;
const de = (passagens, posicao) => passagens.filter((p) => p.posicaoId === posicao);

describe("D-PROD-440 — C4-M1 o grupo sai, o pasto fica vazio e outro entra", () => {
  it("C4-M1a A sai inteiro no dia 3 → 118,8 kg estimado; saldo 301,2", () => {
    expect(diasDaPassagem({ de: D[0], ate: D[3] })).toBe(3);
    expect(esperadoPorCabecaDaLinha(linhaA())).toBe(0.33);
    expect(consumoEstimadoDaSaida({ cabecasSaindo: 120, esperadoCabDiaKg: 0.33, fator: 1, dias: 3, saldoDisponivelKg: 420 }))
      .toEqual({ consumoKg: 118.8, limitadoPeloSaldo: false });

    const abertura = [passagemDaLinha(linhaA(), { data_lancamento: D[0], dias_periodo: null })];
    const r = aplicarSaida({ passagens: abertura, posicaoId: "pos-a", cabecas: 120, dia: D[3], fator: 1, saldoDisponivelKg: 420 });
    expect(r.fechadas).toHaveLength(1);
    const a = r.fechadas[0];
    expect([a.de, a.ate, a.cabecas, a.consumoKg, a.estimada, a.fim, a.limitadoPeloSaldo]).toEqual([D[0], D[3], 120, 118.8, true, "saiu", false]);
    // A passagem inteira fecha: não sobra passagem aberta de A.
    expect(r.passagens.filter((p) => p.ate === null)).toHaveLength(0);

    expect(saldoEstimadoNoDia({ baseKg: 420, passagens: r.passagens, dia: D[3] })).toEqual({ saldoKg: 301.2, pastoVazio: true });
  });

  it("C4-M1b dias 3–6 sem gado: ritmo 0 e o nível parado em 301,2", () => {
    const passagens = passagensM1();
    for (const dia of [D[3], D[4], D[5]]) {
      expect(ritmoNoDia(passagens, dia), dia).toBe(0);
      expect(saldoEstimadoNoDia({ baseKg: 420, passagens, dia }), dia).toEqual({ saldoKg: 301.2, pastoVazio: true });
    }
    const trechos = trechosDeRitmo({ passagens, inicio: D[0], fim: D[12] });
    expect(trechos).toEqual([
      { de: D[0], ritmoKgDia: 39.6 },
      { de: D[3], ritmoKgDia: 0 },
      { de: D[6], ritmoKgDia: 30 },
    ]);
    // O nível do evento aberto, pelos trechos gravados (ritmo_trechos).
    const evento = {
      data_lancamento: D[0], quantidade_total_kg: 420, sobra_kg: 0,
      ritmo_trechos: trechos.map((t) => ({ de: t.de, ritmo_kg_dia: t.ritmoKgDia })),
    };
    expect(saldoDoNivel({ evento, hoje: D[5] })).toEqual({ saldoKg: 301.2, ritmoKgDia: 0, parado: true, baseKg: 420 });
    expect(saldoDoNivel({ evento, hoje: D[6] })).toEqual({ saldoKg: 301.2, ritmoKgDia: 30, parado: false, baseKg: 420 });
    expect(saldoDoNivel({ evento, hoje: D[7] })?.saldoKg).toBe(271.2);
  });

  it("C4-M1c no dia 6 entra C (30 kg/dia, fator 1) com 301,2 — começou com saldo estimado", () => {
    const passagens = passagensM1();
    const [a] = de(passagens, "pos-a");
    const [c] = de(passagens, "pos-c");
    expect([a.ate, a.consumoKg, a.estimada, a.fim]).toEqual([D[3], 118.8, true, "saiu"]);
    expect([c.de, c.ate, c.cabecas, c.esperadoKgDia, c.fator]).toEqual([D[6], null, 100, 30, 1]);
    expect(c.saldoInicialKg).toBe(301.2);
    expect(c.comecouSaldoEstimado).toBe(true);
    // A mesma entrada pela função direta.
    const direto = aplicarEntrada({
      passagens: passagens.filter((p) => p.posicaoId === "pos-a"), posicaoId: "pos-c", cabecas: 100, dia: D[6],
      esperadoCabDiaKg: 0.3, fator: 1, saldoKg: 301.2, saldoMedido: false,
    });
    expect([direto.aberta?.saldoInicialKg, direto.aberta?.comecouSaldoEstimado, direto.aberta?.esperadoKgDia]).toEqual([301.2, true, 30]);
  });

  it("C4-M1d dia 12, sobra medida 90 → C = 211,2; rel 1,1044; 9 dias de consumo; só C aprende → 1,0348", () => {
    const passagens = passagensM1();
    const presenca = presencaNoCiclo({ passagens, inicio: D[0], fim: D[12] });
    expect(presenca.diasPeriodo).toBe(12);
    expect(presenca.diasSemGrupo).toBe(3);
    expect(presenca.diasConsumo).toBe(9);
    expect(presenca.diasPastoVazio).toBe(3);
    expect(presenca.diasPresentePorPosicao).toEqual({ "pos-a": 3, "pos-c": 6 });

    const rateio = ratearCicloPelasPassagens({ baseKg: 420, sobraMedidaKg: 90, passagens, inicio: D[0], fim: D[12] });
    expect(rateio.consumoCicloKg).toBe(330);
    expect(rateio.esperadoPeriodoKg).toBe(298.8);
    expect(rateio.diasConsumo).toBe(9);
    expect(Number(rateio.relacao.toFixed(4))).toBe(1.1044);
    const linhaDe = (pos) => rateio.linhas.find((l) => l.posicaoId === pos);
    expect([linhaDe("pos-a").consumoKg, linhaDe("pos-a").estimada, linhaDe("pos-a").dias]).toEqual([118.8, true, 3]);
    expect([linhaDe("pos-c").consumoKg, linhaDe("pos-c").estimada, linhaDe("pos-c").dias]).toEqual([211.2, false, 6]);

    // Aprendizado da fatia 2 com a presença das passagens: 3 dias sem gado não passa do limite.
    expect(podeAprender({ relacao: rateio.relacao, diasPastoVazio: presenca.diasPastoVazio, leituraNaChegada: presenca.leituraNaChegada }))
      .toEqual({ pode: true, motivo: null });
    const aprendidos = aprenderFatoresDoFechamento({
      grupos: ["pos-a", "pos-c"].map((id) => ({
        id, fator: 1, diasPresente: presenca.diasPresentePorPosicao[id],
        presenteNoFechamento: de(passagens, id).some((p) => p.ate === null),
      })),
      relacao: rateio.relacao,
      diasConsumo: presenca.diasConsumo,
      diasPastoVazio: presenca.diasPastoVazio,
      leituraNaChegada: presenca.leituraNaChegada,
    });
    expect(aprendidos).toEqual([
      { id: "pos-a", fatorAntes: 1, fatorNovo: 1, aprendeu: false, motivo: "saiu_antes" },
      { id: "pos-c", fatorAntes: 1, fatorNovo: 1.0348, aprendeu: true, motivo: null },
    ]);
  });
});

describe("D-PROD-440 — C4-M2 medição no pasto vazio (dia 5)", () => {
  it("C4-M2a 280 kg: |280 − 301,2| = 21,2 ≤ 63 (15% de 420) → mantém o estimado; C entra com 280 medido", () => {
    expect(TOLERANCIA_REAJUSTE).toBe(0.15);
    const passagens = passagensM1([BASE, { dia: D[5], kg: 280, origem: "leitura" }]);
    const alvo = medicaoNoPastoVazio({ passagens, dia: D[5] });
    expect(alvo.elegivel).toBe(true);
    expect(alvo.alvos.map((p) => p.posicaoId)).toEqual(["pos-a"]);

    const r = reajusteDaPassagem({ baseKg: 420, pontoMedidoKg: null, sobraMedidaKg: 280, saldoEstimadoKg: 301.2, outrosFechadosKg: 0, consumoEstimadoKg: 118.8 });
    expect(r.reajusta).toBe(false);
    expect(r.limiteKg).toBe(63);
    // C entra com o saldo medido (houve medição e ninguém comeu desde ela).
    const [c] = de(passagens, "pos-c");
    expect([c.saldoInicialKg, c.comecouSaldoEstimado]).toEqual([280, false]);
  });

  it("C4-M2b 220 kg: 81,2 > 63 → A reajustado para 200 (+81,2); C entra com 220", () => {
    const passagens = passagensM1([BASE, { dia: D[5], kg: 220, origem: "leitura" }]);
    const r = reajusteDaPassagem({ baseKg: 420, pontoMedidoKg: null, sobraMedidaKg: 220, saldoEstimadoKg: 301.2, outrosFechadosKg: 0, consumoEstimadoKg: 118.8 });
    expect(r).toMatchObject({ reajusta: true, consumoNovoKg: 200, diferencaKg: 81.2, limiteKg: 63 });
    const [c] = de(passagens, "pos-c");
    expect([c.saldoInicialKg, c.comecouSaldoEstimado]).toEqual([220, false]);
    // A relação que A ensinaria (decisão 3: só se a posição de origem ainda tiver cabeças): 200 ÷ 118,8.
    const [a] = de(passagens, "pos-a");
    expect(relacaoDaPassagem({ consumoKg: r.consumoNovoKg, passagem: a })).toBe(1.683502);
    // Com A reajustado, o fechamento dá a C o resto: 420 − 90 − 200 = 130.
    const ajustadas = passagens.map((p) => (p.posicaoId === "pos-a" ? { ...p, consumoKg: r.consumoNovoKg } : p));
    const rateio = ratearCicloPelasPassagens({ baseKg: 420, sobraMedidaKg: 90, passagens: ajustadas, inicio: D[0], fim: D[12] });
    expect(rateio.linhas.find((l) => l.posicaoId === "pos-a")?.consumoKg).toBe(200);
    expect(rateio.linhas.find((l) => l.posicaoId === "pos-c")?.consumoKg).toBe(130);
  });

  it("C4-M2c a medição depois que o gado novo entrou não é no pasto vazio", () => {
    const passagens = passagensM1();
    expect(medicaoNoPastoVazio({ passagens, dia: D[7] }).elegivel).toBe(false);
    // E antes de alguém sair também não (A ainda está no pasto).
    expect(medicaoNoPastoVazio({ passagens, dia: "2027-06-03" }).elegivel).toBe(false);
  });
});

describe("D-PROD-440 — C4-M3/M4 saída parcial e teto", () => {
  it("C4-M3 120 cab, 50 saem no dia 3 → passagem dos 50 = 49,5 kg; os 70 continuam (mesmo início)", () => {
    expect(consumoEstimadoDaSaida({ cabecasSaindo: 50, esperadoCabDiaKg: 0.33, fator: 1, dias: 3, saldoDisponivelKg: 420 }).consumoKg).toBe(49.5);
    const abertura = [passagemDaLinha(linhaA(), { data_lancamento: D[0] })];
    const r = aplicarSaida({ passagens: abertura, posicaoId: "pos-a", cabecas: 50, dia: D[3], fator: 1, saldoDisponivelKg: 420 });
    expect(r.fechadas).toHaveLength(1);
    expect([r.fechadas[0].cabecas, r.fechadas[0].consumoKg, r.fechadas[0].estimada, r.fechadas[0].fim, r.fechadas[0].ate])
      .toEqual([50, 49.5, true, "saiu", D[3]]);
    const abertas = r.passagens.filter((p) => p.ate === null);
    expect(abertas).toHaveLength(1);
    expect([abertas[0].cabecas, abertas[0].de, abertas[0].esperadoKgDia]).toEqual([70, D[0], 23.1]);
    expect(ritmoNoDia(r.passagens, "2027-06-03")).toBe(39.6);
    expect(ritmoNoDia(r.passagens, D[3])).toBe(23.1);
  });

  it("C4-M4 saldo estimado 20, a saída daria 49,5 → fecha 20 (limitada pelo saldo)", () => {
    expect(consumoEstimadoDaSaida({ cabecasSaindo: 50, esperadoCabDiaKg: 0.33, fator: 1, dias: 3, saldoDisponivelKg: 20 }))
      .toEqual({ consumoKg: 20, limitadoPeloSaldo: true });
    const abertura = [passagemDaLinha(linhaA(), { data_lancamento: D[0] })];
    const r = aplicarSaida({ passagens: abertura, posicaoId: "pos-a", cabecas: 50, dia: D[3], fator: 1, saldoDisponivelKg: 20 });
    expect([r.fechadas[0].consumoKg, r.fechadas[0].limitadoPeloSaldo]).toEqual([20, true]);
  });
});

describe("D-PROD-440 — recusas e bordas", () => {
  it("C4-R1 quem saiu não aprende (nem com o ciclo inteiro dando rel)", () => {
    // Já coberto no M1d pelo motivo 'saiu_antes'; aqui pela presença: quem saiu não está no fechamento.
    const passagens = passagensM1();
    expect(de(passagens, "pos-a").every((p) => p.ate !== null)).toBe(true);
    expect(de(passagens, "pos-c").some((p) => p.ate === null)).toBe(true);
  });

  it("C4-R2 pasto vazio 4 dias sem leitura na chegada → ninguém aprende; com leitura na chegada, aprende", () => {
    const semLeitura = passagensM1([BASE], D[7]);
    const p1 = presencaNoCiclo({ passagens: semLeitura, inicio: D[0], fim: D[12] });
    expect([p1.diasPastoVazio, p1.leituraNaChegada]).toEqual([4, false]);
    expect(podeAprender({ relacao: 1.1, diasPastoVazio: p1.diasPastoVazio, leituraNaChegada: p1.leituraNaChegada }))
      .toEqual({ pode: false, motivo: "pasto_vazio" });

    const comLeitura = passagensM1([BASE, { dia: D[6], kg: 290, origem: "leitura" }], D[7]);
    const [c] = de(comLeitura, "pos-c");
    expect([c.saldoInicialKg, c.comecouSaldoEstimado]).toEqual([290, false]);
    const p2 = presencaNoCiclo({ passagens: comLeitura, inicio: D[0], fim: D[12] });
    expect([p2.diasPastoVazio, p2.leituraNaChegada]).toEqual([4, true]);
    expect(podeAprender({ relacao: 1.1, diasPastoVazio: p2.diasPastoVazio, leituraNaChegada: p2.leituraNaChegada }).pode).toBe(true);
  });

  it("C4-R3 troca dentro do mesmo cocho (decisão 5): fecha 'troca_no_cocho' sem estimativa; as duas entram no rateio", () => {
    const passagens = reconstruirPassagens({
      inicio: D[0],
      linhasDoLancamento: [linhaA()],
      mudancas: [
        { ...sai(D[3], "pos-a", -120, "mov-troca"), troca: true },
        { ...sai(D[3], "pos-a2", 120, "mov-troca"), troca: true },
      ],
      esperados: { "pos-a2": 0.33 },
      medicoes: [BASE],
    }).passagens;
    const [velha] = de(passagens, "pos-a");
    const [nova] = de(passagens, "pos-a2");
    expect([velha.fim, velha.estimada, velha.consumoKg, velha.ate]).toEqual([FIM_PASSAGEM.troca_no_cocho, false, null, D[3]]);
    expect([nova.de, nova.cabecas, nova.saldoInicialKg, nova.comecouSaldoEstimado]).toEqual([D[3], 120, null, false]);
    // O cocho não ficou vazio nenhum dia.
    expect(presencaNoCiclo({ passagens, inicio: D[0], fim: D[12] }).diasSemGrupo).toBe(0);
    // Rateio pelo esperado × dias: 118,8 : 356,4 de 330.
    const rateio = ratearCicloPelasPassagens({ baseKg: 420, sobraMedidaKg: 90, passagens, inicio: D[0], fim: D[12] });
    expect(rateio.linhas.find((l) => l.posicaoId === "pos-a")?.consumoKg).toBe(82.5);
    expect(rateio.linhas.find((l) => l.posicaoId === "pos-a2")?.consumoKg).toBe(247.5);
    expect(rateio.linhas.every((l) => l.estimada === false)).toBe(true);
  });

  it("C4-R4 o dia da movimentação conta no DESTINO", () => {
    const passagens = passagensM1();
    // Quem sai no dia 3 comeu os dias 0, 1 e 2; no dia 3 já não está.
    expect(ritmoNoDia(passagens, "2027-06-03")).toBe(39.6);
    expect(ritmoNoDia(passagens, D[3])).toBe(0);
    // Quem entra no dia 6 já come no dia 6.
    expect(ritmoNoDia(passagens, D[6])).toBe(30);
    expect(diasDaPassagem({ de: D[6], ate: null, fimCiclo: D[12] })).toBe(6);
    // Saída no próprio dia em que entrou: não comeu nada aqui.
    const r = aplicarSaida({ passagens, posicaoId: "pos-c", cabecas: 100, dia: D[6], fator: 1 });
    expect(r.fechadas).toHaveLength(0);
    expect(de(r.passagens, "pos-c")).toHaveLength(0);
  });

  it("C4-R5 linha antiga sem passagem_de é normalizada: [data_lancamento, fechamento) com as cabeças da linha", () => {
    const antiga = linhaA({ fator_consumo: null, consumo_total_lote_periodo_kg: 330 });
    expect(linhaTemPassagem(antiga)).toBe(false);
    const fechada = passagemDaLinha(antiga, { data_lancamento: D[0], dias_periodo: 12 });
    expect([fechada.de, fechada.ate, fechada.cabecas, fechada.esperadoCabDiaKg, fechada.esperadoKgDia, fechada.fator, fechada.fim, fechada.consumoKg, fechada.estimada])
      .toEqual([D[0], D[12], 120, 0.33, 39.6, 1, "fechamento_ciclo", 330, false]);
    const aberta = passagemDaLinha(antiga, { data_lancamento: D[0], dias_periodo: null });
    expect([aberta.ate, aberta.fim]).toEqual([null, null]);
    // Sem esperado ou sem cabeças: sem esperado por cabeça.
    expect(esperadoPorCabecaDaLinha({ cabecas_na_area: 120 })).toBeNull();
    expect(esperadoPorCabecaDaLinha({ cabecas_na_area: 0, consumo_esperado_pv_lote_kg: 39.6 })).toBeNull();
    // Evento antigo (sem ritmo_trechos): o nível segue a regra de antes.
    expect(saldoDoNivel({ evento: { data_lancamento: D[0], quantidade_total_kg: 420, sobra_kg: 0 }, hoje: D[5] })).toBeNull();
  });

  it("C4-R6 esperado do grupo que entra pela formulação (%PV, g/cab/dia, categoria que não consome, sem peso)", () => {
    expect(esperadoDoGrupoKgDia({ formulacao: { base_consumo: "PV", percentual_pv_padrao: 0.1 }, cabecas: 120, pesoKg: 330 }))
      .toEqual({ kgDia: 39.6, porCabecaKg: 0.33, consome: true });
    expect(esperadoDoGrupoKgDia({ formulacao: { base_consumo: "G_CAB_DIA", consumo_objetivo_g_cab_dia: 300 }, cabecas: 100 }))
      .toEqual({ kgDia: 30, porCabecaKg: 0.3, consome: true });
    const regras = [{ categoria_manejo_id: "bezerro", consome: false }];
    expect(esperadoDoGrupoKgDia({ formulacao: { base_consumo: "PV", percentual_pv_padrao: 0.1, regras }, categoriaManejoId: "bezerro", cabecas: 40, pesoKg: 150 }))
      .toEqual({ kgDia: 0, porCabecaKg: 0, consome: false });
    expect(esperadoDoGrupoKgDia({ formulacao: { base_consumo: "PV", percentual_pv_padrao: 0.1 }, cabecas: 40, pesoKg: null }).kgDia).toBeNull();
  });
});

describe("D-PROD-441 — C5-P o ponto medido é a última leitura FORA da tolerância", () => {
  it("C5-P1 medicoesDasLeituras: fora entra, dentro não, a da fatia 4 (sem desvio) entra, sem kg não; a última de cada dia", () => {
    // Base 462 (15% = 69,3): 150 no dia 3 tem desvio −26,753 (fora); 250 tem −5,108 (dentro).
    expect(medicoesDasLeituras([
      { dia: D[3], sobra_estimada_kg: 150, desvio_percentual: -26.753 },
      { dia: D[3], sobra_estimada_kg: 250, desvio_percentual: -5.108 },
      { dia: D[4], sobra_estimada_kg: 400, desvio_percentual: "15.000" },
      { dia: D[5], sobra_estimada_kg: 120, desvio_percentual: null },
      { dia: D[6], sobra_estimada_kg: null, desvio_percentual: 40 },
      { dia: "data ruim", sobra_estimada_kg: 10, desvio_percentual: 30 },
      { dia: D[7], sobra_estimada_kg: "60", desvio_percentual: 15.001 },
    ])).toEqual([
      // A de dentro do mesmo dia não tira a de fora: a última do dia ENTRE as que são ponto.
      { dia: D[3], kg: 150, origem: "leitura", desvio_percentual: -26.753 },
      { dia: D[5], kg: 120, origem: "leitura", desvio_percentual: null },
      { dia: D[7], kg: 60, origem: "leitura", desvio_percentual: 15.001 },
    ]);
    expect(medicoesDasLeituras(null)).toEqual([]);
  });

  it("C5-P2 C4-M2 com a leitura de dentro: C entra com o saldo ESTIMADO (301,2), como sem leitura; a de fora vale como antes", () => {
    const [semLeitura] = de(passagensM1(), "pos-c");
    expect([semLeitura.saldoInicialKg, semLeitura.comecouSaldoEstimado]).toEqual([301.2, true]);
    // 280 no dia 5: desvio (280 − 301,2) ÷ 420 = −5,048% → dentro → não é medição.
    const [dentro] = de(passagensM1([BASE, { dia: D[5], kg: 280, origem: "leitura", desvio_percentual: -5.048 }]), "pos-c");
    expect([dentro.saldoInicialKg, dentro.comecouSaldoEstimado]).toEqual([301.2, true]);
    // 220 no dia 5: −19,333% → fora → ponto medido.
    const [fora] = de(passagensM1([BASE, { dia: D[5], kg: 220, origem: "leitura", desvio_percentual: -19.333 }]), "pos-c");
    expect([fora.saldoInicialKg, fora.comecouSaldoEstimado]).toEqual([220, false]);
  });
});
