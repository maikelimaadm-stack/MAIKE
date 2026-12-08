/**
 * ATIVIDADES-C — Processos na área (lista, filtros, formulário com as datas previstas, consulta, cancelar e editar).
 * O corpo que sai do formulário passa pela porta (`corpoDeCriacao`/`corpoDeEdicao`) para provar o que chega ao servidor.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const avisos = vi.hoisted(() => ({ warning: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/maikeNotify", () => ({
  notifySuccess: (...a) => avisos.success(...a),
  notifyWarning: (...a) => avisos.warning(...a),
  notifyError: (...a) => avisos.error(...a),
  notifyInfo: vi.fn(),
  notifyExclusoesEmpilhadas: vi.fn(),
}));

const servicos = vi.hoisted(() => ({
  listarModelosProcesso: vi.fn(),
  listarProcessosArea: vi.fn(),
  listarAreasDaFazenda: vi.fn(),
  criarProcessosArea: vi.fn(),
  atualizarProcessoArea: vi.fn(),
  cancelarProcesso: vi.fn(),
  excluirProcessosArea: vi.fn(),
}));
vi.mock("@/services/tarefaCadastroService", () => servicos);
vi.mock("@/hooks/useGestaoSessao", () => ({ useEmpresaRealSelecionadaId: () => "emp-1" }));

import FormularioProcessoArea from "@/components/processos-area/FormularioProcessoArea";
import DialogoCancelarProcesso from "@/components/processos-area/DialogoCancelarProcesso";
import { PROCESSOS_AREA_COLUNAS, getProcessoAreaFieldValue } from "@/components/processos-area/TabelaProcessosArea";
import {
  FILTRO_TODOS,
  SITUACAO_FILTRO_OPCOES,
  SITUACAO_FILTRO_PADRAO,
  areaServeParaModelo,
  areasQueServem,
  filtrarProcessos,
} from "@/components/processos-area/opcoesProcessoArea";
import { corpoDeCriacao, corpoDeEdicao } from "@/apis/tarefas/processoAreaNativePort.js";
import { ApiError, API_ERROR_CODES, getApiErrorMessage } from "@/apis/_core/ApiError";
import ProcessosArea from "@/pages/ProcessosArea";

const NOMES = [
  "DESSECAÇÃO",
  "CALAGEM",
  "GRADAGEM PESADA",
  "GRADAGEM NIVELADORA",
  "ADUBAÇÃO",
  "SEMEADURA DE CAPIM",
  "VEDAÇÃO DO PASTO",
];
const DIAS = [0, 15, 15, 15, 5, 0, 0];
const DATAS = ["05/01/2027", "20/01/2027", "04/02/2027", "19/02/2027", "24/02/2027", "24/02/2027", "24/02/2027"];

/** A reforma completa de pastagem, como /modelos-processo devolve. */
const REFORMA = {
  id: "mp1",
  nome: "REFORMA COMPLETA DE PASTAGEM",
  vale_para: "PASTAGEM",
  ativo: true,
  etapas: DIAS.map((dias, n) => ({
    id: `e${n + 1}`,
    ordem: n + 1,
    tipo_atividade_id: `t${n + 1}`,
    tipo_atividade_nome: NOMES[n],
    dias_apos_anterior: dias,
    observacao: null,
  })),
};
const SOJA = { id: "mp2", nome: "PLANTIO DE SOJA", vale_para: "LAVOURA", ativo: true, etapas: [REFORMA.etapas[0]] };
const VELHO = { id: "mp3", nome: "MODELO VELHO", vale_para: "PASTAGEM", ativo: false, etapas: [REFORMA.etapas[0]] };
const MODELOS = [REFORMA, SOJA, VELHO];

const AREAS = [
  { id: "a1", empresa_id: "emp-1", nome: "PASTO 1", setor_nome: "RETIRO", tipo_cultura: "Pastagem", tamanho_hectares: 20, ativo: true },
  { id: "a2", empresa_id: "emp-1", nome: "PASTO 2", setor_nome: "RETIRO", tipo_cultura: "Pastagem", tamanho_hectares: 30, ativo: true },
  { id: "a3", empresa_id: "emp-1", nome: "LAVOURA 1", tipo_cultura: "Agricultura", tamanho_hectares: 50, ativo: true },
  { id: "a4", empresa_id: "emp-1", nome: "PASTO INATIVO", tipo_cultura: "Pastagem", tamanho_hectares: 10, ativo: false },
  { id: "a5", empresa_id: "emp-1", nome: "PASTO ABERTO", tipo_cultura: "Pastagem", tamanho_hectares: 12, ativo: true },
  { id: "a6", empresa_id: "emp-1", nome: "RESERVA LEGAL", tipo_cultura: "Reserva", tamanho_hectares: 80, ativo: true },
];

/** Um processo como o servidor devolve (`comoProcessoAreaPublico`). */
const processo = (extra = {}) => ({
  id: "pa1",
  empresa_id: "emp-1",
  area_id: "a5",
  area_nome: "PASTO ABERTO",
  setor_id: "s1",
  setor_nome: "RETIRO",
  area_tamanho_ha: 12,
  modelo_processo_id: "mp1",
  modelo_processo_nome: "REFORMA COMPLETA DE PASTAGEM",
  data_inicio: "2027-01-05",
  area_trabalhada_ha: 12,
  situacao: "ABERTO",
  motivo_cancelamento: null,
  observacao: null,
  quantidade_etapas: 7,
  fim_previsto: "2027-02-24",
  proxima_etapa: { ordem: 1, tipo_atividade_nome: "DESSECAÇÃO", data_prevista: "2027-01-05" },
  etapas: REFORMA.etapas.map((e, n) => ({ ...e, data_prevista: ["2027-01-05", "2027-01-20", "2027-02-04", "2027-02-19", "2027-02-24", "2027-02-24", "2027-02-24"][n] })),
  ...extra,
});
const ABERTO = processo();
const CANCELADO = processo({
  id: "pa2",
  area_id: "a2",
  area_nome: "PASTO 2",
  setor_id: "s2",
  setor_nome: "SEDE",
  situacao: "CANCELADO",
  motivo_cancelamento: "CHUVA",
  proxima_etapa: null,
});

const enviar = () => fireEvent.submit(screen.getByTestId("b1-form-processo-area"));
const datasDasEtapas = () =>
  screen.queryAllByTestId(/^processo-area-etapa-\d+-data$/).map((el) => el.textContent);
const escolherModelo = (nome) => {
  fireEvent.click(screen.getByRole("combobox", { name: /^Modelo/ }));
  fireEvent.click(screen.getByRole("option", { name: nome }));
};
const abrirAreas = () => fireEvent.click(screen.getByRole("combobox", { name: /^Áreas/ }));
const opcoesDeArea = () => {
  abrirAreas();
  const nomes = screen.queryAllByRole("checkbox").map((c) => c.closest("label")?.textContent ?? "");
  fireEvent.keyDown(document.activeElement || document.body, { key: "Escape" });
  return nomes;
};
const marcarArea = (rotulo) => {
  abrirAreas();
  fireEvent.click(screen.getByRole("checkbox", { name: rotulo }));
  fireEvent.keyDown(document.activeElement || document.body, { key: "Escape" });
};
const formularioNovo = (props = {}) =>
  render(
    <FormularioProcessoArea modelos={MODELOS} areas={AREAS} processos={[ABERTO, CANCELADO]} isEditing onSubmit={vi.fn()} {...props} />,
  );

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ATIVIDADES-C — lista do Processo na área", () => {
  it("as colunas padrão são Área, Setor, Modelo, Início, Próxima etapa, Fim previsto e Situação", () => {
    expect(PROCESSOS_AREA_COLUNAS.filter((c) => c.default).map((c) => c.label)).toEqual([
      "Área",
      "Setor",
      "Modelo",
      "Início",
      "Próxima etapa",
      "Fim previsto",
      "Situação",
    ]);
  });

  it("datas em dd/mm/aaaa; a próxima etapa com o nome e a data", () => {
    expect(getProcessoAreaFieldValue(ABERTO, "data_inicio")).toBe("05/01/2027");
    expect(getProcessoAreaFieldValue(ABERTO, "fim_previsto")).toBe("24/02/2027");
    expect(getProcessoAreaFieldValue(ABERTO, "proxima_etapa")).toBe("DESSECAÇÃO em 05/01/2027");
    expect(getProcessoAreaFieldValue(ABERTO, "situacao")).toBe("Aberto");
    expect(getProcessoAreaFieldValue(CANCELADO, "situacao")).toBe("Cancelado");
    expect(getProcessoAreaFieldValue(CANCELADO, "proxima_etapa")).toBe("");
  });

  it("o filtro de situação abre em Aberto (opções Aberto, Cancelado, Todas); Modelo e Setor filtram", () => {
    expect(SITUACAO_FILTRO_PADRAO).toBe("ABERTO");
    expect(SITUACAO_FILTRO_OPCOES.map((o) => o.label)).toEqual(["Aberto", "Cancelado", "Todas"]);
    const todos = [ABERTO, CANCELADO];
    expect(filtrarProcessos(todos, {}).map((p) => p.id)).toEqual(["pa1"]);
    expect(filtrarProcessos(todos, { situacao: "CANCELADO" }).map((p) => p.id)).toEqual(["pa2"]);
    expect(filtrarProcessos(todos, { situacao: "TODAS" }).map((p) => p.id)).toEqual(["pa1", "pa2"]);
    expect(filtrarProcessos(todos, { situacao: "TODAS", setor: "s2" }).map((p) => p.id)).toEqual(["pa2"]);
    expect(filtrarProcessos(todos, { situacao: "TODAS", modelo: "mp2", setor: FILTRO_TODOS })).toEqual([]);
  });
});

describe("ATIVIDADES-C — áreas que o processo pode receber", () => {
  it("Pastagem aceita PASTAGEM e AMBOS; Agricultura aceita LAVOURA e AMBOS; os outros usos nunca", () => {
    expect(["PASTAGEM", "LAVOURA", "AMBOS"].filter((v) => areaServeParaModelo("Pastagem", v))).toEqual(["PASTAGEM", "AMBOS"]);
    expect(["PASTAGEM", "LAVOURA", "AMBOS"].filter((v) => areaServeParaModelo("Agricultura", v))).toEqual(["LAVOURA", "AMBOS"]);
    expect(["PASTAGEM", "LAVOURA", "AMBOS"].filter((v) => areaServeParaModelo("Reserva", v))).toEqual([]);
  });

  it("só ativas, compatíveis e sem processo aberto (o cancelado não prende a área)", () => {
    expect(areasQueServem(AREAS, REFORMA, [ABERTO, CANCELADO]).map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(areasQueServem(AREAS, SOJA, [ABERTO, CANCELADO]).map((a) => a.id)).toEqual(["a3"]);
  });
});

describe("ATIVIDADES-C — formulário Novo", () => {
  it("o Modelo oferece só os modelos ativos", () => {
    formularioNovo();
    fireEvent.click(screen.getByRole("combobox", { name: /^Modelo/ }));
    const nomes = screen.getAllByRole("option").map((o) => o.textContent);
    expect(nomes).toContain("REFORMA COMPLETA DE PASTAGEM");
    expect(nomes).toContain("PLANTIO DE SOJA");
    expect(nomes).not.toContain("MODELO VELHO");
  });

  it("áreas incompatíveis, inativas ou com processo aberto não são oferecidas", () => {
    formularioNovo();
    escolherModelo("REFORMA COMPLETA DE PASTAGEM");
    const opcoes = opcoesDeArea();
    expect(opcoes).toEqual(["PASTO 1 · RETIRO", "PASTO 2 · RETIRO"]);
  });

  it("antes de salvar, as etapas com a data prevista (reforma a partir de 05/01/2027) e o fim previsto", () => {
    formularioNovo();
    escolherModelo("REFORMA COMPLETA DE PASTAGEM");
    fireEvent.change(screen.getByTestId("processo-area-data-inicio"), { target: { value: "2027-01-05" } });
    expect(datasDasEtapas()).toEqual(DATAS);
    const linhas = screen.getAllByTestId(/^processo-area-etapa-\d+$/);
    expect(linhas.map((l) => within(l).getAllByRole("cell")[1].textContent)).toEqual(NOMES);
    expect(within(linhas[0]).getAllByRole("cell")[0].textContent).toBe("1");
    expect(screen.getByTestId("processo-area-fim-previsto").textContent).toBe("24/02/2027");
  });

  it("com 1 área aparece a Área trabalhada (o tamanho do pasto); com várias, some e não vai no corpo", () => {
    const onSubmit = vi.fn();
    formularioNovo({ onSubmit });
    escolherModelo("REFORMA COMPLETA DE PASTAGEM");
    expect(screen.queryByTestId("processo-area-area-trabalhada")).toBeNull();
    marcarArea("PASTO 1 · RETIRO");
    expect(screen.getByTestId("processo-area-area-trabalhada")).toHaveProperty("value", "20");
    fireEvent.change(screen.getByTestId("processo-area-area-trabalhada"), { target: { value: "12,5" } });
    fireEvent.change(screen.getByTestId("processo-area-data-inicio"), { target: { value: "2027-01-05" } });
    enviar();
    expect(corpoDeCriacao(onSubmit.mock.calls[0][0])).toEqual({
      modelo_processo_id: "mp1",
      area_ids: ["a1"],
      data_inicio: "2027-01-05",
      area_trabalhada_ha: 12.5,
    });

    marcarArea("PASTO 2 · RETIRO");
    expect(screen.queryByTestId("processo-area-area-trabalhada")).toBeNull();
    enviar();
    expect(corpoDeCriacao(onSubmit.mock.calls[1][0])).toEqual({
      modelo_processo_id: "mp1",
      area_ids: ["a1", "a2"],
      data_inicio: "2027-01-05",
    });
  });

  it("área trabalhada maior que o pasto não salva", () => {
    const onSubmit = vi.fn();
    formularioNovo({ onSubmit });
    escolherModelo("REFORMA COMPLETA DE PASTAGEM");
    marcarArea("PASTO 1 · RETIRO");
    fireEvent.change(screen.getByTestId("processo-area-area-trabalhada"), { target: { value: "21" } });
    fireEvent.change(screen.getByTestId("processo-area-data-inicio"), { target: { value: "2027-01-05" } });
    enviar();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(avisos.warning).toHaveBeenLastCalledWith("Atenção", "A área trabalhada tem de ser maior que zero e no máximo 20 ha.");
  });

  it("sem modelo, área e data não salva e avisa", () => {
    const onSubmit = vi.fn();
    formularioNovo({ onSubmit });
    enviar();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(avisos.warning).toHaveBeenLastCalledWith("Atenção", "Preencha os campos obrigatórios: Modelo, Áreas, Data de início.");
  });
});

describe("ATIVIDADES-C — consulta e edição", () => {
  it("a consulta mostra o cabeçalho e as etapas com a data prevista e a observação", () => {
    render(<FormularioProcessoArea initialData={CANCELADO} modelos={MODELOS} areas={AREAS} readOnly onSubmit={vi.fn()} />);
    expect(screen.getByTestId("processo-area-consulta-area").textContent).toBe("PASTO 2");
    expect(screen.getByTestId("processo-area-consulta-modelo").textContent).toBe("REFORMA COMPLETA DE PASTAGEM");
    expect(screen.getByTestId("processo-area-situacao").textContent).toBe("Cancelado");
    expect(screen.getByTestId("processo-area-motivo").textContent).toBe("CHUVA");
    expect(datasDasEtapas()).toEqual(DATAS);
    expect(screen.getByRole("columnheader", { name: "Observação" })).toBeTruthy();
  });

  it("editar muda só a data, a área trabalhada e a observação; as datas mudam na hora", () => {
    const onSubmit = vi.fn();
    render(<FormularioProcessoArea initialData={ABERTO} modelos={MODELOS} areas={AREAS} isEditing onSubmit={onSubmit} />);
    expect(screen.queryByRole("combobox", { name: /^Modelo/ })).toBeNull();
    expect(screen.queryByRole("combobox", { name: /^Áreas/ })).toBeNull();
    fireEvent.change(screen.getByTestId("processo-area-data-inicio"), { target: { value: "2027-01-10" } });
    expect(datasDasEtapas()[0]).toBe("10/01/2027");
    expect(screen.getByTestId("processo-area-fim-previsto").textContent).toBe("01/03/2027");
    fireEvent.change(screen.getByTestId("processo-area-area-trabalhada"), { target: { value: "10" } });
    enviar();
    expect(corpoDeEdicao(onSubmit.mock.calls[0][0])).toEqual({ data_inicio: "2027-01-10", area_trabalhada_ha: 10, observacao: null });
  });
});

describe("ATIVIDADES-C — cancelar pede o motivo", () => {
  it("sem motivo não cancela; com motivo, envia em maiúsculas", () => {
    const onConfirmar = vi.fn();
    render(<DialogoCancelarProcesso aberto processo={ABERTO} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    fireEvent.click(screen.getByTestId("cancelar-processo-confirmar"));
    expect(onConfirmar).not.toHaveBeenCalled();
    expect(screen.getByTestId("cancelar-processo-motivo-erro").textContent).toBe("Informe o motivo do cancelamento.");
    fireEvent.change(screen.getByTestId("cancelar-processo-motivo"), { target: { value: "  chuva  " } });
    fireEvent.click(screen.getByTestId("cancelar-processo-confirmar"));
    expect(onConfirmar).toHaveBeenCalledWith("CHUVA");
  });
});

describe("ATIVIDADES-C — tela Processos", () => {
  const montar = () => {
    servicos.listarProcessosArea.mockResolvedValue([ABERTO, CANCELADO]);
    servicos.listarModelosProcesso.mockResolvedValue(MODELOS);
    servicos.listarAreasDaFazenda.mockResolvedValue(AREAS);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <ProcessosArea />
      </QueryClientProvider>,
    );
  };

  it("lista a fazenda selecionada e abre só nos abertos (o filtro de situação começa em Aberto)", async () => {
    montar();
    await waitFor(() => expect(screen.getAllByText("PASTO ABERTO").length).toBeGreaterThan(0));
    expect(screen.getByRole("combobox", { name: "Filtrar por situação" })).toBeTruthy();
    expect(servicos.listarProcessosArea).toHaveBeenCalledWith("emp-1");
    expect(screen.queryByText("PASTO 2")).toBeNull();
  });

  it("o processo aberto tem Editar e Cancelar processo; o cancelado, não", async () => {
    montar();
    await waitFor(() => expect(screen.getAllByText("PASTO ABERTO").length).toBeGreaterThan(0));
    fireEvent.doubleClick(screen.getAllByText("PASTO ABERTO")[0]);
    await waitFor(() => expect(screen.getByTestId("processo-area-consulta-area")).toBeTruthy());
    expect(screen.getByRole("button", { name: /^Editar/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Mais opções" }));
    expect(screen.getByText("Cancelar processo")).toBeTruthy();
  });

  it("com o filtro em Cancelado, o processo cancelado abre sem Editar nem Cancelar processo", async () => {
    montar();
    await waitFor(() => expect(screen.getAllByText("PASTO ABERTO").length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("combobox", { name: "Filtrar por situação" }));
    fireEvent.click(await screen.findByRole("option", { name: "Cancelado" }));
    await waitFor(() => expect(screen.getAllByText("PASTO 2").length).toBeGreaterThan(0));
    expect(screen.queryByText("PASTO ABERTO")).toBeNull();
    fireEvent.doubleClick(screen.getAllByText("PASTO 2")[0]);
    await waitFor(() => expect(screen.getByTestId("processo-area-motivo").textContent).toBe("CHUVA"));
    expect(screen.queryByRole("button", { name: /^Editar/ })).toBeNull();
    const mais = screen.queryByRole("button", { name: "Mais opções" });
    if (mais) fireEvent.click(mais);
    expect(screen.queryByText("Cancelar processo")).toBeNull();
  });
});

describe("ATIVIDADES-C — mensagens dos erros", () => {
  const doServidor = (code, message, details) => new ApiError(code, { details, cause: { code, message } });

  it("mostra a frase do servidor (que diz a área ou a etapa)", () => {
    expect(
      getApiErrorMessage(
        doServidor(API_ERROR_CODES.PROCESSO_AREA_INVALIDO, "área PASTO 1: a área não serve para o \"Vale para\" do modelo; nada foi gravado", {
          reason: "area_incompativel",
        }),
      ),
    ).toBe('Área PASTO 1: a área não serve para o "Vale para" do modelo. Nada foi gravado.');
    expect(
      getApiErrorMessage(
        doServidor(
          API_ERROR_CODES.PROCESSO_AREA_ABERTO_CONFLITO,
          "a área PASTO 5 já tem processo aberto: REFORMA, início 05/01/2027; cancele ou exclua antes; nada foi gravado",
        ),
      ),
    ).toBe("A área PASTO 5 já tem processo aberto: REFORMA, início 05/01/2027; cancele ou exclua antes. Nada foi gravado.");
    expect(
      getApiErrorMessage(
        doServidor(API_ERROR_CODES.MODELO_PROCESSO_DELETE_BLOCKED, "este modelo de processo já foi aplicado em área e não pode ser excluído; inative-o"),
      ),
    ).toBe("Este modelo de processo já foi aplicado em área e não pode ser excluído; inative-o.");
  });

  it("sem frase do servidor, a do catálogo", () => {
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.PROCESSO_AREA_NOT_FOUND))).toContain("não foi encontrado");
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.AREA_PASTAGEM_DELETE_BLOCKED))).toBe(
      "Esta área tem processo e não pode ser excluída. Exclua o processo antes.",
    );
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.PROCESSO_AREA_INVALIDO))).toBe(
      "O processo foi recusado. Confira o modelo e as áreas. Nada foi gravado.",
    );
  });
});
