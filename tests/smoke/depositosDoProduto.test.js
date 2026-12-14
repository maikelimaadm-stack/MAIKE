/**
 * D-PROD-531 — a lista de depósitos de um produto: só os depósitos com registro de estoque dele, mesmo com saldo zero.
 */
import { describe, expect, it } from "vitest";
import {
  depositoInicialDoProduto,
  depositosDoProduto,
  depositosDosProdutos,
  depositoValeParaProduto,
  idsComRegistro,
  paginaDeDepositosDoProduto,
  paginaDeDepositosDosProdutos,
} from "@/lib/depositosDoProduto";

const GALPAO = { id: "l1", nome: "GALPÃO" };
const SEDE = { id: "l2", nome: "SEDE" };
const RETIRO = { id: "l3", nome: "RETIRO" };
const TODOS = [GALPAO, SEDE, RETIRO];

describe("D-PROD-531 — depósitos do produto", () => {
  it("mostra só os depósitos com registro do produto, na ordem da lista", () => {
    const ureia = { id: "p1", locais_estoque_ids: ["l3", "l1"] };
    expect(depositosDoProduto(TODOS, ureia)).toEqual([GALPAO, RETIRO]);
  });

  it("depósito com registro e saldo zero continua (o registro é o que conta, não o saldo)", () => {
    // O servidor manda o depósito com camada Esgotado no mesmo campo: aqui ele só precisa estar na lista.
    const zerado = { id: "p2", locais_estoque_ids: ["l2"] };
    expect(depositosDoProduto(TODOS, zerado)).toEqual([SEDE]);
  });

  it("produto sem registro em nenhum depósito: lista vazia", () => {
    expect(depositosDoProduto(TODOS, { id: "p3", locais_estoque_ids: [] })).toEqual([]);
  });

  it("sem produto escolhido, nenhum depósito", () => {
    expect(depositosDoProduto(TODOS, null)).toEqual([]);
  });

  it("produto sem a informação (opção antiga): a lista inteira, como antes", () => {
    expect(depositosDoProduto(TODOS, { id: "p4" })).toEqual(TODOS);
    expect(idsComRegistro({ id: "p4" })).toBeNull();
  });

  it("aceita o formato com local_estoque_id (lista de saldos)", () => {
    const linhas = [{ local_estoque_id: "l1", local_nome: "GALPÃO" }, { local_estoque_id: "l2", local_nome: "SEDE" }];
    expect(depositosDoProduto(linhas, { locais_estoque_ids: ["l2"] })).toEqual([linhas[1]]);
  });

  it("origem de vários produtos: só os depósitos com registro de todos; sem produto, todos", () => {
    const a = { id: "pa", locais_estoque_ids: ["l1", "l2"] };
    const b = { id: "pb", locais_estoque_ids: ["l2", "l3"] };
    expect(depositosDosProdutos(TODOS, [a, b])).toEqual([SEDE]);
    expect(depositosDosProdutos(TODOS, [])).toEqual(TODOS);
    expect(depositosDosProdutos(TODOS, [null, a])).toEqual([GALPAO, SEDE]);
  });

  it("filtra a página do seletor paginado sem mexer no cursor", () => {
    const pagina = { itens: TODOS, has_more: true, next_cursor: "c1" };
    expect(paginaDeDepositosDoProduto(pagina, { locais_estoque_ids: ["l1"] })).toEqual({ itens: [GALPAO], has_more: true, next_cursor: "c1" });
    expect(paginaDeDepositosDosProdutos(pagina, [{ locais_estoque_ids: ["l3"] }])).toEqual({ itens: [RETIRO], has_more: true, next_cursor: "c1" });
  });

  it("o depósito escolhido vale para o produto só se tiver registro dele", () => {
    const p = { locais_estoque_ids: ["l1"] };
    expect(depositoValeParaProduto("l1", p)).toBe(true);
    expect(depositoValeParaProduto("l2", p)).toBe(false);
    expect(depositoValeParaProduto("", p)).toBe(false);
    expect(depositoValeParaProduto("l2", { id: "antigo" })).toBe(true);
  });

  it("edição: o depósito gravado na linha continua, mesmo sem registro", () => {
    expect(depositosDoProduto(TODOS, { locais_estoque_ids: ["l1"] }, { manter: "l3" })).toEqual([GALPAO, RETIRO]);
    expect(depositosDoProduto(TODOS, null, { manter: "l2" })).toEqual([SEDE]);
  });

  it("um depósito só com registro já vem escolhido; com dois ou nenhum, vazio", () => {
    expect(depositoInicialDoProduto(TODOS, { locais_estoque_ids: ["l2"] })).toBe("l2");
    expect(depositoInicialDoProduto(TODOS, { locais_estoque_ids: ["l1", "l2"] })).toBe("");
    expect(depositoInicialDoProduto(TODOS, { locais_estoque_ids: [] })).toBe("");
    expect(depositoInicialDoProduto([GALPAO], { id: "antigo" })).toBe("l1");
  });
});
