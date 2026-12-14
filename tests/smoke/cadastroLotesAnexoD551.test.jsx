/**
 * D-PROD-551 — Entrada de animais: o anexo que falha DEPOIS de criar a entrada não é falha da entrada.
 *
 * Antes, o erro do envio do anexo (dentro do onSuccess) caía no onError ("Não foi possível salvar"), o
 * formulário seguia como NOVO e o próximo salvar criava outra entrada (cabeças em dobro). Agora: aviso
 * "Entrada salva, mas o anexo não foi enviado", o formulário passa a mostrar a entrada criada e salvar de novo
 * vai pela edição, nunca por outra criação.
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
  consultarCorrecaoEntrada: vi.fn(),
};

vi.mock("@/services/loteCadastroService", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    listarLotes: (...a) => serviceMock.listarLotes(...a),
    listarIdsDeLotesComRegistros: (...a) => serviceMock.listarIdsDeLotesComRegistros(...a),
    criarLote: (...a) => serviceMock.criarLote(...a),
    atualizarLote: (...a) => serviceMock.atualizarLote(...a),
    consultarCorrecaoEntrada: (...a) => serviceMock.consultarCorrecaoEntrada(...a),
  };
});

const persistirAnexosPendentes = vi.fn();
vi.mock("@/services/anexoService", () => ({ persistirAnexosPendentes: (...a) => persistirAnexosPendentes(...a) }));
vi.mock("@/components/mapa/invalidarCachesMapa", () => ({ aposEscritaNoRebanho: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));

const notify = { notifySuccess: vi.fn(), notifyWarning: vi.fn(), notifyError: vi.fn(), notifyExclusoesEmpilhadas: vi.fn() };
vi.mock("@/lib/maikeNotify", () => notify);

// A tela de fora só abre o formulário e mostra qual registro está nele.
vi.mock("@/components/cadastro/base1/CadastroBase1Screen", () => ({
  default: ({ controller, recordForm }) => (
    <div>
      <button type="button" onClick={() => controller.openNew()}>abrir nova</button>
      <span data-testid="registro">{controller.editingItem?.id ?? "novo"}</span>
      {controller.showForm ? recordForm : null}
    </div>
  ),
}));
vi.mock("@/components/lotes/FormularioLote", () => ({
  FORMULARIO_LOTE_ID: "formulario-lote",
  default: ({ onSubmit }) => (
    <button type="button" onClick={() => onSubmit({ nome: "BEZERROS", quantidade_entrada: 30 })}>salvar</button>
  ),
}));
vi.mock("@/components/lotes/TabelaLotes", () => ({ default: () => null, COLUNAS_DISPONIVEIS: [], getLoteFieldValue: () => "" }));
vi.mock("@/components/common/RegistroAnexosDialog", () => ({
  default: ({ onPendingChange }) => (
    <button type="button" onClick={() => onPendingChange([{ arquivo: { name: "nota.pdf" }, nome: "nota.pdf" }])}>anexar</button>
  ),
}));

const CRIADA = { id: "l9", numero_entrada: "9", nome: "BEZERROS", origem: "AJUSTE", empresa_id: "emp-1", status: "Ativo", quantidade_entrada: 30, quantidade_cabecas: 30 };

const renderPagina = async () => {
  const { default: CadastroLotes } = await import("@/pages/CadastroLotes");
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <CadastroLotes />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  for (const fn of Object.values(serviceMock)) fn.mockReset();
  for (const fn of Object.values(notify)) fn.mockReset();
  persistirAnexosPendentes.mockReset();
  serviceMock.listarLotes.mockResolvedValue([]);
  serviceMock.listarIdsDeLotesComRegistros.mockResolvedValue(new Set());
  serviceMock.consultarCorrecaoEntrada.mockResolvedValue({ elegivel: false });
  serviceMock.criarLote.mockResolvedValue(CRIADA);
  serviceMock.atualizarLote.mockResolvedValue(CRIADA);
});
afterEach(cleanup);

describe("D-PROD-551 — anexo que falha depois de criar a entrada", () => {
  it("avisa que a entrada foi salva, mostra a entrada criada e o novo salvar não cria outra", async () => {
    persistirAnexosPendentes.mockRejectedValue(new Error("upload caiu"));
    await renderPagina();
    fireEvent.click(screen.getByText("abrir nova"));
    fireEvent.click(screen.getByText("anexar"));
    fireEvent.click(await screen.findByText("salvar"));

    await waitFor(() => expect(screen.getByTestId("registro").textContent).toBe("l9"));
    expect(serviceMock.criarLote).toHaveBeenCalledTimes(1);
    expect(persistirAnexosPendentes).toHaveBeenCalledWith(expect.objectContaining({ entityName: "Lote", recordId: "l9" }));
    expect(notify.notifyWarning).toHaveBeenCalledWith("Atenção", expect.stringContaining("Entrada salva, mas o anexo não foi enviado"));
    expect(notify.notifyWarning).not.toHaveBeenCalledWith("Atenção", expect.stringContaining("Não foi possível salvar"));
    expect(notify.notifySuccess).not.toHaveBeenCalled();

    // Salvar de novo vai pela EDIÇÃO da entrada criada: nenhuma segunda criação (cabeças em dobro).
    await act(async () => {
      fireEvent.click(screen.getByText("salvar"));
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(serviceMock.criarLote).toHaveBeenCalledTimes(1);
  });

  it("anexo enviado: segue o sucesso de sempre", async () => {
    persistirAnexosPendentes.mockResolvedValue({ criados: [{ id: "a1" }] });
    await renderPagina();
    fireEvent.click(screen.getByText("abrir nova"));
    fireEvent.click(screen.getByText("anexar"));
    fireEvent.click(await screen.findByText("salvar"));

    await waitFor(() => expect(notify.notifySuccess).toHaveBeenCalledWith("Sucesso", "Entrada de animais cadastrada"));
    expect(screen.getByTestId("registro").textContent).toBe("l9");
    expect(notify.notifyWarning).not.toHaveBeenCalled();
  });

  it("falha da própria criação continua no aviso de erro e o formulário segue novo", async () => {
    serviceMock.criarLote.mockRejectedValue(new Error("recusada"));
    await renderPagina();
    fireEvent.click(screen.getByText("abrir nova"));
    fireEvent.click(await screen.findByText("salvar"));

    await waitFor(() => expect(notify.notifyWarning).toHaveBeenCalledWith("Atenção", expect.any(String)));
    expect(persistirAnexosPendentes).not.toHaveBeenCalled();
    expect(screen.getByTestId("registro").textContent).toBe("novo");
  });
});
