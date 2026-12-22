/**
 * Atividades do pasto (modelo do artefato), na tela: o painel do pasto (Resumo com os números, o descanso e a última
 * atividade; Em andamento; Histórico pela pílula), a Nova atividade que acha o serviço já aberto ("Já está em
 * andamento"), o resumo do serviço em andamento (feito, falta, lançamentos, Concluir) e a lista do mapa com "Meus
 * serviços" (só os meus / ver todos; o toque abre o serviço no pasto). Serviços mockados (sem rede). Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  processos: /** @type {any[]} */ ([]),
  avulsos: /** @type {any[]} */ ([]),
  escala: /** @type {any[]} */ ([]),
  avisos: vi.fn(),
}));

vi.mock("@/lib/AuthContext", async (orig) => ({ ...(await orig()), useAuth: () => ({ user: { id: "u-1", nome: "Ana Lima" } }) }));
vi.mock("@/lib/maikeNotify", async (orig) => ({ ...(await orig()), notifySuccess: mocks.avisos }));
vi.mock("@/hooks/useGestaoSessao", async (orig) => ({ ...(await orig()), useEmpresaRealSelecionadaId: () => "e1" }));
vi.mock("@/hooks/useDiaCivil", async (orig) => ({ ...(await orig()), useDiaCivil: () => "2026-12-10" }));
vi.mock("@/services/empresaService", async (orig) => ({ ...(await orig()), listEmpresas: vi.fn(async () => [{ id: "e1", nome: "FAZENDA", fuso_horario: "America/Cuiaba" }]) }));
vi.mock("@/services/sessionService", async (orig) => ({
  ...(await orig()),
  getCurrentUser: vi.fn(async () => ({ login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true })),
  carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock("@/services/estoqueConsultaService", async (orig) => ({
  ...(await orig()),
  listarSaldoEstoque: vi.fn(async () => ({ items: [] })),
  listarLotesDisponiveis: vi.fn(async () => ({ lotes: [] })),
}));
vi.mock("@/apis/tarefas/maquinasServicoNativePort", async (orig) => ({
  ...(await orig()),
  listarMaquinasDoServico: vi.fn(async () => mocks.escala),
  listarDiarioDasMaquinas: vi.fn(async () => []),
  listarServicosConcluidos: vi.fn(async () => []),
}));
vi.mock("@/services/tarefaCadastroService", async (orig) => ({
  ...(await orig()),
  listarProcessosArea: vi.fn(async () => mocks.processos),
  listarAvulsos: vi.fn(async () => mocks.avulsos),
  listarAreasDaFazenda: vi.fn(async () => [
    { id: "a1", nome: "PASTO 1", tamanho_hectares: 20 },
    { id: "a2", nome: "PASTO 2", tamanho_hectares: 8 },
  ]),
  listarTiposAtividade: vi.fn(async () => [
    { id: "t1", nome: "ROÇADA", ativo: true, medido_em: "HA", pede_maquina: false },
    { id: "t2", nome: "HERBICIDA", ativo: true, medido_em: "HA", pede_maquina: false, tem_carencia: true, dias_carencia: 30 },
    { id: "t3", nome: "GRADAGEM", ativo: true, medido_em: "HA" },
  ]),
  listarDepositosParaProcesso: vi.fn(async () => []),
  listarProdutosParaProcesso: vi.fn(async () => []),
  listarMaquinasParaProcesso: vi.fn(async () => [{ id: "m1", nome: "TRATOR" }]),
  listarImplementosParaProcesso: vi.fn(async () => []),
  listarFuncionariosParaProcesso: vi.fn(async () => []),
  lerLeituraDaMaquina: vi.fn(async () => null),
  lancarApontamento: vi.fn(),
  editarApontamento: vi.fn(),
  excluirApontamento: vi.fn(),
  lancarAvulso: vi.fn(async () => ({ id: "novo" })),
  editarAvulso: vi.fn(),
  excluirAvulso: vi.fn(),
}));

const { default: DetalhesArea } = await import("@/components/mapa/DetalhesArea");
const { default: JanelasDasAtividades } = await import("@/components/mapa/JanelasDasAtividades");

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const PASTO = { id: "a1", empresa_id: "e1", nome: "PASTO 1", tamanho_hectares: 20, tipo_cultura: "Pastagem" };
const avulso = (id, tipoId, tipoNome, data, quantidade, extra = {}) => ({
  id, area_id: "a1", area_nome: "PASTO 1", tipo_atividade_id: tipoId, tipo_atividade_nome: tipoNome, data, quantidade, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [], ...extra,
});
/** A roçada sem planejamento em andamento (4 de 20 ha) e um herbicida antigo, com descanso de 30 dias. */
const ROCADA = avulso("av1", "t1", "ROÇADA", "2026-12-05", 4, { operador_nome: "JOÃO" });
const HERBICIDA = avulso("av2", "t2", "HERBICIDA", "2026-11-20", 20);

const comCliente = (ui) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

/** Pasto → pílula Atividades. Com um serviço só em andamento, o painel abre direto nele. */
const abrirPeloPasto = async () => {
  comCliente(<DetalhesArea area={PASTO} permissions={{ visualizar_historico_movimentacoes_lote: false }} setorNome="SETOR 1" podeAtividades />);
  fireEvent.click(await screen.findByTestId("area-pilula-atividades"));
};

beforeEach(() => {
  mocks.processos = [];
  mocks.avulsos = [ROCADA, HERBICIDA];
  mocks.escala = [];
  mocks.avisos.mockClear();
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});
afterEach(() => cleanup());

describe("o serviço em andamento", () => {
  it("um serviço só em andamento abre direto nele: o resumo (feito e falta), os lançamentos e Concluir", async () => {
    await abrirPeloPasto();
    const tela = await screen.findByTestId("atividade-tela-andamento");
    expect(tela.textContent).toMatch(/Sem planejamento/);
    expect(tela.textContent).toMatch(/20% do pasto · faltam 16 ha/);
    expect(tela.textContent).toMatch(/4 de 20 ha/);
    const linhas = within(tela).getAllByTestId("atividade-andamento-lancamento");
    expect(linhas).toHaveLength(1);
    expect(linhas[0].textContent).toMatch(/05\/12\/2026.*JOÃO.*4 ha/);
    expect(within(tela).getByRole("button", { name: "Lançar o que foi feito" })).toBeTruthy();
    expect(within(tela).getByRole("button", { name: "Concluir" })).toBeTruthy();
    expect(screen.queryByTestId("servico-chegou")).toBeNull(); // longe do tamanho do pasto
  });

  it("Nova atividade do tipo que já está aberto no pasto avisa 'Já está em andamento' e abre o serviço", async () => {
    mocks.avulsos = [ROCADA, avulso("av3", "t3", "GRADAGEM", "2026-12-08", 2)]; // dois serviços: o painel não pula
    await abrirPeloPasto();
    await screen.findByTestId("atividade-tela-quadros");
    await waitFor(() => expect(screen.getAllByTestId("atividade-quadro-andamento")).toHaveLength(2));
    fireEvent.click(await screen.findByTestId("atividade-nova"));
    fireEvent.click(await screen.findByTestId("atividade-operacao"));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    const servicos = await screen.findAllByTestId("atividade-quadro-tipo");
    const rocada = /** @type {HTMLElement} */ (servicos.find((b) => /ROÇADA/i.test(b.textContent || "")));
    expect(rocada.textContent).toMatch(/Em andamento/); // a pílula pequena no serviço aberto
    fireEvent.click(rocada);
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(mocks.avisos).toHaveBeenCalledWith("Já está em andamento", expect.any(String)));
    const tela = await screen.findByTestId("atividade-tela-andamento");
    expect(tela.textContent).toMatch(/4 de 20 ha/);
  });

  it("o serviço com máquina tem 'Adicionar máquina' no lugar de 'Lançar o que foi feito'", async () => {
    mocks.avulsos = [avulso("av3", "t3", "GRADAGEM", "2026-12-08", 2)];
    await abrirPeloPasto();
    const tela = await screen.findByTestId("atividade-tela-andamento");
    expect(within(tela).getByRole("button", { name: "Adicionar máquina" })).toBeTruthy();
    expect(within(tela).queryByRole("button", { name: "Lançar o que foi feito" })).toBeNull();
    expect(within(tela).queryByTestId("atividade-andamento-lancamento")).toBeNull();
  });
});

describe("o painel do pasto", () => {
  it("Resumo: os números, o descanso do pasto e a última atividade; a pílula Histórico abre a aba", async () => {
    mocks.avulsos = [avulso("av1", "t1", "ROÇADA", "2026-12-05", 20, { operador_nome: "JOÃO" }), HERBICIDA]; // a roçada chegou no pasto: sem serviço aberto
    await abrirPeloPasto();
    const painel = await screen.findByTestId("atividade-tela-quadros");
    await waitFor(() => expect(screen.getByTestId("atividade-quadro-lancadas-selo").textContent).toBe("2"));
    expect(painel.textContent).toMatch(/Lançadas em 2026/);
    expect(painel.textContent).toMatch(/Dias sem atividade/);
    const descanso = screen.getByTestId("atividade-descanso");
    expect(descanso.textContent).toMatch(/Pasto em descanso até 20\/12\/2026/);
    expect(descanso.textContent).toMatch(/Faltam 10 dias · HERBICIDA em 20\/11\/2026 \(30 dias\)/);
    expect(painel.textContent).toMatch(/Última atividade/);
    expect(painel.textContent).toMatch(/JOÃO/);
    expect(painel.textContent).toMatch(/Nada em andamento|Nenhum serviço/);
    fireEvent.click(screen.getByTestId("atividade-quadro-lancadas"));
    expect(screen.getByRole("tab", { name: /^Histórico/ }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findAllByTestId("atividade-lancada")).toHaveLength(2);
  });
});

describe("a lista do mapa: Meus serviços", () => {
  const MAQUINA_MINHA = { id: "ms1", servico_id: "av3", area_id: "a1", tipo_atividade_id: "t3", maquina_bem_id: "m1", operador_id: "usuario:u-1", operador_nome: "Ana Lima", ativo: true };
  const MAQUINA_DE_OUTRO = { id: "ms2", servico_id: "av4", area_id: "a2", tipo_atividade_id: "t3", maquina_bem_id: "m1", operador_id: "f9", operador_nome: "Pedro", ativo: true };

  it("só os meus; 'Ver todos' mostra os outros; o toque abre o serviço no pasto", async () => {
    mocks.avulsos = [avulso("av3", "t3", "GRADAGEM", "2026-12-08", 2)];
    mocks.escala = [MAQUINA_MINHA, MAQUINA_DE_OUTRO];
    comCliente(<JanelasDasAtividades aberto="lista" onFechar={() => {}} />);
    const meus = await screen.findByTestId("meus-servicos");
    expect(meus.textContent).toMatch(/Meus serviços/);
    await waitFor(() => expect(within(meus).getAllByTestId("meu-servico")).toHaveLength(1));
    expect(within(meus).getByTestId("meu-servico").textContent).toMatch(/GRADAGEM · PASTO 1.*ANA LIMA/);
    fireEvent.click(within(meus).getByTestId("meus-servicos-alternar"));
    expect(meus.textContent).toMatch(/Serviços em andamento/);
    expect(within(meus).getAllByTestId("meu-servico")).toHaveLength(2);
    fireEvent.click(within(meus).getAllByTestId("meu-servico")[0]);
    const tela = await screen.findByTestId("atividade-tela-andamento");
    expect(tela.textContent).toMatch(/2 de 20 ha/);
  });

  it("sem serviço com a pessoa de responsável, a frase do vazio", async () => {
    mocks.escala = [MAQUINA_DE_OUTRO];
    comCliente(<JanelasDasAtividades aberto="lista" onFechar={() => {}} />);
    const meus = await screen.findByTestId("meus-servicos");
    await waitFor(() => expect(meus.textContent).toMatch(/Nenhum serviço com você de responsável\./));
  });
});
