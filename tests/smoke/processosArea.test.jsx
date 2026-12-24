/**
 * ATIVIDADES-C — Processos na área (lista, filtros, formulário com as datas previstas, consulta, cancelar e editar).
 * O corpo que sai do formulário passa pela porta (`corpoDeCriacao`/`corpoDeEdicao`) para provar o que chega ao servidor.
 * ATIVIDADES-D — lançar a etapa: coluna e filtro de atraso, filtro Concluído, etapas com situação/feito/atraso, ações
 * pelo `pode` do servidor, formulário "Lançar" (padrões e corpo sem situação), pular com motivo, recusa do servidor na
 * janela, editar e excluir lançamento.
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
  paginarProcessosArea: async (pedido) => (await import("./helpers/paginasDosProcessos.js")).paginarComALista(servicos.listarProcessosArea)(pedido),
  renovarCopiaDosProcessos: vi.fn(),
  listarAreasDaFazenda: vi.fn(),
  criarProcessosArea: vi.fn(),
  atualizarProcessoArea: vi.fn(),
  cancelarProcesso: vi.fn(),
  excluirProcessosArea: vi.fn(),
  lancarApontamento: vi.fn(),
  editarApontamento: vi.fn(),
  excluirApontamento: vi.fn(),
  pularEtapa: vi.fn(),
  desfazerPuloEtapa: vi.fn(),
  reabrirEtapa: vi.fn(),
  trocarProdutosPrevistos: vi.fn(),
  listarProdutosParaProcesso: async () => [],
  listarDepositosParaProcesso: async () => [],
  // ATIVIDADES-E2
  listarMaquinasParaProcesso: async () => [],
  listarImplementosParaProcesso: async () => [],
  listarFuncionariosParaProcesso: async () => [],
  lerLeituraDaMaquina: async () => null,
  // D-PROD-565: "Lançar etapa" abre a tela cheia de "Lançar atividade" (useLancarAtividadeDados).
  listarTiposAtividade: async () => [],
  listarAvulsos: vi.fn(async () => []),
  listarCentrosDeCustoParaProcesso: async () => [],
  lancarAvulso: vi.fn(),
  lancarAvulsoLote: vi.fn(),
  editarAvulso: vi.fn(),
  excluirAvulso: vi.fn(),
}));
vi.mock("@/services/tarefaCadastroService", () => servicos);
vi.mock("@/services/sessionService", async (orig) => ({
  ...(await orig()),
  getCurrentUser: vi.fn(async () => ({ login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true })),
  carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock("@/hooks/useGestaoSessao", () => ({ useEmpresaRealSelecionadaId: () => "emp-1" }));
// A tela cheia do lançamento lê quem está lançando (o "Operador responsável" já vem com a sessão).
vi.mock("@/lib/AuthContext", async (orig) => ({ ...(await orig()), useAuth: () => ({ user: { id: "u-1", nome: "Ana Lima" } }) }));

import FormularioProcessoArea from "@/components/processos-area/FormularioProcessoArea";
import DialogoCancelarProcesso from "@/components/processos-area/DialogoCancelarProcesso";
import {
  PROCESSOS_AREA_COLUNAS,
  colunasDosProcessos,
  compararProcessosParaOrdenar,
  getProcessoAreaFieldValue,
} from "@/components/processos-area/TabelaProcessosArea";
import DialogoCustoPorPasto from "@/components/processos-area/DialogoCustoPorPasto";
import { ACTION_LABELS, EXTRA_ACTION_KEYS_BY_PAGE } from "@/lib/permissions";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  FILTRO_TODOS,
  SITUACAO_FILTRO_OPCOES,
  SITUACAO_FILTRO_PADRAO,
  algumTemCusto,
  areaServeParaModelo,
  areasQueServem,
  custoPorPasto,
  filtrarProcessos,
} from "@/components/processos-area/opcoesProcessoArea";
import EtapasDoProcesso from "@/components/processos-area/EtapasDoProcesso";
import { DialogoLancarEtapa, DialogoPularEtapa } from "@/components/processos-area/DialogosEtapa";
import {
  corpoDeCriacao,
  corpoDeEdicao,
  corpoDoApontamento,
  corpoDaEdicaoDoApontamento,
  corpoDoAvulso,
  corpoDaEdicaoDoAvulso,
  lotesDeEnvio,
  produtosDeEnvio,
} from "@/apis/tarefas/processoAreaNativePort.js";
import { ApiError, API_ERROR_CODES, getApiErrorMessage } from "@/apis/_core/ApiError";
import ProcessosArea from "@/pages/ProcessosArea";
import { carregarPermissaoEfetiva, getCurrentUser } from "@/services/sessionService";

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
  it("as colunas padrão são Área, Setor, Modelo, Início, Próxima etapa, Atraso, Fim previsto e Situação", () => {
    expect(PROCESSOS_AREA_COLUNAS.filter((c) => c.default).map((c) => c.label)).toEqual([
      "Área",
      "Setor",
      "Modelo",
      "Início",
      "Próxima etapa",
      "Atraso",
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

  it("o filtro de situação abre em Aberto (opções Aberto, Concluído, Cancelado, Todas); Modelo e Setor filtram", () => {
    expect(SITUACAO_FILTRO_PADRAO).toBe("ABERTO");
    expect(SITUACAO_FILTRO_OPCOES.map((o) => o.label)).toEqual(["Aberto", "Concluído", "Cancelado", "Todas"]);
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
    expect(opcoes).toEqual(["PASTO 1", "PASTO 2"]);
  });

  it("primeiro o setor: as áreas são as dele, e trocar o setor mantém as já marcadas (D-PROD-761)", () => {
    const areas = [...AREAS, { ...AREAS[0], id: "a9", nome: "PASTO 9", setor_nome: "SEDE" }];
    formularioNovo({ areas });
    expect(screen.getByRole("combobox", { name: "Setor" })).toBeDisabled();
    escolherModelo("REFORMA COMPLETA DE PASTAGEM");
    expect(screen.getByRole("combobox", { name: /^Áreas/ })).toBeDisabled();
    const escolherSetor = (/** @type {string} */ nome) => {
      fireEvent.click(screen.getByRole("combobox", { name: "Setor" }));
      fireEvent.click(screen.getByRole("option", { name: nome }));
    };
    escolherSetor("RETIRO");
    expect(opcoesDeArea()).toEqual(["PASTO 1", "PASTO 2"]);
    marcarArea("PASTO 1");
    escolherSetor("SEDE");
    expect(opcoesDeArea()).toEqual(["PASTO 1 · RETIRO", "PASTO 9"]);
    expect(screen.getByRole("combobox", { name: /^Áreas/ })).toHaveValue("PASTO 1 · RETIRO");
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
    marcarArea("PASTO 1");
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

    marcarArea("PASTO 2");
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
    marcarArea("PASTO 1");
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
    expect(screen.getByRole("columnheader", { name: "Tipo de atividade" })).toBeTruthy();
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
    expect(screen.getByText("Cancelar planejamento")).toBeTruthy();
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
    expect(screen.queryByText("Cancelar planejamento")).toBeNull();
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
          "a área PASTO 5 já tem planejamento aberto: REFORMA, início 05/01/2027; cancele ou exclua antes; nada foi gravado",
        ),
      ),
    ).toBe("A área PASTO 5 já tem planejamento aberto: REFORMA, início 05/01/2027; cancele ou exclua antes. Nada foi gravado.");
    expect(
      getApiErrorMessage(
        doServidor(API_ERROR_CODES.MODELO_PROCESSO_DELETE_BLOCKED, "este modelo de processo já foi aplicado em área e não pode ser excluído; inative-o"),
      ),
    ).toBe("Este modelo de processo já foi aplicado em área e não pode ser excluído; inative-o.");
  });

  it("sem frase do servidor, a do catálogo", () => {
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.PROCESSO_AREA_NOT_FOUND))).toContain("não foi encontrado");
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.AREA_PASTAGEM_DELETE_BLOCKED))).toBe(
      "Esta área tem planejamento e não pode ser excluída. Exclua o planejamento antes.",
    );
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.PROCESSO_AREA_INVALIDO))).toBe(
      "O planejamento foi recusado. Confira o modelo e as áreas. Nada foi gravado.",
    );
  });
});

// ── ATIVIDADES-D — lançar a etapa ──────────────────────────────────────────────────────────────────────────────

const SEM_PODER = { lancar: false, pular: false, reabrir: false, desfazer_pulo: false };
const DATAS_PREVISTAS = ["2027-01-05", "2027-01-20", "2027-02-04", "2027-02-19", "2027-02-24", "2027-02-24", "2027-02-24"];
/** Uma etapa como o servidor devolve (fatia D). */
const etapaD = (n, extra = {}) => ({
  ...REFORMA.etapas[n],
  medido_em: "HA",
  situacao: "PENDENTE",
  data_conclusao: null,
  motivo_pulo: null,
  data_prevista: DATAS_PREVISTAS[n],
  atraso_dias: null,
  feito_total: 0,
  falta_ha: 60,
  pode: SEM_PODER,
  apontamentos: [],
  ...extra,
});
const AP1 = { id: "ap1", data: "2027-01-06", quantidade: 40, medido_em: "HA", concluiu_etapa: false, observacao: null, usuario_id: "u1", usuario_nome: "JOÃO", created_date: "2027-01-06T12:00:00Z" };
const AP2 = { id: "ap2", data: "2027-01-07", quantidade: 20, medido_em: "HA", concluiu_etapa: true, observacao: "FIM", usuario_id: "u2", usuario_nome: "MARIA", created_date: "2027-01-07T12:00:00Z" };
const AP3 = { id: "ap3", data: "2027-01-22", quantidade: 20, medido_em: "HA", concluiu_etapa: false, observacao: null, usuario_id: "u1", usuario_nome: "JOÃO", created_date: "2027-01-22T12:00:00Z" };

/** Um processo aberto com a 1ª etapa feita, a 2ª em andamento (atrasada) e a 4ª pulada. */
const comLancamentos = (extra = {}) =>
  processo({
    area_trabalhada_ha: 60,
    area_tamanho_ha: 60,
    hoje: "2027-01-25",
    atraso_dias: 5,
    proxima_etapa: { id: "e2", ordem: 2, tipo_atividade_nome: "CALAGEM", data_prevista: "2027-01-20", atraso_dias: 5 },
    pode_editar_apontamentos: true,
    pode_excluir_apontamentos: true,
    etapas: [
      etapaD(0, { situacao: "FEITA", data_conclusao: "2027-01-07", feito_total: 60, falta_ha: 0, apontamentos: [AP1, AP2], pode: { ...SEM_PODER, reabrir: true } }),
      etapaD(1, { situacao: "EM_ANDAMENTO", feito_total: 20, falta_ha: 40, atraso_dias: 5, apontamentos: [AP3], pode: { ...SEM_PODER, lancar: true } }),
      etapaD(2, { medido_em: "HORA", falta_ha: null, pode: { ...SEM_PODER, lancar: true, pular: true } }),
      etapaD(3, { situacao: "PULADA", motivo_pulo: "SEM MÁQUINA", pode: { ...SEM_PODER, desfazer_pulo: true } }),
      etapaD(4, { medido_em: "METRO", situacao: "EM_ANDAMENTO", feito_total: 300, falta_ha: null }),
      etapaD(5, { medido_em: "UNIDADE", situacao: "EM_ANDAMENTO", feito_total: 5, falta_ha: null }),
      etapaD(6),
    ],
    ...extra,
  });
const PD = comLancamentos();
const acoesMock = () => ({
  onLancar: vi.fn(),
  onPular: vi.fn(),
  onReabrir: vi.fn(),
  onDesfazerPulo: vi.fn(),
  onEditarApontamento: vi.fn(),
  onExcluirApontamento: vi.fn(),
});
const celula = (n, campo) => screen.getByTestId(`processo-area-etapa-${n}-${campo}`).textContent;

describe("ATIVIDADES-D — lista: atraso e Concluído", () => {
  it("a coluna Atraso mostra os dias (vazio sem atraso) e ordena pelo número", () => {
    expect(getProcessoAreaFieldValue(PD, "atraso_dias")).toBe("5 dias");
    expect(getProcessoAreaFieldValue({ ...PD, atraso_dias: 1 }, "atraso_dias")).toBe("1 dia");
    expect(getProcessoAreaFieldValue({ ...PD, atraso_dias: 0 }, "atraso_dias")).toBe("");
    expect(getProcessoAreaFieldValue(PD, "proxima_etapa")).toBe("CALAGEM em 20/01/2027");
  });

  it("o filtro Só atrasados deixa só atraso_dias > 0; o de situação filtra Concluído", () => {
    const concluido = processo({ id: "pa3", situacao: "CONCLUIDO", atraso_dias: 0, proxima_etapa: null });
    const emDia = processo({ id: "pa4", atraso_dias: 0 });
    const todos = [PD, concluido, emDia, CANCELADO];
    expect(filtrarProcessos(todos, { atraso: "ATRASADOS" }).map((p) => p.id)).toEqual(["pa1"]);
    expect(filtrarProcessos(todos, { situacao: "TODAS", atraso: FILTRO_TODOS }).map((p) => p.id)).toEqual(["pa1", "pa3", "pa4", "pa2"]);
    expect(filtrarProcessos(todos, { situacao: "CONCLUIDO" }).map((p) => p.id)).toEqual(["pa3"]);
    expect(getProcessoAreaFieldValue(concluido, "situacao")).toBe("Concluído");
  });
});

describe("ATIVIDADES-D — etapas na consulta", () => {
  it("situação, data prevista, feito em, feito (com a unidade) e atraso de cada etapa; a próxima em destaque", () => {
    render(<EtapasDoProcesso processo={PD} acoes={acoesMock()} />);
    expect([0, 1, 2, 3, 4, 5, 6].map((n) => celula(n, "situacao"))).toEqual([
      "Feita",
      "Em andamento",
      "Pendente",
      "PuladaSEM MÁQUINA",
      "Em andamento",
      "Em andamento",
      "Pendente",
    ]);
    expect(celula(3, "motivo-pulo")).toBe("SEM MÁQUINA");
    expect(celula(0, "feito-em")).toBe("07/01/2027");
    expect(celula(1, "feito-em")).toBe("—");
    expect(celula(1, "data")).toBe("20/01/2027");
    expect([0, 1, 2, 4, 5].map((n) => celula(n, "feito"))).toEqual(["60 / 60 ha", "20 / 60 ha", "—", "300 m", "5 un"]);
    expect(celula(1, "atraso")).toBe("5 dias");
    expect(celula(0, "atraso")).toBe("—");
    expect(screen.getByTestId("processo-area-etapa-1").getAttribute("data-proxima")).toBe("true");
    expect(screen.getByTestId("processo-area-etapa-0").getAttribute("data-proxima")).toBeNull();
  });

  it("cada ação só aparece quando o servidor libera (pode.*); sem ações, só leitura", () => {
    const acoes = acoesMock();
    render(<EtapasDoProcesso processo={PD} acoes={acoes} />);
    const acoesDa = (n) =>
      ["lancar", "pular", "reabrir", "desfazer-pulo"].filter((a) => screen.queryByTestId(`processo-etapa-${n}-${a}`));
    expect([0, 1, 2, 3, 4].map(acoesDa)).toEqual([["reabrir"], ["lancar"], ["lancar", "pular"], ["desfazer-pulo"], []]);
    fireEvent.click(screen.getByTestId("processo-etapa-2-pular"));
    expect(acoes.onPular).toHaveBeenCalledWith(PD.etapas[2]);
    fireEvent.click(screen.getByTestId("processo-lancar-proxima"));
    expect(acoes.onLancar).toHaveBeenCalledWith(PD.etapas[1]);
    cleanup();
    render(<EtapasDoProcesso processo={PD} acoes={null} />);
    expect(screen.queryByTestId("processo-lancar-proxima")).toBeNull();
    expect(screen.queryByTestId(/^processo-etapa-\d+-(lancar|pular|reabrir|desfazer-pulo)$/)).toBeNull();
    expect(screen.queryByTestId("processo-etapa-0-apontamento-0-editar")).toBeNull();
  });

  it("os lançamentos de cada etapa: data, quantidade com a unidade, quem e observação; editar e excluir pelo processo", () => {
    const acoes = acoesMock();
    render(<EtapasDoProcesso processo={PD} acoes={acoes} />);
    const linha = screen.getByTestId("processo-etapa-0-apontamento-1");
    expect(within(linha).getAllByRole("cell").slice(0, 4).map((c) => c.textContent)).toEqual([
      "07/01/2027",
      "20 ha(terminou)",
      "MARIA",
      "FIM",
    ]);
    fireEvent.click(screen.getByTestId("processo-etapa-0-apontamento-0-editar"));
    expect(acoes.onEditarApontamento).toHaveBeenCalledWith(PD.etapas[0], AP1);
    fireEvent.click(screen.getByTestId("processo-etapa-1-apontamento-0-excluir"));
    expect(acoes.onExcluirApontamento).toHaveBeenCalledWith(PD.etapas[1], AP3);
    cleanup();
    // Concluído: o servidor ainda deixa excluir lançamento, mas não editar.
    render(<EtapasDoProcesso processo={{ ...PD, situacao: "CONCLUIDO", pode_editar_apontamentos: false }} acoes={acoes} />);
    expect(screen.queryByTestId("processo-etapa-0-apontamento-0-editar")).toBeNull();
    expect(screen.getByTestId("processo-etapa-0-apontamento-0-excluir")).toBeTruthy();
  });
});

describe("ATIVIDADES-D — formulário Lançar", () => {
  it("em ha começa no hoje da fazenda e no que falta, com Terminou marcado; o corpo não leva situação", () => {
    const onConfirmar = vi.fn();
    render(<DialogoLancarEtapa aberto processo={PD} etapa={PD.etapas[1]} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    expect(screen.getByTestId("lancar-etapa-data")).toHaveProperty("value", "25/01/2027");
    expect(screen.getByTestId("lancar-etapa-quantidade")).toHaveProperty("value", "40");
    expect(screen.getByLabelText("Quanto fez (ha)")).toBeTruthy();
    expect(screen.getByTestId("lancar-etapa-terminou")).toHaveProperty("checked", true);
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    const dados = onConfirmar.mock.calls[0][0];
    expect(dados).toEqual({ data: "2027-01-25", quantidade: 40, concluiu_etapa: true, observacao: null });
    const corpo = corpoDoApontamento(dados);
    expect(corpo).toEqual({ data: "2027-01-25", quantidade: 40, concluiu_etapa: true, observacao: null });
    expect(corpo).not.toHaveProperty("situacao");
  });

  it("quantidade menor que o que falta desmarca Terminou (até a pessoa mexer); zero não grava", () => {
    const onConfirmar = vi.fn();
    render(<DialogoLancarEtapa aberto processo={PD} etapa={PD.etapas[1]} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    fireEvent.change(screen.getByTestId("lancar-etapa-quantidade"), { target: { value: "12,5" } });
    expect(screen.getByTestId("lancar-etapa-terminou")).toHaveProperty("checked", false);
    fireEvent.click(screen.getByTestId("lancar-etapa-terminou"));
    fireEvent.change(screen.getByTestId("lancar-etapa-observacao"), { target: { value: "chuva à tarde" } });
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    expect(onConfirmar).toHaveBeenLastCalledWith({ data: "2027-01-25", quantidade: 12.5, concluiu_etapa: true, observacao: "CHUVA À TARDE" });
    fireEvent.change(screen.getByTestId("lancar-etapa-quantidade"), { target: { value: "0" } });
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    expect(onConfirmar).toHaveBeenCalledTimes(1);
  });

  it("fora de ha a quantidade começa vazia, a unidade é a da medida e Terminou desmarcado", () => {
    render(<DialogoLancarEtapa aberto processo={PD} etapa={PD.etapas[2]} onFechar={vi.fn()} onConfirmar={vi.fn()} />);
    expect(screen.getByTestId("lancar-etapa-quantidade")).toHaveProperty("value", "");
    expect(screen.getByLabelText("Quanto fez (h)")).toBeTruthy();
    expect(screen.getByTestId("lancar-etapa-terminou")).toHaveProperty("checked", false);
  });

  it("editar começa no lançamento gravado; o PATCH leva só os campos do lançamento", () => {
    const onConfirmar = vi.fn();
    render(<DialogoLancarEtapa aberto processo={PD} etapa={PD.etapas[0]} apontamento={AP2} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    expect(screen.getByTestId("lancar-etapa-data")).toHaveProperty("value", "07/01/2027");
    expect(screen.getByTestId("lancar-etapa-quantidade")).toHaveProperty("value", "20");
    expect(screen.getByTestId("lancar-etapa-terminou")).toHaveProperty("checked", true);
    fireEvent.change(screen.getByTestId("lancar-etapa-quantidade"), { target: { value: "15" } });
    expect(screen.getByTestId("lancar-etapa-terminou")).toHaveProperty("checked", true);
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    expect(corpoDaEdicaoDoApontamento(onConfirmar.mock.calls[0][0])).toEqual({
      data: "2027-01-07",
      quantidade: 15,
      concluiu_etapa: true,
      observacao: "FIM",
    });
    expect(corpoDaEdicaoDoApontamento({ quantidade: "7" })).toEqual({ quantidade: 7 });
  });
});

describe("ATIVIDADES-D — pular pede o motivo", () => {
  it("sem motivo não pula; com motivo, envia em maiúsculas", () => {
    const onConfirmar = vi.fn();
    render(<DialogoPularEtapa aberto processo={PD} etapa={PD.etapas[2]} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    fireEvent.click(screen.getByTestId("pular-etapa-confirmar"));
    expect(onConfirmar).not.toHaveBeenCalled();
    expect(screen.getByTestId("pular-etapa-motivo-erro").textContent).toBe("Informe o motivo do pulo.");
    fireEvent.change(screen.getByTestId("pular-etapa-motivo"), { target: { value: " sem máquina " } });
    fireEvent.click(screen.getByTestId("pular-etapa-confirmar"));
    expect(onConfirmar).toHaveBeenCalledWith("SEM MÁQUINA");
  });
});

describe("ATIVIDADES-D — tela Processos: lançar, editar e excluir", () => {
  const montar = (lista = [PD]) => {
    servicos.listarProcessosArea.mockResolvedValue(lista);
    servicos.listarModelosProcesso.mockResolvedValue(MODELOS);
    servicos.listarAreasDaFazenda.mockResolvedValue(AREAS);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <ProcessosArea />
      </QueryClientProvider>,
    );
  };
  const abrirProcesso = async () => {
    await waitFor(() => expect(screen.getAllByText("PASTO ABERTO").length).toBeGreaterThan(0));
    fireEvent.doubleClick(screen.getAllByText("PASTO ABERTO")[0]);
    await waitFor(() => expect(screen.getByTestId("processo-lancar-proxima")).toBeTruthy());
  };

  it("a lista tem o filtro de atraso", async () => {
    montar();
    await waitFor(() => expect(screen.getAllByText("PASTO ABERTO").length).toBeGreaterThan(0));
    expect(screen.getByRole("combobox", { name: "Filtrar por atraso" })).toBeTruthy();
    expect(screen.getAllByText("5 dias").length).toBeGreaterThan(0);
  });

  // D-PROD-565: "Lançar etapa" abre a tela cheia de "Lançar atividade" (o mesmo formulário do pasto).
  const telaAberta = () => screen.queryByTestId("atividade-lancar");
  const gravarNaTela = () => fireEvent.submit(screen.getByTestId("atividade-lancar"));

  it("um toque em Lançar da próxima etapa abre a tela cheia; gravar chama a porta e troca o processo", async () => {
    const depois = comLancamentos();
    depois.etapas[1] = { ...depois.etapas[1], situacao: "FEITA", data_conclusao: "2027-01-25", feito_total: 60, falta_ha: 0, pode: { ...SEM_PODER, reabrir: true } };
    servicos.lancarApontamento.mockResolvedValue(depois);
    montar();
    await abrirProcesso();
    fireEvent.click(screen.getByTestId("processo-lancar-proxima"));
    await waitFor(() => expect(telaAberta()).toBeTruthy());
    expect(screen.getByTestId("atividade-terminou")).toBeTruthy();
    fireEvent.change(screen.getByTestId("atividade-area"), { target: { value: "40" } });
    gravarNaTela();
    await waitFor(() => expect(servicos.lancarApontamento).toHaveBeenCalled());
    const chamada = servicos.lancarApontamento.mock.calls[0][0];
    expect(chamada).toMatchObject({ processoId: "pa1", etapaId: "e2", dados: { quantidade: 40, observacao: null } });
    await waitFor(() => expect(telaAberta()).toBeNull());
    expect(celula(1, "feito")).toBe("60 / 60 ha");
    expect(celula(1, "situacao")).toBe("Feita");
  });

  it("a recusa do servidor aparece na tela com a frase dele e a tela fica aberta", async () => {
    servicos.lancarApontamento.mockRejectedValue(
      new ApiError(API_ERROR_CODES.PROCESSO_AREA_INVALIDO, {
        cause: {
          code: "PROCESSO_AREA_INVALIDO",
          message: "etapa 2: a soma em ha passa da área trabalhada (60 ha): falta 20 ha; nada foi gravado",
        },
      }),
    );
    montar();
    await abrirProcesso();
    fireEvent.click(screen.getByTestId("processo-etapa-1-lancar"));
    await waitFor(() => expect(telaAberta()).toBeTruthy());
    fireEvent.change(screen.getByTestId("atividade-area"), { target: { value: "60" } });
    gravarNaTela();
    await waitFor(() => expect(screen.getByTestId("atividade-erro").textContent).toMatch(/falta 20 ha/));
    expect(telaAberta()).toBeTruthy();
  });

  it("a tela cheia só mostra o recurso que a etapa pede (o servidor recusa o resto)", async () => {
    montar();
    await abrirProcesso();
    fireEvent.click(screen.getByTestId("processo-etapa-1-lancar"));
    await waitFor(() => expect(telaAberta()).toBeTruthy());
    expect(screen.queryByTestId("atividade-produtos")).toBeNull();
    expect(screen.queryByTestId("atividade-maquinas")).toBeNull();
    expect(screen.queryByTestId("atividade-pessoas")).toBeNull();
  });

  it("a etapa que pede máquina mostra só Máquinas", async () => {
    const comMaquina = comLancamentos();
    comMaquina.etapas[1] = { ...comMaquina.etapas[1], pede_maquina: true };
    montar([comMaquina]);
    await abrirProcesso();
    fireEvent.click(screen.getByTestId("processo-etapa-1-lancar"));
    await waitFor(() => expect(telaAberta()).toBeTruthy());
    expect(screen.getByTestId("atividade-maquinas")).toBeTruthy();
    expect(screen.queryByTestId("atividade-produtos")).toBeNull();
    expect(screen.queryByTestId("atividade-pessoas")).toBeNull();
  });

  it("editar um lançamento manda o PATCH dele; excluir pede confirmação e chama a porta", async () => {
    servicos.editarApontamento.mockResolvedValue(PD);
    servicos.excluirApontamento.mockResolvedValue(PD);
    montar();
    await abrirProcesso();
    fireEvent.click(screen.getByTestId("processo-etapa-0-apontamento-0-editar"));
    await waitFor(() => expect(screen.getByTestId("atividade-area")).toHaveProperty("value", "40"));
    fireEvent.change(screen.getByTestId("atividade-area"), { target: { value: "30" } });
    gravarNaTela();
    await waitFor(() => expect(servicos.editarApontamento).toHaveBeenCalled());
    expect(servicos.editarApontamento.mock.calls[0][0]).toMatchObject({
      processoId: "pa1",
      apontamentoId: "ap1",
      dados: { data: "2027-01-06", quantidade: 30, concluiu_etapa: false, observacao: null },
    });
    await waitFor(() => expect(telaAberta()).toBeNull());

    // D-PROD-568: a confirmação é a caixa do sistema (sem o host do App, o `window.confirm`).
    const confirmarOriginal = window.confirm;
    const perguntas = /** @type {string[]} */ ([]);
    let resposta = false;
    window.confirm = (/** @type {string} */ texto) => {
      perguntas.push(String(texto));
      return resposta;
    };
    try {
      fireEvent.click(screen.getByTestId("processo-etapa-1-apontamento-0-excluir"));
      await waitFor(() => expect(perguntas.length).toBe(1));
      expect(perguntas[0]).toContain("Excluir o lançamento");
      expect(servicos.excluirApontamento).not.toHaveBeenCalled();
      resposta = true;
      fireEvent.click(screen.getByTestId("processo-etapa-1-apontamento-0-excluir"));
      await waitFor(() => expect(servicos.excluirApontamento).toHaveBeenCalledWith({ processoId: "pa1", apontamentoId: "ap3" }));
      expect(screen.queryByTestId("dialogo-confirmar-etapa")).toBeNull();
    } finally {
      window.confirm = confirmarOriginal;
    }
  });

  it("pular pela tela manda o motivo; reabrir e desfazer o pulo pedem confirmação", async () => {
    servicos.pularEtapa.mockResolvedValue(PD);
    servicos.reabrirEtapa.mockResolvedValue(PD);
    servicos.desfazerPuloEtapa.mockResolvedValue(PD);
    montar();
    await abrirProcesso();
    fireEvent.click(screen.getByTestId("processo-etapa-2-pular"));
    fireEvent.change(await screen.findByTestId("pular-etapa-motivo"), { target: { value: "chuva" } });
    fireEvent.click(screen.getByTestId("pular-etapa-confirmar"));
    await waitFor(() => expect(servicos.pularEtapa).toHaveBeenCalledWith({ processoId: "pa1", etapaId: "e3", motivo: "CHUVA" }));
    await waitFor(() => expect(screen.queryByTestId("dialogo-pular-etapa")).toBeNull());

    // D-PROD-568: reabrir e desfazer o pulo perguntam na caixa do sistema (sem o host do App, o `window.confirm`).
    const confirmarOriginal = window.confirm;
    const perguntas = /** @type {string[]} */ ([]);
    window.confirm = (/** @type {string} */ texto) => {
      perguntas.push(String(texto));
      return true;
    };
    try {
      fireEvent.click(screen.getByTestId("processo-etapa-0-reabrir"));
      await waitFor(() => expect(servicos.reabrirEtapa).toHaveBeenCalledWith({ processoId: "pa1", etapaId: "e1" }));
      expect(perguntas[0]).toContain("Reabrir a etapa 1");

      fireEvent.click(screen.getByTestId("processo-etapa-3-desfazer-pulo"));
      await waitFor(() => expect(servicos.desfazerPuloEtapa).toHaveBeenCalledWith({ processoId: "pa1", etapaId: "e4" }));
      expect(perguntas[1]).toContain("Desfazer o pulo");
    } finally {
      window.confirm = confirmarOriginal;
    }
  });

  it("planejamento: Produtos previstos da etapa que pede produto abre a janela e grava a lista pela porta", async () => {
    const comPrevisto = comLancamentos();
    comPrevisto.etapas[1] = {
      ...comPrevisto.etapas[1],
      pede_produto: true,
      produtos_previstos: [{ id: "pp1", ordem: 1, produto_id: "p1", produto_nome: "UREIA", unidade: "KG", dose_por_ha: 2 }],
    };
    // A etapa feita que pede produto não oferece a edição.
    comPrevisto.etapas[0] = { ...comPrevisto.etapas[0], pede_produto: true, produtos_previstos: [] };
    servicos.trocarProdutosPrevistos.mockResolvedValue(comPrevisto);
    montar([comPrevisto]);
    await abrirProcesso();
    expect(screen.queryByTestId("processo-etapa-0-produtos-previstos")).toBeNull();
    expect(celula(1, "previsto-0")).toBe("UREIA 2 KG/ha · total 120 KG");
    fireEvent.click(screen.getByTestId("processo-etapa-1-produtos-previstos"));
    fireEvent.change(await screen.findByTestId("produtos-previstos-0-dose"), { target: { value: "2,5" } });
    fireEvent.click(screen.getByTestId("produtos-previstos-gravar"));
    await waitFor(() =>
      expect(servicos.trocarProdutosPrevistos).toHaveBeenCalledWith({ processoId: "pa1", etapaId: "e2", produtos: [{ produto_id: "p1", dose_por_ha: "2,5", unidade: "KG" }] }),
    );
    await waitFor(() => expect(screen.queryByTestId("dialogo-produtos-previstos")).toBeNull());
    expect(avisos.success).toHaveBeenCalledWith("Sucesso", "Produtos previstos gravados");
  });
});

describe("ATIVIDADES-D — mensagens dos erros novos", () => {
  const doServidor = (code, message) => new ApiError(code, { cause: { code, message } });
  it("processo com lançamento e lançamento não encontrado: a frase do servidor ou a do catálogo", () => {
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.PROCESSO_AREA_DELETE_BLOCKED))).toContain("tem lançamento");
    expect(getApiErrorMessage(new ApiError(API_ERROR_CODES.APONTAMENTO_ATIVIDADE_NOT_FOUND))).toContain("não foi encontrado");
    expect(
      getApiErrorMessage(doServidor(API_ERROR_CODES.PROCESSO_AREA_DELETE_BLOCKED, "o processo tem 3 lançamentos; exclua-os antes")),
    ).toBe("O processo tem 3 lançamentos; exclua-os antes.");
  });
});

describe("ATIVIDADES-E1 — Lançar com produto (o estoque baixa)", () => {
  const ETAPA_PRODUTO = {
    ...PD.etapas[1],
    pede_produto: true,
    produtos_previstos: [{ id: "pp1", ordem: 1, produto_id: "p1", produto_nome: "UREIA", unidade: "KG", dose_por_ha: 2.5 }],
  };
  const PRODUTOS = [{ id: "p1", nome: "Ureia", unidade_estoque: "KG" }];
  const DEPOSITOS = [{ id: "l1", nome: "Galpão" }];

  it("as linhas vêm dos previstos: dose × ha, o depósito único escolhido; o corpo leva produtos em texto e operation_id", () => {
    const onConfirmar = vi.fn();
    render(
      <DialogoLancarEtapa aberto processo={PD} etapa={ETAPA_PRODUTO} produtosDaFazenda={PRODUTOS} depositos={DEPOSITOS} onFechar={vi.fn()} onConfirmar={onConfirmar} />,
    );
    expect(screen.getByTestId("lancar-etapa-produto-0-quantidade")).toHaveProperty("value", "100");
    fireEvent.change(screen.getByTestId("lancar-etapa-quantidade"), { target: { value: "10" } });
    expect(screen.getByTestId("lancar-etapa-produto-0-quantidade")).toHaveProperty("value", "25");
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    const corpo = corpoDoApontamento(onConfirmar.mock.calls[0][0]);
    expect(corpo.produtos).toEqual([{ produto_id: "p1", local_estoque_id: "l1", unidade: "KG", quantidade: "25" }]);
    expect(corpo.operation_id).toMatch(/^processo-/);
  });

  it("quantidade corrigida à mão deixa de seguir os ha; sem depósito não grava", () => {
    const onConfirmar = vi.fn();
    render(
      <DialogoLancarEtapa aberto processo={PD} etapa={ETAPA_PRODUTO} produtosDaFazenda={PRODUTOS} depositos={[...DEPOSITOS, { id: "l2", nome: "Barracão" }]} onFechar={vi.fn()} onConfirmar={onConfirmar} />,
    );
    fireEvent.change(screen.getByTestId("lancar-etapa-produto-0-quantidade"), { target: { value: "33,5" } });
    fireEvent.change(screen.getByTestId("lancar-etapa-quantidade"), { target: { value: "10" } });
    expect(screen.getByTestId("lancar-etapa-produto-0-quantidade")).toHaveProperty("value", "33,5");
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    expect(onConfirmar).not.toHaveBeenCalled();
    expect(screen.getByText("Escolha o depósito")).toBeTruthy();
  });

  it("sem produto o corpo não leva produtos nem operation_id", () => {
    expect(corpoDoApontamento({ data: "2027-01-25", quantidade: 4, produtos: [] })).not.toHaveProperty("produtos");
  });
});

describe("ATIVIDADES-E2 — Lançar com máquina e mão de obra", () => {
  const ETAPA_RECURSOS = { ...PD.etapas[1], pede_maquina: true, pede_mao_de_obra: true };
  const MAQUINAS = [{ id: "b1", nome: "Trator", codigo_frota: null, medidor_tipo: "HORIMETRO", medidor_unidade: "h" }];
  const FUNCIONARIOS = [
    { id: "f1", nome: "João", funcionario_tipo: "DIARISTA" },
    { id: "f2", nome: "Ana", funcionario_tipo: "MENSALISTA" },
  ];
  const leitura = (inicial, salto = "50.0000") =>
    vi.fn().mockResolvedValue({ bem_id: "b1", medidor_tipo: "HORIMETRO", medidor_unidade: "h", leitura_inicial: inicial ? { leitura: inicial, data: "2027-01-01", origem: "CADASTRO" } : null, leitura_posterior: null, salto_maximo: salto });

  it("a inicial vem sozinha; só a final é digitada; o salto grande pede confirmação; o corpo leva texto e operation_id", async () => {
    const onConfirmar = vi.fn();
    const lerLeitura = leitura("1000.0000");
    render(<DialogoLancarEtapa aberto processo={PD} etapa={ETAPA_RECURSOS} maquinasDaFazenda={MAQUINAS} lerLeitura={lerLeitura} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    fireEvent.click(screen.getByTestId("lancar-etapa-maquina-incluir"));
    await waitFor(() => expect(screen.getByTestId("lancar-etapa-maquina-0-inicial-auto").textContent).toContain("1000 h"));
    expect(lerLeitura).toHaveBeenCalledWith("b1", "2027-01-25", null);
    expect(screen.queryByTestId("lancar-etapa-maquina-0-inicial")).toBeNull();
    fireEvent.change(screen.getByTestId("lancar-etapa-maquina-0-final"), { target: { value: "1060" } });
    expect(screen.getByTestId("lancar-etapa-maquina-0-uso").textContent).toContain("60 h");
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    expect(onConfirmar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("lancar-etapa-maquina-0-salto"));
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    const corpo = corpoDoApontamento(onConfirmar.mock.calls[0][0]);
    expect(corpo.maquinas).toEqual([{ bem_id: "b1", leitura_final: "1060", confirmar_salto: true }]);
    expect(corpo.operation_id).toMatch(/^processo-/);
    expect(corpo).not.toHaveProperty("mao_de_obra");
  });

  it("sem leitura até a data, a inicial é digitada e vai no corpo", async () => {
    const onConfirmar = vi.fn();
    render(<DialogoLancarEtapa aberto processo={PD} etapa={ETAPA_RECURSOS} maquinasDaFazenda={MAQUINAS} lerLeitura={leitura(null, null)} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    fireEvent.click(screen.getByTestId("lancar-etapa-maquina-incluir"));
    const inicial = await screen.findByTestId("lancar-etapa-maquina-0-inicial");
    fireEvent.change(screen.getByTestId("lancar-etapa-maquina-0-final"), { target: { value: "420" } });
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    expect(onConfirmar).not.toHaveBeenCalled();
    expect(screen.getByText("Informe a leitura inicial")).toBeTruthy();
    fireEvent.change(inicial, { target: { value: "400" } });
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    expect(corpoDoApontamento(onConfirmar.mock.calls[0][0]).maquinas).toEqual([{ bem_id: "b1", leitura_final: "420", leitura_inicial: "400" }]);
  });

  it("mão de obra: diarista abre em diárias; o corpo leva unidade e quantidade em texto", async () => {
    const onConfirmar = vi.fn();
    render(<DialogoLancarEtapa aberto processo={PD} etapa={ETAPA_RECURSOS} funcionarios={FUNCIONARIOS} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    fireEvent.click(screen.getByTestId("lancar-etapa-pessoa-incluir"));
    fireEvent.click(screen.getByRole("combobox", { name: "Pessoa 1" }));
    fireEvent.click(await screen.findByRole("option", { name: "JOÃO" }));
    expect(screen.getByLabelText("Quantidade da pessoa 1").closest("[data-testid='lancar-etapa-pessoa-0']").textContent).toContain("Diárias");
    fireEvent.change(screen.getByTestId("lancar-etapa-pessoa-0-quantidade"), { target: { value: "32" } });
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    expect(onConfirmar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("lancar-etapa-pessoa-0-quantidade"), { target: { value: "1" } });
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    const corpo = corpoDoApontamento(onConfirmar.mock.calls[0][0]);
    expect(corpo.mao_de_obra).toEqual([{ parceiro_id: "f1", unidade: "DIARIA", quantidade: "1" }]);
    expect(corpo.operation_id).toMatch(/^processo-/);
  });

  it("editar: sem mexer nas listas, elas não vão; mudar a data leva as máquinas de novo", async () => {
    const AP_REC = {
      ...AP2,
      maquinas: [{ id: "m1", ordem: 1, bem_id: "b1", bem_nome: "Trator", implemento_bem_id: null, implemento_nome: null, medidor_tipo: "HORIMETRO", medidor_unidade: "h", leitura_inicial: 1000, leitura_final: 1008.5, uso: 8.5 }],
      mao_de_obra: [{ id: "o1", ordem: 1, parceiro_id: "f2", parceiro_nome: "Ana", unidade: "HORA", quantidade: 6.5 }],
    };
    const onConfirmar = vi.fn();
    const lerLeitura = leitura("1000.0000");
    render(<DialogoLancarEtapa aberto processo={PD} etapa={ETAPA_RECURSOS} apontamento={AP_REC} maquinasDaFazenda={MAQUINAS} funcionarios={FUNCIONARIOS} lerLeitura={lerLeitura} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    await waitFor(() => expect(lerLeitura).toHaveBeenCalledWith("b1", "2027-01-07", "ap2"));
    expect(screen.getByTestId("lancar-etapa-maquina-0-final")).toHaveProperty("value", "1008,5");
    fireEvent.change(screen.getByTestId("lancar-etapa-observacao"), { target: { value: "ok" } });
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    const sem = corpoDaEdicaoDoApontamento(onConfirmar.mock.calls[0][0]);
    expect(sem).not.toHaveProperty("maquinas");
    expect(sem).not.toHaveProperty("mao_de_obra");
    expect(sem).not.toHaveProperty("operation_id");
    fireEvent.change(screen.getByTestId("lancar-etapa-pessoa-0-quantidade"), { target: { value: "7" } });
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    const pessoa = corpoDaEdicaoDoApontamento(onConfirmar.mock.calls[1][0]);
    expect(pessoa.mao_de_obra).toEqual([{ parceiro_id: "f2", unidade: "HORA", quantidade: "7" }]);
    expect(pessoa).not.toHaveProperty("maquinas");
  });

  it("editar só a observação não confere de novo a máquina gravada, mesmo com leitura de hoje maior que a final", async () => {
    // Outro lançamento do mesmo bem, depois deste no mesmo dia, já leu 1010: a inicial automática passaria da final
    // gravada (1008,5). Sem mexer nas máquinas, elas não vão ao servidor, então não há o que conferir.
    const AP_REC = {
      ...AP2,
      maquinas: [{ id: "m1", ordem: 1, bem_id: "b1", bem_nome: "Trator", implemento_bem_id: null, implemento_nome: null, medidor_tipo: "HORIMETRO", medidor_unidade: "h", leitura_inicial: 1000, leitura_final: 1008.5, uso: 8.5 }],
    };
    const onConfirmar = vi.fn();
    const lerLeitura = leitura("1010.0000");
    render(<DialogoLancarEtapa aberto processo={PD} etapa={ETAPA_RECURSOS} apontamento={AP_REC} maquinasDaFazenda={MAQUINAS} lerLeitura={lerLeitura} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    await waitFor(() => expect(lerLeitura).toHaveBeenCalled());
    fireEvent.change(screen.getByTestId("lancar-etapa-observacao"), { target: { value: "so a nota" } });
    fireEvent.click(screen.getByTestId("lancar-etapa-gravar"));
    expect(onConfirmar).toHaveBeenCalledTimes(1);
    const corpo = corpoDaEdicaoDoApontamento(onConfirmar.mock.calls[0][0]);
    expect(corpo).not.toHaveProperty("maquinas");
    expect(corpo.observacao).toBe("SO A NOTA");
  });

  it("a lista de lançamentos mostra as máquinas (inicial → final) e a mão de obra", () => {
    const comRecursos = {
      ...PD,
      etapas: PD.etapas.map((e, n) =>
        n === 0
          ? {
              ...e,
              apontamentos: [
                {
                  ...AP2,
                  maquinas: [{ bem_nome: "Trator", implemento_nome: "Grade", leitura_inicial: 1000, leitura_final: 1008.5, medidor_unidade: "h" }],
                  mao_de_obra: [{ parceiro_nome: "João", unidade: "DIARIA", quantidade: 1 }, { parceiro_nome: "Ana", unidade: "HORA", quantidade: 6.5 }],
                },
              ],
            }
          : e,
      ),
    };
    render(<EtapasDoProcesso processo={comRecursos} acoes={acoesMock()} />);
    expect(screen.getByTestId("processo-etapa-0-apontamento-0-maquinas").textContent).toBe("TRATOR + GRADE: 1000 → 1008,5 h");
    expect(screen.getByTestId("processo-etapa-0-apontamento-0-mao-de-obra").textContent).toBe("JOÃO: 1 diária · ANA: 6,5 h");
  });
});

describe("ATIVIDADES-F1 — custo (só com a permissão ver_custo, que o servidor aplica)", () => {
  const limpo = (t) => String(t ?? "").replace(/\s/g, " ");
  const CUSTO = { produtos: 225, maquinas: 1275, mao_de_obra: 360, total: 1860, por_ha: 46.5, linhas_sem_custo: 1 };
  const comCusto = () => ({
    ...PD,
    area_id: "a1",
    area_tamanho_ha: 40,
    custo: CUSTO,
    etapas: PD.etapas.map((e, n) =>
      n === 0
        ? {
            ...e,
            custo: { ...CUSTO, por_ha: undefined },
            apontamentos: (e.apontamentos ?? []).map((a, k) => (k === 0 ? { ...a, custo: { produtos: 0, maquinas: 1275, mao_de_obra: 360, total: 1635, linhas_sem_custo: 1 } } : { ...a, custo: { produtos: 225, maquinas: 0, mao_de_obra: 0, total: 225, linhas_sem_custo: 0 } })),
          }
        : e,
    ),
  });

  it("colunas Custo e R$/ha só quando o servidor manda o custo; ordenam pelo valor", () => {
    expect(colunasDosProcessos(false).map((c) => c.id)).not.toContain("custo_total");
    expect(colunasDosProcessos(true).map((c) => c.id)).toEqual([...PROCESSOS_AREA_COLUNAS.map((c) => c.id), "custo_total", "custo_por_ha"]);
    expect(limpo(getProcessoAreaFieldValue(comCusto(), "custo_total"))).toBe("R$ 1.860,00");
    expect(limpo(getProcessoAreaFieldValue(comCusto(), "custo_por_ha"))).toBe("R$ 46,50");
    expect(getProcessoAreaFieldValue(PD, "custo_total")).toBe("");
    expect(compararProcessosParaOrdenar({ custo: { total: 10 } }, { custo: { total: 9 } }, "custo_total")).toBeGreaterThan(0);
    expect(algumTemCusto([PD])).toBe(false);
    expect(algumTemCusto([PD, comCusto()])).toBe(true);
  });

  it("o processo mostra o resumo (total, R$/ha, rateio, linhas sem custo), o custo da etapa e de cada lançamento", () => {
    render(<EtapasDoProcesso processo={comCusto()} acoes={acoesMock()} />);
    expect(limpo(screen.getByTestId("processo-custo-total").textContent)).toBe("R$ 1.860,00");
    expect(limpo(screen.getByTestId("processo-custo-por-ha").textContent)).toBe("R$ 46,50/ha");
    expect(limpo(screen.getByTestId("processo-custo-partes").textContent)).toBe(
      "Produtos R$ 225,00 · Máquinas R$ 1.275,00 · Mão de obra R$ 360,00",
    );
    expect(screen.getByTestId("processo-custo-sem-custo").textContent).toBe("1 linha sem custo cadastrado");
    expect(limpo(screen.getByTestId("processo-area-etapa-0-custo").textContent)).toBe("Custo da etapa: R$ 1.860,00");
    expect(limpo(screen.getByTestId("processo-etapa-0-apontamento-0-custo").textContent)).toBe("R$ 1.635,001 linha sem custo cadastrado");
  });

  it("sem custo na resposta (sem permissão), nada de R$ aparece", () => {
    render(<EtapasDoProcesso processo={PD} acoes={acoesMock()} />);
    expect(screen.queryByTestId("processo-custo")).toBeNull();
    expect(screen.queryByTestId("processo-area-etapa-0-custo")).toBeNull();
    expect(screen.queryByTestId("processo-etapa-0-apontamento-0-custo")).toBeNull();
    expect(screen.queryByText("Custo")).toBeNull();
  });

  it("custo por pasto soma todos os processos da área (cancelado também) e divide pelo tamanho", () => {
    const linhas = custoPorPasto([
      { area_id: "a1", area_nome: "PASTO 1", area_tamanho_ha: 40, situacao: "CONCLUIDO", custo: { produtos: 0.1, maquinas: 0, mao_de_obra: 0, total: 0.1, linhas_sem_custo: 0 } },
      { area_id: "a1", area_nome: "PASTO 1", area_tamanho_ha: 40, situacao: "CANCELADO", custo: { produtos: 0.2, maquinas: 100, mao_de_obra: 0, total: 100.2, linhas_sem_custo: 2 } },
      { area_id: "a2", area_nome: "PASTO 2", area_tamanho_ha: null, situacao: "ABERTO", custo: { produtos: 5, maquinas: 0, mao_de_obra: 0, total: 5, linhas_sem_custo: 0 } },
      { area_id: "a3", area_nome: "SEM PERMISSÃO", area_tamanho_ha: 10, situacao: "ABERTO" },
    ]);
    expect(linhas).toEqual([
      { area_id: "a1", area_nome: "PASTO 1", area_tamanho_ha: 40, processos: 2, avulsos: 0, produtos: 0.3, maquinas: 100, mao_de_obra: 0, total: 100.3, por_ha: 2.51, linhas_sem_custo: 2 },
      { area_id: "a2", area_nome: "PASTO 2", area_tamanho_ha: null, processos: 1, avulsos: 0, produtos: 5, maquinas: 0, mao_de_obra: 0, total: 5, por_ha: null, linhas_sem_custo: 0 },
    ]);
  });

  it("o lançamento sem planejamento entra no total do pasto, sem contar como processo", () => {
    const linhas = custoPorPasto(
      [{ area_id: "a1", area_nome: "PASTO 1", area_tamanho_ha: 40, situacao: "ABERTO", custo: { produtos: 1, maquinas: 0, mao_de_obra: 0, total: 1, linhas_sem_custo: 0 } }],
      [
        { area_id: "a1", area_nome: "PASTO 1", custo: { produtos: 0, maquinas: 4, mao_de_obra: 0, total: 4, linhas_sem_custo: 0 } },
        { area_id: "a1", area_nome: "PASTO 1" },
      ],
    );
    expect(linhas[0]).toMatchObject({ processos: 1, avulsos: 1, maquinas: 4, total: 5 });
  });

  it("a janela Custo por pasto lista as áreas e avisa das linhas sem custo", () => {
    render(<DialogoCustoPorPasto aberto processos={[comCusto()]} avulsos={[]} onFechar={vi.fn()} />);
    expect(limpo(screen.getByTestId("custo-por-pasto-0-total").textContent)).toBe("R$ 1.860,00");
    expect(limpo(screen.getByTestId("custo-por-pasto-0-por-ha").textContent)).toBe("R$ 46,50");
    expect(screen.getByTestId("custo-por-pasto-aviso")).toBeTruthy();
  });

  it("a tela soma as atividades sem planejamento no Custo por pasto; sem poder lê-las, a janela diz", async () => {
    servicos.listarModelosProcesso.mockResolvedValue(MODELOS);
    servicos.listarAreasDaFazenda.mockResolvedValue([{ id: "so-avulso", nome: "PASTO SÓ AVULSO", tamanho_hectares: 10, ativo: true }]);
    servicos.listarProcessosArea.mockResolvedValue([comCusto()]);
    const custo = { produtos: 90000, maquinas: 0, mao_de_obra: 0, total: 90000, linhas_sem_custo: 0 };
    servicos.listarAvulsos.mockResolvedValueOnce([
      { id: "s1", area_id: "so-avulso", area_nome: "PASTO SÓ AVULSO", custo },
      { id: "s2", area_id: null, centro_custo_id: "cc", custo },
    ]);
    const abrir = async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={client}>
          <ProcessosArea />
        </QueryClientProvider>,
      );
      await waitFor(() => expect(screen.getAllByText("R$/ha").length).toBeGreaterThan(0));
      fireEvent.click(screen.getByRole("button", { name: "Mais opções" }));
      fireEvent.click(screen.getByText("Custo por pasto"));
      return screen.findByTestId("dialogo-custo-por-pasto");
    };
    await abrir();
    expect(limpo((await screen.findByTestId("custo-por-pasto-0-total")).textContent)).toBe("R$ 90.000,00");
    expect(limpo(screen.getByTestId("custo-por-pasto-0-por-ha").textContent)).toBe("R$ 9.000,00");
    expect(screen.getByTestId("custo-por-pasto-0").textContent).toContain("1 atividade sem planejamento");
    expect(limpo(screen.getByTestId("custo-por-pasto-1-total").textContent)).toBe("R$ 1.860,00");
    cleanup();
    servicos.listarAvulsos.mockRejectedValueOnce(new Error("403"));
    await abrir();
    expect(await screen.findByText(/não foi possível ler as atividades sem planejamento/)).toBeTruthy();
    expect(limpo(screen.getByTestId("custo-por-pasto-0-total").textContent)).toBe("R$ 1.860,00");
  });

  it("a tela mostra as colunas de custo só quando a lista traz custo", async () => {
    servicos.listarModelosProcesso.mockResolvedValue(MODELOS);
    servicos.listarAreasDaFazenda.mockResolvedValue(AREAS);
    servicos.listarProcessosArea.mockResolvedValue([comCusto()]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ProcessosArea />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByText("R$/ha").length).toBeGreaterThan(0));
    expect(screen.getAllByText((t) => limpo(t) === "R$ 1.860,00").length).toBeGreaterThan(0);
    cleanup();
    servicos.listarProcessosArea.mockResolvedValue([PD]);
    const client2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client2}>
        <ProcessosArea />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getAllByText("PASTO ABERTO").length).toBeGreaterThan(0));
    expect(screen.queryByText("R$/ha")).toBeNull();
  });

  it("a permissão ver_custo de Processos é a mesma no servidor e no navegador", () => {
    const fonte = readFileSync(resolve(process.cwd(), "backend/src/shared/auth/autorizacaoTela.js"), "utf8");
    const lista = fonte.match(/ACOES_PROCESSOS_EXTRAS\s*=\s*Object\.freeze\(\[([^\]]*)\]/);
    expect(lista).toBeTruthy();
    const servidor = [...lista[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(servidor).toEqual(["ver_custo"]);
    expect([...EXTRA_ACTION_KEYS_BY_PAGE["pec-processos"]]).toEqual(servidor);
    expect(ACTION_LABELS.ver_custo).toBe("ver custos (R$)");
  });
});

describe("ATIVIDADES-F1 — preferências dos cartões seguem a chave da tela", () => {
  it("trocar a chave (lista chega com custo) relê os campos salvos na chave nova", async () => {
    const { renderHook } = await import("@testing-library/react");
    const { useCadastroCardsPrefs } = await import("@/hooks/useCadastroCardsPrefs");
    localStorage.setItem("chave_teste_custo_cardFields", JSON.stringify(["area_nome", "custo_total"]));
    localStorage.setItem("chave_teste_custo_cardsPerRow", "2");
    const { result, rerender } = renderHook(({ chave }) => useCadastroCardsPrefs(chave, ["area_nome", "setor_nome"]), {
      initialProps: { chave: "chave_teste" },
    });
    expect(result.current.cardFields).toEqual(["area_nome", "setor_nome"]);
    rerender({ chave: "chave_teste_custo" });
    expect(result.current.cardFields).toEqual(["area_nome", "custo_total"]);
    expect(result.current.cardsPerRow).toBe(2);
    localStorage.removeItem("chave_teste_custo_cardFields");
    localStorage.removeItem("chave_teste_custo_cardsPerRow");
  });
});

describe("D-PROD-531 — a porta: lotes escolhidos e área opcional", () => {
  it("manda `lotes` só com a escolha manual (formato das outras saídas); sem ela, nada (FEFO)", () => {
    const linha = { produto_id: "p1", local_estoque_id: "d1", unidade: "KG", quantidade: "20" };
    expect(produtosDeEnvio([linha])[0]).not.toHaveProperty("lotes");
    expect(produtosDeEnvio([{ ...linha, lotes: null }])[0]).not.toHaveProperty("lotes");
    expect(produtosDeEnvio([{ ...linha, lotes: [] }])[0]).not.toHaveProperty("lotes");
    expect(
      produtosDeEnvio([{ ...linha, lotes: [{ id: "l1", quantidade: "12,5" }, { lote_id: "l2", quantidade: "7.5" }, { estoque_lote_nota_id: "l3", quantidade: "0" }] }])[0].lotes,
    ).toEqual([
      { estoque_lote_nota_id: "l1", quantidade: "12.5" },
      { estoque_lote_nota_id: "l2", quantidade: "7.5" },
    ]);
    const convertida = produtosDeEnvio([{ ...linha, unidade_lancamento: "CX", quantidade_lancamento: "2", quantidade_estoque: "20", lotes: [{ id: "l1", quantidade: "20" }] }])[0];
    expect(convertida).toEqual({ produto_id: "p1", local_estoque_id: "d1", unidade_lancamento: "CX", quantidade_lancamento: "2", quantidade: "20", lotes: [{ estoque_lote_nota_id: "l1", quantidade: "20" }] });
    expect(lotesDeEnvio([{ id: "", quantidade: "3" }])).toBeNull();
  });

  it("área vazia vai nula no lançar e na edição (apaga); sem o campo, a edição não manda", () => {
    expect(corpoDoApontamento({ data: "2027-01-10", quantidade: "" }).quantidade).toBeNull();
    expect(corpoDoAvulso({ data: "2027-01-10", empresa_id: "e", area_id: "a", tipo_atividade_id: "t" }).quantidade).toBeNull();
    expect(corpoDaEdicaoDoApontamento({ quantidade: "" })).toEqual({ quantidade: null });
    expect(corpoDaEdicaoDoAvulso({ quantidade: null })).toEqual({ quantidade: null });
    expect(corpoDaEdicaoDoApontamento({ observacao: "x" })).not.toHaveProperty("quantidade");
  });
});

describe("Lançar etapa no Planejamento — permissão e lançamento preenchido", () => {
  const montarCom = (lista) => {
    servicos.listarProcessosArea.mockResolvedValue(lista);
    servicos.listarModelosProcesso.mockResolvedValue(MODELOS);
    servicos.listarAreasDaFazenda.mockResolvedValue(AREAS);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <ProcessosArea />
      </QueryClientProvider>,
    );
  };
  const abrir = async () => {
    await waitFor(() => expect(screen.getAllByText("PASTO ABERTO").length).toBeGreaterThan(0));
    fireEvent.doubleClick(screen.getAllByText("PASTO ABERTO")[0]);
    await waitFor(() => expect(screen.getByTestId("processo-area-etapa-1-situacao")).toBeTruthy());
  };

  it("sem a permissão de lançar (novo) na tela, nenhum Lançar aparece, mesmo com a etapa liberada pelo servidor", async () => {
    getCurrentUser.mockResolvedValue({ login: "operador@exemplo.test", nome: "OPERADOR", administrador_fazenda: false });
    carregarPermissaoEfetiva.mockResolvedValue(null);
    try {
      montarCom([PD]);
      await abrir();
      expect(screen.queryByTestId("processo-lancar-proxima")).toBeNull();
      expect(screen.queryByTestId("processo-etapa-1-lancar")).toBeNull();
      expect(screen.queryByTestId("processo-etapa-2-lancar")).toBeNull();
    } finally {
      getCurrentUser.mockResolvedValue({ login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true });
    }
  });

  it("com permissão, Lançar abre a tela já com a etapa, o pasto e os produtos previstos (dose × ha)", async () => {
    const comProduto = comLancamentos();
    comProduto.etapas[1] = {
      ...comProduto.etapas[1],
      pede_produto: true,
      produtos_previstos: [{ id: "pp1", ordem: 1, produto_id: "p1", produto_nome: "UREIA", unidade: "KG", dose_por_ha: 2.5 }],
    };
    servicos.lancarApontamento.mockResolvedValue(comProduto);
    montarCom([comProduto]);
    await abrir();
    fireEvent.click(screen.getByTestId("processo-etapa-1-lancar"));
    await waitFor(() => expect(screen.getByTestId("atividade-lancar")).toBeTruthy());
    expect(screen.getByTestId("atividade-servico").textContent).toMatch(/CALAGEM/i);
    // A área abre no que falta (40 ha) e o produto previsto já vem na lista, com a dose × ha (2,5 × 40 = 100).
    expect(screen.getByTestId("atividade-area")).toHaveProperty("value", "40");
    const linhas = screen.getAllByTestId("atividade-linha-produto");
    expect(linhas).toHaveLength(1);
    expect(linhas[0].textContent).toMatch(/UREIA/);
    expect(linhas[0].textContent).toMatch(/100/);
  });
});
