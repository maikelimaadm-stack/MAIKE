/**
 * D-PROD-438 — cocho, fatia 2: as contas do cocho (módulo puro do app).
 *
 * Os números saem dos exemplos da missão e têm de bater EXATAMENTE (arredondados como a missão pede).
 *  C2-E1  dois grupos sem fator aprendido: ritmo 62,8; 7 dias; fica 10 → 18 sacos = 450 kg
 *  C2-E2  cadeia inteira: 5 dias de consumo → rel 1,1667 → fator 1,0833 → ritmo 65,0 → +10% → 21 sacos = 525 kg
 *  C2-E3  fator 0,70 → ritmo 42; fica 12 → 12 sacos = 300 kg
 *  C2-E4  descarte é perda (fica fora do consumo); base nova = colocado + fica
 *  C2-E5  o cocho não comporta: 15 sacos = 375 kg e "volte em 5 dias"
 *  C2-E6  quanto dá o que foi digitado (3 dias) e até que dia
 *  C2-E7  relação limitada a [0,50; 1,50]
 *  C2-E8  o grupo que entra traz o próprio fator (ritmo 30,0, não 18,0)
 *  C2-E9  fator na transferência: média por cabeças
 *  C2-E10 três ciclos a rel 0,60: 1,00 → 0,80 → 0,70 → 0,65
 *  C2-E11 presente 2 de 8 dias: α 0,125 → 0,95
 *  C2-R1..R6 recusas: sem esperado, lançamento atrasado, sem saco, grupo que saiu, pasto vazio, compartilhado sem rel
 */
import { describe, it, expect } from "vitest";
import {
  FATOR_PADRAO,
  RELACAO_MIN,
  RELACAO_MAX,
  ALFA_BASE,
  MARGEM_SEM_SOBRA,
  DIAS_PASTO_VAZIO_SEM_APRENDER,
  ORIGEM_SUGESTAO,
  diasDeConsumo,
  limitarRelacao,
  fechamentoDoCiclo,
  baseDoCiclo,
  alfaDoGrupo,
  aprenderFator,
  podeAprender,
  aprenderFatoresDoFechamento,
  fatorNaTransferencia,
  ritmoDoCocho,
  origemDaSugestao,
  margemDaSugestao,
  sugestaoDeQuantidade,
  daPara,
  volteAte,
} from "@/domain/suplementacao/contasDoCocho";

/** Arredonda a `casas` casas, como a missão escreve os números. */
const arred = (v, casas) => Number(v.toFixed(casas));

describe("D-PROD-438 — constantes das contas do cocho", () => {
  it("C2-C0 constantes e rótulos da origem da sugestão", () => {
    expect(FATOR_PADRAO).toBe(1);
    expect(RELACAO_MIN).toBe(0.5);
    expect(RELACAO_MAX).toBe(1.5);
    expect(ALFA_BASE).toBe(0.5);
    expect(MARGEM_SEM_SOBRA).toBe(0.1);
    expect(DIAS_PASTO_VAZIO_SEM_APRENDER).toBe(3);
    expect(ORIGEM_SUGESTAO).toEqual({
      historico_dos_grupos: "pelo histórico dos grupos",
      esperado_da_formulacao: "esperado da formulação",
    });
  });
});

describe("D-PROD-438 — exemplos das contas do cocho", () => {
  it("C2-E1 grupos 39,6 + 23,2 → ritmo 62,8; 7 dias, fica 10, capacidade 600, saco 25 → 18 sacos = 450 kg", () => {
    const grupos = [{ esperadoKgDia: 39.6 }, { esperadoKgDia: 23.2 }];
    const ritmo = ritmoDoCocho(grupos);
    expect(ritmo).toBe(62.8);
    const origem = origemDaSugestao(grupos);
    expect(origem).toBe("esperado_da_formulacao");
    expect(margemDaSugestao({ sobraMedidaKg: 10 })).toBe(0);

    const s = sugestaoDeQuantidade({
      ritmoKgDia: ritmo,
      dias: 7,
      ficaKg: 10,
      sobraMedidaKg: 10,
      capacidadeKg: 600,
      pesoSacoKg: 25,
      ehHoje: true,
      origem,
    });
    expect(s.motivo).toBeNull();
    expect(s.origem).toBe("esperado_da_formulacao");
    expect(s.margem).toBe(0);
    expect(arred(s.necessarioKg, 1)).toBe(439.6);
    expect(arred(s.aColocarKg, 1)).toBe(429.6);
    expect(s.limiteKg).toBe(590);
    expect(s.excedeCapacidade).toBe(false);
    expect(s.sacos).toBe(18);
    expect(s.sugeridoKg).toBe(450);
    expect(s.aviso).toBeNull();
  });

  it("C2-E2 grupo 60, fator 1; base 350, sobra 0, 7 dias com 2 vazios → rel 1,1667 → fator 1,0833 → 21 sacos = 525 kg", () => {
    const dias = diasDeConsumo({ diasPeriodo: 7, vazioDias: 2 });
    expect(dias).toBe(5);

    const f = fechamentoDoCiclo({
      baseKg: 350,
      sobraMedidaKg: 0,
      diasPeriodo: 7,
      vazioDias: 2,
      grupos: [{ id: "g", esperadoKgDia: 60 }],
    });
    expect(f.diasConsumo).toBe(5);
    expect(f.consumoKg).toBe(350);
    expect(f.consumoKgDia).toBe(70);
    expect(f.esperadoPeriodoKg).toBe(300);
    // Emenda 1: a rel é guardada com 6 casas (1,166667); mostrada com 4 casas, 1,1667.
    expect(f.relacao).toBe(1.166667);
    expect(Number(f.relacao.toFixed(4))).toBe(1.1667);
    expect(f.relacaoLimitada).toBe(1.166667);

    expect(alfaDoGrupo({ diasPresente: f.diasConsumo, diasConsumo: f.diasConsumo })).toBe(0.5);
    const fator = aprenderFator({ fator: 1, relacao: f.relacao, diasPresente: f.diasConsumo, diasConsumo: f.diasConsumo });
    expect(fator).toBe(1.0833);

    const grupos = [{ esperadoKgDia: 60, fator, fatorAprendido: true }];
    const ritmo = ritmoDoCocho(grupos);
    expect(arred(ritmo, 1)).toBe(65.0);
    const origem = origemDaSugestao(grupos);
    expect(origem).toBe("historico_dos_grupos");
    expect(margemDaSugestao({ sobraMedidaKg: 0 })).toBe(0.1);

    const s = sugestaoDeQuantidade({ ritmoKgDia: ritmo, dias: 7, ficaKg: 0, sobraMedidaKg: 0, pesoSacoKg: 25, origem });
    expect(s.motivo).toBeNull();
    expect(s.origem).toBe("historico_dos_grupos");
    expect(s.margem).toBe(0.1);
    expect(arred(s.necessarioKg, 1)).toBe(500.5);
    expect(s.sacos).toBe(21);
    expect(s.sugeridoKg).toBe(525);
    expect(s.excedeCapacidade).toBe(false);
  });

  it("C2-E3 grupo 60, fator 0,70 → ritmo 42; sobra 12 (fica 12), 7 dias → 294 → 282 → 12 sacos = 300 kg", () => {
    const ritmo = ritmoDoCocho([{ esperadoKgDia: 60, fator: 0.7 }]);
    expect(ritmo).toBe(42);
    const s = sugestaoDeQuantidade({ ritmoKgDia: ritmo, dias: 7, ficaKg: 12, sobraMedidaKg: 12, pesoSacoKg: 25 });
    expect(s.margem).toBe(0);
    expect(arred(s.necessarioKg, 1)).toBe(294);
    expect(arred(s.aColocarKg, 1)).toBe(282);
    expect(s.sacos).toBe(12);
    expect(s.sugeridoKg).toBe(300);
  });

  it("C2-E4 base 300, sobra medida 40, descartou 30 → consumo 260, perda 30, fica 10; colocou 275 → base nova 285", () => {
    const f = fechamentoDoCiclo({ baseKg: 300, sobraMedidaKg: 40, descartadaKg: 30, diasPeriodo: 7 });
    expect(f.consumoKg).toBe(260);
    expect(f.perdaKg).toBe(30);
    expect(f.devolvidaKg).toBe(0);
    expect(f.ficaKg).toBe(10);
    expect(baseDoCiclo({ colocadoKg: 275, ficaKg: f.ficaKg })).toBe(285);
  });

  it("C2-E5 ritmo 70, 7 dias, fica 20, capacidade 400, saco 25 → 470 > 380 → 15 sacos = 375 kg e volte em 5 dias", () => {
    const s = sugestaoDeQuantidade({
      ritmoKgDia: 70,
      dias: 7,
      ficaKg: 20,
      sobraMedidaKg: 20,
      capacidadeKg: 400,
      pesoSacoKg: 25,
    });
    expect(s.motivo).toBeNull();
    expect(s.margem).toBe(0);
    expect(s.necessarioKg).toBe(490);
    expect(s.aColocarKg).toBe(470);
    expect(s.limiteKg).toBe(380);
    expect(s.excedeCapacidade).toBe(true);
    expect(s.sacos).toBe(15);
    expect(s.sugeridoKg).toBe(375);
    expect(s.volteEmDias).toBe(5);
    expect(s.aviso).toBe("o cocho não comporta 7 dias: volte em 5 dias");
  });

  it("C2-E6 ritmo 62,8, fica 10, digitou 200 → dá para 3 dias; volta no dia certo", () => {
    const dias = daPara({ ritmoKgDia: 62.8, ficaKg: 10, quantidadeKg: 200 });
    expect(dias).toBe(3);
    expect(volteAte("2026-12-04", dias)).toBe("2026-12-07");
    expect(volteAte("2026-12-30", dias)).toBe("2027-01-02");
  });

  it("C2-E7 rel 2,40 → 1,50; rel 0,10 → 0,50", () => {
    expect(limitarRelacao(2.4)).toBe(1.5);
    expect(limitarRelacao(0.1)).toBe(0.5);
  });

  it("C2-E8 W (25, fator 0,60) sai; Z (30, fator 1,00) entra → ritmo 30,0 (não 18,0) → 210 → 9 sacos = 225 kg", () => {
    expect(ritmoDoCocho([{ esperadoKgDia: 25, fator: 0.6 }])).toBe(15);
    const ritmo = ritmoDoCocho([{ esperadoKgDia: 30, fator: 1 }]);
    expect(arred(ritmo, 1)).toBe(30.0);
    expect(ritmo).not.toBe(18);
    const s = sugestaoDeQuantidade({ ritmoKgDia: ritmo, dias: 7, ficaKg: 5, sobraMedidaKg: 5, pesoSacoKg: 25 });
    expect(s.necessarioKg).toBe(210);
    expect(s.sacos).toBe(9);
    expect(s.sugeridoKg).toBe(225);
  });

  it("C2-E9 100 cab fator 0,65 entram em 50 cab fator 1,10 → 0,80", () => {
    expect(
      fatorNaTransferencia({ destino: { cabecas: 50, fator: 1.1 }, chegando: { cabecas: 100, fator: 0.65 } }),
    ).toBe(0.8);
  });

  it("C2-E10 fator 1,00 com três ciclos a rel 0,60 → 0,80 → 0,70 → 0,65", () => {
    const ciclo = (fator) => aprenderFator({ fator, relacao: 0.6, diasPresente: 7, diasConsumo: 7 });
    const f1 = ciclo(1);
    const f2 = ciclo(f1);
    const f3 = ciclo(f2);
    expect([f1, f2, f3]).toEqual([0.8, 0.7, 0.65]);
  });

  it("C2-E11 presente 2 de 8 dias, rel 0,60 → α 0,125 → 0,95", () => {
    expect(alfaDoGrupo({ diasPresente: 2, diasConsumo: 8 })).toBe(0.125);
    expect(aprenderFator({ fator: 1, relacao: 0.6, diasPresente: 2, diasConsumo: 8 })).toBe(0.95);
  });
});

describe("D-PROD-438 — recusas das contas do cocho", () => {
  it("C2-R1 sem esperado: sem relação no fechamento, não aprende e não sugere números", () => {
    const f = fechamentoDoCiclo({ baseKg: 200, sobraMedidaKg: 20, diasPeriodo: 7, grupos: [] });
    expect(f.esperadoPeriodoKg).toBeNull();
    expect(f.relacao).toBeNull();
    expect(f.relacaoLimitada).toBeNull();
    expect(podeAprender({ relacao: f.relacao })).toEqual({ pode: false, motivo: "sem_esperado" });

    const s = sugestaoDeQuantidade({ ritmoKgDia: ritmoDoCocho([]), dias: 7, ficaKg: 20, sobraMedidaKg: 20, pesoSacoKg: 25 });
    expect(s).toEqual({ motivo: "sem_esperado" });
  });

  it("C2-R2 lançamento atrasado: sem sugestão", () => {
    const s = sugestaoDeQuantidade({ ritmoKgDia: 62.8, dias: 7, ficaKg: 10, sobraMedidaKg: 10, pesoSacoKg: 25, ehHoje: false });
    expect(s).toEqual({ motivo: "lancamento_atrasado" });
  });

  it("C2-R3 sem saco: kg inteiros para cima", () => {
    const s = sugestaoDeQuantidade({ ritmoKgDia: 62.8, dias: 7, ficaKg: 10, sobraMedidaKg: 10 });
    expect(s.motivo).toBeNull();
    expect(s.sacos).toBeNull();
    expect(s.excedeCapacidade).toBe(false);
    expect(s.sugeridoKg).toBe(430);
  });

  it("C2-R4 grupo que saiu antes do fechamento não aprende ('saiu_antes'); quem ficou aprende", () => {
    const r = aprenderFatoresDoFechamento({
      grupos: [
        { id: "fica", fator: 1, presenteNoFechamento: true },
        { id: "saiu", fator: 0.8, presenteNoFechamento: false },
      ],
      relacao: 0.6,
      diasConsumo: 7,
    });
    expect(r).toEqual([
      { id: "fica", fatorAntes: 1, fatorNovo: 0.8, aprendeu: true, motivo: null },
      { id: "saiu", fatorAntes: 0.8, fatorNovo: 0.8, aprendeu: false, motivo: "saiu_antes" },
    ]);
  });

  it("C2-R5 pasto vazio mais de 3 dias não aprende; com leitura na chegada aprende", () => {
    const grupos = [{ id: "g", fator: 1, presenteNoFechamento: true }];
    const semLeitura = aprenderFatoresDoFechamento({ grupos, relacao: 0.6, diasConsumo: 7, diasPastoVazio: 4 });
    expect(semLeitura[0]).toMatchObject({ aprendeu: false, motivo: "pasto_vazio", fatorNovo: 1 });

    const comLeitura = aprenderFatoresDoFechamento({
      grupos,
      relacao: 0.6,
      diasConsumo: 7,
      diasPastoVazio: 4,
      leituraNaChegada: true,
    });
    expect(comLeitura[0]).toMatchObject({ aprendeu: true, motivo: null, fatorNovo: 0.8 });
  });

  it("C2-R6 cocho compartilhado sem relação não aprende", () => {
    const r = aprenderFatoresDoFechamento({
      grupos: [{ id: "g", fator: 0.9, presenteNoFechamento: true }],
      relacao: null,
      diasConsumo: 7,
      compartilhado: true,
    });
    expect(r[0]).toMatchObject({ aprendeu: false, motivo: "compartilhado_sem_relacao", fatorNovo: 0.9 });
  });
});
