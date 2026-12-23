/**
 * Editar tarefa → "Alterar ponto no mapa" fora de qualquer pasto: a tarefa sai do pasto antigo. O campo vazio tem de ir
 * no pedido como `null`; sem ele, o servidor guarda o que já tinha e a tela dizia "Tarefa atualizada!".
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const atualizarTarefa = vi.fn(async (id, d) => ({ id, ...d }));
const criarTarefa = vi.fn(async (d) => ({ id: "nova", ...d }));
vi.mock("@/services/tarefasMapaService", () => ({
  listarTarefasDaEmpresa: vi.fn(async () => []), listarIconesPorTipo: vi.fn(async () => []), listarTodosTipos: vi.fn(async () => []),
  listarUsuarios: vi.fn(async () => []), listarPermissoes: vi.fn(async () => []),
  criarTarefa: (...a) => criarTarefa(...a), atualizarTarefa: (...a) => atualizarTarefa(...a), excluirTarefa: vi.fn(), enviarAnexo: vi.fn(),
}));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/services/mapaService", () => ({
  listarSetoresAtivos: vi.fn(async () => [{ id: "s1", nome: "SETOR 1", empresa_id: "emp-1" }]),
  listarAreasAtivas: vi.fn(async () => [{ id: "a1", nome: "PASTO 1", setor_id: "s1", setor_nome: "SETOR 1", empresa_id: "emp-1" }]),
}));

const { default: TarefasMapaPanel } = await import("@/components/mapa/TarefasMapaPanel");

const original = { id: "t1", titulo: "CERCA", area_id: "a1", area_nome: "PASTO 1", ponto_suplementacao_id: "c1", coordenadas: { lat: -10, lng: -50 }, updated_date: "2026-12-01T00:00:00.000Z" };
/** O que o mapa entrega depois de "Alterar ponto no mapa" (`abrirLancamentoTarefa`). */
const rascunho = (extra) => ({ ...original, coordenadas: { lat: -11, lng: -51 }, _original: original, _fotosNovas: [], ...extra });

const enviar = async (props) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { container } = render(
    <QueryClientProvider client={client}>
      <TarefasMapaPanel onClose={() => {}} onFormularioChange={() => {}} onRequestSelectLocation={() => {}} {...props} />
    </QueryClientProvider>
  );
  await act(async () => {});
  await act(async () => { fireEvent.submit(container.querySelector("form")); });
};

beforeEach(() => { atualizarTarefa.mockClear(); criarTarefa.mockClear(); });
afterEach(() => cleanup());

describe("editar tarefa: o que ficou vazio no formulário sai da tarefa", () => {
  it("ponto fora dos pastos tira o pasto antigo, mesmo com a lista aberta por ele; o cocho dela fica", async () => {
    const tarefa = rascunho({ area_id: "", area_nome: "", setor_nome: "" });
    await enviar({ areaId: "a1", areaNome: "PASTO 1", formulario: { tarefa, voltarParaLista: false }, initialDraft: tarefa, initialCoordinates: tarefa.coordenadas });
    await waitFor(() => expect(atualizarTarefa).toHaveBeenCalled());
    const corpo = JSON.parse(JSON.stringify(atualizarTarefa.mock.calls[0][1]));
    expect(corpo).toMatchObject({ area_id: null, area_nome: null, posicao_id: null, ponto_suplementacao_id: "c1", coordenadas: { lat: -11, lng: -51 } });
  });

  it("ponto dentro de um pasto continua ligado a ele", async () => {
    const tarefa = rascunho({});
    await enviar({ formulario: { tarefa, voltarParaLista: false }, initialDraft: tarefa, initialCoordinates: tarefa.coordenadas });
    await waitFor(() => expect(atualizarTarefa).toHaveBeenCalled());
    expect(atualizarTarefa.mock.calls[0][1]).toMatchObject({ area_id: "a1", area_nome: "PASTO 1" });
  });

  it("a tarefa nova nasce no pasto e no lote de onde a lista foi aberta", async () => {
    const novo = { titulo: "CERCA" };
    await enviar({ areaId: "a1", areaNome: "PASTO 1", loteId: "g1", formulario: { tarefa: null, voltarParaLista: false }, initialDraft: novo });
    await waitFor(() => expect(criarTarefa).toHaveBeenCalled());
    expect(criarTarefa.mock.calls[0][0]).toMatchObject({ area_id: "a1", area_nome: "PASTO 1", posicao_id: "g1" });
  });
});
