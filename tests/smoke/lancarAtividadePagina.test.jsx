/**
 * ATIVIDADES-G1 (D-PROD-510) — a página "Lançar atividade": as duas maneiras no topo (Do planejamento e Avulsa), a aba
 * Histórico e a ausência de fazenda. Serviços mockados (sem rede).
 */
import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({ empresa: "e1" }));
vi.mock("@/hooks/useGestaoSessao", () => ({ useEmpresaRealSelecionadaId: () => mocks.empresa }));
vi.mock("@/services/tarefaCadastroService", () => ({
  listarProcessosArea: vi.fn(async () => [
    {
      id: "p1",
      situacao: "ABERTO",
      area_nome: "PASTO 1",
      area_id: "a1",
      data_inicio: "2020-01-01",
      etapas: [{ id: "e1", ordem: 1, tipo_atividade_nome: "ROÇADA", tipo_atividade_id: "t1", situacao: "PENDENTE", dias_apos_anterior: 0, apontamentos: [] }],
    },
  ]),
  listarAvulsos: vi.fn(async () => []),
  listarAreasDaFazenda: vi.fn(async () => [{ id: "a1", nome: "PASTO 1" }]),
  listarTiposAtividade: vi.fn(async () => [{ id: "t1", nome: "ROÇADA", ativo: true, medido_em: "HA" }]),
  listarDepositosParaProcesso: vi.fn(async () => []),
  listarProdutosParaProcesso: vi.fn(async () => []),
  listarMaquinasParaProcesso: vi.fn(async () => []),
  listarImplementosParaProcesso: vi.fn(async () => []),
  listarFuncionariosParaProcesso: vi.fn(async () => []),
  lerLeituraDaMaquina: vi.fn(async () => null),
  lancarApontamento: vi.fn(),
  editarApontamento: vi.fn(),
  excluirApontamento: vi.fn(),
  lancarAvulso: vi.fn(),
  editarAvulso: vi.fn(),
  excluirAvulso: vi.fn(),
}));

import LancarAtividade from "@/pages/LancarAtividade";

const renderPagina = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <LancarAtividade />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  mocks.empresa = "e1";
});
afterEach(() => cleanup());

describe("LancarAtividade (página)", () => {
  it("mostra as duas maneiras de lançar no topo e lista as etapas pendentes do planejamento", async () => {
    renderPagina();
    expect(screen.getByTestId("lancar-atividade-do-planejamento")).toBeTruthy();
    expect(screen.getByTestId("lancar-atividade-avulsa")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("lancar-pendente-p1:e1")).toBeTruthy());
    expect(screen.getByText(/Atrasadas/)).toBeTruthy();
  });

  it("a Avulsa abre a escolha de pasto e tipo", async () => {
    renderPagina();
    fireEvent.click(screen.getByTestId("lancar-atividade-avulsa"));
    await waitFor(() => expect(screen.getByTestId("dialogo-escolher-avulsa")).toBeTruthy());
  });

  it("a aba Histórico mostra os filtros e a lista", async () => {
    renderPagina();
    fireEvent.click(screen.getByTestId("lancar-atividade-aba-historico"));
    await waitFor(() => expect(screen.getByTestId("lancar-historico")).toBeTruthy());
    expect(screen.getByTestId("lancar-historico-filtros")).toBeTruthy();
  });

  it("sem fazenda escolhida, não tenta lançar e pede a fazenda", () => {
    mocks.empresa = null;
    renderPagina();
    expect(screen.getByTestId("lancar-atividade-sem-fazenda")).toBeTruthy();
  });
});
