/**
 * ATIVIDADES-A — cadastro de Tipos de atividade (formulário, lista e corpo de envio) e o "Gera atividade" do Tipo de
 * tarefa. O corpo que sai do formulário passa pela porta (`corpoDeEnvio`) para provar o que chega ao servidor.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const avisos = vi.hoisted(() => ({ warning: vi.fn() }));
vi.mock("@/lib/maikeNotify", () => ({
  notifySuccess: vi.fn(),
  notifyWarning: (...a) => avisos.warning(...a),
  notifyError: vi.fn(),
  notifyExclusoesEmpilhadas: vi.fn(),
}));

import FormularioTipoAtividade from "@/components/tipos-atividade/FormularioTipoAtividade";
import { getTipoAtividadeFieldValue } from "@/components/tipos-atividade/TabelaTiposAtividade";
import FormularioTipoTarefa from "@/components/tipos-tarefa/FormularioTipoTarefa";
import { corpoDeEnvio as corpoDoTipoAtividade } from "@/apis/tarefas/tipoAtividadeNativePort.js";
import { corpoDeEnvio as corpoDoTipoTarefa } from "@/apis/tarefas/tipoTarefaNativePort.js";
import { ApiError, API_ERROR_CODES, getApiErrorMessage } from "@/apis/_core/ApiError";

const CAMPOS_DO_TIPO_TAREFA = ["nome_tipo", "grupo_atividade_id", "ativo", "descricao", "tipo_atividade_id"];

const GRUPOS = [
  { id: "g1", nome_grupo: "Pastagem", ativo: true },
  { id: "g2", nome_grupo: "Antigo", ativo: false },
];

const escolher = (campo, opcao) => {
  fireEvent.click(screen.getByRole("combobox", { name: campo }));
  fireEvent.click(screen.getByRole("option", { name: opcao }));
};

const enviar = (testId) => fireEvent.submit(screen.getByTestId(testId));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ATIVIDADES-A — formulário do Tipo de atividade", () => {
  it("novo: envia nome e descrição em maiúsculas, grupo, padrões (Pastagem, Hectare), o que pede e sem carência", () => {
    const onSubmit = vi.fn();
    render(<FormularioTipoAtividade grupos={GRUPOS} onSubmit={onSubmit} onCancel={() => {}} />);

    fireEvent.change(screen.getByPlaceholderText(/^NOME DO TIPO DE ATIVIDADE$/i), { target: { value: "roçada" } });
    escolher("Grupo", "PASTAGEM");
    escolher("Medido em", "Hora");
    fireEvent.click(screen.getByRole("switch", { name: "Pede produto" }));
    fireEvent.click(screen.getByRole("switch", { name: "Pede mão de obra" }));
    fireEvent.change(screen.getByPlaceholderText(/^DESCRIÇÃO DO TIPO DE ATIVIDADE$/i), { target: { value: "manual" } });
    enviar("b1-form-tipo-atividade");

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(corpoDoTipoAtividade(onSubmit.mock.calls[0][0])).toEqual({
      nome: "ROÇADA",
      grupo_atividade_id: "g1",
      vale_para: "PASTAGEM",
      medido_em: "HORA",
      pede_produto: true,
      pede_maquina: false,
      pede_mao_de_obra: true,
      tem_carencia: false,
      dias_carencia: null,
      descricao: "MANUAL",
      ativo: true,
    });
  });

  it("sem nome ou grupo não envia", () => {
    const onSubmit = vi.fn();
    render(<FormularioTipoAtividade grupos={GRUPOS} onSubmit={onSubmit} onCancel={() => {}} />);
    enviar("b1-form-tipo-atividade");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(avisos.warning).toHaveBeenCalledWith("Atenção", "Preencha os campos obrigatórios: Nome e Grupo.");
  });

  it("o campo Dias só aparece com carência; vazio, 0 e 366 são recusados antes de enviar; 30 vai como número", () => {
    const onSubmit = vi.fn();
    render(
      <FormularioTipoAtividade
        initialData={{ nome: "HERBICIDA", grupo_atividade_id: "g1" }}
        grupos={GRUPOS}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );
    expect(screen.queryByLabelText("Dias de carência")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Tem carência" }));
    const dias = screen.getByLabelText("Dias de carência");

    for (const valor of ["", "0", "366"]) {
      fireEvent.change(dias, { target: { value: valor } });
      enviar("b1-form-tipo-atividade");
      expect(onSubmit, valor).not.toHaveBeenCalled();
    }
    expect(avisos.warning).toHaveBeenLastCalledWith("Atenção", "Com carência, informe os dias (de 1 a 365).");
    expect(screen.getByText("De 1 a 365 dias.")).toBeTruthy();

    fireEvent.change(dias, { target: { value: "30" } });
    enviar("b1-form-tipo-atividade");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ tem_carencia: true, dias_carencia: 30 });
  });

  it("desligar a carência de um tipo gravado esconde Dias e manda dias_carencia null", () => {
    const onSubmit = vi.fn();
    render(
      <FormularioTipoAtividade
        initialData={{ id: "ta1", nome: "HERBICIDA", grupo_atividade_id: "g1", tem_carencia: true, dias_carencia: 30 }}
        grupos={GRUPOS}
        isEditing
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByLabelText("Dias de carência")).toHaveProperty("value", "30");
    fireEvent.click(screen.getByRole("switch", { name: "Tem carência" }));
    expect(screen.queryByLabelText("Dias de carência")).toBeNull();
    enviar("b1-form-tipo-atividade");
    const corpo = corpoDoTipoAtividade(onSubmit.mock.calls[0][0]);
    expect(corpo).toMatchObject({ tem_carencia: false, dias_carencia: null });
    expect(Object.prototype.hasOwnProperty.call(corpo, "dias_carencia")).toBe(true);
  });

  it("a porta não manda campo que o servidor não aceita (ex.: grupo_atividade_nome)", () => {
    expect(corpoDoTipoAtividade({ nome: "X", grupo_atividade_id: "g1", grupo_atividade_nome: "PASTAGEM", id: "ta1" })).toEqual({
      nome: "X",
      grupo_atividade_id: "g1",
    });
  });
});

describe("ATIVIDADES-A — lista do Tipo de atividade", () => {
  const item = {
    nome: "HERBICIDA",
    grupo_atividade_nome: "PASTAGEM",
    vale_para: "AMBOS",
    medido_em: "HA",
    pede_produto: true,
    pede_maquina: true,
    pede_mao_de_obra: true,
    tem_carencia: true,
    dias_carencia: 30,
  };

  it("mostra Vale para, Medido em, o que pede e a carência em texto", () => {
    expect(getTipoAtividadeFieldValue(item, "vale_para")).toBe("Ambos");
    expect(getTipoAtividadeFieldValue(item, "medido_em")).toBe("Hectare (ha)");
    expect(getTipoAtividadeFieldValue(item, "pede")).toBe("produto, máquina, mão de obra");
    expect(getTipoAtividadeFieldValue(item, "carencia")).toBe("30 dias");
  });

  it("sem nada pedido e sem carência, as colunas ficam vazias (a grade mostra –)", () => {
    const vazio = { ...item, pede_produto: false, pede_maquina: false, pede_mao_de_obra: false, tem_carencia: false, dias_carencia: null };
    expect(getTipoAtividadeFieldValue(vazio, "pede")).toBe("");
    expect(getTipoAtividadeFieldValue(vazio, "carencia")).toBe("");
  });
});

describe("ATIVIDADES-A — Gera atividade no Tipo de tarefa", () => {
  const TIPOS_ATIVIDADE = [
    { id: "ta1", nome: "Roçada", ativo: true },
    { id: "ta2", nome: "Gradagem", ativo: false },
  ];

  it("escolhe um tipo de atividade ativo e envia tipo_atividade_id; os inativos não aparecem", () => {
    const onSubmit = vi.fn();
    render(
      <FormularioTipoTarefa
        initialData={{ nome_tipo: "LIMPAR PASTO", grupo_atividade_id: "g1" }}
        grupos={GRUPOS}
        tiposAtividade={TIPOS_ATIVIDADE}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("combobox", { name: "Gera atividade" }));
    expect(screen.queryByRole("option", { name: /GRADAGEM/ })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: /^ROÇADA$/i }));
    enviar("b1-form-tipo-tarefa");
    expect(corpoDoTipoTarefa(onSubmit.mock.calls[0][0], CAMPOS_DO_TIPO_TAREFA)).toMatchObject({ tipo_atividade_id: "ta1" });
  });

  it("o gravado inativo continua visível como (INATIVO); NÃO GERA envia null", () => {
    const onSubmit = vi.fn();
    render(
      <FormularioTipoTarefa
        initialData={{ id: "tt1", nome_tipo: "GRADEAR", grupo_atividade_id: "g1", tipo_atividade_id: "ta2" }}
        grupos={GRUPOS}
        tiposAtividade={TIPOS_ATIVIDADE}
        isEditing
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Gera atividade" }).textContent).toContain("GRADAGEM (INATIVO)");
    escolher("Gera atividade", "Não gera");
    enviar("b1-form-tipo-tarefa");
    const corpo = corpoDoTipoTarefa(onSubmit.mock.calls[0][0], CAMPOS_DO_TIPO_TAREFA);
    expect(corpo.tipo_atividade_id).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(corpo, "tipo_atividade_id")).toBe(true);
  });

  it("sem escolha, o tipo de tarefa novo vai com tipo_atividade_id null (não gera)", () => {
    const onSubmit = vi.fn();
    render(
      <FormularioTipoTarefa
        initialData={{ nome_tipo: "VISTORIA", grupo_atividade_id: "g1" }}
        grupos={GRUPOS}
        tiposAtividade={TIPOS_ATIVIDADE}
        onSubmit={onSubmit}
        onCancel={() => {}}
      />,
    );
    expect(screen.getByRole("combobox", { name: "Gera atividade" }).textContent).toContain("Não gera");
    enviar("b1-form-tipo-tarefa");
    expect(onSubmit.mock.calls[0][0].tipo_atividade_id).toBeNull();
  });
});

describe("ATIVIDADES-A — mensagens dos erros", () => {
  it("TIPO_ATIVIDADE_INVALIDO usa o campo e o motivo; motivo desconhecido fica com a frase geral", () => {
    const erro = (details) => new ApiError(API_ERROR_CODES.TIPO_ATIVIDADE_INVALIDO, { details });
    expect(getApiErrorMessage(erro({ field: "dias_carencia", reason: "obrigatorio" }))).toBe(
      "Com carência, informe os dias (de 1 a 365). Nada foi gravado.",
    );
    expect(getApiErrorMessage(erro({ field: "grupo_atividade_id", reason: "inativo" }))).toBe(
      "O grupo está inativo: escolha um grupo ativo. Nada foi gravado.",
    );
    expect(getApiErrorMessage(erro({ field: "tipo_atividade_id", reason: "inativo" }))).toBe(
      "O tipo de atividade está inativo: escolha um tipo de atividade ativo. Nada foi gravado.",
    );
    expect(getApiErrorMessage(erro({ field: "x", reason: "y" }))).toBe("O tipo de atividade foi recusado. Nada foi gravado.");
  });

  it("o código antigo TIPO_ATIVIDADE_PADRAO_INVALIDO saiu", () => {
    expect(Object.prototype.hasOwnProperty.call(API_ERROR_CODES, "TIPO_ATIVIDADE_PADRAO_INVALIDO")).toBe(false);
  });
});
