/**
 * D-PROD-540 — o lançamento de atividades no desenho aprovado, de ponta a ponta na tela: pasto → pílula Atividades →
 * painel (abas) → lançar; produto com unidade convertida; depósito só os que têm o produto; lote automático (o vencido em
 * vermelho, sem confirmação); escolher lote com a soma, que vai em `lotes` ao servidor; a área opcional; "Adicionar e incluir outro"; Lançadas com filtro, editar e
 * excluir; a tela do menu com "+ Nova" (pasto primeiro). Serviços mockados (sem rede). Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const ANTES = "2020-01-01";

const mocks = vi.hoisted(() => ({
  empresa: "e1",
  processos: /** @type {any[]} */ ([]),
  avulsos: /** @type {any[]} */ ([]),
  lancarAvulso: vi.fn(async () => ({ id: "novo" })),
  editarAvulso: vi.fn(async () => ({ id: "av1" })),
  excluirAvulso: vi.fn(async () => ({})),
  lancarApontamento: vi.fn(async () => ({ id: "ap" })),
  listarSaldoEstoque: vi.fn(),
  listarLotesDisponiveis: vi.fn(),
}));

// O "Operador responsável" já vem com quem está lançando (a sessão).
vi.mock("@/lib/AuthContext", async (orig) => ({ ...(await orig()), useAuth: () => ({ user: { id: "u-1", nome: "Ana Lima" } }) }));
vi.mock("@/lib/maikeConfirmar", async (orig) => ({ ...(await orig()), confirmarExclusao: vi.fn(async () => true) }));
vi.mock("@/hooks/useGestaoSessao", async (orig) => ({ ...(await orig()), useEmpresaRealSelecionadaId: () => mocks.empresa }));
vi.mock("@/services/sessionService", async (orig) => ({
  ...(await orig()),
  getCurrentUser: vi.fn(async () => ({ login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true })),
  carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock("@/services/estoqueConsultaService", async (orig) => ({
  ...(await orig()),
  listarSaldoEstoque: mocks.listarSaldoEstoque,
  listarLotesDisponiveis: mocks.listarLotesDisponiveis,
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
    // Sem máquina: o serviço em andamento tem "Lançar o que foi feito" (o lançamento inteiro, com área e produtos).
    { id: "t1", nome: "ROÇADA", ativo: true, medido_em: "HA", descricao: "Corte do mato", pede_maquina: false },
    { id: "t2", nome: "ADUBAÇÃO", ativo: true, medido_em: "HA" },
    { id: "t3", nome: "CALAGEM", ativo: false, medido_em: "HA" },
  ]),
  listarDepositosParaProcesso: vi.fn(async () => [
    { id: "d1", nome: "SEDE" },
    { id: "d2", nome: "RETIRO" },
    { id: "d3", nome: "GALPÃO" },
  ]),
  listarProdutosParaProcesso: vi.fn(async () => [
    { id: "p1", nome: "UREIA", unidade_estoque: "KG", locais_estoque_ids: ["d1", "d2"], unidades_conversao: [{ sigla: "SC", operacao: "MULTIPLICA", fator: "50", ativa: true, uso_venda: true }] },
    { id: "p2", nome: "HERBICIDA", unidade_estoque: "L", locais_estoque_ids: ["d2"], unidades_conversao: [], controla_lote: true },
  ]),
  listarMaquinasParaProcesso: vi.fn(async () => []),
  listarImplementosParaProcesso: vi.fn(async () => []),
  listarFuncionariosParaProcesso: vi.fn(async () => []),
  lerLeituraDaMaquina: vi.fn(async () => null),
  lancarApontamento: mocks.lancarApontamento,
  editarApontamento: vi.fn(),
  excluirApontamento: vi.fn(),
  lancarAvulso: mocks.lancarAvulso,
  editarAvulso: mocks.editarAvulso,
  excluirAvulso: mocks.excluirAvulso,
}));

const { default: DetalhesArea } = await import("@/components/mapa/DetalhesArea");
const { default: LancarAtividade } = await import("@/pages/LancarAtividade");
const { ESCOLHA_DE_LOTE } = await import("@/components/lancar-atividade/TelaLancarAtividade");
const { LoteDoProduto } = await import("@/components/lancar-atividade/TelasDosItens");
const { contaDosLotes, lotesDeEnvio } = await import("@/components/lancar-atividade/regrasDaTela");
const { produtosDeEnvio, corpoDoAvulso } = await import("@/apis/tarefas/processoAreaNativePort");

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const PASTO = { id: "a1", empresa_id: "e1", nome: "PASTO 1", tamanho_hectares: 20, tipo_cultura: "Pastagem" };

const ETAPA = { id: "e1", ordem: 1, tipo_atividade_nome: "ROÇADA", tipo_atividade_id: "t1", situacao: "PENDENTE", dias_apos_anterior: 0, medido_em: "HA", apontamentos: [] };
const PROCESSO = { id: "pr1", situacao: "ABERTO", area_nome: "PASTO 1", area_id: "a1", data_inicio: ANTES, etapas: [ETAPA] };
const AVULSAS = [
  { id: "av1", area_id: "a1", area_nome: "PASTO 1", tipo_atividade_id: "t2", tipo_atividade_nome: "ADUBAÇÃO", data: "2026-12-05", quantidade: 4, medido_em: "HA", usuario_id: "u-1", usuario_nome: "ANA LIMA", produtos: [], maquinas: [], mao_de_obra: [] },
  { id: "av2", area_id: "a2", area_nome: "PASTO 2", tipo_atividade_id: "t1", tipo_atividade_nome: "ROÇADA", data: "2026-11-20", quantidade: 2, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [] },
];
const PROCESSO_COM_LANCADA = {
  ...PROCESSO,
  etapas: [{ ...ETAPA, situacao: "EM_ANDAMENTO", apontamentos: [{ id: "ap1", data: "2026-12-08", quantidade: 6, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [] }] }],
};

const LOTES = [
  { id: "l1", lote_fabricante: "24D-0901", data_validade: "2026-10-01", vencido: true, quantidade_disponivel: "4" },
  { id: "l2", lote_fabricante: "24D-1104", data_validade: "2027-04-11", vencido: false, quantidade_disponivel: "26" },
];

const comCliente = (ui) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};
const abrirDetalhes = () => comCliente(<DetalhesArea area={PASTO} permissions={{ visualizar_historico_movimentacoes_lote: false }} setorNome="SETOR 1" podeAtividades />);

/** Hoje (UTC): o serviço sem planejamento lançado hoje está em andamento (para depois de 45 dias sem lançar). */
const HOJE = new Date().toISOString().slice(0, 10);
/** ROÇADA sem planejamento em andamento no PASTO 1 (2 de 20 ha). */
const ROCADA_EM_ANDAMENTO = { id: "av0", area_id: "a1", area_nome: "PASTO 1", tipo_atividade_id: "t1", tipo_atividade_nome: "ROÇADA", data: HOJE, quantidade: 2, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [] };

/**
 * Espera o painel das atividades do pasto. Com um serviço só em andamento o painel abre direto nele: volta ao painel.
 * @returns {Promise<HTMLElement>} a tela do painel (abas Resumo / Em andamento / Planejadas / Histórico)
 */
const esperarPainel = async () => {
  await waitFor(() => {
    if (screen.queryByTestId("atividade-tela-andamento")) return;
    expect(screen.getByTestId("atividade-tela-quadros")).toBeTruthy();
    expect(screen.queryByText("Lendo o planejamento…")).toBeNull();
  });
  // As outras leituras (lançamentos sem planejamento, máquinas) podem chegar logo depois e abrir o serviço.
  await act(() => new Promise((r) => setTimeout(r, 30)));
  const andamento = screen.queryByTestId("atividade-tela-andamento");
  // O ‹ Voltar fica no cabeçalho da tela (ou no do diálogo, fora dela).
  if (andamento) fireEvent.click((within(andamento).queryAllByRole("button", { name: "Voltar" })[0] || screen.getAllByRole("button", { name: "Voltar" })[0]));
  return screen.findByTestId("atividade-tela-quadros");
};

/** Pasto → pílula Atividades → o painel. */
const abrirPainel = async () => {
  abrirDetalhes();
  fireEvent.click(await screen.findByTestId("area-pilula-atividades"));
  return esperarPainel();
};

/** Pasto → pílula Atividades → serviço ROÇADA em andamento → "Lançar o que foi feito" → tela do lançamento. */
const abrirLancamentoAvulso = async () => {
  mocks.avulsos = [ROCADA_EM_ANDAMENTO];
  await abrirPainel();
  const servico = await waitFor(() => {
    const s = screen.getAllByTestId("atividade-quadro-andamento").find((b) => b.textContent?.includes("ROÇADA"));
    if (!s) throw new Error("sem o serviço");
    return s;
  });
  fireEvent.click(servico);
  const tela = await screen.findByTestId("atividade-tela-andamento");
  fireEvent.click(within(tela).getByRole("button", { name: "Lançar o que foi feito" }));
  return screen.findByTestId("atividade-lancar");
};

/** Escolhe uma opção num CampoEscolha (abre a lista e toca na linha; a lista do modelo escreve "Ureia", sem tudo em maiúsculas). */
const escolher = async (testId, rotulo) => {
  fireEvent.click(screen.getByTestId(testId));
  const lista = await screen.findByTestId(`${testId}-lista`);
  fireEvent.click(within(lista).getByRole("option", { name: new RegExp(rotulo, "i") }));
};

/** O ✓ do cabeçalho do lançamento (Lançar / Adicionar / Salvar). */
const confirmar = (rotulo) => fireEvent.click(screen.getByRole("button", { name: rotulo }));

beforeEach(() => {
  mocks.empresa = "e1";
  mocks.processos = [PROCESSO];
  mocks.avulsos = [];
  mocks.lancarAvulso.mockClear();
  mocks.editarAvulso.mockClear();
  mocks.excluirAvulso.mockClear();
  mocks.listarSaldoEstoque.mockReset();
  mocks.listarSaldoEstoque.mockImplementation(async (_e, { produtoId }) => ({
    items:
      produtoId === "p1"
        ? [
            { local_estoque_id: "d1", quantidade: "1000.0000" },
            { local_estoque_id: "d2", quantidade: "50.0000" },
          ]
        : [{ local_estoque_id: "d2", quantidade: "30.0000" }],
  }));
  mocks.listarLotesDisponiveis.mockReset();
  mocks.listarLotesDisponiveis.mockImplementation(async () => ({ lotes: LOTES }));
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});
afterEach(() => cleanup());

describe("pasto → Atividades → lançar", () => {
  it("a pílula Atividades tem o número das etapas pendentes e abre o painel com as abas; Nova atividade pergunta a operação e o serviço", async () => {
    abrirDetalhes();
    const pilula = await screen.findByTestId("area-pilula-atividades");
    await waitFor(() => expect(pilula.textContent).toContain("1"));
    fireEvent.click(pilula);
    await esperarPainel();
    const abas = screen.getByRole("tablist", { name: "Seções das atividades do pasto" });
    expect(within(abas).getAllByRole("tab").map((a) => a.textContent)).toEqual(["Resumo", "Em andamento", "Planejadas 1", "Histórico"]); // a aba Planejadas com o número
    fireEvent.click(within(abas).getByRole("tab", { name: /^Planejadas/ }));
    const etapa = await screen.findByTestId("atividade-quadro-etapa");
    expect(etapa.textContent).toMatch(/ROÇADA/);
    expect(etapa.textContent).toMatch(/Iniciar/);
    expect(etapa.querySelector(".is-alerta")).toBeTruthy(); // atrasada: frase em vermelho
    fireEvent.click(await screen.findByTestId("atividade-nova"));
    await screen.findByTestId("atividade-tela-nova");
    expect(screen.getByText("O que foi feito?")).toBeTruthy();
    fireEvent.click(screen.getByTestId("atividade-operacao")); // sem grupo cadastrado: "Outras"
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    await screen.findByTestId("atividade-tela-servico");
    const tipos = screen.getAllByTestId("atividade-quadro-tipo").map((b) => b.textContent || "");
    expect(tipos).toHaveLength(2);
    expect(tipos[0]).toMatch(/ADUBAÇÃO/i);
    expect(tipos[1]).toMatch(/ROÇADA/i);
    expect(tipos.some((t) => /CALAGEM/i.test(t))).toBe(false); // inativo
  });

  it("Nova atividade sem planejamento começa o serviço: 'Iniciar atividade' sem área nem recursos", async () => {
    await abrirPainel();
    fireEvent.click(await screen.findByTestId("atividade-nova"));
    fireEvent.click(await screen.findByTestId("atividade-operacao"));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    const roçada = (await screen.findAllByTestId("atividade-quadro-tipo")).find((b) => /ROÇADA/i.test(b.textContent || ""));
    fireEvent.click(/** @type {HTMLElement} */ (roçada));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    const form = await screen.findByTestId("atividade-lancar");
    expect(within(form).queryByTestId("atividade-area")).toBeNull();
    expect(within(form).queryByTestId("atividade-add-produto")).toBeNull();
  });

  it("sem a permissão, a pílula não aparece", () => {
    comCliente(<DetalhesArea area={PASTO} permissions={{}} setorNome="SETOR 1" podeAtividades={false} />);
    expect(screen.queryByTestId("area-pilula-atividades")).toBeNull();
  });

  it("lança sem planejamento: data, área com 'Usar o pasto todo' e grava", async () => {
    await abrirLancamentoAvulso();
    expect(screen.getByTestId("atividade-servico").textContent).toMatch(/ROÇADA/i);
    expect(screen.queryByTestId("atividade-terminou")).toBeNull(); // só na etapa planejada
    fireEvent.click(screen.getByTestId("atividade-usar-falta"));
    expect(/** @type {HTMLInputElement} */ (screen.getByTestId("atividade-area")).value).toBe("20");
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    const corpo = mocks.lancarAvulso.mock.calls[0][0];
    expect(corpo).toMatchObject({ empresa_id: "e1", area_id: "a1", tipo_atividade_id: "t1", quantidade: 20 });
  });

  it("a área é opcional: campo 'Opcional', vazia vai null; digitada errada é marcada", async () => {
    await abrirLancamentoAvulso();
    const campo = /** @type {HTMLInputElement} */ (screen.getByTestId("atividade-area"));
    expect(campo.placeholder).toBe("Opcional");
    expect(campo.closest("label")?.querySelector(".req")).toBeNull(); // sem o * de obrigatório
    expect(screen.getByTestId("atividade-usar-falta").textContent).toMatch(/Usar o pasto todo: 20 ha/);
    expect(screen.getByLabelText("Área do pasto").textContent).toMatch(/20 ha/); // "de 🔒 20 ha"
    fireEvent.change(campo, { target: { value: "0" } });
    confirmar("Lançar");
    await waitFor(() => expect(campo.getAttribute("aria-invalid")).toBe("true"));
    expect(mocks.lancarAvulso).not.toHaveBeenCalled();
    fireEvent.change(campo, { target: { value: "" } });
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    const corpo = mocks.lancarAvulso.mock.calls[0][0];
    expect(corpo.quantidade).toBeNull();
    expect(corpoDoAvulso(corpo).quantidade).toBeNull();
  });

  it("a etapa do planejamento tem 'Terminou a etapa'", async () => {
    await abrirPainel();
    fireEvent.click(screen.getByRole("tab", { name: /^Planejadas/ }));
    fireEvent.click(await screen.findByTestId("atividade-quadro-etapa"));
    await screen.findByTestId("atividade-lancar");
    expect(screen.getByTestId("atividade-terminou")).toBeTruthy();
  });
});

describe("produto", () => {
  it("depósito só os que têm o produto; o de maior saldo já vem; unidade convertida mostra '= X no estoque'", async () => {
    await abrirLancamentoAvulso();
    fireEvent.change(screen.getByTestId("atividade-area"), { target: { value: "10" } });
    fireEvent.click(screen.getByTestId("atividade-add-produto"));
    await screen.findByTestId("atividade-tela-produto");
    expect(screen.getByTestId("atividade-deposito").getAttribute("aria-readonly")).toBe("true"); // sem produto, travado
    await escolher("atividade-produto", "UREIA");
    await waitFor(() => expect(screen.getByTestId("atividade-deposito").textContent).toMatch(/SEDE/));
    fireEvent.click(screen.getByTestId("atividade-deposito"));
    const deps = within(await screen.findByTestId("atividade-deposito-lista")).getAllByRole("option").map((o) => o.textContent || "");
    expect(deps).toHaveLength(2);
    expect(deps.some((d) => d.toUpperCase().includes("GALPÃO"))).toBe(false);
    fireEvent.click(within(screen.getByTestId("atividade-deposito-lista")).getByRole("option", { name: /SEDE/i }));
    await escolher("atividade-unidade", "SC");
    fireEvent.change(screen.getByTestId("atividade-quantidade"), { target: { value: "15" } });
    expect(screen.getByTestId("atividade-em-estoque").textContent).toMatch(/= 750 kg no estoque/i);
    expect(screen.getByTestId("atividade-saldo").textContent).toMatch(/Saldo 1\.000 kg · fica 250 kg/i);
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    expect(screen.getByTestId("atividade-linha-produto").textContent).toMatch(/SEDE · = 750 kg.*15 SC/);
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    // Na unidade convertida, vai como nos outros lançamentos: a unidade de lançamento e a conta em estoque.
    const enviados = mocks.lancarAvulso.mock.calls[0][0].produtos;
    expect(enviados).toEqual([{ produto_id: "p1", local_estoque_id: "d1", unidade_lancamento: "SC", quantidade_lancamento: "15", quantidade_estoque: 750 }]);
    expect(produtosDeEnvio(enviados)).toEqual([{ produto_id: "p1", local_estoque_id: "d1", unidade_lancamento: "SC", quantidade_lancamento: "15", quantidade: "750" }]);
  });

  it("'Adicionar e incluir outro' grava, abre a tela vazia e mostra o aviso verde", async () => {
    await abrirLancamentoAvulso();
    fireEvent.change(screen.getByTestId("atividade-area"), { target: { value: "10" } });
    fireEvent.click(screen.getByTestId("atividade-add-produto"));
    await escolher("atividade-produto", "UREIA");
    await waitFor(() => expect(screen.getByTestId("atividade-deposito").textContent).toMatch(/SEDE/));
    fireEvent.change(screen.getByTestId("atividade-quantidade"), { target: { value: "100" } });
    fireEvent.click(screen.getByTestId("atividade-produto-incluir-outro"));
    const aviso = await screen.findByTestId("atividade-item-adicionado");
    expect(aviso.textContent).toMatch(/UREIA adicionado · 1 no lançamento/);
    expect(screen.getByTestId("atividade-produto").textContent).toMatch(/Escolher o produto/);
  });
});

describe("lote", () => {
  const abrirHerbicida = async () => {
    await abrirLancamentoAvulso();
    fireEvent.change(screen.getByTestId("atividade-area"), { target: { value: "10" } });
    fireEvent.click(screen.getByTestId("atividade-add-produto"));
    await escolher("atividade-produto", "HERBICIDA");
    await waitFor(() => expect(screen.getByTestId("atividade-deposito").textContent).toMatch(/RETIRO/)); // o único com o produto
    fireEvent.change(screen.getByTestId("atividade-quantidade"), { target: { value: "10" } });
  };

  it("automático pelo vencimento: o vencido entra primeiro, com o nome em vermelho, sem confirmação; não manda lotes", async () => {
    await abrirHerbicida();
    const auto = await screen.findByTestId("atividade-lote-auto");
    const linhas = auto.querySelectorAll(".mk-ati__auto-lin");
    expect(linhas).toHaveLength(2);
    expect(linhas[0].textContent).toMatch(/24D-0901 · 4 l/i);
    expect(linhas[0].querySelector("b.is-vencido")).toBeTruthy();
    expect(linhas[1].querySelector("b.is-vencido")).toBeNull();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    const [linha] = mocks.lancarAvulso.mock.calls[0][0].produtos;
    expect(linha).toMatchObject({ produto_id: "p2", local_estoque_id: "d2", quantidade: "10" });
    expect(linha.lotes).toBeUndefined();
  });

  it("escolher lote no lançamento: a linha leva os lotes escolhidos ao servidor (na unidade de estoque)", async () => {
    await abrirHerbicida();
    await screen.findByTestId("atividade-lote-auto");
    expect(ESCOLHA_DE_LOTE).toBe(true);
    fireEvent.click(screen.getByTestId("atividade-lote-alternar"));
    await screen.findByTestId("atividade-lote-manual");
    fireEvent.change(screen.getByLabelText("Quantidade do lote 24D-0901"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Quantidade do lote 24D-1104"), { target: { value: "10" } });
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    const corpo = mocks.lancarAvulso.mock.calls[0][0];
    const [linha] = corpo.produtos;
    expect(linha).toMatchObject({ produto_id: "p2", local_estoque_id: "d2", quantidade: "10", lotes: [{ estoque_lote_nota_id: "l2", quantidade: "10" }] });
    expect(corpoDoAvulso(corpo).produtos[0].lotes).toEqual([{ estoque_lote_nota_id: "l2", quantidade: "10" }]);
  });

  it("escolher lote que não fecha a soma não deixa adicionar o produto", async () => {
    await abrirHerbicida();
    await screen.findByTestId("atividade-lote-auto");
    fireEvent.click(screen.getByTestId("atividade-lote-alternar"));
    await screen.findByTestId("atividade-lote-manual");
    fireEvent.change(screen.getByLabelText("Quantidade do lote 24D-0901"), { target: { value: "" } });
    confirmar("Adicionar");
    expect(await screen.findByText("Falta preencher o que está marcado.")).toBeTruthy();
    expect(screen.getByTestId("atividade-tela-produto")).toBeTruthy();
  });

  it("escolher lote: 'Usando X de Y', a soma tem de ser a quantidade e volta para automático", async () => {
    let escolha = /** @type {any} */ (null);
    const Lote = ({ erro = false }) => {
      const [e, setE] = React.useState(/** @type {any} */ (null));
      escolha = e;
      return <LoteDoProduto fazenda="e1" produtoId="p2" localId="d2" total={10} un="l" escolha={e} onEscolha={setE} erro={erro} podeEscolher />;
    };
    comCliente(<Lote />);
    await screen.findByTestId("atividade-lote-auto");
    fireEvent.click(screen.getByTestId("atividade-lote-alternar"));
    await screen.findByTestId("atividade-lote-manual");
    expect(screen.getByTestId("atividade-lote-alternar").textContent).toBe("Voltar para automático");
    expect(screen.getByTestId("atividade-lote-usando").textContent).toMatch(/10 de 10/); // começa com a conta do automático
    fireEvent.change(screen.getByLabelText("Quantidade do lote 24D-0901"), { target: { value: "" } });
    expect(screen.getByTestId("atividade-lote-usando").textContent).toMatch(/6 de 10/);
    expect(contaDosLotes({ lotes: LOTES, total: 10, escolha }).erro).toBe("A soma dos lotes tem de ser a quantidade da linha.");
    fireEvent.change(screen.getByLabelText("Quantidade do lote 24D-1104"), { target: { value: "10" } });
    expect(screen.getByTestId("atividade-lote-usando").textContent).toMatch(/10 de 10/);
    expect(lotesDeEnvio(escolha)).toEqual([{ estoque_lote_nota_id: "l2", quantidade: "10" }]);
    fireEvent.click(screen.getByTestId("atividade-lote-alternar"));
    expect(await screen.findByTestId("atividade-lote-auto")).toBeTruthy();
    expect(escolha).toBeNull();
  });
});

describe("Lançadas", () => {
  const abrirLancadas = async () => {
    await abrirPainel();
    await waitFor(() => expect(screen.getByTestId("atividade-quadro-lancadas-selo").textContent).toBe("2"));
    fireEvent.click(screen.getByTestId("atividade-quadro-lancadas")); // a pílula Histórico abre a aba
    return screen.findByTestId("atividade-lancadas");
  };

  beforeEach(() => {
    mocks.processos = [PROCESSO_COM_LANCADA];
    mocks.avulsos = AVULSAS;
  });

  it("por mês, só do pasto, com o filtro Planejado / Sem planejamento", async () => {
    await abrirLancadas();
    expect(screen.getAllByTestId("atividade-lancada")).toHaveLength(2); // o av2 é do PASTO 2
    expect(screen.getByTestId("atividade-mes").textContent).toMatch(/DEZEMBRO 2026.*10 ha · 2 lançamentos/);
    fireEvent.click(screen.getByRole("radio", { name: "Planejado" }));
    expect(screen.getAllByTestId("atividade-lancada").map((b) => b.textContent)).toEqual([expect.stringMatching(/Planejado · Etapa 1/)]);
    fireEvent.click(screen.getByRole("radio", { name: "Sem planejamento" }));
    expect(screen.getAllByTestId("atividade-lancada").map((b) => b.textContent)).toEqual([expect.stringMatching(/ADUBAÇÃO/)]);
  });

  it("a linha abre Voltar / Excluir / Editar; Excluir apaga", async () => {
    await abrirLancadas();
    fireEvent.click(screen.getByRole("radio", { name: "Sem planejamento" }));
    fireEvent.click(screen.getByTestId("atividade-lancada"));
    const tela = await screen.findByTestId("atividade-tela-lancada");
    expect(within(tela).getAllByRole("button", { name: "Voltar" }).length).toBeGreaterThan(0);
    expect(within(tela).getByRole("button", { name: "Editar" })).toBeTruthy();
    fireEvent.click(within(tela).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(mocks.excluirAvulso).toHaveBeenCalledWith("av1"));
  });

  it("Editar abre o lançamento com os dados e grava a edição", async () => {
    await abrirLancadas();
    fireEvent.click(screen.getByRole("radio", { name: "Sem planejamento" }));
    fireEvent.click(screen.getByTestId("atividade-lancada"));
    fireEvent.click(within(await screen.findByTestId("atividade-tela-lancada")).getByRole("button", { name: "Editar" }));
    const form = await screen.findByTestId("atividade-lancar");
    expect(/** @type {HTMLInputElement} */ (within(form).getByTestId("atividade-area")).value).toBe("4");
    fireEvent.change(within(form).getByTestId("atividade-area"), { target: { value: "5" } });
    // O lançamento antigo não tem operador gravado: o operador responsável é obrigatório.
    await escolher("atividade-operador-campo", "ANA LIMA");
    confirmar("Salvar");
    await waitFor(() => expect(mocks.editarAvulso).toHaveBeenCalledTimes(1));
    expect(mocks.editarAvulso.mock.calls[0][0]).toMatchObject({ id: "av1", dados: { quantidade: 5 } });
  });
});

describe("tela Atividades do menu", () => {
  beforeEach(() => {
    mocks.processos = [PROCESSO_COM_LANCADA];
    mocks.avulsos = AVULSAS;
  });

  it("lista as lançadas de todos os pastos, com o pasto na linha", async () => {
    comCliente(<LancarAtividade />);
    await waitFor(() => expect(screen.getAllByTestId("atividade-lancada")).toHaveLength(3));
    expect(screen.getAllByTestId("atividade-lancada").some((b) => b.textContent?.includes("PASTO 2"))).toBe(true);
  });

  it("'+ Nova' pergunta o pasto primeiro e mostra o mesmo painel", async () => {
    comCliente(<LancarAtividade />);
    fireEvent.click(await screen.findByTestId("lancar-atividade-nova"));
    await screen.findByTestId("lancar-atividade-pasto");
    const pastos = screen.getAllByTestId("lancar-atividade-escolher-pasto");
    expect(pastos.map((p) => p.textContent)).toEqual([expect.stringMatching(/PASTO 1/), expect.stringMatching(/PASTO 2/)]);
    fireEvent.click(pastos[1]);
    await esperarPainel();
    expect(screen.queryByRole("tab", { name: /^Planejadas/ })).toBeNull(); // a etapa é do PASTO 1: sem a aba
    fireEvent.click(await screen.findByTestId("atividade-nova"));
    fireEvent.click(await screen.findByTestId("atividade-operacao"));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect((await screen.findAllByTestId("atividade-quadro-tipo")).length).toBe(2);
  });

  it("sem fazenda, pede a fazenda", () => {
    mocks.empresa = "";
    comCliente(<LancarAtividade />);
    expect(screen.getByTestId("lancar-atividade-sem-fazenda")).toBeTruthy();
  });
});

