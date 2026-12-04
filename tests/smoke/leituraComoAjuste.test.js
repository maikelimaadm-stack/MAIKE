/**
 * D-PROD-441 — cocho, fatia 5: a LEITURA de cocho como AJUSTE (domínio puro do app,
 * src/domain/suplementacao/leituraComoAjuste.js).
 *
 * Os números saem dos exemplos da missão e têm de bater EXATAMENTE:
 *  L1  base 462; ritmo 62,8 (um grupo, fator 1); dia 3 → esperado 273,6; tolerância 69,3 (15% de 462).
 *      Leitura 250 → DENTRO (o nível continua pela conta). Leitura 150 → MENOS (desvio −26,753, motivo
 *      obrigatório, dá para 2 dias, vira ponto medido). Leitura 400 → MAIS.
 *  L2  leitura fora da tolerância de 150 kg no dia 3; hoje dia 5 → saldo = 150 − 62,8 × 2 = 24,4 kg.
 *  L3  base 462, dia 7 → esperado 22,4; leitura 60 → diferença 37,6 ≤ 69,3 → DENTRO.
 *  L4  escore: dá para ≤ 1 dia → VAZIO; "mais sal" → CHEIO; senão ADEQUADO.
 * E mais: a estrutura pelo que o cocho precisa, `leituraEhPontoMedido` (sem kg, com desvio, leitura da
 * fatia 4 com kg e sem desvio) e as recusas de `validarLeitura`.
 *
 * A conta do saldo é a de `saldoEstimadoNoDia` / `saldoDoNivel` (saldoDoCocho.js), que já tem teste
 * próprio: aqui ela só entra com o ponto medido da leitura.
 */
import { describe, it, expect } from "vitest";
import {
  SITUACAO_LEITURA,
  MOTIVOS_MENOS,
  MOTIVOS_MAIS,
  ROTULO_MOTIVO,
  esperadoNaLeitura,
  avaliarLeitura,
  escoreDaLeitura,
  estruturaDaLeitura,
  validarLeitura,
  leituraEhPontoMedido,
  passagensDosTrechos,
} from "@/domain/suplementacao/leituraComoAjuste";
import { saldoEstimadoNoDia, saldoDoNivel } from "@/domain/suplementacao/saldoDoCocho";
import { calcularNivelCocho } from "@/domain/suplementacao/nivelSuplementacao";

/** Os dias da missão (dia 0 = o abastecimento). */
const D = { 0: "2027-06-01", 3: "2027-06-04", 5: "2027-06-06", 7: "2027-06-08" };
const HOJE = "2027-06-15";
const BASE = 462;
/** Um grupo no cocho desde o abastecimento: 200 cab × 0,314 kg/cab/dia × fator 1 = 62,8 kg/dia. */
const PASSAGENS = [{ id: "p1", posicaoId: "pos-a", de: D[0], ate: null, cabecas: 200, esperadoCabDiaKg: 0.314, fator: 1 }];

const esperadoNoDia = (dia, pontoMedido = null) =>
  esperadoNaLeitura({ baseKg: BASE, inicio: D[0], pontoMedido, passagens: PASSAGENS, dia });
const avaliar = (sobraKg, dia = D[3], pontoMedido = null) => {
  const { esperadoKg, ritmoKgDia } = esperadoNoDia(dia, pontoMedido);
  return avaliarLeitura({ sobraKg, esperadoKg, baseKg: BASE, ritmoKgDia, dia });
};

describe("D-PROD-441 — constantes da leitura", () => {
  it("situações, motivos de cada lado e rótulos", () => {
    expect(SITUACAO_LEITURA).toEqual({ DENTRO: "DENTRO", MENOS: "MENOS", MAIS: "MAIS" });
    expect(MOTIVOS_MENOS).toEqual(["MAIS_ANIMAIS", "PASTO_FRACO", "PERDA", "OUTRO"]);
    expect(MOTIVOS_MAIS).toEqual(["AGUA_LONGE", "PASTO_BOM", "COCHO_RUIM", "GADO_SAIU", "OUTRO"]);
    for (const m of [...MOTIVOS_MENOS, ...MOTIVOS_MAIS]) expect(typeof ROTULO_MOTIVO[m], m).toBe("string");
    expect(ROTULO_MOTIVO.PERDA).toBe("Chuva/perda");
    expect(ROTULO_MOTIVO.COCHO_RUIM).toBe("Cocho sujo/molhado");
    expect(Object.isFrozen(MOTIVOS_MENOS) && Object.isFrozen(MOTIVOS_MAIS) && Object.isFrozen(SITUACAO_LEITURA)).toBe(true);
  });
});

describe("D-PROD-441 — L1: base 462, ritmo 62,8, dia 3", () => {
  it("esperado 273,6 e ritmo 62,8", () => {
    expect(esperadoNoDia(D[3])).toEqual({ esperadoKg: 273.6, ritmoKgDia: 62.8 });
  });

  it("leitura 250 → DENTRO: sem motivo, não vira ponto medido (o nível continua pela conta)", () => {
    expect(avaliar(250)).toEqual({
      diferencaKg: -23.6,
      toleranciaKg: 69.3,
      desvioPercentual: -5.108,
      situacao: "DENTRO",
      motivoObrigatorio: false,
      motivos: [],
      daParaDias: 3,
      volteAte: "2027-06-07",
      escore: "ADEQUADO",
      viraPontoMedido: false,
    });
  });

  it("leitura 150 → MENOS: desvio −26,753, motivo obrigatório (lista do menos), dá para 2 dias, vira ponto medido", () => {
    expect(avaliar(150)).toEqual({
      diferencaKg: -123.6,
      toleranciaKg: 69.3,
      desvioPercentual: -26.753,
      situacao: "MENOS",
      motivoObrigatorio: true,
      motivos: MOTIVOS_MENOS,
      daParaDias: 2,
      volteAte: "2027-06-06",
      escore: "ADEQUADO",
      viraPontoMedido: true,
    });
  });

  it("leitura 400 → MAIS: motivo obrigatório (lista do mais), escore CHEIO, vira ponto medido", () => {
    expect(avaliar(400)).toEqual({
      diferencaKg: 126.4,
      toleranciaKg: 69.3,
      desvioPercentual: 27.359,
      situacao: "MAIS",
      motivoObrigatorio: true,
      motivos: MOTIVOS_MAIS,
      daParaDias: 6,
      volteAte: "2027-06-10",
      escore: "CHEIO",
      viraPontoMedido: true,
    });
  });

  it("a borda: |desvio| = 15 é DENTRO; acima de 15 é fora (o valor arredondado decide)", () => {
    const naBorda = avaliar(273.6 + 69.3);
    expect(naBorda.desvioPercentual).toBe(15);
    expect(naBorda.situacao).toBe("DENTRO");
    expect(naBorda.viraPontoMedido).toBe(false);
    const naBordaMenos = avaliar(273.6 - 69.3);
    expect(naBordaMenos.desvioPercentual).toBe(-15);
    expect(naBordaMenos.situacao).toBe("DENTRO");
    const fora = avaliar(343);
    expect(fora.desvioPercentual).toBe(15.022);
    expect(fora.situacao).toBe("MAIS");
  });
});

describe("D-PROD-441 — L2: leitura 150 no dia 3 (fora) vira o ponto; hoje dia 5 → 24,4", () => {
  const ponto = { dia: D[3], kg: 150 };

  it("esperadoNaLeitura a partir do ponto medido", () => {
    expect(esperadoNoDia(D[5], ponto)).toEqual({ esperadoKg: 24.4, ritmoKgDia: 62.8 });
  });

  it("pelos trechos gravados no evento aberto (ritmo_trechos → passagensDosTrechos): o mesmo esperado", () => {
    const pelosTrechos = passagensDosTrechos([{ de: D[0], ritmo_kg_dia: 62.8 }]);
    const conta = (dia, pontoMedido) => esperadoNaLeitura({ baseKg: BASE, inicio: D[0], pontoMedido, passagens: pelosTrechos, dia });
    expect(conta(D[3], null)).toEqual({ esperadoKg: 273.6, ritmoKgDia: 62.8 });
    expect(conta(D[5], ponto)).toEqual({ esperadoKg: 24.4, ritmoKgDia: 62.8 });
    expect(conta(D[7], null)).toEqual({ esperadoKg: 22.4, ritmoKgDia: 62.8 });
  });

  it("saldoEstimadoNoDia com o ponto da leitura", () => {
    expect(saldoEstimadoNoDia({ baseKg: BASE, pontoMedido: ponto, passagens: PASSAGENS, dia: D[5] }).saldoKg).toBe(24.4);
  });

  it("o nível do evento aberto (saldoDoNivel e calcularNivelCocho) com o saldo_ponto da leitura", () => {
    const evento = {
      id: "ev-1", ponto_suplementacao_id: "cocho-1", data_lancamento: D[0], quantidade_total_kg: BASE, sobra_kg: 0,
      dias_periodo: null, ritmo_trechos: [{ de: D[0], ritmo_kg_dia: 62.8 }], saldo_ponto: { dia: D[3], kg: 150, origem: "leitura" },
    };
    expect(saldoDoNivel({ evento, hoje: D[5] })).toEqual({ saldoKg: 24.4, ritmoKgDia: 62.8, parado: false, baseKg: 462 });
    const nivel = calcularNivelCocho({ ponto: { id: "cocho-1", categoria_ponto: "COCHO" }, eventos: [evento], hoje: D[5] });
    expect(nivel.estado).toBe("ciclo_aberto");
    expect(nivel.saldoKg).toBe(24.4);
    // Sem o ponto (leitura DENTRO não muda o estimado): o nível segue a conta desde a base → 462 − 62,8 × 5 = 148.
    const semPonto = { ...evento, saldo_ponto: { dia: D[0], kg: BASE, origem: "abastecimento" } };
    expect(saldoDoNivel({ evento: semPonto, hoje: D[5] })?.saldoKg).toBe(148);
  });
});

describe("D-PROD-441 — L3: base 462, dia 7 → esperado 22,4; leitura 60 → diferença 37,6 dentro", () => {
  it("esperado 22,4", () => {
    expect(esperadoNoDia(D[7])).toEqual({ esperadoKg: 22.4, ritmoKgDia: 62.8 });
  });

  it("leitura 60 → DENTRO (37,6 ≤ 69,3); dá para 0 dia → escore VAZIO", () => {
    const a = avaliar(60, D[7]);
    expect(a.diferencaKg).toBe(37.6);
    expect(a.toleranciaKg).toBe(69.3);
    expect(a.desvioPercentual).toBe(8.139);
    expect(a.situacao).toBe("DENTRO");
    expect(a.motivoObrigatorio).toBe(false);
    expect(a.motivos).toEqual([]);
    expect(a.viraPontoMedido).toBe(false);
    expect(a.daParaDias).toBe(0);
    expect(a.volteAte).toBe(D[7]);
    expect(a.escore).toBe("VAZIO");
  });

  it("o esperado nunca fica negativo (máx 0)", () => {
    expect(esperadoNoDia("2027-06-10").esperadoKg).toBe(0);
  });
});

describe("D-PROD-441 — L4: o escore sem perguntar ao peão", () => {
  it("dá para ≤ 1 dia → VAZIO (antes de olhar o 'mais sal')", () => {
    expect(escoreDaLeitura({ daParaDias: 1, situacao: "DENTRO", sobraKg: 70 })).toBe("VAZIO");
    expect(escoreDaLeitura({ daParaDias: 0, situacao: "MENOS", sobraKg: 10 })).toBe("VAZIO");
    expect(escoreDaLeitura({ daParaDias: 1, situacao: "MAIS", sobraKg: 70 })).toBe("VAZIO");
  });

  it("'mais sal' → CHEIO; senão ADEQUADO", () => {
    expect(escoreDaLeitura({ daParaDias: 6, situacao: "MAIS", sobraKg: 400 })).toBe("CHEIO");
    expect(escoreDaLeitura({ daParaDias: 3, situacao: "DENTRO", sobraKg: 250 })).toBe("ADEQUADO");
    expect(escoreDaLeitura({ daParaDias: 2, situacao: "MENOS", sobraKg: 150 })).toBe("ADEQUADO");
  });

  it("sem ritmo (sem ciclo aberto): VAZIO só com sobra 0; senão ADEQUADO", () => {
    expect(escoreDaLeitura({ daParaDias: null, situacao: "DENTRO", sobraKg: 0 })).toBe("VAZIO");
    expect(escoreDaLeitura({ daParaDias: null, situacao: "DENTRO", sobraKg: 50 })).toBe("ADEQUADO");
  });

  it("pela avaliação: 100 kg no dia 3 dá para 1 dia → VAZIO; 400 → CHEIO; 250 → ADEQUADO", () => {
    expect(avaliar(100).daParaDias).toBe(1);
    expect(avaliar(100).escore).toBe("VAZIO");
    expect(avaliar(400).escore).toBe("CHEIO");
    expect(avaliar(250).escore).toBe("ADEQUADO");
  });

  it("sem ciclo aberto (sem esperado, sem base, sem ritmo): DENTRO, sem motivo, só a sobra", () => {
    const sem = (sobraKg) => avaliarLeitura({ sobraKg, esperadoKg: null, baseKg: null, ritmoKgDia: null, dia: D[3] });
    expect(sem(0)).toEqual({
      diferencaKg: null, toleranciaKg: null, desvioPercentual: null, situacao: "DENTRO", motivoObrigatorio: false,
      motivos: [], daParaDias: null, volteAte: null, escore: "VAZIO", viraPontoMedido: false,
    });
    expect(sem(50).escore).toBe("ADEQUADO");
    expect(sem(50).situacao).toBe("DENTRO");
  });
});

describe("D-PROD-441 — estrutura pelo que o cocho precisa", () => {
  it("CONSERTAR → REPARO; senão BOA", () => {
    expect(estruturaDaLeitura("CONSERTAR")).toBe("REPARO");
    expect(estruturaDaLeitura("LIMPAR")).toBe("BOA");
    expect(estruturaDaLeitura("NADA")).toBe("BOA");
    expect(estruturaDaLeitura(null)).toBe("BOA");
    expect(estruturaDaLeitura(undefined)).toBe("BOA");
  });
});

describe("D-PROD-441 — leitura GRAVADA é ponto medido?", () => {
  it("sem sobra em kg (leitura antiga) → não", () => {
    expect(leituraEhPontoMedido({ escore: "ADEQUADO", acesso: "BOM", estrutura: "BOA", sobra_estimada_kg: null })).toBe(false);
    expect(leituraEhPontoMedido({ escore: "ADEQUADO" })).toBe(false);
  });

  it("com desvio: só fora da tolerância (|desvio| > 15)", () => {
    expect(leituraEhPontoMedido({ sobra_estimada_kg: 150, desvio_percentual: -26.753 })).toBe(true);
    expect(leituraEhPontoMedido({ sobra_estimada_kg: 400, desvio_percentual: 27.359 })).toBe(true);
    expect(leituraEhPontoMedido({ sobra_estimada_kg: 250, desvio_percentual: -5.108 })).toBe(false);
    expect(leituraEhPontoMedido({ sobra_estimada_kg: 342.9, desvio_percentual: 15 })).toBe(false);
    expect(leituraEhPontoMedido({ sobra_estimada_kg: 204.3, desvio_percentual: -15 })).toBe(false);
    expect(leituraEhPontoMedido({ sobra_estimada_kg: 343, desvio_percentual: 15.022 })).toBe(true);
  });

  it("com kg e desvio nulo (leitura da fatia 4) → sim (regra da fatia 4)", () => {
    expect(leituraEhPontoMedido({ sobra_estimada_kg: 280, desvio_percentual: null })).toBe(true);
    expect(leituraEhPontoMedido({ sobra_estimada_kg: 0 })).toBe(true);
  });
});

describe("D-PROD-441 — recusas de validarLeitura", () => {
  const dentro = avaliar(250);
  const menos = avaliar(150);
  const mais = avaliar(400);
  const valida = (extra = {}) =>
    validarLeitura({ sobraKg: 150, dia: D[3], hoje: HOJE, cochoPrecisa: "NADA", motivo: "PASTO_FRACO", avaliacao: menos, ...extra });
  const recusa = (r, mensagem) => {
    expect(r.ok, JSON.stringify(r)).toBe(false);
    expect(typeof r.campo).toBe("string");
    expect(r.campo.length).toBeGreaterThan(0);
    if (mensagem) expect(r.mensagem).toBe(mensagem);
    else expect(typeof r.mensagem).toBe("string");
  };

  it("leitura completa e certa → ok", () => {
    expect(valida()).toEqual({ ok: true });
    expect(valida({ motivo: "OUTRO" })).toEqual({ ok: true });
    expect(valida({ sobraKg: 400, motivo: "GADO_SAIU", avaliacao: mais })).toEqual({ ok: true });
    expect(valida({ sobraKg: 250, motivo: null, avaliacao: dentro })).toEqual({ ok: true });
    expect(valida({ sobraKg: 0, motivo: null, avaliacao: avaliarLeitura({ sobraKg: 0, esperadoKg: null, baseKg: null, ritmoKgDia: null, dia: D[3] }) })).toEqual({ ok: true });
    expect(valida({ dia: HOJE })).toEqual({ ok: true });
    for (const c of ["NADA", "LIMPAR", "CONSERTAR"]) expect(valida({ cochoPrecisa: c }), c).toEqual({ ok: true });
  });

  it("sobra vazia → 'Informe a sobra no cocho (kg).'", () => {
    for (const s of [null, undefined, ""]) recusa(valida({ sobraKg: s }), "Informe a sobra no cocho (kg).");
  });

  it("sobra negativa ou não número → 'A sobra precisa ser um número maior ou igual a zero.'", () => {
    for (const s of [-1, -0.5, "abc", Number.NaN]) recusa(valida({ sobraKg: s }), "A sobra precisa ser um número maior ou igual a zero.");
  });

  it("data futura ou inválida → 'A data da leitura não pode ser futura.'", () => {
    for (const d of ["2027-06-16", "2028-01-01", "2027-02-30", "ontem", null]) {
      recusa(valida({ dia: d }), "A data da leitura não pode ser futura.");
    }
  });

  it("fora da tolerância sem motivo → 'Escolha o motivo da diferença.'", () => {
    for (const m of [null, undefined, ""]) {
      recusa(valida({ motivo: m }), "Escolha o motivo da diferença.");
      recusa(valida({ sobraKg: 400, motivo: m, avaliacao: mais }), "Escolha o motivo da diferença.");
    }
  });

  it("motivo da lista do outro lado → 'Motivo não vale para esta diferença.'", () => {
    recusa(valida({ motivo: "PASTO_BOM" }), "Motivo não vale para esta diferença.");
    recusa(valida({ motivo: "GADO_SAIU" }), "Motivo não vale para esta diferença.");
    recusa(valida({ sobraKg: 400, motivo: "PASTO_FRACO", avaliacao: mais }), "Motivo não vale para esta diferença.");
    recusa(valida({ sobraKg: 400, motivo: "MAIS_ANIMAIS", avaliacao: mais }), "Motivo não vale para esta diferença.");
    recusa(valida({ motivo: "QUALQUER" }), "Motivo não vale para esta diferença.");
  });

  it("cocho_precisa fora de NADA | LIMPAR | CONSERTAR → recusa", () => {
    for (const c of ["QUEBRADO", "REPARO", "nada?"]) recusa(valida({ cochoPrecisa: c }));
  });
});
