/**
 * D-PROD-567 (planejamento e atividades) — de ponta a ponta na tela do pasto: Excluir pede confirmação; a aba
 * "Planejadas" pela permissão da tela Planejamento; o lançamento sem recursos leva operation_id; o "hoje" é o da
 * fazenda (o calendário não passa dele); área maior que o pasto não grava; leitura com erro não vira lista vazia.
 * Serviços mockados (sem rede). Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  empresa: "e1",
  hoje: "2026-12-10",
  usuario: /** @type {any} */ ({ login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true }),
  permissao: /** @type {any} */ (null),
  processos: /** @type {any[]} */ ([]),
  avulsos: /** @type {any[]} */ ([]),
  falharAvulsos: false,
  confirmar: vi.fn(async () => true),
  lancarAvulso: vi.fn(async () => ({ id: "novo" })),
  excluirAvulso: vi.fn(async () => ({})),
}));

// O "Operador responsável" já vem com quem está lançando (a sessão).
vi.mock("@/lib/AuthContext", async (orig) => ({ ...(await orig()), useAuth: () => ({ user: { id: "u-1", nome: "Ana Lima" } }) }));
vi.mock("@/lib/maikeConfirmar", async (orig) => ({ ...(await orig()), confirmarExclusao: mocks.confirmar }));
vi.mock("@/hooks/useGestaoSessao", async (orig) => ({ ...(await orig()), useEmpresaRealSelecionadaId: () => mocks.empresa }));
vi.mock("@/hooks/useDiaCivil", async (orig) => ({ ...(await orig()), useDiaCivil: (fuso) => (fuso ? mocks.hoje : "2026-12-12") }));
vi.mock("@/services/empresaService", async (orig) => ({ ...(await orig()), listEmpresas: vi.fn(async () => [{ id: "e1", nome: "FAZENDA", fuso_horario: "America/Cuiaba" }]) }));
vi.mock("@/services/sessionService", async (orig) => ({
  ...(await orig()),
  getCurrentUser: vi.fn(async () => mocks.usuario),
  carregarPermissaoEfetiva: vi.fn(async () => mocks.permissao),
}));
vi.mock("@/services/estoqueConsultaService", async (orig) => ({
  ...(await orig()),
  listarSaldoEstoque: vi.fn(async () => ({ items: [] })),
  listarLotesDisponiveis: vi.fn(async () => ({ lotes: [] })),
}));
vi.mock("@/services/tarefaCadastroService", async (orig) => ({
  ...(await orig()),
  listarProcessosArea: vi.fn(async () => mocks.processos),
  paginarProcessosArea: async (pedido) => (await import("./helpers/paginasDosProcessos.js")).paginarComALista(async () => mocks.processos)(pedido),
  renovarCopiaDosProcessos: vi.fn(),
  listarAvulsos: vi.fn(async () => {
    if (mocks.falharAvulsos) throw new Error("sem internet");
    return mocks.avulsos;
  }),
  listarAreasDaFazenda: vi.fn(async () => [{ id: "a1", nome: "PASTO 1", tamanho_hectares: 20 }]),
  // Sem máquina: o serviço em andamento tem "Lançar o que foi feito" (o lançamento com a área).
  listarTiposAtividade: vi.fn(async () => [{ id: "t1", nome: "ROÇADA", ativo: true, medido_em: "HA", pede_maquina: false }]),
  listarDepositosParaProcesso: vi.fn(async () => []),
  listarProdutosParaProcesso: vi.fn(async () => []),
  listarMaquinasParaProcesso: vi.fn(async () => []),
  listarImplementosParaProcesso: vi.fn(async () => []),
  listarFuncionariosParaProcesso: vi.fn(async () => []),
  lerLeituraDaMaquina: vi.fn(async () => null),
  lancarApontamento: vi.fn(async () => ({ id: "ap" })),
  editarApontamento: vi.fn(),
  excluirApontamento: vi.fn(),
  lancarAvulso: mocks.lancarAvulso,
  editarAvulso: vi.fn(),
  excluirAvulso: mocks.excluirAvulso,
}));

const { default: DetalhesArea } = await import("@/components/mapa/DetalhesArea");
const { permissaoEfetiva } = await vi.importActual("@/services/sessionService");

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const PASTO = { id: "a1", empresa_id: "e1", nome: "PASTO 1", tamanho_hectares: 20, tipo_cultura: "Pastagem" };
const ETAPA = { id: "e1", ordem: 1, tipo_atividade_nome: "ROÇADA", tipo_atividade_id: "t1", situacao: "PENDENTE", dias_apos_anterior: 0, medido_em: "HA", apontamentos: [] };
const PROCESSO = { id: "pr1", situacao: "ABERTO", area_nome: "PASTO 1", area_id: "a1", data_inicio: "2020-01-01", etapas: [ETAPA] };
const AVULSA = { id: "av1", area_id: "a1", area_nome: "PASTO 1", tipo_atividade_id: "t1", tipo_atividade_nome: "ROÇADA", data: "2026-12-05", quantidade: 4, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [] };

const COMUM = { login: "vaqueiro@exemplo.test", nome: "VAQUEIRO", administrador_fazenda: false };
/** Permissão de quem não é administrador: a tela Atividades e, se pedir, a tela Planejamento com as ações dadas. */
const permissaoComum = (planejamento = null) =>
  permissaoEfetiva(COMUM, {
    user_email: COMUM.login,
    modulos_permitidos: ["manejo"],
    permissoes_telas: [
      { tela_id: "pec-lancar-atividade", modulo_id: "manejo", visualizar: true, novo: true, editar: true, excluir: true },
      ...(planejamento ? [{ tela_id: "pec-processos", modulo_id: "manejo", visualizar: true, ...planejamento }] : []),
    ],
  });

/**
 * Pasto → pílula Atividades → o painel. Com um serviço só em andamento o painel abre direto nele: volta ao painel.
 * @returns {Promise<HTMLElement>}
 */
const abrirAtividades = async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <DetalhesArea area={PASTO} permissions={{ visualizar_historico_movimentacoes_lote: false }} setorNome="SETOR 1" podeAtividades />
    </QueryClientProvider>
  );
  fireEvent.click(await screen.findByTestId("area-pilula-atividades"));
  await waitFor(() => {
    if (screen.queryByTestId("atividade-tela-andamento")) return;
    expect(screen.getByTestId("atividade-tela-quadros")).toBeTruthy();
    expect(screen.queryByText("Lendo o planejamento…")).toBeNull();
  });
  // As outras leituras (lançamentos sem planejamento, máquinas) podem chegar logo depois e abrir o serviço.
  await act(() => new Promise((r) => setTimeout(r, 30)));
  const andamento = screen.queryByTestId("atividade-tela-andamento");
  if (andamento) fireEvent.click(within(andamento).queryAllByRole("button", { name: "Voltar" })[0] || screen.getAllByRole("button", { name: "Voltar" })[0]);
  return screen.findByTestId("atividade-tela-quadros");
};

/** Nova atividade → a operação (um tipo só: começa direto) → o lançamento que inicia o serviço (sem recursos). */
const abrirLancamento = async () => {
  await abrirAtividades();
  fireEvent.click(await screen.findByTestId("atividade-nova"));
  fireEvent.click(await screen.findByTestId("atividade-operacao"));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
  return screen.findByTestId("atividade-lancar");
};

/** O serviço ROÇADA sem planejamento em andamento → "Lançar o que foi feito" → o lançamento com a área. */
const abrirLancamentoDoServico = async () => {
  mocks.avulsos = [AVULSA];
  await abrirAtividades();
  fireEvent.click(await screen.findByTestId("atividade-quadro-andamento"));
  const tela = await screen.findByTestId("atividade-tela-andamento");
  fireEvent.click(within(tela).getByRole("button", { name: "Lançar o que foi feito" }));
  return screen.findByTestId("atividade-lancar");
};

const confirmar = (rotulo) => fireEvent.click(screen.getByRole("button", { name: rotulo }));

beforeEach(() => {
  mocks.empresa = "e1";
  mocks.usuario = { login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true };
  mocks.permissao = null;
  mocks.processos = [PROCESSO];
  mocks.avulsos = [];
  mocks.falharAvulsos = false;
  mocks.confirmar.mockReset();
  mocks.confirmar.mockImplementation(async () => true);
  mocks.lancarAvulso.mockClear();
  mocks.excluirAvulso.mockClear();
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});
afterEach(() => cleanup());

describe("apple567 planejamento — tela do pasto", () => {
  it("item 1: Excluir pede confirmação; sem o sim, não apaga", async () => {
    mocks.avulsos = [AVULSA];
    await abrirAtividades();
    await waitFor(() => expect(screen.getByTestId("atividade-quadro-lancadas-selo").textContent).toBe("1"));
    fireEvent.click(screen.getByTestId("atividade-quadro-lancadas")); // a pílula Histórico abre a aba
    await screen.findByTestId("atividade-lancadas");
    fireEvent.click(screen.getByRole("radio", { name: "Sem planejamento" }));
    fireEvent.click(screen.getByTestId("atividade-lancada"));
    const tela = await screen.findByTestId("atividade-tela-lancada");
    mocks.confirmar.mockImplementationOnce(async () => false);
    fireEvent.click(within(tela).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(mocks.confirmar).toHaveBeenCalledTimes(1));
    expect(mocks.confirmar.mock.calls[0][0]).toBe("Excluir o lançamento de ROÇADA de 05/12/2026?");
    expect(mocks.excluirAvulso).not.toHaveBeenCalled();
    fireEvent.click(within(tela).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(mocks.excluirAvulso).toHaveBeenCalledWith("av1"));
  });

  it("item 2: sem a permissão da tela Planejamento, a aba 'Planejadas' não aparece", async () => {
    mocks.usuario = COMUM;
    mocks.permissao = permissaoComum();
    await abrirAtividades();
    await screen.findByTestId("atividade-nova");
    expect(screen.queryByRole("tab", { name: /^Planejadas/ })).toBeNull();
    expect(screen.queryByTestId("atividade-quadro-etapa")).toBeNull();
  });

  it("item 2: com 'novo' na tela Planejamento, a aba aparece com a etapa", async () => {
    mocks.usuario = COMUM;
    mocks.permissao = permissaoComum({ novo: true, editar: false, excluir: false });
    await abrirAtividades();
    fireEvent.click(await screen.findByRole("tab", { name: /^Planejadas/ }));
    expect(await screen.findByTestId("atividade-quadro-etapa")).toBeTruthy();
  });

  it("item 3: lançamento sem planejamento e sem recursos leva operation_id", async () => {
    await abrirLancamento();
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    const corpo = mocks.lancarAvulso.mock.calls[0][0];
    expect(corpo.produtos ?? []).toEqual([]);
    expect(typeof corpo.operation_id).toBe("string");
    expect(corpo.operation_id.length).toBeGreaterThan(0);
  });

  it("item 4: a data começa no hoje da fazenda e o calendário não passa dele", async () => {
    await abrirLancamento();
    const campo = await screen.findByLabelText(/Data/);
    await waitFor(() => expect(campo.getAttribute("data-max")).toBe("2026-12-10"));
    expect(/** @type {HTMLInputElement} */ (campo).value).toBe("10/12/2026");
  });

  it("item 8: área maior que o pasto não grava (a mesma regra do servidor)", async () => {
    await abrirLancamentoDoServico();
    const campo = screen.getByTestId("atividade-area");
    fireEvent.change(campo, { target: { value: "25" } });
    confirmar("Lançar");
    await waitFor(() => expect(campo.getAttribute("aria-invalid")).toBe("true"));
    expect(mocks.lancarAvulso).not.toHaveBeenCalled();
  });

  it("item 7: a leitura com erro mostra a nota e 'Tentar de novo', não 'Nada lançado ainda'", async () => {
    mocks.falharAvulsos = true;
    await abrirAtividades();
    const erro = await screen.findByTestId("atividade-erro-leitura");
    expect(erro.textContent).toMatch(/Não deu para ler as atividades/);
    expect(screen.queryByTestId("atividade-quadro-lancadas-selo")).toBeNull(); // não leu: sem número no Histórico
    mocks.falharAvulsos = false;
    mocks.avulsos = [AVULSA];
    fireEvent.click(screen.getByTestId("atividade-erro-leitura-tentar"));
    await waitFor(() => expect(screen.queryByTestId("atividade-erro-leitura")).toBeNull());
    await waitFor(() => expect(screen.getByTestId("atividade-quadro-lancadas-selo").textContent).toBe("1"));
  });
});
