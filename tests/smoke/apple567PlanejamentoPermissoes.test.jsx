/**
 * D-PROD-567 (planejamento) — item 10: nas telas Estações e Culturas, os botões de gravar (Novo, Duplicar, Incluir
 * lista de referência) seguem a permissão da tela; quem só vê não recebe o botão (o servidor recusaria).
 * Serviços mockados (sem rede). Dados sintéticos.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, cleanup } from "@testing-library/react";

const estado = vi.hoisted(() => ({ usuario: /** @type {any} */ (null), permissao: /** @type {any} */ (null) }));

vi.mock("@/services/sessionService", async (orig) => ({
  ...(await orig()),
  getCurrentUser: vi.fn(async () => estado.usuario),
  carregarPermissaoEfetiva: vi.fn(async () => estado.permissao),
}));
vi.mock("@/hooks/useGestaoSessao", async (orig) => ({ ...(await orig()), useEmpresaRealSelecionadaId: () => "emp-1" }));
vi.mock("@/services/estacaoCadastroService", async (orig) => ({
  ...(await orig()),
  listarEstacoes: vi.fn(async () => [{ id: "e1", nome: "ÁGUAS 2026/2027", tipo: "AGUAS", data_inicio: "2026-11-01", data_fim: "2027-04-30", ativo: true }]),
}));
vi.mock("@/services/culturaCadastroService", async (orig) => ({
  ...(await orig()),
  listarCulturas: vi.fn(async () => [{ id: "c1", codigo: 1, nome: "MARANDU", tipo: "PASTAGEM", ativo: true }]),
}));
vi.mock("@/hooks/useForragemDaFazenda", async (orig) => ({ ...(await orig()), useCacheDoMapa: () => ({ data: [] }) }));
vi.mock("@/hooks/useDiaCivil", async (orig) => ({ ...(await orig()), useDiaCivil: () => "2026-12-10" }));
vi.mock("@/services/empresaService", async (orig) => ({ ...(await orig()), listEmpresas: async () => [{ id: "emp-1", fuso_horario: "America/Sao_Paulo" }] }));

const { permissaoEfetiva } = await vi.importActual("@/services/sessionService");
const { default: Estacoes } = await import("@/pages/Estacoes");
const { default: Culturas } = await import("@/pages/Culturas");

const COMUM = { login: "vaqueiro@exemplo.test", nome: "VAQUEIRO", administrador_fazenda: false };
const comTela = (tela, acoes) =>
  permissaoEfetiva(COMUM, { user_email: COMUM.login, modulos_permitidos: ["manejo"], permissoes_telas: [{ tela_id: tela, modulo_id: "manejo", visualizar: true, ...acoes }] });

const montar = (Pagina) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Pagina />
    </QueryClientProvider>
  );
};

afterEach(() => cleanup());

describe("apple567 planejamento — botões de gravar pela permissão", () => {
  it("Estações: quem só vê não tem Novo; com 'novo', tem", async () => {
    estado.usuario = COMUM;
    estado.permissao = comTela("pec-estacoes", { novo: false, editar: false, excluir: false });
    montar(Estacoes);
    await waitFor(() => expect(screen.getByText("ÁGUAS 2026/2027")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Novo" })).toBeNull();
    cleanup();
    estado.permissao = comTela("pec-estacoes", { novo: true, editar: false, excluir: false });
    montar(Estacoes);
    await waitFor(() => expect(screen.getByRole("button", { name: "Novo" })).toBeTruthy());
  });

  it("Culturas: quem só vê não tem Novo nem 'Incluir lista de referência'", async () => {
    estado.usuario = COMUM;
    estado.permissao = comTela("pec-culturas", { novo: false, editar: false, excluir: false });
    montar(Culturas);
    await waitFor(() => expect(screen.getByText("MARANDU")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Novo" })).toBeNull();
    expect(screen.queryByText("Incluir lista de referência")).toBeNull();
  });
});
