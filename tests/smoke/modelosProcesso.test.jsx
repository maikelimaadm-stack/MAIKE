/**
 * ATIVIDADES-B — cadastro de Modelos de planejamento (lista, formulário com a lista de etapas e corpo de envio).
 * O corpo que sai do formulário passa pela porta (`corpoDeEnvio`) para provar o que chega ao servidor.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";

const avisos = vi.hoisted(() => ({ warning: vi.fn() }));
vi.mock("@/lib/maikeNotify", () => ({
  notifySuccess: vi.fn(),
  notifyWarning: (...a) => avisos.warning(...a),
  notifyError: vi.fn(),
  notifyExclusoesEmpilhadas: vi.fn(),
}));

import FormularioModeloProcesso from "@/components/modelos-processo/FormularioModeloProcesso";
import { MODELOS_PROCESSO_COLUNAS, getModeloProcessoFieldValue } from "@/components/modelos-processo/TabelaModelosProcesso";
import { tipoServeParaModelo } from "@/components/modelos-processo/opcoesModeloProcesso";
import { corpoDeEnvio } from "@/apis/tarefas/modeloProcessoNativePort.js";
import { ApiError, API_ERROR_CODES, getApiErrorMessage } from "@/apis/_core/ApiError";

const TIPOS = [
  { id: "t1", nome: "DESSECAÇÃO", ativo: true, vale_para: "PASTAGEM" },
  { id: "t2", nome: "CALAGEM", ativo: true, vale_para: "AMBOS" },
  { id: "t3", nome: "GRADAGEM PESADA", ativo: true, vale_para: "AMBOS" },
  { id: "t4", nome: "GRADAGEM NIVELADORA", ativo: true, vale_para: "AMBOS" },
  { id: "t5", nome: "ADUBAÇÃO", ativo: true, vale_para: "AMBOS" },
  { id: "t6", nome: "SEMEADURA DE CAPIM", ativo: true, vale_para: "PASTAGEM" },
  { id: "t7", nome: "VEDAÇÃO DO PASTO", ativo: true, vale_para: "PASTAGEM" },
  { id: "t8", nome: "PLANTIO DE SOJA", ativo: true, vale_para: "LAVOURA" },
  { id: "t9", nome: "ROÇADA VELHA", ativo: false, vale_para: "PASTAGEM" },
];

/** A reforma completa de pastagem, como o servidor devolve. */
const REFORMA = {
  id: "mp1",
  nome: "REFORMA COMPLETA DE PASTAGEM",
  vale_para: "PASTAGEM",
  descricao: null,
  ativo: true,
  quantidade_etapas: 7,
  duracao_prevista: 50,
  etapas: [0, 15, 15, 15, 5, 0, 0].map((dias, n) => ({
    id: `e${n + 1}`,
    ordem: n + 1,
    tipo_atividade_id: `t${n + 1}`,
    tipo_atividade_nome: TIPOS[n].nome,
    tipo_atividade_ativo: true,
    dias_apos_anterior: dias,
    observacao: null,
    dia_previsto: [0, 15, 30, 45, 50, 50, 50][n],
  })),
};

const enviar = () => fireEvent.submit(screen.getByTestId("b1-form-modelo-processo"));
const etapas = () => screen.queryAllByTestId(/^modelo-processo-etapa-\d+$/);
const numeros = () => etapas().map((_, n) => screen.getByTestId(`modelo-processo-etapa-${n}-numero`).textContent);
const tipoDaEtapa = (n) => screen.getByRole("combobox", { name: `Tipo de atividade da etapa ${n}` });
const escolherTipo = (n, nome) => {
  fireEvent.click(tipoDaEtapa(n));
  fireEvent.click(screen.getByRole("option", { name: nome }));
};
const opcoesDoTipo = (n) => {
  fireEvent.click(tipoDaEtapa(n));
  const nomes = screen.getAllByRole("option").map((o) => o.textContent);
  fireEvent.keyDown(document.activeElement || document.body, { key: "Escape" });
  return nomes;
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ATIVIDADES-B — lista do Modelo de planejamento", () => {
  it("as colunas padrão são Nome, Vale para, Etapas, Duração prevista e Ativo", () => {
    expect(MODELOS_PROCESSO_COLUNAS.filter((c) => c.default).map((c) => c.label)).toEqual([
      "Nome",
      "Vale para",
      "Etapas",
      "Duração prevista",
      "Ativo",
    ]);
  });

  it("mostra o Vale para, a quantidade de etapas e a duração em dias", () => {
    expect(getModeloProcessoFieldValue(REFORMA, "nome")).toBe("REFORMA COMPLETA DE PASTAGEM");
    expect(getModeloProcessoFieldValue(REFORMA, "vale_para")).toBe("Pastagem");
    expect(getModeloProcessoFieldValue(REFORMA, "quantidade_etapas")).toBe("7");
    expect(getModeloProcessoFieldValue(REFORMA, "duracao_prevista")).toBe("50 dias");
    expect(getModeloProcessoFieldValue({ ...REFORMA, duracao_prevista: 1 }, "duracao_prevista")).toBe("1 dia");
  });

  it("sem os números do servidor, conta pelas etapas", () => {
    const semNumeros = { ...REFORMA, quantidade_etapas: undefined, duracao_prevista: undefined };
    expect(getModeloProcessoFieldValue(semNumeros, "quantidade_etapas")).toBe("7");
    expect(getModeloProcessoFieldValue(semNumeros, "duracao_prevista")).toBe("50 dias");
  });
});

describe("ATIVIDADES-B — Vale para do modelo × do tipo de atividade", () => {
  it("Pastagem aceita Pastagem e Ambos; Lavoura aceita Lavoura e Ambos; Ambos só aceita Ambos", () => {
    expect(["PASTAGEM", "LAVOURA", "AMBOS"].filter((t) => tipoServeParaModelo("PASTAGEM", t))).toEqual(["PASTAGEM", "AMBOS"]);
    expect(["PASTAGEM", "LAVOURA", "AMBOS"].filter((t) => tipoServeParaModelo("LAVOURA", t))).toEqual(["LAVOURA", "AMBOS"]);
    expect(["PASTAGEM", "LAVOURA", "AMBOS"].filter((t) => tipoServeParaModelo("AMBOS", t))).toEqual(["AMBOS"]);
  });
});

describe("ATIVIDADES-B — formulário do Modelo de planejamento", () => {
  it("o gravado abre com as 7 etapas na ordem, o Dia X de cada uma e a duração de 50 dias", () => {
    render(<FormularioModeloProcesso initialData={REFORMA} tiposAtividade={TIPOS} isEditing onSubmit={vi.fn()} />);
    expect(numeros()).toEqual(["Etapa 1", "Etapa 2", "Etapa 3", "Etapa 4", "Etapa 5", "Etapa 6", "Etapa 7"]);
    expect(etapas().map((_, n) => screen.getByTestId(`modelo-processo-etapa-${n}-dia`).textContent)).toEqual([
      "Dia 0",
      "Dia 15",
      "Dia 30",
      "Dia 45",
      "Dia 50",
      "Dia 50",
      "Dia 50",
    ]);
    expect(screen.getByTestId("modelo-processo-duracao").textContent).toBe("50 dias");
    expect(tipoDaEtapa(1).textContent).toContain("DESSECAÇÃO");
  });

  it("na etapa 1 os dias ficam em 0 e travados; nas outras, − e + andam de 0 a 365", () => {
    render(<FormularioModeloProcesso initialData={REFORMA} tiposAtividade={TIPOS} isEditing onSubmit={vi.fn()} />);
    const dias1 = screen.getByTestId("modelo-processo-etapa-0-dias");
    expect(dias1).toHaveProperty("value", "0");
    expect(dias1).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Diminuir dias da etapa 1" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Aumentar dias da etapa 1" })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "Aumentar dias da etapa 2" }));
    expect(screen.getByTestId("modelo-processo-etapa-1-dias")).toHaveProperty("value", "16");
    expect(screen.getByTestId("modelo-processo-etapa-6-dia").textContent).toBe("Dia 51");
    fireEvent.click(screen.getByRole("button", { name: "Diminuir dias da etapa 6" }));
    expect(screen.getByTestId("modelo-processo-etapa-5-dias")).toHaveProperty("value", "0");
    expect(screen.getByRole("button", { name: "Diminuir dias da etapa 6" })).toHaveProperty("disabled", true);

    const dias3 = screen.getByTestId("modelo-processo-etapa-2-dias");
    fireEvent.change(dias3, { target: { value: "999" } });
    fireEvent.blur(dias3);
    expect(screen.getByTestId("modelo-processo-etapa-2-dias")).toHaveProperty("value", "365");
    expect(screen.getByRole("button", { name: "Aumentar dias da etapa 3" })).toHaveProperty("disabled", true);
  });

  it("incluir, remover, subir e descer renumeram sem buracos; quem vira a 1ª vai para o dia 0", () => {
    render(<FormularioModeloProcesso initialData={REFORMA} tiposAtividade={TIPOS} isEditing onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Remover etapa 3" }));
    expect(numeros()).toEqual(["Etapa 1", "Etapa 2", "Etapa 3", "Etapa 4", "Etapa 5", "Etapa 6"]);
    expect(tipoDaEtapa(3).textContent).toContain("GRADAGEM NIVELADORA");

    fireEvent.click(screen.getByTestId("modelo-processo-etapa-incluir"));
    expect(numeros()).toHaveLength(7);
    expect(screen.getByTestId("modelo-processo-etapa-6-numero").textContent).toBe("Etapa 7");

    fireEvent.click(screen.getByRole("button", { name: "Subir etapa 2" }));
    expect(tipoDaEtapa(1).textContent).toContain("CALAGEM");
    expect(tipoDaEtapa(2).textContent).toContain("DESSECAÇÃO");
    expect(screen.getByTestId("modelo-processo-etapa-0-dias")).toHaveProperty("value", "0");
    expect(screen.getByRole("button", { name: "Subir etapa 1" })).toHaveProperty("disabled", true);

    fireEvent.click(screen.getByRole("button", { name: "Descer etapa 2" }));
    expect(tipoDaEtapa(3).textContent).toContain("DESSECAÇÃO");
    expect(screen.getByRole("button", { name: "Descer etapa 7" })).toHaveProperty("disabled", true);
  });

  it("o select mostra só os tipos ativos que servem para o Vale para do modelo", () => {
    render(<FormularioModeloProcesso tiposAtividade={TIPOS} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("modelo-processo-etapa-incluir"));
    const pastagem = opcoesDoTipo(1);
    expect(pastagem).toContain("DESSECAÇÃO");
    expect(pastagem).toContain("CALAGEM");
    expect(pastagem).not.toContain("PLANTIO DE SOJA");
    expect(pastagem.some((o) => o.includes("ROÇADA VELHA"))).toBe(false);
    cleanup();

    render(<FormularioModeloProcesso initialData={{ vale_para: "LAVOURA" }} tiposAtividade={TIPOS} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("modelo-processo-etapa-incluir"));
    const lavoura = opcoesDoTipo(1);
    expect(lavoura).toContain("PLANTIO DE SOJA");
    expect(lavoura).toContain("ADUBAÇÃO");
    expect(lavoura).not.toContain("DESSECAÇÃO");
    cleanup();

    render(<FormularioModeloProcesso initialData={{ vale_para: "AMBOS" }} tiposAtividade={TIPOS} onSubmit={vi.fn()} />);
    fireEvent.click(screen.getByTestId("modelo-processo-etapa-incluir"));
    const ambos = opcoesDoTipo(1);
    expect(ambos.filter((o) => o !== "SELECIONE").sort()).toEqual(["ADUBAÇÃO", "CALAGEM", "GRADAGEM NIVELADORA", "GRADAGEM PESADA"]);
  });

  it("a etapa gravada com tipo inativo ou que não serve continua com o nome, marcada para trocar", () => {
    const comProblema = {
      ...REFORMA,
      etapas: [
        { ordem: 1, tipo_atividade_id: "t9", tipo_atividade_nome: "ROÇADA VELHA", dias_apos_anterior: 0 },
        { ordem: 2, tipo_atividade_id: "t8", tipo_atividade_nome: "PLANTIO DE SOJA", dias_apos_anterior: 3 },
      ],
    };
    render(<FormularioModeloProcesso initialData={comProblema} tiposAtividade={TIPOS} isEditing onSubmit={vi.fn()} />);
    expect(tipoDaEtapa(1).textContent).toContain("ROÇADA VELHA (INATIVO — TROQUE)");
    expect(tipoDaEtapa(2).textContent).toContain("PLANTIO DE SOJA (NÃO SERVE PARA PASTAGEM — TROQUE)");
    const etapa1 = within(screen.getByTestId("modelo-processo-etapa-0"));
    expect(etapa1.getByText("Tipo inativo: troque")).toBeTruthy();
  });

  it("sem etapa não salva e avisa; etapa sem tipo também não", () => {
    const onSubmit = vi.fn();
    render(<FormularioModeloProcesso tiposAtividade={TIPOS} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByPlaceholderText("NOME DO MODELO DE PLANEJAMENTO"), { target: { value: "reforma" } });
    enviar();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(avisos.warning).toHaveBeenLastCalledWith("Atenção", "Inclua pelo menos uma etapa.");
    expect(screen.getByTestId("modelo-processo-etapas-erro")).toBeTruthy();

    fireEvent.click(screen.getByTestId("modelo-processo-etapa-incluir"));
    enviar();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(avisos.warning).toHaveBeenLastCalledWith("Atenção", "Escolha o tipo de atividade da etapa 1.");
  });

  it("o corpo enviado leva as etapas na ordem da tela, com a 1ª em 0 dia, e sem id, ordem ou nome", () => {
    const onSubmit = vi.fn();
    render(<FormularioModeloProcesso tiposAtividade={TIPOS} onSubmit={onSubmit} />);
    fireEvent.change(screen.getByPlaceholderText("NOME DO MODELO DE PLANEJAMENTO"), { target: { value: "reforma rápida" } });
    for (let n = 0; n < 3; n += 1) fireEvent.click(screen.getByTestId("modelo-processo-etapa-incluir"));
    escolherTipo(1, "DESSECAÇÃO");
    escolherTipo(2, "CALAGEM");
    escolherTipo(3, "VEDAÇÃO DO PASTO");
    fireEvent.change(screen.getByTestId("modelo-processo-etapa-1-dias"), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: "Aumentar dias da etapa 3" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Observação da etapa 3" }), { target: { value: "sem gado" } });
    fireEvent.click(screen.getByRole("button", { name: "Subir etapa 3" }));
    enviar();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(corpoDeEnvio(onSubmit.mock.calls[0][0])).toEqual({
      nome: "REFORMA RÁPIDA",
      vale_para: "PASTAGEM",
      descricao: null,
      ativo: true,
      etapas: [
        { tipo_atividade_id: "t1", dias_apos_anterior: 0, observacao: null },
        { tipo_atividade_id: "t7", dias_apos_anterior: 1, observacao: "SEM GADO" },
        { tipo_atividade_id: "t2", dias_apos_anterior: 15, observacao: null },
      ],
    });
  });

  it("a porta tira das etapas o que o servidor não aceita e não manda campo a mais", () => {
    expect(corpoDeEnvio({ id: "mp1", nome: "X", quantidade_etapas: 7, etapas: REFORMA.etapas.slice(0, 2) })).toEqual({
      nome: "X",
      etapas: [
        { tipo_atividade_id: "t1", dias_apos_anterior: 0, observacao: null },
        { tipo_atividade_id: "t2", dias_apos_anterior: 15, observacao: null },
      ],
    });
  });
});

describe("ATIVIDADES-B — mensagens dos erros", () => {
  const doServidor = (code, message, details) => new ApiError(code, { details, cause: { code, message } });

  it("MODELO_PROCESSO_INVALIDO mostra a frase do servidor (que diz a etapa), sem repetir o 'nada foi gravado'", () => {
    expect(
      getApiErrorMessage(
        doServidor(API_ERROR_CODES.MODELO_PROCESSO_INVALIDO, "etapa 3: o tipo de atividade está inativo: troque a etapa; nada foi gravado", {
          field: "tipo_atividade_id",
          reason: "inativo",
          etapa: 3,
        }),
      ),
    ).toBe("Etapa 3: o tipo de atividade está inativo: troque a etapa. Nada foi gravado.");
  });

  it("sem frase do servidor: o número da etapa, ou a frase geral", () => {
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.MODELO_PROCESSO_INVALIDO, { details: { etapa: 2 } }))).toBe(
      "A etapa 2 foi recusada: confira o tipo de atividade e os dias. Nada foi gravado.",
    );
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.MODELO_PROCESSO_INVALIDO))).toBe(
      "O modelo de planejamento foi recusado. Confira as etapas. Nada foi gravado.",
    );
    expect(getApiErrorMessage(doServidor(API_ERROR_CODES.MODELO_PROCESSO_INVALIDO, "<b>x</b>"))).toBe(
      "O modelo de planejamento foi recusado. Confira as etapas. Nada foi gravado.",
    );
  });

  it("nome repetido e não encontrado têm frase própria", () => {
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.MODELO_PROCESSO_NAME_CONFLICT))).toBe("Já existe modelo de planejamento com este nome.");
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.MODELO_PROCESSO_NOT_FOUND))).toContain("não foi encontrado");
  });

  it("TIPO_ATIVIDADE_DELETE_BLOCKED: a frase do servidor (etapa de modelo); sem ela, a do catálogo fala dos dois usos", () => {
    expect(
      getApiErrorMessage(
        doServidor(
          API_ERROR_CODES.TIPO_ATIVIDADE_DELETE_BLOCKED,
          "este tipo de atividade é etapa de modelo de planejamento e não pode ser excluído; inative-o",
        ),
      ),
    ).toBe("Este tipo de atividade é etapa de modelo de planejamento e não pode ser excluído; inative-o.");
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.TIPO_ATIVIDADE_DELETE_BLOCKED))).toBe(
      "Este tipo de atividade está em uso (tipo de tarefa ou modelo de planejamento) e não pode ser excluído. Inative-o em vez de excluir.",
    );
  });
});

describe("Modelo de planejamento sem produtos — o modelo é só a atividade", () => {
  const TIPOS_COM_PRODUTO = TIPOS.map((t) => (t.id === "t5" ? { ...t, pede_produto: true } : t));
  /** Um modelo gravado antes, com produto previsto na etapa de Adubação (o servidor não devolve mais; a tela ignora). */
  const ANTIGO = {
    ...REFORMA,
    etapas: REFORMA.etapas.map((e) =>
      e.tipo_atividade_id === "t5"
        ? { ...e, pede_produto: true, produtos: [{ id: "pp1", ordem: 1, produto_id: "p1", produto_nome: "UREIA", unidade: "KG", dose_por_ha: 2.5 }] }
        : e,
    ),
  };

  it("o formulário não mostra produto nem dose, nem na etapa cujo tipo pede produto", () => {
    render(<FormularioModeloProcesso initialData={ANTIGO} tiposAtividade={TIPOS_COM_PRODUTO} onSubmit={vi.fn()} isEditing />);
    expect(etapas()).toHaveLength(7);
    expect(screen.queryByText(/produtos previstos/i)).toBeNull();
    expect(screen.queryByText(/dose/i)).toBeNull();
    expect(screen.queryByText(/incluir produto/i)).toBeNull();
    expect(screen.queryByText("UREIA")).toBeNull();
    expect(screen.queryAllByTestId(/produto/)).toHaveLength(0);
    expect(screen.queryAllByRole("combobox", { name: /produto/i })).toHaveLength(0);
  });

  it("salvar não manda `produtos` (só tipo, dias e observação em cada etapa)", () => {
    const onSubmit = vi.fn();
    render(<FormularioModeloProcesso initialData={ANTIGO} tiposAtividade={TIPOS_COM_PRODUTO} onSubmit={onSubmit} isEditing />);
    enviar();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const dados = onSubmit.mock.calls[0][0];
    expect(dados.etapas).toHaveLength(7);
    for (const etapa of dados.etapas) {
      expect(Object.keys(etapa).sort()).toEqual(["dias_apos_anterior", "observacao", "tipo_atividade_id"]);
    }
    expect(dados.etapas[4]).toEqual({ tipo_atividade_id: "t5", dias_apos_anterior: 5, observacao: "" });
  });
});
