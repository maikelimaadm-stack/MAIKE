/**
 * D-PROD-409 — pontos em lote: escolhido o tipo no "Para todos" (cocho, depósito, bebedouro), aparecem os dados do tipo
 * que valem para todos os pontos (os mesmos campos do formulário de um ponto), e "Aplicar a todos" os leva a cada ponto.
 *  LD1. Regra pura: `dadosComunsDoTipo` por tipo; `aplicarTipoATodos` com `dados` preenche só os do tipo e os vazios
 *       não apagam o que o ponto já tem (setor e pastos continuam os do lugar de cada ponto).
 *  LD2. Painel: Cocho mostra depósito, produto, limite, metragem e cobertura; Depósito mostra limite e estoque mínimo;
 *       Bebedouro mostra tipo, capacidade, origem e rotinas; um tipo comum não mostra nada a mais. Aplicar a todos
 *       completa os pontos do cocho (nada falta).
 */
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/mapa/useTiposDePonto", () => ({
  useTiposDePonto: () => ({
    iconesConfig: [],
    tiposPonto: [
      { valor: "ic-beb", categoria: "Bebedouro", iconeId: "ic-beb" },
      { valor: "ic-port", categoria: "Porteira", iconeId: "ic-port" },
      { valor: "nativo:COCHO", categoria: "Cocho", iconeId: "" },
      { valor: "nativo:DEPOSITO", categoria: "Depósito", iconeId: "" },
    ],
  }),
}));
vi.mock("@/components/mapa/FormularioPonto", () => ({
  FORMULARIO_PONTO_ID: "f-ponto",
  default: () => null,
  ProdutoSuplementacaoSelect: ({ value, onChange }) => (
    <select aria-label="Produto para todos" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      <option value="SAL MINERAL">SAL MINERAL</option>
    </select>
  ),
}));
// o campo de escolha do motor como <select> (a regra testada é a do lote, não a da lista)
vi.mock("@/components/cadastro/base1/B1Select", () => ({
  default: ({ value, onChange, children, ...resto }) => (
    <select aria-label={resto["aria-label"]} value={value} onChange={onChange}>
      {children}
    </select>
  ),
}));

import { aplicarTipoATodos, conferirPonto, dadosComunsDoTipo } from "@/domain/mapa/cadastroPontosEmLote";
import PainelPontosEmLote from "@/components/mapa/PainelPontosEmLote.jsx";

afterEach(() => cleanup());

describe("LD1 — D409 regra pura dos dados para todos", () => {
  it("os dados do tipo que valem para todos", () => {
    expect(dadosComunsDoTipo("Cocho")).toEqual(["deposito_origem_id", "produto_padrao", "capacidade_cocho_kg", "metragem_cocho_m", "cobertura_cocho"]);
    expect(dadosComunsDoTipo("Depósito")).toEqual(["capacidade_cocho_kg", "estoque_minimo_kg"]);
    expect(dadosComunsDoTipo("Bebedouro")).toContain("capacidade_agua_litros");
    expect(dadosComunsDoTipo("Porteira")).toEqual([]);
  });

  it("aplicar a todos leva os dados preenchidos do tipo; vazios não apagam; o lugar de cada ponto fica", () => {
    const itens = [
      { tempId: "a", nome: "", setor_id: "s1", area_vinculada_ids: ["a1"], deposito_origem_id: "d-perto" },
      { tempId: "b", nome: "", setor_id: "s2", area_vinculada_ids: ["a2"], deposito_origem_id: "" },
    ];
    const r = aplicarTipoATodos(itens, {
      tipo: "Cocho",
      nomeBase: "cocho",
      dados: { deposito_origem_id: "", capacidade_cocho_kg: "500", metragem_cocho_m: "6", cobertura_cocho: "Coberto", estoque_minimo_kg: "99", capacidade_agua_litros: "1" },
    });
    expect(r[0]).toMatchObject({ nome: "COCHO 1", tipo: "Cocho", tipo_categoria: "COCHO", setor_id: "s1", area_vinculada_ids: ["a1"], deposito_origem_id: "d-perto", capacidade_cocho_kg: "500", metragem_cocho_m: "6", cobertura_cocho: "Coberto" });
    // só os campos do cocho: o estoque mínimo (depósito) e a água (bebedouro) não entram
    expect(r[0].estoque_minimo_kg).toBeUndefined();
    expect(r[0].capacidade_agua_litros).toBeUndefined();
    expect(conferirPonto(r[0])).toBeNull();
    // o segundo não tinha depósito perto: falta o depósito (até escolher um para todos)
    expect(conferirPonto(r[1])).toBe("Selecione o depósito vinculado ao cocho.");
    const todos = aplicarTipoATodos(itens, { tipo: "Cocho", dados: { deposito_origem_id: "d1" } });
    expect(todos.map((i) => i.deposito_origem_id)).toEqual(["d1", "d1"]);
    // sem tipo, os dados não mudam nada
    expect(aplicarTipoATodos(itens, { nomeBase: "x", dados: { capacidade_cocho_kg: "1" } })[0].capacidade_cocho_kg).toBeUndefined();
  });
});

function loteFalso(itens) {
  const aplicarATodos = vi.fn();
  return {
    lote: {
      itens,
      aberto: null,
      abrir: vi.fn(),
      remover: vi.fn(),
      alterar: vi.fn(),
      aplicarATodos,
      salvando: false,
      progresso: { feitos: 0, total: 0 },
      conferido: false,
      depositos: [{ id: "d1", nome_ponto: "DEPÓSITO SEDE" }],
    },
    aplicarATodos,
  };
}

const escolherTipo = (valor) => fireEvent.change(screen.getByLabelText("Tipo para todos"), { target: { value: valor } });

describe("LD2 — D409 painel do lote mostra os dados do tipo", () => {
  it("Cocho: depósito, produto, limite, metragem e cobertura; Aplicar a todos leva os dados", () => {
    const { lote, aplicarATodos } = loteFalso([{ tempId: "a", nome: "" }, { tempId: "b", nome: "" }]);
    render(<PainelPontosEmLote lote={lote} aoLado onSalvar={() => {}} />);
    expect(screen.queryByTestId("lote-dados-do-tipo")).toBeNull();
    escolherTipo("nativo:COCHO");
    expect(screen.getByTestId("lote-dados-do-tipo")).toBeTruthy();
    expect(screen.getByLabelText("Depósito para todos")).toBeTruthy();
    expect(screen.getByLabelText("Produto para todos")).toBeTruthy();
    expect(screen.getByText("Limite do cocho (kg)")).toBeTruthy();
    expect(screen.getByLabelText("Cobertura para todos")).toBeTruthy();
    expect(screen.queryByTestId("lote-estoque-minimo")).toBeNull();
    fireEvent.change(screen.getByLabelText("Depósito para todos"), { target: { value: "d1" } });
    fireEvent.change(screen.getByLabelText("Produto para todos"), { target: { value: "SAL MINERAL" } });
    fireEvent.change(screen.getByTestId("lote-capacidade"), { target: { value: "500" } });
    fireEvent.change(screen.getByTestId("lote-metragem"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Cobertura para todos"), { target: { value: "Coberto" } });
    fireEvent.click(screen.getByTestId("lote-aplicar"));
    expect(aplicarATodos).toHaveBeenCalledTimes(1);
    const opcoes = aplicarATodos.mock.calls[0][0];
    expect(opcoes.tipo).toBe("Cocho");
    expect(opcoes.dados).toMatchObject({ deposito_origem_id: "d1", produto_padrao: "SAL MINERAL", capacidade_cocho_kg: "500", metragem_cocho_m: "6", cobertura_cocho: "Coberto" });
    // a regra de verdade com essas opções: o cocho fica completo
    const [p] = aplicarTipoATodos([{ tempId: "a", nome: "C1", setor_id: "s1", area_vinculada_ids: ["a1"] }], opcoes);
    expect(conferirPonto(p)).toBeNull();
  });

  it("Depósito: limite e estoque mínimo; Bebedouro: tipo, capacidade, origem e rotinas; Porteira: nada a mais", () => {
    const { lote } = loteFalso([{ tempId: "a", nome: "" }]);
    render(<PainelPontosEmLote lote={lote} aoLado={false} onSalvar={() => {}} />);
    escolherTipo("nativo:DEPOSITO");
    expect(screen.getByText("Limite do depósito (kg)")).toBeTruthy();
    expect(screen.getByTestId("lote-estoque-minimo")).toBeTruthy();
    expect(screen.queryByTestId("lote-metragem")).toBeNull();
    escolherTipo("ic-beb");
    expect(screen.getByLabelText("Tipo do bebedouro para todos")).toBeTruthy();
    expect(screen.getByTestId("lote-capacidade-agua")).toBeTruthy();
    expect(screen.getByLabelText("Origem da água para todos")).toBeTruthy();
    expect(screen.getByLabelText("Rotina de limpeza para todos")).toBeTruthy();
    escolherTipo("ic-port");
    expect(screen.queryByTestId("lote-dados-do-tipo")).toBeNull();
  });
});
