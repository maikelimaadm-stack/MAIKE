/**
 * A regra do dono para toda lista de depósito ligada a um produto (src/lib/depositosDoProduto.js), nas telas que ainda
 * listavam todos: o filtro de depósito dos Movimentos, o "Lançar" da etapa no Planejamento e as formulações do cocho.
 * E a unidade em lista no produto gasto e no produto previsto do Planejamento. Dados sintéticos.
 */
import { describe, expect, it } from "vitest";
import { depositosDoFiltro } from "@/lib/depositosDoProduto";
import { depositosDaLinha, linhaComProduto, linhasIniciais } from "@/components/processos-area/DialogosEtapa";
import { opcoesDeUnidadeDoProduto, trocarUnidade, unidadeDaDose, unidadeInicialDoProduto } from "@/components/processos-area/unidadesDoProcesso";
import { linhaDeEnvio } from "@/components/processos-area/ProdutosPrevistos";
import { produtosPrevistosDeEnvio } from "@/apis/tarefas/processoAreaNativePort.js";
import { quantidadeDaLinha } from "@/components/lancar-atividade/regrasDaTela";
import { formulacoesDoCocho, temRegistroNoLocal } from "@/components/suplementacao/estoqueSuplementacaoUtils";

const DEPOSITOS = [
  { id: "l1", nome: "GALPÃO" },
  { id: "l2", nome: "SEDE" },
  { id: "l3", nome: "RETIRO" },
];
const UREIA = {
  id: "p1",
  nome: "UREIA",
  unidade_estoque: "KG",
  unidade_principal_estoque: "KG",
  locais_estoque_ids: ["l2"],
  unidades_conversao: [{ sigla: "SC", operacao: "MULTIPLICA", fator: "50", ativa: true, uso_venda: true, equivalencia: "1 SC = 50 KG" }],
};
const SAL = { id: "p2", nome: "SAL", unidade_estoque: "KG", locais_estoque_ids: ["l1", "l3"], unidades_conversao: [] };

describe("Movimentos do Estoque — filtro de depósito acompanha o produto", () => {
  it("sem produto, todos; com produto, só os com registro dele (o filtrado continua)", () => {
    expect(depositosDoFiltro(DEPOSITOS, null)).toEqual(DEPOSITOS);
    expect(depositosDoFiltro(DEPOSITOS, UREIA).map((d) => d.id)).toEqual(["l2"]);
    expect(depositosDoFiltro(DEPOSITOS, UREIA, { manter: "l3" }).map((d) => d.id)).toEqual(["l2", "l3"]);
  });
  it("produto sem a informação (servidor antigo): todos", () => {
    expect(depositosDoFiltro(DEPOSITOS, { id: "p9" })).toEqual(DEPOSITOS);
  });
});

describe("Lançar etapa — depósito do produto gasto", () => {
  const etapa = { produtos_previstos: [{ produto_id: "p1", produto_nome: "UREIA", unidade: "KG", dose_por_ha: "60" }, { produto_id: "p2", produto_nome: "SAL", unidade: "KG", dose_por_ha: "2" }] };

  it("o previsto só vem com depósito quando o produto tem registro num depósito só", () => {
    const linhas = linhasIniciais(etapa, null, DEPOSITOS, [UREIA, SAL]);
    expect(linhas.map((l) => l.local_estoque_id)).toEqual(["l2", ""]);
  });

  it("um depósito só na fazenda não vem escolhido para produto sem registro nele", () => {
    const linhas = linhasIniciais(etapa, null, [{ id: "l1", nome: "GALPÃO" }], [UREIA]);
    expect(linhas[0].local_estoque_id).toBe("");
  });

  it("a lista da linha é a do produto; sem produto, nenhuma; o gravado continua", () => {
    expect(depositosDaLinha(DEPOSITOS, SAL).map((d) => d.id)).toEqual(["l1", "l3"]);
    expect(depositosDaLinha(DEPOSITOS, null)).toEqual([]);
    expect(depositosDaLinha(DEPOSITOS, UREIA, "l1").map((d) => d.id)).toEqual(["l1", "l2"]);
  });

  it("trocar o produto: o depósito que não vale sai (o único do novo vem escolhido)", () => {
    const linha = { produto_id: "p2", local_estoque_id: "l1", unidade: "KG" };
    expect(linhaComProduto(linha, UREIA, DEPOSITOS)).toMatchObject({ produto_id: "p1", local_estoque_id: "l2", unidade: "KG", manual: true });
    expect(linhaComProduto({ ...linha, local_estoque_id: "l3" }, SAL, DEPOSITOS).local_estoque_id).toBe("l3");
    expect(linhaComProduto(linha, null, DEPOSITOS)).toMatchObject({ produto_id: "", local_estoque_id: "" });
  });
});

describe("Planejamento — unidade em lista", () => {
  it("a de estoque e as conversões com uso em saída; a gravada fora da lista continua", () => {
    expect(opcoesDeUnidadeDoProduto(UREIA).map((o) => o.value)).toEqual(["KG", "SC"]);
    expect(opcoesDeUnidadeDoProduto(UREIA, "BAG").map((o) => o.value)).toEqual(["BAG", "KG", "SC"]);
    expect(unidadeInicialDoProduto(UREIA)).toBe("KG");
  });

  it("a dose gravada na unidade do cadastro (SACO legado) é dose na de estoque; na conversão, nela", () => {
    const legado = { ...UREIA, unidade_principal_estoque: "SACO" };
    expect(unidadeDaDose("SACO", legado)).toBe("KG");
    expect(unidadeDaDose("SC", UREIA)).toBe("SC");
    expect(unidadeDaDose("", UREIA)).toBe("KG");
  });

  it("o previsto na conversão: o Lançar etapa começa nela", () => {
    const etapa = { produtos_previstos: [{ produto_id: "p1", unidade: "SC", dose_por_ha: "2" }] };
    expect(linhasIniciais(etapa, null, DEPOSITOS, [UREIA])[0]).toMatchObject({ unidade: "SC", dose: 2 });
  });

  it("trocar a unidade converte a quantidade (a mesma quantidade física)", () => {
    expect(trocarUnidade("100", UREIA, "KG", "SC")).toBe("2");
    expect(trocarUnidade("3", UREIA, "SC", "KG")).toBe("150");
    expect(trocarUnidade("3", null, "SC", "KG")).toBe("3");
  });

  it("o envio do previsto leva a unidade", () => {
    expect(linhaDeEnvio({ produto_id: "p1", dose: "2", unidade: "SC" })).toEqual({ produto_id: "p1", dose_por_ha: "2", unidade: "SC" });
    expect(produtosPrevistosDeEnvio([{ produto_id: "p1", dose_por_ha: "2,5", unidade: "sc" }])).toEqual([{ produto_id: "p1", dose_por_ha: "2.5", unidade: "SC" }]);
    expect(produtosPrevistosDeEnvio([{ produto_id: "p1", dose_por_ha: "2" }])).toEqual([{ produto_id: "p1", dose_por_ha: "2" }]);
  });

  it("Lançar atividade: a dose prevista em SC vira estoque antes da conta dose × ha", () => {
    expect(quantidadeDaLinha({ dose: 2, dose_unidade: "SC", manual: false, unidade: "KG" }, UREIA, 10)).toBe("1000");
    expect(quantidadeDaLinha({ dose: 2, dose_unidade: "SC", manual: false, unidade: "SC" }, UREIA, 10)).toBe("20");
    expect(quantidadeDaLinha({ dose: 60, manual: false, unidade: "KG" }, UREIA, 10)).toBe("600");
  });
});

describe("Lançamento no cocho — formulações do depósito", () => {
  const formulacoes = [
    { id: "f1", nome: "PROTEINADO", produto_id: "p1" },
    { id: "f2", nome: "MINERAL", produto_id: "p2" },
    { id: "f3", nome: "RAÇÃO", produto_id: "p3" },
  ];
  const disponiveis = [{ produto_id: "p2", local_estoque_id: "l1", status: "Disponivel", quantidade_disponivel: "40" }];
  const todas = [...disponiveis, { produto_id: "p1", local_estoque_id: "l1", status: "Esgotado", quantidade_disponivel: "0" }, { produto_id: "p3", local_estoque_id: "l2", status: "Esgotado", quantidade_disponivel: "0" }];
  const base = { formulacoes, localEstoqueId: "l1", lotesNota: disponiveis, lotesComRegistro: todas, nomeDoProduto: () => "" };

  it("saldo zero continua quando o depósito tem o registro do produto; com saldo primeiro", () => {
    expect(temRegistroNoLocal(todas, "p1", "l1")).toBe(true);
    expect(temRegistroNoLocal(todas, "p3", "l1")).toBe(false);
    expect(formulacoesDoCocho(base).map((f) => f.id)).toEqual(["f2", "f1"]);
  });

  it("a formulação já escolhida (edição) continua mesmo fora da regra", () => {
    expect(formulacoesDoCocho({ ...base, atualId: "f3" }).map((f) => f.id)).toEqual(["f2", "f1", "f3"]);
  });

  it("a do produto padrão do cocho continua; sem depósito vinculado, todas", () => {
    expect(formulacoesDoCocho({ ...base, produtoPadraoNome: "Ração", nomeDoProduto: (f) => (f.produto_id === "p3" ? "RAÇÃO" : "") }).map((f) => f.id)).toContain("f3");
    expect(formulacoesDoCocho({ ...base, localEstoqueId: null })).toEqual(formulacoes);
  });
});
