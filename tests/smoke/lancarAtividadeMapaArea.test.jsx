/**
 * D-PROD-510 (ITEM 2) — "Lançar atividade" nos Detalhes da Área do Mapa Geral: a pílula só aparece com a permissão da
 * tela Atividades; ela abre a tela "Atividades" do pasto (grade de quadros); "Lançar atividade" abre o lançamento sem
 * planejamento com o pasto já escolhido (sem campo de pasto); "Do planejamento" lista só as etapas deste pasto.
 * Serviços mockados (sem rede). Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { permissaoEfetiva } from "@/services/sessionService";
import { canAccessPage, canPerformAction } from "@/lib/permissions";
import { permiteLancarAtividade, TELA_LANCAR_ATIVIDADE, MODULO_LANCAR_ATIVIDADE } from "@/components/lancar-atividade/permissaoLancar";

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
    {
      id: "p2",
      situacao: "ABERTO",
      area_nome: "PASTO 2",
      area_id: "a2",
      data_inicio: "2020-01-01",
      etapas: [{ id: "e2", ordem: 1, tipo_atividade_nome: "ADUBAÇÃO", tipo_atividade_id: "t2", situacao: "PENDENTE", dias_apos_anterior: 0, apontamentos: [] }],
    },
  ]),
  listarAvulsos: vi.fn(async () => []),
  listarAreasDaFazenda: vi.fn(async () => [
    { id: "a1", nome: "PASTO 1" },
    { id: "a2", nome: "PASTO 2" },
  ]),
  listarTiposAtividade: vi.fn(async () => [
    { id: "t1", nome: "ROÇADA", ativo: true, medido_em: "HA" },
    { id: "t2", nome: "ADUBAÇÃO", ativo: true, medido_em: "HA" },
  ]),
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

const { default: DetalhesArea } = await import("@/components/mapa/DetalhesArea");

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const PASTO = { id: "a1", empresa_id: "e1", nome: "PASTO 1", tamanho_hectares: 8, tipo_cultura: "Pastagem" };

const renderizar = (props = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DetalhesArea area={PASTO} permissions={{ visualizar_historico_movimentacoes_lote: false }} setorNome="SETOR 1" {...props} />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  mocks.empresa = "e1";
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});
afterEach(() => cleanup());

describe("Detalhes da Área: pílula Lançar atividade", () => {
  it("aparece com a permissão da tela Atividades", () => {
    renderizar({ podeLancarAtividade: true });
    expect(screen.getByRole("button", { name: /Lançar atividade/ })).toBeTruthy();
  });

  it("some sem a permissão", () => {
    renderizar({ podeLancarAtividade: false });
    expect(screen.queryByRole("button", { name: /Lançar atividade/ })).toBeNull();
  });

  it("abre a tela Atividades do pasto, com a grade e o quadro Lançar atividade (frase simples)", async () => {
    renderizar({ podeLancarAtividade: true });
    fireEvent.click(screen.getByRole("button", { name: /Lançar atividade/ }));
    expect(screen.getByRole("heading", { level: 2, name: "Atividades" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lançar atividade" })).toBeTruthy();
    expect(screen.getByText("Serviço feito neste pasto")).toBeTruthy();
  });

  it("mostra Do planejamento só com etapa pendente deste pasto", async () => {
    renderizar({ podeLancarAtividade: true });
    fireEvent.click(screen.getByRole("button", { name: /Lançar atividade/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Do planejamento" })).toBeTruthy());
  });
});

describe("Detalhes da Área: o fluxo de lançar com o pasto já escolhido", () => {
  it("Lançar atividade abre Sem planejamento com o pasto preenchido: pede só o tipo", async () => {
    renderizar({ podeLancarAtividade: true });
    fireEvent.click(screen.getByRole("button", { name: /Lançar atividade/ }));
    fireEvent.click(screen.getByRole("button", { name: "Lançar atividade" }));
    await waitFor(() => expect(screen.getByTestId("dialogo-escolher-avulsa")).toBeTruthy());
    expect(screen.queryByTestId("lancar-avulsa-pasto")).toBeNull();
    expect(screen.getByTestId("lancar-avulsa-tipo")).toBeTruthy();
    expect(screen.getByText(/Pasto PASTO 1/)).toBeTruthy();
  });

  it("Do planejamento lista só as etapas do pasto aberto", async () => {
    renderizar({ podeLancarAtividade: true });
    fireEvent.click(screen.getByRole("button", { name: /Lançar atividade/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Do planejamento" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Do planejamento" }));
    await waitFor(() => expect(screen.getByTestId("lancar-do-planejamento")).toBeTruthy());
    expect(screen.getByTestId("lancar-pendente-p1:e1")).toBeTruthy();
    expect(screen.queryByTestId("lancar-pendente-p2:e2")).toBeNull();
  });
});

describe("permissão da pílula (mesma da tela Atividades)", () => {
  const ADMIN = { login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true };
  const COMUM = { login: "vaqueiro@exemplo.test", nome: "VAQUEIRO", administrador_fazenda: false };

  it("o administrador da fazenda tem a pílula, sem linha no banco", () => {
    expect(permiteLancarAtividade(permissaoEfetiva(ADMIN, null))).toBe(true);
  });

  it("quem não tem a tela não tem a pílula", () => {
    expect(permiteLancarAtividade(permissaoEfetiva(COMUM, null))).toBe(false);
  });

  it("só a tela não basta: sem a ação Novo (lançar), a pílula não aparece", () => {
    const registro = {
      user_email: COMUM.login,
      modulos_permitidos: [MODULO_LANCAR_ATIVIDADE],
      permissoes_telas: [{ tela_id: TELA_LANCAR_ATIVIDADE, modulo_id: MODULO_LANCAR_ATIVIDADE, visualizar: true, novo: false, editar: false, excluir: false }],
    };
    const efetiva = permissaoEfetiva(COMUM, registro);
    expect(canAccessPage(efetiva, TELA_LANCAR_ATIVIDADE, MODULO_LANCAR_ATIVIDADE)).toBe(true);
    expect(canPerformAction(efetiva, TELA_LANCAR_ATIVIDADE, MODULO_LANCAR_ATIVIDADE, "novo")).toBe(false);
    expect(permiteLancarAtividade(efetiva)).toBe(false);
  });
});
