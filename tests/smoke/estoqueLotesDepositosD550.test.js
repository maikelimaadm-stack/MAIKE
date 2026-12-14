/**
 * D-PROD-550 — lançamentos de estoque organizados: a edição da transferência volta com a unidade e o lote do cadastro,
 * o ajuste espera o saldo do depósito e o lote vencido não pede confirmação.
 */
import { describe, expect, it } from "vitest";
import { formularioDaTransferencia } from "@/lib/estoqueEntradasRegras";
import { formularioVazioAjuste, linhaVaziaAjuste, validarFormularioAjuste } from "@/lib/estoqueAjustesRegras";
import { pendenciaDoLote } from "@/lib/estoqueLotesRegras";
import { depositosDoProduto, depositoValeParaProduto } from "@/lib/depositosDoProduto";

const MOV = {
  produto_id: "p1", produto_nome: "MILHO", quantidade: "12.0000", unidade: "SC",
  produto_unidade_estoque: "SC", produto_controla_lote: true,
  local_origem_id: "l1", local_origem: "GALPÃO", local_destino_id: "l2", local_destino: "SEDE",
};

describe("D-PROD-550 — edição da transferência", () => {
  it("o produto volta com a unidade de estoque e o lote do cadastro", () => {
    const form = formularioDaTransferencia(MOV, "2026-12-11");
    expect(form.itens[0].produto).toMatchObject({ id: "p1", unidade_estoque: "SC", controla_lote: true });
    expect(form.origem).toEqual({ id: "l1", rotulo: "GALPÃO" });
  });

  it("sem o cadastro na linha (servidor antigo): L ou KG pela unidade, sem lote", () => {
    const { produto_unidade_estoque, produto_controla_lote, ...antigo } = MOV;
    void produto_unidade_estoque; void produto_controla_lote;
    const form = formularioDaTransferencia({ ...antigo, unidade: "L" }, "2026-12-11");
    expect(form.itens[0].produto).toMatchObject({ unidade_estoque: "L", controla_lote: false });
  });

  it("SACO do cadastro vira KG, como nas outras telas", () => {
    const form = formularioDaTransferencia({ ...MOV, produto_unidade_estoque: "SACO" }, "2026-12-11");
    expect(form.itens[0].produto.unidade_estoque).toBe("KG");
  });
});

describe("D-PROD-550 — ajuste espera o saldo do depósito", () => {
  const linha = { ...linhaVaziaAjuste(), produto: { id: "p1", rotulo: "MILHO" }, deposito: { id: "l1", rotulo: "GALPÃO" }, unidade: "KG", contado: "10" };
  const form = { ...formularioVazioAjuste(), itens: [linha] };

  it("sem o saldo lido, não salva e diz no depósito", () => {
    const { ok, erros } = validarFormularioAjuste(form, [undefined]);
    expect(ok).toBe(false);
    expect(erros["itens.0.deposito"]).toBe("O saldo deste depósito ainda não foi lido. Espere ou tente de novo.");
  });

  it("com o saldo lido, segue", () => {
    const { ok } = validarFormularioAjuste(form, [{ saldo: "12.0000", custo_medio: "3.0000" }]);
    expect(ok).toBe(true);
  });
});

describe("D-PROD-550 — lote vencido sem confirmação", () => {
  it("o vencido não deixa pendência; só o erro da escolha conta", () => {
    const produto = { id: "p1", controla_lote: true };
    expect(pendenciaDoLote({ produto, erroLote: "", loteVencido: true, confirmaVencido: false })).toBe("");
    expect(pendenciaDoLote({ produto, erroLote: "Escolha os lotes." })).toBe("Escolha os lotes.");
    expect(pendenciaDoLote({ produto: { id: "p2", controla_lote: false }, erroLote: "x" })).toBe("");
  });
});

describe("D-PROD-550 — depósitos da saída e da origem", () => {
  const TODOS = [{ id: "l1" }, { id: "l2" }, { id: "l3" }];
  it("só os depósitos com registro do produto; o que não tem sai ao trocar o produto", () => {
    const produto = { id: "p1", locais_estoque_ids: ["l2"] };
    expect(depositosDoProduto(TODOS, produto)).toEqual([{ id: "l2" }]);
    expect(depositoValeParaProduto("l1", produto)).toBe(false);
    expect(depositoValeParaProduto("l2", produto)).toBe(true);
  });
});
