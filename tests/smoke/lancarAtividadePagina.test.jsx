/**
 * ATIVIDADES-G1 (D-PROD-510) — a página "Atividades": a lista Base1 dos lançamentos, o "+ Nova" (Do planejamento ou Sem
 * planejamento) e a ausência de fazenda. Serviços mockados (sem rede).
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
import FluxoLancarAtividade from "@/components/lancar-atividade/FluxoLancarAtividade";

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

describe("Atividades (página)", () => {
  it("mostra a lista Atividades com o botão Nova (e não as abas antigas)", async () => {
    renderPagina();
    expect(screen.getByTestId("lancar-atividade")).toBeTruthy();
    expect(screen.getAllByText("Atividades").length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "Nova" }).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("lancar-atividade-aba-historico")).toBeNull();
    await waitFor(() => expect(screen.getByText(/Nenhuma atividade lançada/)).toBeTruthy());
  });

  it("+ Nova pergunta: Do planejamento ou Sem planejamento", async () => {
    renderPagina();
    fireEvent.click(screen.getAllByRole("button", { name: "Nova" })[0]);
    await waitFor(() => expect(screen.getByTestId("lancar-escolha-do-planejamento")).toBeTruthy());
    expect(screen.getByTestId("lancar-escolha-sem-planejamento")).toBeTruthy();
  });

  it("Do planejamento lista as etapas pendentes do planejamento", async () => {
    renderPagina();
    fireEvent.click(screen.getAllByRole("button", { name: "Nova" })[0]);
    await waitFor(() => expect(screen.getByTestId("lancar-escolha-do-planejamento")).toBeTruthy());
    fireEvent.click(screen.getByTestId("lancar-escolha-do-planejamento"));
    await waitFor(() => expect(screen.getByTestId("lancar-pendente-p1:e1")).toBeTruthy());
    expect(screen.getByText(/Atrasadas/)).toBeTruthy();
  });

  it("Sem planejamento abre a escolha de pasto e tipo", async () => {
    renderPagina();
    fireEvent.click(screen.getAllByRole("button", { name: "Nova" })[0]);
    await waitFor(() => expect(screen.getByTestId("lancar-escolha-sem-planejamento")).toBeTruthy());
    fireEvent.click(screen.getByTestId("lancar-escolha-sem-planejamento"));
    await waitFor(() => expect(screen.getByTestId("dialogo-escolher-avulsa")).toBeTruthy());
  });

  it("o fluxo reutilizável, com o pasto, abre direto em Sem planejamento (sem a escolha)", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <FluxoLancarAtividade areaId="a1" areaNome="PASTO 1" onFechar={vi.fn()} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("dialogo-escolher-avulsa")).toBeTruthy());
    expect(screen.queryByTestId("lancar-escolha-do-planejamento")).toBeNull();
    expect(screen.getByText(/Pasto PASTO 1/)).toBeTruthy();
  });

  it("sem fazenda escolhida, não tenta lançar e pede a fazenda", () => {
    mocks.empresa = null;
    renderPagina();
    expect(screen.getByTestId("lancar-atividade-sem-fazenda")).toBeTruthy();
  });
});
