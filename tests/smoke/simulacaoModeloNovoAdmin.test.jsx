// @vitest-environment jsdom
/**
 * D-PROD-404 — botão "Simular modelo novo" em Configurações Gerais, só para administrador.
 * O componente e o resumo REAIS; mocks só na borda (rede, sessão, empresa).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({
  simularModeloNovoRebanhoServidor: vi.fn(),
  situacaoModeloNovoRebanhoServidor: vi.fn(async () => ({ modelo: null })),
  ativarModeloNovoRebanhoServidor: vi.fn(),
}));
const cacheMapa = vi.hoisted(() => ({ refreshMapaCacheEntry: vi.fn(async () => []) }));
vi.mock("@/services/mapaCacheService", () => cacheMapa);
vi.mock("@/services/empresaService", () => ({
  listEmpresas: async () => [{ id: "emp-1", nome: "FAZENDA KAIMAN I" }, { id: "emp-2", nome: "Outra" }],
}));
const sessao = vi.hoisted(() => ({ admin: true }));

vi.mock("@/apis/lotes", () => api);
const empresa = vi.hoisted(() => ({ id: "emp-1" }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => empresa.id }));
vi.mock("@/services/mapaService", () => ({
  listarAreasDaEmpresa: async () => [{ id: "a-1", nome: "Pasto 01" }, { id: "a-2", nome: "Pasto 02" }],
}));
vi.mock("@/services/categoriaManejoService", () => ({
  listarCategoriasManejoDaEmpresa: async () => [{ id: "cm-1", nome: "Garrote recria" }],
}));
vi.mock("@/services/sessionService", () => ({
  getCurrentUser: async () => ({ id: "u-1", email: "a@b.c" }),
  listarPermissoes: async () => [],
  permissaoDoUsuario: () => null,
  ehAdministrador: () => sessao.admin,
}));
vi.mock("@/components/configuracoes/GerenciadorIcones", () => ({ default: () => <div data-testid="icones" /> }));

import { resumirSimulacao, nomeDaCategoria } from "@/services/modeloNovoRebanhoService";
import SimulacaoModeloNovo from "@/components/configuracoes/SimulacaoModeloNovo";
import ConfiguracoesGerais from "@/pages/ConfiguracoesGerais";

const SIM = {
  empresa_id: "emp-1",
  pode_ativar: true,
  assinatura: "abc123",
  totais: {
    antes: [
      { dia: "2026-11-01", empresa: 50, por_area: { "a-1": 50 }, por_categoria: { "macho|m|cm-1": 50 }, por_area_categoria: {} },
      { dia: "2026-11-30", empresa: 80, por_area: { "a-1": 50, "a-2": 30 }, por_categoria: { "macho|m|cm-1": 50, "vaca|f|": 30 }, por_area_categoria: {} },
    ],
    depois: [
      { dia: "2026-11-01", empresa: 50, por_area: { "a-1": 50 }, por_categoria: { "macho|m|cm-1": 50 }, por_area_categoria: {} },
      { dia: "2026-11-30", empresa: 80, por_area: { "a-1": 50, "a-2": 30 }, por_categoria: { "macho|m|cm-1": 50, "vaca|f|": 30 }, por_area_categoria: {} },
    ],
  },
  resumo: { grupos: 2, dias: 2, diferencas: 0 },
  diferencas: [],
  avisos: [{ tipo: "MIGRACAO_ENTRADA_SEM_FONTE" }, { tipo: "MIGRACAO_ENTRADA_SEM_FONTE" }],
  por_origem: [
    { origem_id: "l-1", rotulo: "Compra 01/11", numero: "L001", nascimento: false, cabecas: 70 },
    { origem_id: "l-2", rotulo: null, numero: "N001", nascimento: true, cabecas: 10 },
  ],
};

const montar = (ui) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
};

beforeEach(() => {
  sessao.admin = true;
  empresa.id = "emp-1";
  api.simularModeloNovoRebanhoServidor.mockReset();
  api.situacaoModeloNovoRebanhoServidor.mockReset();
  api.situacaoModeloNovoRebanhoServidor.mockResolvedValue({ modelo: null });
  api.ativarModeloNovoRebanhoServidor.mockReset();
});
afterEach(cleanup);

describe("resumirSimulacao", () => {
  it("usa o último dia, dá nome aos pastos e às categorias e soma as origens", () => {
    const r = resumirSimulacao(SIM, [{ id: "a-1", nome: "Pasto 01" }, { id: "a-2", nome: "Pasto 02" }], [{ id: "cm-1", nome: "Garrote recria" }]);
    expect([r.podeAtivar, r.totalAntes, r.totalDepois, r.dia, r.diasConferidos]).toEqual([true, 80, 80, "2026-11-30", 2]);
    expect(r.porPasto.map((l) => [l.nome, l.antes, l.depois])).toEqual([["Pasto 01", 50, 50], ["Pasto 02", 30, 30]]);
    expect(r.porCategoria.map((l) => l.nome)).toEqual(["Garrote recria", "Vaca (f)"]);
    expect(r.porOrigem.map((o) => [o.nome, o.cabecas])).toEqual([["L001 · Compra 01/11", 70], ["Nascimentos", 10]]);
    expect(r.totalPorOrigem).toBe(80);
    expect(r.avisos).toEqual([{ tipo: "MIGRACAO_ENTRADA_SEM_FONTE", texto: "Entrada sem origem conhecida", quantidade: 2 }]);
  });

  it("nomeDaCategoria cai para categoria e sexo sem a categoria de manejo", () => {
    expect(nomeDaCategoria("bezerro|m|")).toBe("Bezerro (m)");
    expect(nomeDaCategoria("")).toBe("Sem categoria");
  });

  it("relatório vazio não quebra", () => {
    const r = resumirSimulacao(null);
    expect([r.podeAtivar, r.totalAntes, r.porPasto.length, r.porOrigem.length]).toEqual([false, 0, 0, 0]);
  });
});

describe("SimulacaoModeloNovo", () => {
  it("simula a fazenda selecionada e mostra os totais por pasto, categoria e origem", async () => {
    api.simularModeloNovoRebanhoServidor.mockResolvedValue(SIM);
    montar(<SimulacaoModeloNovo />);
    fireEvent.click(await screen.findByRole("button", { name: "Simular modelo novo" }));
    await screen.findByTestId("simulacao-resultado");
    expect(api.simularModeloNovoRebanhoServidor).toHaveBeenCalledWith("emp-1");
    expect(screen.getByText(/Tudo confere: 2 dias conferidos/)).toBeTruthy();
    expect(screen.getByText("Pasto 02")).toBeTruthy();
    expect(screen.getByText("Garrote recria")).toBeTruthy();
    expect(screen.getByText("L001 · Compra 01/11")).toBeTruthy();
    expect(screen.getByText("Nascimentos")).toBeTruthy();
    expect(screen.getByText(/Entrada sem origem conhecida: 2/)).toBeTruthy();
  });

  it("com diferenças, avisa que não pode ativar", async () => {
    api.simularModeloNovoRebanhoServidor.mockResolvedValue({
      ...SIM,
      pode_ativar: false,
      resumo: { ...SIM.resumo, diferencas: 1 },
      diferencas: [{ tipo: "MIGRACAO_ORIGEM_NEGATIVA" }],
    });
    montar(<SimulacaoModeloNovo />);
    fireEvent.click(await screen.findByRole("button", { name: "Simular modelo novo" }));
    expect(await screen.findByText(/Não pode ativar: 1 diferença/)).toBeTruthy();
    expect(screen.getByText(/Origem ficaria negativa: 1/)).toBeTruthy();
  });

  it("erro do servidor aparece na tela", async () => {
    api.simularModeloNovoRebanhoServidor.mockRejectedValue(new Error("acesso negado"));
    montar(<SimulacaoModeloNovo />);
    fireEvent.click(await screen.findByRole("button", { name: "Simular modelo novo" }));
    expect((await screen.findByRole("alert")).textContent).toContain("acesso negado");
  });

  it("trocar de fazenda limpa o resultado e descarta a resposta atrasada da fazenda anterior", async () => {
    api.simularModeloNovoRebanhoServidor.mockResolvedValueOnce(SIM);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tela = render(<QueryClientProvider client={qc}><SimulacaoModeloNovo /></QueryClientProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Simular modelo novo" }));
    await screen.findByTestId("simulacao-resultado");

    empresa.id = "emp-2";
    tela.rerender(<QueryClientProvider client={qc}><SimulacaoModeloNovo /></QueryClientProvider>);
    await waitFor(() => expect(screen.queryByTestId("simulacao-resultado")).toBeNull());

    let responder;
    api.simularModeloNovoRebanhoServidor.mockImplementationOnce(() => new Promise((r) => { responder = r; }));
    fireEvent.click(await screen.findByRole("button", { name: "Simular modelo novo" }));
    empresa.id = "emp-3";
    tela.rerender(<QueryClientProvider client={qc}><SimulacaoModeloNovo /></QueryClientProvider>);
    await act(async () => { responder(SIM); });
    expect(screen.queryByTestId("simulacao-resultado")).toBeNull();
    expect(screen.getByRole("button", { name: "Simular modelo novo" }).hasAttribute("disabled")).toBe(false);
  });

  it("fazenda já no modelo novo: sem botão", async () => {
    api.situacaoModeloNovoRebanhoServidor.mockResolvedValue({ modelo: "pasto_categoria" });
    montar(<SimulacaoModeloNovo />);
    expect(await screen.findByText("Esta fazenda já está no modelo novo.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Simular modelo novo" })).toBeNull();
  });
});

describe("Ativação (D-PROD-406)", () => {
  const simularPronto = async () => {
    api.simularModeloNovoRebanhoServidor.mockResolvedValue(SIM);
    montar(<SimulacaoModeloNovo />);
    fireEvent.click(await screen.findByRole("button", { name: "Simular modelo novo" }));
    await screen.findByTestId("simulacao-resultado");
  };

  it("trava desligada: sem botão de ativar", async () => {
    api.situacaoModeloNovoRebanhoServidor.mockResolvedValue({ modelo: null, ativacao_ligada: false });
    await simularPronto();
    expect(screen.getByText(/A ativação está desligada no servidor/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ativar modelo novo" })).toBeNull();
  });

  it("com diferenças: sem botão de ativar, mesmo com a trava ligada", async () => {
    api.situacaoModeloNovoRebanhoServidor.mockResolvedValue({ modelo: null, ativacao_ligada: true });
    api.simularModeloNovoRebanhoServidor.mockResolvedValue({ ...SIM, pode_ativar: false, diferencas: [{ tipo: "MIGRACAO_ORIGEM_NEGATIVA" }] });
    montar(<SimulacaoModeloNovo />);
    fireEvent.click(await screen.findByRole("button", { name: "Simular modelo novo" }));
    await screen.findByText(/Não pode ativar/);
    expect(screen.queryByTestId("ativacao-modelo-novo")).toBeNull();
  });

  it("só ativa depois de digitar o nome da fazenda; manda a assinatura da simulação", async () => {
    api.situacaoModeloNovoRebanhoServidor.mockResolvedValue({ modelo: null, ativacao_ligada: true });
    api.ativarModeloNovoRebanhoServidor.mockResolvedValue({ modelo: "pasto_categoria" });
    await simularPronto();
    const botao = await screen.findByRole("button", { name: "Ativar modelo novo" });
    // o bloco de ativação vem antes das tabelas (fechadas), para não depender de rolar a tela
    const detalhes = screen.getByTestId("simulacao-detalhes");
    expect(detalhes.hasAttribute("open")).toBe(false);
    expect(screen.getByTestId("ativacao-modelo-novo").compareDocumentPosition(detalhes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await screen.findByText("FAZENDA KAIMAN I");
    expect(botao.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Nome da fazenda para confirmar"), { target: { value: "fazenda kaiman" } });
    expect(botao.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Nome da fazenda para confirmar"), { target: { value: " fazenda kaiman i " } });
    expect(botao.hasAttribute("disabled")).toBe(false);
    fireEvent.click(botao);
    expect(await screen.findByText(/Fazenda ativada no modelo novo/)).toBeTruthy();
    const corpo = api.ativarModeloNovoRebanhoServidor.mock.calls[0][0];
    expect([corpo.empresa_id, corpo.assinatura_simulacao]).toEqual(["emp-1", "abc123"]);
    expect(corpo.operation_id).toMatch(/^ativacao-modelo-novo-/);
    // o mapa busca os grupos novos na hora, sem esperar o intervalo do cache do aparelho
    expect(cacheMapa.refreshMapaCacheEntry).toHaveBeenCalledWith("lotes", "emp-1", { force: true });
  });

  it("rebanho mudou depois da simulação: avisa para simular de novo e limpa o resultado", async () => {
    api.situacaoModeloNovoRebanhoServidor.mockResolvedValue({ modelo: null, ativacao_ligada: true });
    api.ativarModeloNovoRebanhoServidor.mockRejectedValue(Object.assign(new Error("x"), { cause: { code: "REBANHO_MODELO_NOVO_SIMULACAO_DESATUALIZADA" } }));
    await simularPronto();
    await screen.findByText("FAZENDA KAIMAN I");
    fireEvent.change(screen.getByLabelText("Nome da fazenda para confirmar"), { target: { value: "FAZENDA KAIMAN I" } });
    fireEvent.click(screen.getByRole("button", { name: "Ativar modelo novo" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Simule de novo");
    expect(screen.queryByTestId("simulacao-resultado")).toBeNull();
  });
});

describe("Configurações Gerais", () => {
  it("administrador vê a simulação", async () => {
    montar(<ConfiguracoesGerais />);
    expect(await screen.findByTestId("simulacao-modelo-novo")).toBeTruthy();
  });

  it("quem não é administrador não vê a simulação", async () => {
    sessao.admin = false;
    montar(<ConfiguracoesGerais />);
    await waitFor(() => expect(screen.getByText("Acesso restrito")).toBeTruthy());
    expect(screen.queryByTestId("simulacao-modelo-novo")).toBeNull();
    expect(api.situacaoModeloNovoRebanhoServidor).not.toHaveBeenCalled();
  });
});
