/**
 * D-PROD-531 — as regras de tela do lançamento de atividades (desenho aprovado): frase da etapa, depósitos do produto,
 * barra do saldo, unidade convertida, lotes automáticos pelo vencimento e escolhidos, lançadas por mês. Dados sintéticos.
 */
import { describe, expect, it } from "vitest";
import {
  barraDoSaldo,
  contaDosLotes,
  converterQuantidade,
  depositoPadrao,
  depositosDoProduto,
  emEstoque,
  filtrarPorOrigem,
  fraseDaEtapa,
  fraseDoTipo,
  lancadasPorMes,
  lotesDeEnvio,
  origemDaLancada,
  quantidadeDaLinha,
  subDoProduto,
  tiposEmOrdem,
  unidadesDoProduto,
} from "@/components/lancar-atividade/regrasDaTela";

const UREIA = { id: "p1", nome: "UREIA", unidade_estoque: "KG", unidades_conversao: [{ sigla: "SC", operacao: "MULTIPLICA", fator: "50", ativa: true, uso_venda: true }] };
const HERBICIDA = { id: "p2", nome: "HERBICIDA", unidade_estoque: "L", unidades_conversao: [], controla_lote: true };

describe("quadros do pasto", () => {
  it("etapa atrasada: frase em vermelho com o que falta", () => {
    const f = fraseDaEtapa({ data_prevista: "2026-12-08", etapa: { medido_em: "HA", falta_ha: 12.5 } }, "2026-12-11");
    expect(f).toEqual({ texto: "Atrasada 3 dias · falta 12,5 ha", atrasada: true });
  });
  it("etapa de hoje e futura", () => {
    expect(fraseDaEtapa({ data_prevista: "2026-12-11", etapa: {} }, "2026-12-11")).toEqual({ texto: "Prevista para hoje", atrasada: false });
    expect(fraseDaEtapa({ data_prevista: "2026-12-15", etapa: {} }, "2026-12-11").texto).toBe("Prevista para 15/12");
  });
  it("tipos ativos em ordem alfabética, com a frase curta", () => {
    const tipos = tiposEmOrdem([{ nome: "ROÇADA" }, { nome: "ADUBAÇÃO" }, { nome: "CALAGEM", ativo: false }]);
    expect(tipos.map((t) => t.nome)).toEqual(["ADUBAÇÃO", "ROÇADA"]);
    expect(fraseDoTipo({ descricao: "Adubo de cobertura\nsegunda linha" })).toBe("Adubo de cobertura");
    expect(fraseDoTipo({ medido_em: "HA" })).toBe("Lançada em hectares");
  });
});

describe("depósito e saldo do produto", () => {
  const depositos = [{ id: "d1", nome: "SEDE" }, { id: "d2", nome: "RETIRO" }, { id: "d3", nome: "GALPÃO" }];
  it("só os depósitos que têm registro do produto, mesmo com saldo zero", () => {
    const lista = depositosDoProduto([{ local_estoque_id: "d2", quantidade: "0.0000" }, { local_estoque_id: "d1", quantidade: "120.5000" }], depositos);
    expect(lista.map((d) => [d.nome, d.saldo])).toEqual([["RETIRO", 0], ["SEDE", 120.5]]);
  });
  it("com o registro do servidor (locais_estoque_ids): só esses, mesmo sem linha de saldo (saldo zero)", () => {
    const produto = { id: "p1", locais_estoque_ids: ["d1", "d3"] };
    const lista = depositosDoProduto([{ local_estoque_id: "d1", quantidade: "10" }], depositos, produto);
    expect(lista.map((d) => [d.nome, d.saldo])).toEqual([["GALPÃO", 0], ["SEDE", 10]]);
    expect(depositosDoProduto(null, depositos, produto).map((d) => [d.nome, d.saldo])).toEqual([["GALPÃO", null], ["SEDE", null]]);
  });
  it("sem a leitura do saldo: todos os depósitos, sem saldo", () => {
    expect(depositosDoProduto(null, depositos).every((d) => d.saldo === null)).toBe(true);
  });
  it("padrão: o único; com mais de um, o de maior saldo; sem saldo, nenhum", () => {
    expect(depositoPadrao([{ id: "d1", saldo: 0 }])).toBe("d1");
    expect(depositoPadrao([{ id: "d1", saldo: 5 }, { id: "d2", saldo: 80 }])).toBe("d2");
    expect(depositoPadrao([{ id: "d1", saldo: 0 }, { id: "d2", saldo: 0 }])).toBe("");
  });
  it("barra: verde, amarela acima de 80% e vermelha quando falta", () => {
    expect(barraDoSaldo(100, 50, "kg")).toEqual({ tom: "verde", pct: 50, texto: "Saldo 100 kg · fica 50 kg" });
    expect(barraDoSaldo(100, 90, "kg")?.tom).toBe("amarelo");
    expect(barraDoSaldo(100, 130, "kg")).toEqual({ tom: "vermelho", pct: 100, texto: "Saldo 100 kg · faltam 30 kg" });
    expect(barraDoSaldo(null, 10, "kg")).toBeNull();
  });
});

describe("unidade convertida", () => {
  it("lista a de estoque e as conversões ativas", () => {
    expect(unidadesDoProduto(UREIA)).toEqual([{ id: "KG", rotulo: "KG" }, { id: "SC", rotulo: "SC (1 SC = 50 KG)" }]);
    expect(unidadesDoProduto(HERBICIDA)).toEqual([{ id: "L", rotulo: "L" }]);
  });
  it("15 SC = 750 kg no estoque; trocar a unidade mantém a quantidade", () => {
    expect(emEstoque("15", UREIA, "SC")).toBe(750);
    expect(converterQuantidade("750", UREIA, "KG", "SC")).toBe("15");
  });
  it("dose do planejamento × ha, na unidade escolhida, até a pessoa mexer", () => {
    expect(quantidadeDaLinha({ dose: 60, manual: false, unidade: "KG" }, UREIA, 12.5)).toBe("750");
    expect(quantidadeDaLinha({ dose: 60, manual: false, unidade: "SC" }, UREIA, 12.5)).toBe("15");
    expect(quantidadeDaLinha({ dose: 60, manual: true, quantidade: "700" }, UREIA, 12.5)).toBe("700");
  });
  it("linha curta: depósito e a conta da conversão; falta depósito em âmbar", () => {
    expect(subDoProduto({ deposito: "SEDE", quantidade: "15", unidade: "SC", produto: UREIA })).toEqual({ texto: "SEDE · = 750 kg", tom: "", quantidade: "15 SC" });
    expect(subDoProduto({ deposito: "", quantidade: "", unidade: "KG", produto: UREIA }).tom).toBe("falta");
    expect(subDoProduto({ deposito: "SEDE", quantidade: "10", unidade: "KG", produto: UREIA, faltaSaldo: true })).toMatchObject({ tom: "erro", texto: "SEDE · saldo não dá" });
  });
});

describe("lotes", () => {
  const lotes = [
    { id: "l1", lote_fabricante: "24D-0901", data_validade: "2026-10-01", vencido: true, quantidade_disponivel: "4" },
    { id: "l2", lote_fabricante: "24D-1104", data_validade: "2027-04-11", vencido: false, quantidade_disponivel: "20" },
  ];
  it("automático pelo vencimento: o vencido entra primeiro, uma linha por lote usado", () => {
    const c = contaDosLotes({ lotes, total: 10, escolha: null });
    expect(c.manual).toBe(false);
    expect(c.fatias.map((f) => [f.nome, f.quantidade, f.vencido])).toEqual([["24D-0901", 4, true], ["24D-1104", 6, false]]);
    expect(c.erro).toBe("");
  });
  it("automático sem saldo bastante: avisa", () => {
    expect(contaDosLotes({ lotes, total: 30, escolha: null }).erro).toBe("Saldo dos lotes insuficiente neste depósito.");
  });
  it("escolhido: a soma tem de ser a quantidade; o lote não passa do saldo", () => {
    expect(contaDosLotes({ lotes, total: 10, escolha: [{ id: "l2", quantidade: "8" }] }).erro).toBe("A soma dos lotes tem de ser a quantidade da linha.");
    expect(contaDosLotes({ lotes, total: 10, escolha: [{ id: "l1", quantidade: "6" }, { id: "l2", quantidade: "4" }] }).erro).toBe("O lote 24D-0901 não tem essa quantidade.");
    const ok = contaDosLotes({ lotes, total: 10, escolha: [{ id: "l2", quantidade: "10" }, { id: "l1", quantidade: "" }] });
    expect(ok.erro).toBe("");
    expect(ok.soma).toBe(10);
  });
  it("só a escolha vai ao servidor; o automático não manda lotes", () => {
    expect(lotesDeEnvio(null)).toBeNull();
    expect(lotesDeEnvio([{ id: "l2", quantidade: "7,5" }, { id: "l1", quantidade: "" }])).toEqual([{ estoque_lote_nota_id: "l2", quantidade: "7.5" }]);
  });
});

describe("lançadas", () => {
  const itens = [
    { chave: "a", origem: "planejamento", data: "2026-12-10", quantidade: 12, medido_em: "HA", etapa: { ordem: 1 } },
    { chave: "b", origem: "avulsa", data: "2026-12-09", quantidade: 4, medido_em: "HA" },
    { chave: "c", origem: "avulsa", data: "2026-11-20", quantidade: 2.5, medido_em: "HA" },
  ];
  it("por mês, o mais novo primeiro, com o total de ha", () => {
    expect(lancadasPorMes(itens).map((m) => [m.titulo, m.ha, m.itens.length])).toEqual([["DEZEMBRO 2026", 16, 2], ["NOVEMBRO 2026", 2.5, 1]]);
  });
  it("filtro Planejado e Sem planejamento", () => {
    expect(filtrarPorOrigem(itens, "planejamento").map((i) => i.chave)).toEqual(["a"]);
    expect(filtrarPorOrigem(itens, "avulsa").map((i) => i.chave)).toEqual(["b", "c"]);
    expect(filtrarPorOrigem(itens, "todas")).toHaveLength(3);
  });
  it("origem na linha", () => {
    expect(origemDaLancada(itens[0])).toBe("Planejado · Etapa 1");
    expect(origemDaLancada(itens[1])).toBe("Sem planejamento");
  });
});
