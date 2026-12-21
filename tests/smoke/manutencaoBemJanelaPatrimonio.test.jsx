/**
 * D-PROD-644 / D-PROD-643 — a janela do bem aberta pelo cadastro do Patrimônio: as manutenções (com a permissão da
 * tela de Bens OU de Lançar atividade) e o histórico da máquina, com a troca entre as duas. Sem rede. Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({ admin: true, historico: vi.fn() }));

vi.mock("@/hooks/useDiaCivil", async (orig) => ({ ...(await orig()), useDiaCivil: () => "2027-06-30" }));
vi.mock("@/services/empresaService", async (orig) => ({ ...(await orig()), listEmpresas: vi.fn(async () => [{ id: "e1", nome: "FAZENDA", fuso_horario: "America/Cuiaba" }]) }));
vi.mock("@/services/sessionService", async (orig) => ({
  ...(await orig()),
  getCurrentUser: vi.fn(async () => ({ login: "pessoa@exemplo.test", nome: "PESSOA", administrador_fazenda: mocks.admin })),
  carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock("@/services/parceiroService", async (orig) => ({ ...(await orig()), listarParceirosPagina: vi.fn(async () => ({ items: [] })) }));
vi.mock("@/services/tarefaCadastroService", async (orig) => ({
  ...(await orig()),
  listarProdutosParaProcesso: vi.fn(async () => []),
  listarDepositosParaProcesso: vi.fn(async () => []),
}));
vi.mock("@/apis/tarefas/manutencaoBemNativePort", async (orig) => ({
  ...(await orig()),
  listarManutencoesDoBem: vi.fn(async () => []),
  listarPlanosDoBem: vi.fn(async () => []),
}));
vi.mock("@/apis/tarefas/maquinasServicoNativePort", async (orig) => ({ ...(await orig()), historicoDaMaquina: mocks.historico }));

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const { JanelaDoBem } = await import("@/components/manutencao-bem");

const BEM = { id: "b1", nome: "Trator 01", natureza: "MAQUINA", medidor: { tipo: "HORIMETRO", unidade: "h" } };

const comCliente = (/** @type {React.ReactElement} */ ui) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

beforeEach(() => {
  mocks.admin = true;
  mocks.historico.mockResolvedValue({ bem: { id: "b1", nome: "Trator 01", medidor_tipo: "HORIMETRO", medidor_unidade: "h", leitura_atual: null }, resumo: { uso: "0", unidade: "h", combustivel: { litros: "0" }, manutencao: { registros: 0 }, paradas: { registros: 0 } }, servicos: [], diario: [], abastecimentos: [], manutencoes: [], lancamentos: [] });
});
afterEach(() => cleanup());

describe("janela do bem no Patrimônio", () => {
  it("abre as manutenções e, pelo link, o histórico da máquina", async () => {
    comCliente(<JanelaDoBem aberta="manutencao" bem={BEM} fazenda="e1" onFechar={() => {}} />);
    expect(await screen.findByTestId("tela-manutencoes-bem")).toBeTruthy();
    expect(await screen.findByText("Nenhuma manutenção lançada para este bem.")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Lançar manutenção" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("manutencao-ver-historico"));
    expect(await screen.findByTestId("tela-historico-maquina")).toBeTruthy();
    expect(mocks.historico).toHaveBeenCalledWith("b1", "e1", expect.any(Object));
  });

  it("sem permissão nenhuma: a lista abre, sem 'Lançar manutenção'", async () => {
    mocks.admin = false;
    comCliente(<JanelaDoBem aberta="manutencao" bem={BEM} fazenda="e1" onFechar={() => {}} />);
    await screen.findByTestId("tela-manutencoes-bem");
    expect(screen.queryByRole("button", { name: "Lançar manutenção" })).toBeNull();
    expect(screen.queryByTestId("plano-novo")).toBeNull();
  });

  it("fechada: nada na tela", () => {
    comCliente(<JanelaDoBem aberta={null} bem={BEM} fazenda="e1" onFechar={() => {}} />);
    expect(screen.queryByTestId("tela-manutencoes-bem")).toBeNull();
  });
});
