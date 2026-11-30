/**
 * Cadastro de Lotes = lançamento da ENTRADA no rebanho (D-PROD-85).
 *
 * Caso real: lote 1 (AJUSTE) entrou com 500 e hoje tem 450; o lote 2 foi
 * gerado pela transferência de 50 no mapa (origem MOVIMENTAÇÃO). O Cadastro
 * lista só a entrada (lote 1) e nada do que veio depois: sem lote 2, sem
 * saldo, sem resumo de rebanho. Abrir a tela não escreve nada.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const serviceMock = {
  listarLotes: vi.fn(),
  listarIdsDeLotesComRegistros: vi.fn(),
  criarLote: vi.fn(),
  atualizarLote: vi.fn(),
  excluirLotes: vi.fn(),
  consultarExclusaoDeLotes: vi.fn(),
};

vi.mock("@/services/loteCadastroService", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    listarLotes: (...a) => serviceMock.listarLotes(...a),
    listarIdsDeLotesComRegistros: (...a) => serviceMock.listarIdsDeLotesComRegistros(...a),
    criarLote: (...a) => serviceMock.criarLote(...a),
    atualizarLote: (...a) => serviceMock.atualizarLote(...a),
    excluirLotes: (...a) => serviceMock.excluirLotes(...a),
    consultarExclusaoDeLotes: (...a) => serviceMock.consultarExclusaoDeLotes(...a),
    listarAreasAtivas: vi.fn().mockResolvedValue([]),
  };
});

const manejoMock = vi.fn();
vi.mock("@/services/loteManejoService", () => new Proxy({}, { get: () => manejoMock }));

vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/services/mapaCacheService", () => ({ refreshMapaCacheEntry: vi.fn().mockResolvedValue(undefined) }));
const notifyWarning = vi.fn();
vi.mock("@/lib/maikeNotify", () => ({
  notifySuccess: vi.fn(),
  notifyWarning: (...a) => notifyWarning(...a),
  notifyError: vi.fn(),
  notifyExclusoesEmpilhadas: vi.fn(),
}));
vi.mock("@/components/common/RegistroAnexosDialog", () => ({ default: () => null }));

const gradePropsSpy = vi.fn();
vi.mock("@/components/cadastro/base1/CadastroBase1Grade", () => ({
  default: (props) => {
    gradePropsSpy(props);
    return <div data-testid="grade-lotes">{props.rows.map((r) => r.numero_lote).join(",")}</div>;
  },
}));

const LOTE_1 = { id: "l1", numero_lote: "1", nome: "TESTE", origem: "AJUSTE", empresa_id: "emp-1", status: "Ativo", quantidade_entrada: 500, quantidade_cabecas: 450 };
const LOTE_2 = { id: "l2", numero_lote: "2", nome: "TESTE", origem: "MOVIMENTAÇÃO", empresa_id: "emp-1", status: "Ativo", quantidade_entrada: 50, quantidade_cabecas: 50 };
const NASC = { id: "l3", numero_lote: "3", nome: "BEZERROS", origem: "Nascimento", empresa_id: "emp-1", status: "Ativo", quantidade_entrada: 3, quantidade_cabecas: 3 };

const renderPagina = async () => {
  const { default: CadastroLotes } = await import("@/pages/CadastroLotes");
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <CadastroLotes />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  for (const fn of Object.values(serviceMock)) fn.mockReset();
  manejoMock.mockReset();
  notifyWarning.mockReset();
  serviceMock.listarIdsDeLotesComRegistros.mockResolvedValue(new Set());
  gradePropsSpy.mockClear();
  serviceMock.listarLotes.mockResolvedValue([LOTE_1, LOTE_2]);
});

afterEach(() => {
  cleanup();
  vi.resetModules();
});

describe("Cadastro de Lotes — só entradas, nada do que acontece depois", () => {
  it("lista só entradas no rebanho (lote 1); lote gerado por manejo não aparece", async () => {
    await renderPagina();
    await waitFor(() => expect(screen.getByTestId("grade-lotes").textContent).toBe("1"));
    expect(serviceMock.listarLotes.mock.calls[0][0]).toEqual(expect.objectContaining({ empresaId: "emp-1", incluirSistema: true }));
  });

  it("nascimento é entrada e aparece", async () => {
    serviceMock.listarLotes.mockResolvedValue([LOTE_1, LOTE_2, NASC]);
    await renderPagina();
    await waitFor(() => expect(screen.getByTestId("grade-lotes").textContent.split(",").sort()).toEqual(["1", "3"]));
  });

  it("sem botão de lotes gerados por manejo e sem resumo de saldo/rebanho", async () => {
    await renderPagina();
    await waitFor(() => expect(screen.getByTestId("grade-lotes").textContent).toBe("1"));
    expect(screen.queryByRole("button", { name: /gerados por manejo/i })).toBeNull();
    expect(screen.queryByTestId("resumo-rebanho")).toBeNull();
    expect(screen.queryByText(/Rebanho atual|Saldo/)).toBeNull();
  });

  it("abrir a tela não escreve nada: sem criar/editar/excluir lote nem manejo", async () => {
    await renderPagina();
    await waitFor(() => expect(screen.getByTestId("grade-lotes").textContent).toBe("1"));
    expect(serviceMock.criarLote).not.toHaveBeenCalled();
    expect(serviceMock.atualizarLote).not.toHaveBeenCalled();
    expect(serviceMock.excluirLotes).not.toHaveBeenCalled();
    expect(manejoMock).not.toHaveBeenCalled();
  });

  it("colunas da tela: nenhuma de saldo ou movimentação; 'Qtd. entrada' presente", async () => {
    await renderPagina();
    await waitFor(() => expect(gradePropsSpy).toHaveBeenCalled());
    const colunas = gradePropsSpy.mock.calls.at(-1)[0].columns;
    expect(colunas.map((c) => c.label).join("|")).not.toMatch(/moviment|saldo/i);
    expect(colunas.find((c) => c.id === "cabecas").label).toBe("Qtd. entrada");
  });
});

describe("Editar/excluir só sem nada depois da entrada (D-PROD-87)", () => {
  const LIVRE = { id: "l9", numero_lote: "9", nome: "NOVO", origem: "COMPRA", empresa_id: "emp-1", status: "Ativo", quantidade_entrada: 40, quantidade_cabecas: 40, area_entrada_id: "a1", area_atual_id: "a1" };
  const selecionar = async (id) => {
    await waitFor(() => expect(gradePropsSpy).toHaveBeenCalled());
    await act(async () => gradePropsSpy.mock.calls.at(-1)[0].onSelectionChange([id]));
  };

  it("lote 1 (com movimentação ATIVA): Editar não libera; Excluir consulta o servidor, explica o motivo e não confirma", async () => {
    serviceMock.listarLotes.mockResolvedValue([{ ...LOTE_1, area_entrada_id: "a1", area_atual_id: "a1" }, LIVRE]);
    serviceMock.listarIdsDeLotesComRegistros.mockResolvedValue(new Set(["l1"]));
    serviceMock.consultarExclusaoDeLotes.mockResolvedValue([{ id: "l1", tipo: "bloqueado", motivo: "movimentacao_ativa" }]);
    await renderPagina();
    await waitFor(() => expect(serviceMock.listarIdsDeLotesComRegistros).toHaveBeenCalled());
    await selecionar("l1");
    fireEvent.click(screen.getByRole("button", { name: /Editar/ }));
    expect(notifyWarning).toHaveBeenCalledWith("Entrada com histórico", expect.stringMatching(/não pode ser editada/));
    expect(screen.queryByText("EDIÇÃO DE REGISTRO")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Excluir/ }));
    await waitFor(() =>
      expect(notifyWarning).toHaveBeenLastCalledWith("Entrada não pode ser excluída", expect.stringMatching(/movimentação ativa/))
    );
    expect(serviceMock.consultarExclusaoDeLotes).toHaveBeenCalledWith(["l1"]);
    expect(screen.queryByText("Confirmar exclusão")).toBeNull();
    expect(serviceMock.excluirLotes).not.toHaveBeenCalled();
  });

  it("MAIKE-LOTES-R1: lote com histórico SÓ cancelado — Excluir pede confirmação explicando que os cancelados ficam para auditoria", async () => {
    serviceMock.listarLotes.mockResolvedValue([{ ...LOTE_1, area_entrada_id: "a1", area_atual_id: "a1" }]);
    serviceMock.listarIdsDeLotesComRegistros.mockResolvedValue(new Set(["l1"]));
    serviceMock.consultarExclusaoDeLotes.mockResolvedValue([{ id: "l1", tipo: "exclusao_logica", motivo: "historico_somente_cancelado" }]);
    await renderPagina();
    await waitFor(() => expect(serviceMock.listarIdsDeLotesComRegistros).toHaveBeenCalled());
    await selecionar("l1");
    fireEvent.click(screen.getByRole("button", { name: /Excluir/ }));
    expect((await screen.findAllByText(/movimentos cancelados ficarão preservados para auditoria/)).length).toBeGreaterThan(0);
    expect(notifyWarning).not.toHaveBeenCalled();
  });

  it("MAIKE-LOTES-R1: offline — Excluir avisa e não consulta nem envia nada", async () => {
    serviceMock.listarLotes.mockResolvedValue([LIVRE]);
    await renderPagina();
    await waitFor(() => expect(serviceMock.listarIdsDeLotesComRegistros).toHaveBeenCalled());
    await selecionar("l9");
    Object.defineProperty(window.navigator, "onLine", { value: false, configurable: true });
    try {
      fireEvent.click(screen.getByRole("button", { name: /Excluir/ }));
      await waitFor(() => expect(notifyWarning).toHaveBeenLastCalledWith("Sem conexão", expect.stringMatching(/nada foi enviado/)));
      expect(serviceMock.consultarExclusaoDeLotes).not.toHaveBeenCalled();
      expect(serviceMock.excluirLotes).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
    }
  });

  it("lote que mudou desde a entrada sem registro que o cite (destino de unificação): também travado", async () => {
    serviceMock.listarLotes.mockResolvedValue([{ ...LIVRE, quantidade_cabecas: 80 }]);
    await renderPagina();
    await waitFor(() => expect(serviceMock.listarIdsDeLotesComRegistros).toHaveBeenCalled());
    await selecionar("l9");
    fireEvent.click(screen.getByRole("button", { name: /Editar/ }));
    expect(notifyWarning).toHaveBeenCalledWith("Entrada com histórico", expect.stringMatching(/não pode ser editada/));
  });

  it("lote sem nada depois da entrada: Editar abre a edição e Excluir pede confirmação", async () => {
    serviceMock.listarLotes.mockResolvedValue([LIVRE]);
    serviceMock.consultarExclusaoDeLotes.mockResolvedValue([{ id: "l9", tipo: "exclusao_fisica", motivo: null }]);
    await renderPagina();
    await waitFor(() => expect(serviceMock.listarIdsDeLotesComRegistros).toHaveBeenCalled());
    await selecionar("l9");
    fireEvent.click(screen.getByRole("button", { name: /Excluir/ }));
    expect(notifyWarning).not.toHaveBeenCalled();
    expect((await screen.findAllByText("Confirmar exclusão")).length).toBeGreaterThan(0);
  });
});
