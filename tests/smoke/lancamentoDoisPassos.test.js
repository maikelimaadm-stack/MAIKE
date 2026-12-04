/**
 * D-PROD-439 — cocho, fatia 3: lançar suplementação em 2 passos (módulo puro do app).
 *
 *  F3-P1   passo 1: cada regra e cada recusa de `validarPasso1` e os campos gerados
 *          (C2-E4 da missão: sobra 40, descarte 30 MOLHADO → descartada 30, fica 10)
 *  F3-FP   formulação padrão: último abastecimento → produto padrão (só se for UMA) → a única → ''
 *  F3-DV   "volto ao cocho em quantos dias?": média dos intervalos, prazo do cadastro, 7, limites
 *  F3-LC   linha de contexto (1 e 2 pastos, sem ritmo)
 *  F3-DT   situação da data e aviso de lançamento atrasado
 *  F3-OS   texto da origem da sugestão (com e sem +10%)
 *  F3-RQ   resumo da quantidade digitada (C2-E6: ritmo 62,8, fica 10, 200 kg → 3 dias) e o caso atrasado
 *
 * As contas da fatia 2 (E1–E11) já são cobertas por `contasDoCocho.test.js` e não se repetem aqui.
 */
import { describe, it, expect } from "vitest";
import {
  DESTINO_SOBRA,
  MOTIVOS_DESCARTE,
  ROTULO_MOTIVO_DESCARTE,
  COCHO_PRECISA,
  ROTULO_COCHO_PRECISA,
  VAZIO_DIAS_MAX,
  DIAS_VOLTAR_MIN,
  DIAS_VOLTAR_MAX,
  DIAS_VOLTAR_PADRAO,
  validarPasso1,
  quantidadeInicialDoDestino,
  formulacaoPadraoDoCocho,
  diasParaVoltarPadrao,
  limitarContador,
  linhaDoCocho,
  situacaoDaData,
  avisoAtrasado,
  textoOrigemDaSugestao,
  resumoDaQuantidade,
} from "@/domain/suplementacao/lancamentoDoisPassos";
import { sugestaoDeQuantidade } from "@/domain/suplementacao/contasDoCocho";

/** Passo 1 com os padrões de um formulário em branco. */
const passo1 = (p) => validarPasso1({ sobraKg: "", destino: "", quantidadeDestinoKg: "", motivoDescarte: "", vazioDias: 0, cochoPrecisa: "", ...p });

describe("F3 — constantes", () => {
  it("listas e rótulos iguais aos do servidor (fatia 1)", () => {
    expect(DESTINO_SOBRA).toEqual({ MANTER: "MANTER", DESCARTE: "DESCARTE", DEVOLVER: "DEVOLVER" });
    expect(MOTIVOS_DESCARTE).toEqual(["MOLHADO", "EMPEDRADO", "SUJO", "MOFADO"]);
    expect(MOTIVOS_DESCARTE.map((m) => ROTULO_MOTIVO_DESCARTE[m])).toEqual(["Molhado", "Empedrado", "Sujo", "Mofado"]);
    expect(COCHO_PRECISA).toEqual(["NADA", "LIMPAR", "CONSERTAR"]);
    expect(COCHO_PRECISA.map((c) => ROTULO_COCHO_PRECISA[c])).toEqual(["Nada", "Limpar", "Consertar"]);
    expect([VAZIO_DIAS_MAX, DIAS_VOLTAR_MIN, DIAS_VOLTAR_MAX, DIAS_VOLTAR_PADRAO]).toEqual([60, 1, 60, 7]);
    expect(Object.isFrozen(DESTINO_SOBRA) && Object.isFrozen(MOTIVOS_DESCARTE) && Object.isFrozen(COCHO_PRECISA)).toBe(true);
  });
});

describe("F3-P1 — validarPasso1: recusas", () => {
  it("sobra vazia é obrigatória", () => {
    expect(passo1({ sobraKg: "" })).toEqual({ ok: false, campo: "sobraKg", erro: "Informe a sobra no cocho (kg)." });
    expect(passo1({ sobraKg: "   " })).toMatchObject({ ok: false, campo: "sobraKg", erro: "Informe a sobra no cocho (kg)." });
    expect(validarPasso1({})).toMatchObject({ ok: false, campo: "sobraKg" });
  });

  it("sobra que não é número", () => {
    expect(passo1({ sobraKg: "abc" })).toMatchObject({ ok: false, campo: "sobraKg" });
  });

  it("sobra negativa", () => {
    expect(passo1({ sobraKg: "-5" })).toEqual({ ok: false, campo: "sobraKg", erro: "A sobra não pode ser negativa." });
  });

  it("sobra > 0 sem destino", () => {
    expect(passo1({ sobraKg: "12,5" })).toEqual({ ok: false, campo: "destino", erro: "Escolha o destino da sobra." });
    expect(passo1({ sobraKg: "12,5", destino: "QUALQUER" })).toMatchObject({ ok: false, campo: "destino" });
  });

  it("descarte sem motivo", () => {
    expect(passo1({ sobraKg: "40", destino: "DESCARTE", quantidadeDestinoKg: "30" })).toEqual({
      ok: false,
      campo: "motivoDescarte",
      erro: "Escolha o motivo do descarte.",
    });
    expect(passo1({ sobraKg: "40", destino: "DESCARTE", quantidadeDestinoKg: "30", motivoDescarte: "QUEIMADO" })).toMatchObject({
      ok: false,
      campo: "motivoDescarte",
    });
  });

  it("descarte maior que a sobra", () => {
    expect(passo1({ sobraKg: "40", destino: "DESCARTE", quantidadeDestinoKg: "40,5", motivoDescarte: "SUJO" })).toEqual({
      ok: false,
      campo: "quantidadeDestinoKg",
      erro: "A quantidade descartada não pode passar da sobra (40 kg).",
    });
  });

  it("devolução 0 (ou vazia) é recusada; devolução maior que a sobra também", () => {
    expect(passo1({ sobraKg: "40", destino: "DEVOLVER", quantidadeDestinoKg: "0" })).toEqual({
      ok: false,
      campo: "quantidadeDestinoKg",
      erro: "Informe a quantidade devolvida (kg).",
    });
    expect(passo1({ sobraKg: "40", destino: "DEVOLVER", quantidadeDestinoKg: "" })).toMatchObject({ ok: false, campo: "quantidadeDestinoKg" });
    expect(passo1({ sobraKg: "40", destino: "DEVOLVER", quantidadeDestinoKg: "41" })).toMatchObject({
      ok: false,
      campo: "quantidadeDestinoKg",
      erro: "A quantidade devolvida não pode passar da sobra (40 kg).",
    });
    expect(passo1({ sobraKg: "40", destino: "DESCARTE", quantidadeDestinoKg: "0", motivoDescarte: "SUJO" })).toMatchObject({
      ok: false,
      campo: "quantidadeDestinoKg",
      erro: "Informe a quantidade descartada (kg).",
    });
  });

  it("vazio_dias acima de 60, negativo ou fracionado", () => {
    const esperado = { ok: false, campo: "vazioDias", erro: "Acabou há quantos dias? Use um número inteiro de 0 a 60." };
    expect(passo1({ sobraKg: "0", vazioDias: 61 })).toEqual(esperado);
    expect(passo1({ sobraKg: "0", vazioDias: -1 })).toEqual(esperado);
    expect(passo1({ sobraKg: "0", vazioDias: 2.5 })).toEqual(esperado);
  });
});

describe("F3-P1 — validarPasso1: campos gerados", () => {
  it("C2-E4: sobra 40, descarte 30 MOLHADO → descartada 30, fica 10", () => {
    expect(passo1({ sobraKg: "40", destino: "DESCARTE", quantidadeDestinoKg: "30", motivoDescarte: "MOLHADO", cochoPrecisa: "LIMPAR" })).toEqual({
      ok: true,
      campos: {
        sobra_medida_kg: 40,
        sobra_descartada_kg: 30,
        sobra_motivo_descarte: "MOLHADO",
        sobra_devolvida_estoque_kg: 0,
        vazio_dias: null,
        cocho_precisa: "LIMPAR",
        sobra_kg: 10,
      },
    });
  });

  it("Manter: descartada = devolvida = 0, fica a sobra inteira; vazio_dias ignorado; motivo e quantidade ignorados", () => {
    expect(passo1({ sobraKg: "12,5", destino: "MANTER", quantidadeDestinoKg: "5", motivoDescarte: "SUJO", vazioDias: 3 })).toEqual({
      ok: true,
      campos: {
        sobra_medida_kg: 12.5,
        sobra_descartada_kg: 0,
        sobra_motivo_descarte: null,
        sobra_devolvida_estoque_kg: 0,
        vazio_dias: null,
        cocho_precisa: "NADA",
        sobra_kg: 12.5,
      },
    });
  });

  it("Devolver: devolvida com vírgula decimal, motivo ignorado; devolver tudo deixa fica 0", () => {
    const r = passo1({ sobraKg: "20", destino: "DEVOLVER", quantidadeDestinoKg: "7,25", motivoDescarte: "SUJO", cochoPrecisa: "CONSERTAR" });
    expect(r).toEqual({
      ok: true,
      campos: {
        sobra_medida_kg: 20,
        sobra_descartada_kg: 0,
        sobra_motivo_descarte: null,
        sobra_devolvida_estoque_kg: 7.25,
        vazio_dias: null,
        cocho_precisa: "CONSERTAR",
        sobra_kg: 12.75,
      },
    });
    expect(passo1({ sobraKg: "20", destino: "DEVOLVER", quantidadeDestinoKg: "20" })).toMatchObject({ ok: true, campos: { sobra_kg: 0 } });
  });

  it("4 casas e a conta do que fica sem resíduo de ponto flutuante", () => {
    const r = passo1({ sobraKg: "0,3", destino: "DESCARTE", quantidadeDestinoKg: "0,1", motivoDescarte: "MOFADO" });
    expect(r).toMatchObject({ ok: true, campos: { sobra_medida_kg: 0.3, sobra_descartada_kg: 0.1, sobra_kg: 0.2 } });
    expect(passo1({ sobraKg: "1,23456", destino: "MANTER" })).toMatchObject({ ok: true, campos: { sobra_medida_kg: 1.2346, sobra_kg: 1.2346 } });
  });

  it("sobra 0 com vazio_dias: destino ignorado, campos do destino null", () => {
    expect(passo1({ sobraKg: "0", destino: "DESCARTE", quantidadeDestinoKg: "10", motivoDescarte: "SUJO", vazioDias: 3 })).toEqual({
      ok: true,
      campos: {
        sobra_medida_kg: 0,
        sobra_descartada_kg: null,
        sobra_motivo_descarte: null,
        sobra_devolvida_estoque_kg: null,
        vazio_dias: 3,
        cocho_precisa: "NADA",
        sobra_kg: 0,
      },
    });
    expect(passo1({ sobraKg: "0", vazioDias: 60 })).toMatchObject({ ok: true, campos: { vazio_dias: 60 } });
    expect(passo1({ sobraKg: "0", vazioDias: undefined })).toMatchObject({ ok: true, campos: { vazio_dias: 0 } });
  });

  it("cocho_precisa vazio ou desconhecido → NADA", () => {
    expect(passo1({ sobraKg: "0", cochoPrecisa: "" })).toMatchObject({ ok: true, campos: { cocho_precisa: "NADA" } });
    expect(passo1({ sobraKg: "0", cochoPrecisa: "PINTAR" })).toMatchObject({ ok: true, campos: { cocho_precisa: "NADA" } });
  });

  it("quantidade inicial do destino = a sobra inteira como digitada", () => {
    expect(quantidadeInicialDoDestino("12,5")).toBe("12,5");
    expect(quantidadeInicialDoDestino(" 40 ")).toBe("40");
    expect(quantidadeInicialDoDestino(null)).toBe("");
  });
});

describe("F3-FP — formulacaoPadraoDoCocho", () => {
  const formulacoes = [
    { id: "f1", produto_id: "p1", produto_nome: "Mineral 80" },
    { id: "f2", produto_id: "p2", produto_nome: "Proteinado 40" },
    { id: "f3", produto_id: "p3", produto_nome: "Ração" },
  ];
  const nomeDoProduto = (f) => f.produto_nome;

  it("1ª prioridade: a do último abastecimento (se está na lista)", () => {
    expect(formulacaoPadraoDoCocho({ formulacoes, ultimoEvento: { formulacao_id: "f3" }, produtoPadraoNome: "Mineral 80", nomeDoProduto })).toBe("f3");
  });

  it("2ª prioridade: a do produto padrão do cocho, só se for UMA", () => {
    expect(formulacaoPadraoDoCocho({ formulacoes, ultimoEvento: { formulacao_id: "fora" }, produtoPadraoNome: " proteinado 40 ", nomeDoProduto })).toBe("f2");
    const duas = [...formulacoes, { id: "f4", produto_id: "p2", produto_nome: "Proteinado 40" }];
    expect(formulacaoPadraoDoCocho({ formulacoes: duas, ultimoEvento: null, produtoPadraoNome: "Proteinado 40", nomeDoProduto })).toBe("");
  });

  it("3ª prioridade: a única da lista", () => {
    expect(formulacaoPadraoDoCocho({ formulacoes: [formulacoes[0]], ultimoEvento: null, produtoPadraoNome: "Outro", nomeDoProduto })).toBe("f1");
  });

  it("nenhuma regra serve → ''", () => {
    expect(formulacaoPadraoDoCocho({ formulacoes, ultimoEvento: null, produtoPadraoNome: null, nomeDoProduto })).toBe("");
    expect(formulacaoPadraoDoCocho({ formulacoes: [], ultimoEvento: { formulacao_id: "f1" }, produtoPadraoNome: "Mineral 80", nomeDoProduto })).toBe("");
  });
});

describe("F3-DV — diasParaVoltarPadrao e limitarContador", () => {
  it("4 datas (fora de ordem, com repetida e mais antigas ignoradas): média dos 3 últimos intervalos", () => {
    // Últimas 4 datas distintas: 01, 08, 14, 22 → intervalos 7, 6, 8 → média 7.
    const datas = ["2026-11-14", "2026-10-01", "2026-11-22", "2026-11-01", "2026-11-08", "2026-11-22"];
    expect(diasParaVoltarPadrao({ datasAbastecimentos: datas, prazoCadastro: 30 })).toBe(7);
  });

  it("2 datas: o único intervalo", () => {
    expect(diasParaVoltarPadrao({ datasAbastecimentos: ["2026-11-20", "2026-11-10"], prazoCadastro: 30 })).toBe(10);
  });

  it("arredonda ao inteiro mais próximo", () => {
    // 3 datas: intervalos 5 e 6 → 5,5 → 6; intervalos 5 e 5 e 6 → 5,33 → 5.
    expect(diasParaVoltarPadrao({ datasAbastecimentos: ["2026-11-01", "2026-11-06", "2026-11-12"] })).toBe(6);
    expect(diasParaVoltarPadrao({ datasAbastecimentos: ["2026-11-01", "2026-11-06", "2026-11-11", "2026-11-17"] })).toBe(5);
  });

  it("1 data com prazo do cadastro → o prazo", () => {
    expect(diasParaVoltarPadrao({ datasAbastecimentos: ["2026-11-20"], prazoCadastro: 10 })).toBe(10);
  });

  it("sem histórico nem prazo (ou prazo < 1) → 7", () => {
    expect(diasParaVoltarPadrao({ datasAbastecimentos: [] })).toBe(7);
    expect(diasParaVoltarPadrao({ datasAbastecimentos: ["2026-11-20"], prazoCadastro: 0 })).toBe(7);
    expect(diasParaVoltarPadrao({ datasAbastecimentos: ["inválida", "2026-11-20"], prazoCadastro: null })).toBe(7);
  });

  it("sempre limitado a 1..60", () => {
    expect(diasParaVoltarPadrao({ datasAbastecimentos: ["2026-01-01", "2026-06-01"] })).toBe(60);
    expect(diasParaVoltarPadrao({ datasAbastecimentos: [], prazoCadastro: 90 })).toBe(60);
    expect(diasParaVoltarPadrao({ datasAbastecimentos: ["2026-11-01", "2026-11-02"] })).toBe(1);
  });

  it("contador: inteiro dentro do intervalo; inválido → mínimo", () => {
    expect(limitarContador(0, 1, 60)).toBe(1);
    expect(limitarContador(61, 1, 60)).toBe(60);
    expect(limitarContador(7.6, 1, 60)).toBe(8);
    expect(limitarContador("abc", 0, 60)).toBe(0);
  });
});

describe("F3-LC — linhaDoCocho", () => {
  it("1 pasto", () => {
    expect(linhaDoCocho({ pastos: [{ nome: "Pasto 07", cabecas: 120 }], ritmoKgDia: 62.8 })).toBe("Pasto 07 · 120 animais · consomem ~62,8 kg/dia");
  });

  it("2 pastos", () => {
    expect(
      linhaDoCocho({
        pastos: [
          { nome: "Pasto 07", cabecas: 120 },
          { nome: "Pasto 08", cabecas: 80 },
        ],
        ritmoKgDia: 62.8,
      }),
    ).toBe("Pasto 07 + Pasto 08 · 200 animais (120 + 80) · consomem ~62,8 kg/dia");
  });

  it("sem ritmo > 0 não mostra o consumo; 1 animal no singular; ritmo com 1 casa", () => {
    expect(linhaDoCocho({ pastos: [{ nome: "Pasto 07", cabecas: 1 }], ritmoKgDia: 0 })).toBe("Pasto 07 · 1 animal");
    expect(linhaDoCocho({ pastos: [{ nome: "Pasto 07", cabecas: 120 }], ritmoKgDia: null })).toBe("Pasto 07 · 120 animais");
    expect(linhaDoCocho({ pastos: [{ nome: "Pasto 07", cabecas: 120 }], ritmoKgDia: 65 })).toBe("Pasto 07 · 120 animais · consomem ~65,0 kg/dia");
  });
});

describe("F3-DT — situacaoDaData e avisoAtrasado", () => {
  const hoje = "2026-12-04";

  it("todas as saídas", () => {
    expect(situacaoDaData({ data: "", hoje })).toBe("invalida");
    expect(situacaoDaData({ data: "2026-02-30", hoje })).toBe("invalida");
    expect(situacaoDaData({ data: "2026-12-05", hoje, ultimaData: "2026-11-30" })).toBe("futura");
    expect(situacaoDaData({ data: "2026-11-29", hoje, ultimaData: "2026-11-30" })).toBe("antes_do_ultimo");
    expect(situacaoDaData({ data: hoje, hoje, ultimaData: "2026-11-30" })).toBe("hoje");
    expect(situacaoDaData({ data: "2026-12-01", hoje, ultimaData: "2026-11-30" })).toBe("atrasado");
    expect(situacaoDaData({ data: "2026-12-01", hoje })).toBe("atrasado");
  });

  it("a mesma data do último abastecimento é aceita", () => {
    expect(situacaoDaData({ data: "2026-11-30", hoje, ultimaData: "2026-11-30" })).toBe("atrasado");
    expect(situacaoDaData({ data: hoje, hoje, ultimaData: hoje })).toBe("hoje");
  });

  it("aviso do lançamento atrasado", () => {
    expect(avisoAtrasado("2026-12-01")).toBe("Lançamento atrasado (01/12/2026): sem sugestão.");
  });
});

describe("F3-OS — textoOrigemDaSugestao", () => {
  it("esperado da formulação, sem margem", () => {
    const s = sugestaoDeQuantidade({ ritmoKgDia: 62.8, dias: 7, ficaKg: 10, sobraMedidaKg: 10, origem: "esperado_da_formulacao" });
    expect(textoOrigemDaSugestao(s)).toBe("esperado da formulação");
  });

  it("pelo histórico dos grupos, com o cocho seco: + faltou sal: +10%", () => {
    const s = sugestaoDeQuantidade({ ritmoKgDia: 65, dias: 7, ficaKg: 0, sobraMedidaKg: 0, origem: "historico_dos_grupos" });
    expect(textoOrigemDaSugestao(s)).toBe("pelo histórico dos grupos · faltou sal: +10%");
  });

  it("sem sugestão → ''", () => {
    expect(textoOrigemDaSugestao(sugestaoDeQuantidade({ ritmoKgDia: 0, dias: 7 }))).toBe("");
    expect(textoOrigemDaSugestao(null)).toBe("");
  });
});

describe("F3-RQ — resumoDaQuantidade", () => {
  it("C2-E6: ritmo 62,8; fica 10; 200 kg → dá para 3 dias · volte até", () => {
    const r = resumoDaQuantidade({ data: "2026-12-04", hoje: "2026-12-04", ritmoKgDia: 62.8, ficaKg: 10, quantidadeKg: 200, margem: 0, quantidadeTexto: "200 kg" });
    expect(r).toEqual({
      daParaDias: 3,
      volteAte: "2026-12-07",
      texto: "Com 200 kg dá para 3 dias · volte até 07/12",
      restamHojeKg: null,
      textoRestam: null,
      jaPassou: false,
      textoPassou: null,
    });
  });

  it("quantidade em sacos no texto; 1 dia no singular; sem quantidadeTexto usa kg", () => {
    expect(resumoDaQuantidade({ data: "2026-12-04", hoje: "2026-12-04", ritmoKgDia: 62.8, ficaKg: 10, quantidadeKg: 200, quantidadeTexto: "8 sacos" }).texto).toBe(
      "Com 8 sacos dá para 3 dias · volte até 07/12",
    );
    expect(resumoDaQuantidade({ data: "2026-12-04", hoje: "2026-12-04", ritmoKgDia: 62.8, ficaKg: 0, quantidadeKg: 70 }).texto).toBe(
      "Com 70 kg dá para 1 dia · volte até 05/12",
    );
  });

  it("atrasado: hoje restam ~X kg (pela data informada)", () => {
    // 01/12: 210 kg dão 3 dias → volte até 04/12 (não passou); restam 210 − 62,8 × 3 = 21,6 kg.
    const r = resumoDaQuantidade({ data: "2026-12-01", hoje: "2026-12-04", ritmoKgDia: 62.8, ficaKg: 10, quantidadeKg: 200, quantidadeTexto: "200 kg" });
    expect(r).toMatchObject({
      daParaDias: 3,
      volteAte: "2026-12-04",
      texto: "Com 200 kg dá para 3 dias · volte até 04/12",
      restamHojeKg: 21.6,
      textoRestam: "hoje restam ~21,6 kg",
      jaPassou: false,
      textoPassou: null,
    });
  });

  it("atrasado e já passou: deveria ter voltado em DD/MM (há N dias); restam nunca negativo", () => {
    const r = resumoDaQuantidade({ data: "2026-11-25", hoje: "2026-12-04", ritmoKgDia: 62.8, ficaKg: 10, quantidadeKg: 200, quantidadeTexto: "200 kg" });
    expect(r).toMatchObject({
      volteAte: "2026-11-28",
      restamHojeKg: 0,
      textoRestam: "hoje restam ~0,0 kg",
      jaPassou: true,
      textoPassou: "deveria ter voltado em 28/11 (há 6 dias)",
    });
    expect(resumoDaQuantidade({ data: "2026-11-30", hoje: "2026-12-04", ritmoKgDia: 62.8, ficaKg: 10, quantidadeKg: 200 }).textoPassou).toBe(
      "deveria ter voltado em 03/12 (há 1 dia)",
    );
  });

  it("a margem do cocho seco entra no dá para", () => {
    // Sem margem 200 ÷ 62,8 = 3,2 → 3; com +10%: 200 ÷ 69,08 = 2,9 → 2.
    expect(resumoDaQuantidade({ data: "2026-12-04", hoje: "2026-12-04", ritmoKgDia: 62.8, ficaKg: 0, quantidadeKg: 200, margem: 0.1 }).daParaDias).toBe(2);
  });

  it("sem ritmo > 0, sem quantidade > 0 ou data inválida → null", () => {
    expect(resumoDaQuantidade({ data: "2026-12-04", hoje: "2026-12-04", ritmoKgDia: 0, ficaKg: 10, quantidadeKg: 200 })).toBeNull();
    expect(resumoDaQuantidade({ data: "2026-12-04", hoje: "2026-12-04", ritmoKgDia: 62.8, ficaKg: 10, quantidadeKg: 0 })).toBeNull();
    expect(resumoDaQuantidade({ data: "", hoje: "2026-12-04", ritmoKgDia: 62.8, ficaKg: 10, quantidadeKg: 200 })).toBeNull();
  });
});
