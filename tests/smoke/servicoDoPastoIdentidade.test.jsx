/**
 * A identidade do serviço no pasto, na tela: o que "Adicionar máquina" e "Concluir" mandam ao servidor é sempre um
 * lançamento de verdade (o da etapa, no planejamento), o que já tem as máquinas do serviço. Um lançamento com data
 * anterior, o tamanho do pasto e um serviço igual já concluído não escondem o que está em andamento. Serviços mockados
 * (sem rede). Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  processos: /** @type {any[]} */ ([]),
  avulsos: /** @type {any[]} */ ([]),
  escala: /** @type {any[]} */ ([]),
  diario: /** @type {any[]} */ ([]),
  conclusoes: /** @type {any[]} */ ([]),
  avisos: vi.fn(),
  erros: vi.fn(),
  escalar: vi.fn(async (d) => ({ id: "ms-novo", ...d })),
  concluir: vi.fn(async (d) => ({ id: "c1", ...d })),
  editar: vi.fn(async () => { throw Object.assign(new Error("o serviço já foi concluído"), { details: { reason: "servico_concluido" } }); }),
}));

vi.mock("@/lib/AuthContext", async (orig) => ({ ...(await orig()), useAuth: () => ({ user: { id: "u-1", nome: "Ana Lima" } }) }));
vi.mock("@/lib/maikeNotify", async (orig) => ({ ...(await orig()), notifySuccess: mocks.avisos, notifyError: mocks.erros }));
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
  listarDiarioDasMaquinas: vi.fn(async () => mocks.diario),
  listarServicosConcluidos: vi.fn(async () => mocks.conclusoes),
  escalarMaquina: mocks.escalar,
  concluirServico: mocks.concluir,
  editarMaquinaDoServico: mocks.editar,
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
  listarFuncionariosParaProcesso: vi.fn(async () => [{ id: "f1", nome: "PEDRO" }]),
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
const gradagem = (id, data, quantidade, extra = {}) => avulso(id, "t3", "GRADAGEM", data, quantidade, extra);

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
  mocks.avulsos = [];
  mocks.escala = [];
  mocks.diario = [];
  mocks.conclusoes = [];
  for (const f of [mocks.escalar, mocks.concluir, mocks.editar, mocks.erros, mocks.avisos]) f.mockClear();
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});
afterEach(() => cleanup());

/** Um planejamento com a gradagem lançada em dois dias (7 de 20 ha). */
const plano = (etapa = {}) => ({
  id: "p1", empresa_id: "e1", area_id: "a1", area_nome: "PASTO 1", situacao: "ABERTO", data_inicio: "2026-12-01", area_trabalhada_ha: 20, modelo_processo_nome: "REFORMA",
  etapas: [{
    id: "et1", ordem: 1, tipo_atividade_id: "t3", tipo_atividade_nome: "GRADAGEM", medido_em: "HA", situacao: "EM_ANDAMENTO", dias_apos_anterior: 0, pede_maquina: true, falta_ha: 13,
    apontamentos: [
      { id: "ap1", data: "2026-12-05", quantidade: 5, medido_em: "HA", created_date: "2026-12-05T12:00:00.000Z", produtos: [], maquinas: [], mao_de_obra: [] },
      { id: "ap2", data: "2026-12-07", quantidade: 2, medido_em: "HA", created_date: "2026-12-07T12:00:00.000Z", produtos: [], maquinas: [], mao_de_obra: [] },
    ],
    ...etapa,
  }],
});
const maquinaEm = (id, servico, extra = {}) => ({ id, servico_id: servico, area_id: "a1", tipo_atividade_id: "t3", tipo_atividade_nome: "GRADAGEM", bem_id: "m1", bem_nome: "TRATOR", operador_id: "f1", operador_nome: "PEDRO", ativo: true, ...extra });
const servicoAberto = () => screen.findByTestId("atividade-tela-andamento");

const escolher = async (testId, rotulo) => {
  fireEvent.click(screen.getByTestId(testId));
  const lista = await screen.findByTestId(`${testId}-lista`);
  fireEvent.click(within(lista).getByRole("option", { name: rotulo }));
};
const concluirPelaTela = async (tela) => {
  fireEvent.click(within(tela).getByRole("button", { name: "Concluir" }));
  const janela = await screen.findByTestId("atividade-tela-concluir");
  fireEvent.click(within(janela).getAllByRole("button", { name: "Concluir" }).at(-1));
  await waitFor(() => expect(mocks.avisos).toHaveBeenCalledWith("Sucesso", "Serviço concluído."));
};

describe("a etapa do planejamento em andamento", () => {
  beforeEach(() => {
    mocks.processos = [plano()];
  });

  it("'Adicionar máquina' manda o lançamento da etapa e o tipo dela", async () => {
    await abrirPeloPasto();
    fireEvent.click(within(await servicoAberto()).getByRole("button", { name: "Adicionar máquina" }));
    await screen.findByTestId("atividade-tela-maquina-andamento");
    await escolher("andamento-maquina", /trator/i);
    await escolher("andamento-responsavel", /pedro/i);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    await waitFor(() => expect(mocks.escalar).toHaveBeenCalled());
    expect(mocks.escalar.mock.calls[0][0]).toMatchObject({ servico_id: "ap1", area_id: "a1", tipo_atividade_id: "t3", bem_id: "m1" });
  });

  it("'Concluir' manda o lançamento que tem a máquina; a máquina e a área do diário aparecem", async () => {
    mocks.escala = [maquinaEm("ms1", "ap2")];
    mocks.diario = [{ id: "d1", maquina_servico_id: "ms1", servico_id: "ap2", tipo: "dia", data: "2026-12-08", area_feita: "3" }];
    await abrirPeloPasto();
    const tela = await servicoAberto();
    expect(tela.textContent).toMatch(/trator/i);
    expect(tela.textContent).toMatch(/10 de 20 ha/);
    await concluirPelaTela(tela);
    expect(mocks.concluir.mock.calls.map(([d]) => [d.servico_id, d.tipo_atividade_id])).toEqual([["ap2", "t3"]]);
  });

  it("com o serviço concluído, a etapa ainda aberta volta para as planejadas (nenhum quadro que não abre)", async () => {
    mocks.conclusoes = [{ id: "c1", servico_id: "ap1", area_id: "a1", tipo_atividade_id: "t3", data: "2026-12-08", criado_em: "2026-12-08T12:00:00.000Z" }];
    await abrirPeloPasto();
    fireEvent.click(await screen.findByRole("tab", { name: /^Planejadas/ }));
    expect(screen.getAllByTestId("atividade-quadro-etapa")).toHaveLength(1);
    expect(screen.queryAllByTestId("atividade-quadro-andamento")).toHaveLength(0);
  });

  it("a etapa já feita com máquina ainda no serviço continua em andamento, para concluir", async () => {
    mocks.processos = [plano({ situacao: "FEITA" })];
    mocks.escala = [maquinaEm("ms1", "ap1")];
    await abrirPeloPasto();
    const tela = await servicoAberto();
    expect(tela.textContent).toMatch(/Do planejamento · Feita/);
    await concluirPelaTela(tela);
    expect(mocks.concluir.mock.calls[0][0].servico_id).toBe("ap1");
  });

  it("a mesma etapa feita, sem máquina no serviço, não aparece", async () => {
    mocks.processos = [plano({ situacao: "FEITA" })];
    mocks.escala = [maquinaEm("ms1", "ap1", { ativo: false, saiu_em: "2026-12-06T12:00:00.000Z" })];
    await abrirPeloPasto();
    await screen.findByTestId("atividade-tela-quadros");
    await waitFor(() => expect(screen.getByTestId("atividade-quadro-lancadas-selo").textContent).toBe("2"));
    expect(screen.queryAllByTestId("atividade-quadro-andamento")).toHaveLength(0);
  });
});

describe("o serviço sem planejamento", () => {
  it("lançar com data anterior não esconde a máquina nem a área feita, e concluir vai no lançamento dela", async () => {
    mocks.avulsos = [gradagem("novo8", "2026-12-06", 1), gradagem("av3", "2026-12-08", 2)];
    mocks.escala = [maquinaEm("ms1", "av3")];
    mocks.diario = [{ id: "d1", maquina_servico_id: "ms1", servico_id: "av3", tipo: "dia", data: "2026-12-09", area_feita: "4" }];
    await abrirPeloPasto();
    const tela = await servicoAberto();
    expect(tela.textContent).toMatch(/trator/i);
    expect(tela.textContent).toMatch(/7 de 20 ha/);
    await concluirPelaTela(tela);
    expect(mocks.concluir.mock.calls.map(([d]) => d.servico_id)).toEqual(["av3"]);
  });

  it("a máquina que foi posta de novo no lançamento retroativo aparece junto; concluir fecha os dois, do mais novo ao mais antigo", async () => {
    mocks.avulsos = [gradagem("novo8", "2026-12-06", 1), gradagem("av3", "2026-12-08", 2)];
    mocks.escala = [maquinaEm("ms1", "av3"), maquinaEm("ms2", "novo8", { bem_id: "m2", bem_nome: "COLHEDORA" })];
    await abrirPeloPasto();
    const tela = await servicoAberto();
    expect(tela.textContent).toMatch(/trator/i);
    expect(tela.textContent).toMatch(/colhedora/i);
    await concluirPelaTela(tela);
    expect(mocks.concluir.mock.calls.map(([d]) => d.servico_id)).toEqual(["av3", "novo8"]);
  });

  it("concluir com máquina no serviço não mostra erro nem manda tirar a máquina depois", async () => {
    mocks.avulsos = [gradagem("av3", "2026-12-08", 2)];
    mocks.escala = [maquinaEm("ms1", "av3")];
    await abrirPeloPasto();
    await concluirPelaTela(await servicoAberto());
    await screen.findByTestId("atividade-tela-quadros");
    expect(mocks.editar).not.toHaveBeenCalled();
    expect(mocks.erros).not.toHaveBeenCalled();
  });

  it("chegou no tamanho do pasto com máquina no serviço: continua em andamento, com o aviso e o Concluir", async () => {
    mocks.avulsos = [gradagem("av3", "2026-12-08", 20)];
    mocks.escala = [maquinaEm("ms1", "av3")];
    await abrirPeloPasto();
    const tela = await servicoAberto();
    expect(within(tela).getByTestId("servico-chegou")).toBeTruthy();
    expect(within(tela).getByRole("button", { name: "Concluir" })).toBeTruthy();
  });

  it("concluiu e começou outro igual dias depois: só o novo aparece em andamento", async () => {
    mocks.avulsos = [gradagem("velho", "2026-12-01", 5), gradagem("novo", "2026-12-08", 2)];
    mocks.conclusoes = [{ id: "c1", servico_id: "velho", area_id: "a1", tipo_atividade_id: "t3", data: "2026-12-03", criado_em: "2026-12-03T12:00:00.000Z" }];
    await abrirPeloPasto();
    const tela = await servicoAberto();
    expect(tela.textContent).toMatch(/2 de 20 ha/);
    await concluirPelaTela(tela);
    expect(mocks.concluir.mock.calls[0][0].servico_id).toBe("novo");
  });

  it("na lista do mapa, o toque no serviço abre o dele, mesmo com outro do mesmo tipo no pasto", async () => {
    mocks.avulsos = [gradagem("velho", "2026-10-01", 5), gradagem("novo", "2026-12-08", 2)];
    mocks.escala = [maquinaEm("ms1", "velho", { ativo: false, saiu_em: "2026-10-05T12:00:00.000Z" }), maquinaEm("ms2", "novo")];
    mocks.diario = [{ id: "d1", maquina_servico_id: "ms1", servico_id: "velho", tipo: "dia", data: "2026-10-02", area_feita: "1" }];
    comCliente(<JanelasDasAtividades aberto="lista" onFechar={() => {}} />);
    fireEvent.click(await screen.findByTestId("meus-servicos-alternar"));
    fireEvent.click(await screen.findByTestId("meu-servico"));
    expect((await servicoAberto()).textContent).toMatch(/2 de 20 ha/);
  });
});
