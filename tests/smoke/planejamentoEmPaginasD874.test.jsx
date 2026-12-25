/**
 * D-PROD-874 — a tela Planejamento lê em páginas e continua valendo para o conjunto inteiro.
 *
 * TP-01 abre com a primeira página; o rodapé conta todos; chegar perto do fim traz mais, também no computador
 * TP-02 a busca, os filtros e as sugestões procuram em todos, não só no que está na tela
 * TP-03 trocar a ordem e filtrar pela coluna trazem o resto antes de valer
 * TP-04 exportar leva todos, na ordem do arquivo de sempre; com busca, só os achados
 * TP-05 imprimir a lista leva todos, na ordem da tela
 * TP-06 marcar todos marca o conjunto inteiro
 * TP-07 ‹ › do registro conta todos e busca o que ainda não veio
 * TP-08 as opções dos filtros são da fazenda inteira; "Novo" só não oferece as áreas com planejamento aberto
 * TP-09 a lista inteira só é lida ao abrir o Custo por pasto
 * TP-10 a internet falha ao trazer o resto: diz, não exporta pela metade
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const m = vi.hoisted(() => ({ processos: /** @type {any[]} */ ([]), pedidos: /** @type {any[]} */ ([]), falharDepoisDe: Infinity, csv: vi.fn(), aviso: vi.fn(), folha: vi.fn(), inteira: vi.fn() }));

vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u-1', nome: 'Dono' } }) }));
vi.mock("@/lib/maikeNotify", async (orig) => ({ ...(await orig()), notifyWarning: (...a) => m.aviso(...a) }));
vi.mock("@/components/cadastro/base1/cadastroExportCsv", () => ({ exportCadastroCsv: (...a) => m.csv(...a) }));
vi.mock("@/components/cadastro/base1/ImpressaoCadastroBase1", async (orig) => ({ ...(await orig()), default: (p) => { m.folha(p); return null; } }));
vi.mock("@/services/sessionService", async (orig) => ({
  ...(await orig()),
  getCurrentUser: vi.fn(async () => ({ login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true })),
  carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock("@/hooks/useGestaoSessao", () => ({ useEmpresaRealSelecionadaId: () => "e1" }));
vi.mock("@/services/tarefaCadastroService", async (orig) => ({
  ...(await orig()),
  listarProcessosArea: async () => {
    m.inteira();
    return m.processos;
  },
  // O servidor manda no máximo 10 por vez (como quando a resposta passa do tamanho).
  paginarProcessosArea: async ({ empresaId, ...pedido }) => {
    m.pedidos.push({ empresaId, ...pedido });
    if (m.pedidos.length > m.falharDepoisDe) throw new Error("sem internet");
    const { paginaDaCopiaDeProcessos } = await import("@/domain/atividades/paginaDaCopiaDeProcessos");
    return paginaDaCopiaDeProcessos(m.processos, { ...pedido, limit: Math.min(pedido.limit, 10) });
  },
  renovarCopiaDosProcessos: vi.fn(),
  listarModelosProcesso: vi.fn(async () => [{ id: "m1", nome: "REFORMA", vale_para: "PASTAGEM", ativo: true, etapas: [{ id: "x", ordem: 1, tipo_atividade_nome: "ROÇADA", dias_apos_anterior: 0 }] }]),
  listarAreasDaFazenda: vi.fn(async () => [1, 2, 99].map((n) => ({ id: `a${n}`, empresa_id: "e1", nome: `PASTO ${n}`, tipo_cultura: "Pastagem", tamanho_hectares: 10, ativo: true }))),
  listarAvulsos: vi.fn(async () => []),
  listarProdutosParaProcesso: vi.fn(async () => []),
}));

const { default: ProcessosArea } = await import("@/pages/ProcessosArea");
const { compararNaLista } = await import("@/domain/atividades/paginaDeProcessos");

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const planejamento = (n, extra = {}) => ({
  id: `p${String(n).padStart(3, "0")}`, empresa_id: "e1", area_id: `a${n}`, area_nome: `PASTO ${n}`, setor_id: n === 24 ? "s2" : "s1", setor_nome: n === 24 ? "SEDE" : "RETIRO",
  area_tamanho_ha: 10, modelo_processo_id: "m1", modelo_processo_nome: "REFORMA", data_inicio: `2027-01-${String(28 - (n % 9)).padStart(2, "0")}`, fim_previsto: "2027-02-01", area_trabalhada_ha: n, situacao: "ABERTO",
  motivo_cancelamento: null, observacao: n === 23 ? "Cerca caída" : null, quantidade_etapas: 0, atraso_dias: n === 22 ? 4 : 0, proxima_etapa: null, etapas: [], custo: { produtos: 0, maquinas: n, mao_de_obra: 0, total: n, linhas_sem_custo: 0, por_ha: 1 }, ...extra,
});
const abrir = async () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const r = render(<QueryClientProvider client={cliente}><ProcessosArea /></QueryClientProvider>);
  await screen.findAllByText("PASTO 1");
  return r;
};
const linhas = () => screen.getAllByText(/^PASTO \d+$/).map((e) => Number(e.textContent.slice(6)));
const contagem = () => document.querySelector(".b1-sum__total")?.textContent;
const rolarAteOFim = () => {
  const area = document.querySelector(".mg-shell--fill");
  fireEvent.scroll(area);
};
const menu = async (nome) => {
  fireEvent.click(screen.getByRole("button", { name: "Mais opções" }));
  fireEvent.click(await screen.findByText(nome));
};
const campoDaBusca = () => {
  const lupa = screen.queryByRole("button", { name: "Abrir pesquisa" });
  if (lupa) fireEvent.click(lupa);
  return screen.getByPlaceholderText("Buscar planejamentos…");
};
const buscar = (texto) => fireEvent.change(campoDaBusca(), { target: { value: texto } });
const aplicarBusca = () => fireEvent.keyDown(campoDaBusca(), { key: "Enter" });
const filtrar = async (qual, opcao) => {
  fireEvent.click(screen.getByRole("combobox", { name: qual }));
  fireEvent.click(await screen.findByRole("option", { name: opcao }));
};

beforeEach(() => {
  window.localStorage.clear();
  m.processos = Array.from({ length: 24 }, (_, i) => planejamento(i + 1)).concat(planejamento(50, { situacao: "CONCLUIDO", modelo_processo_id: "m9", modelo_processo_nome: "ANTIGO" })).sort(compararNaLista);
  m.pedidos.length = 0;
  m.falharDepoisDe = Infinity;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("D-PROD-874 — Planejamento em páginas", () => {
  it("TP-01 abre com a primeira página, conta todos e traz mais ao rolar", async () => {
    await abrir();
    expect(linhas()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(m.pedidos).toHaveLength(1);
    expect(m.pedidos[0]).toMatchObject({ empresaId: "e1", situacao: "ABERTO", limit: 100, cursor: null });
    expect(contagem()).toBe("24 planejamentos");
    rolarAteOFim();
    await waitFor(() => expect(linhas()).toHaveLength(20));
    rolarAteOFim();
    await waitFor(() => expect(linhas()).toEqual(Array.from({ length: 24 }, (_, i) => i + 1)));
    rolarAteOFim();
    expect(m.pedidos).toHaveLength(3);
  });
  it("TP-02 a busca, os filtros e as sugestões procuram em todos", async () => {
    await abrir();
    buscar("cerca");
    // A sugestão está na terceira página; Enter filtra a lista.
    expect(await screen.findByRole("option", { name: /PASTO 23/ })).toBeTruthy();
    aplicarBusca();
    await waitFor(() => expect(linhas()).toEqual([23]));
    expect(contagem()).toBe("1 de 24 planejamentos");
    buscar("");
    aplicarBusca();
    await waitFor(() => expect(linhas()).toHaveLength(10));
    await filtrar("Filtrar por setor", "SEDE");
    await waitFor(() => expect(linhas()).toEqual([24]));
    await filtrar("Filtrar por setor", "Todos os setores");
    await filtrar("Filtrar por atraso", "Só atrasados");
    await waitFor(() => expect(linhas()).toEqual([22]));
    expect(contagem()).toBe("1 planejamento");
  });

  it("TP-02b escolher a sugestão deixa só ela, mesmo que o nome apareça em muitas", async () => {
    m.processos = Array.from({ length: 30 }, (_, i) => planejamento(i + 1, { area_nome: "PASTO 1", observacao: i === 0 ? "ÚNICA" : null, data_inicio: `2027-02-${String((i % 28) + 1).padStart(2, "0")}` })).sort(compararNaLista);
    await abrir();
    buscar("única");
    fireEvent.mouseDown(await screen.findByRole("option", { name: /PASTO 1/ }));
    fireEvent.click(screen.queryByRole("option", { name: /PASTO 1/ }) ?? document.body);
    await waitFor(() => expect(linhas()).toHaveLength(1));
    expect(contagem()).toMatch(/^1 de 30/);
  });

  it("TP-03 trocar a ordem e filtrar pela coluna trazem o resto antes de valer", async () => {
    await abrir();
    const area = screen.getAllByRole("button", { name: "Área" })[0];
    fireEvent.click(area);
    await waitFor(() => expect(linhas()).toEqual(Array.from({ length: 24 }, (_, i) => 24 - i)));
    // Uma página pequena, e o resto em páginas grandes.
    expect(m.pedidos.map((p) => p.limit)).toEqual([100, 500, 500]);
  });

  it("TP-03b o filtro da coluna oferece e conta os valores de todos", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menu da coluna Setor" }));
    fireEvent.click(await screen.findByText(/^(Filtrar|Abrir filtro avançado)$/));
    await waitFor(() => expect(m.pedidos).toHaveLength(3));
    expect(await screen.findByRole("option", { name: /SEDE/ })).toBeTruthy();
  });

  it("TP-04 exportar leva todos, na ordem do arquivo de sempre; com busca, só os achados", async () => {
    await abrir();
    await menu("Exportar (CSV)");
    await waitFor(() => expect(m.csv).toHaveBeenCalledTimes(1));
    const abertos = m.processos.filter((p) => p.situacao === "ABERTO");
    expect(m.csv.mock.calls[0][2].map((p) => p.id)).toEqual(abertos.map((p) => p.id));
    expect(m.aviso).not.toHaveBeenCalled();
    buscar("pasto 2");
    aplicarBusca();
    await waitFor(() => expect(linhas()).toEqual([2, 20, 21, 22, 23, 24]));
    await menu("Exportar (CSV)");
    await waitFor(() => expect(m.csv).toHaveBeenCalledTimes(2));
    expect(m.csv.mock.calls[1][2].map((p) => p.id)).toEqual(abertos.filter((p) => p.area_nome.startsWith("PASTO 2")).map((p) => p.id));
  });

  it("TP-05 imprimir a lista leva todos, na ordem da tela", async () => {
    await abrir();
    await menu("Imprimir");
    await waitFor(() => expect(m.folha).toHaveBeenCalled());
    expect(m.folha.mock.calls[0][0].linhas.map((p) => p.area_nome)).toEqual(Array.from({ length: 24 }, (_, i) => `PASTO ${i + 1}`));
    expect(m.folha.mock.calls[0][0].modo).toBe("lista");
  });

  it("TP-06 marcar todos marca o conjunto inteiro", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar todos" }));
    await waitFor(() => expect(document.querySelector(".b1-sum__sel")?.textContent).toBe("24 selecionados"));
  });

  it("TP-07 ‹ › do registro conta todos e busca o que ainda não veio", async () => {
    await abrir();
    fireEvent.doubleClick(screen.getAllByText("PASTO 10")[0]);
    expect(await screen.findByText("10/24")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Próximo registro" }));
    expect(await screen.findByText("11/24")).toBeTruthy();
    expect(m.pedidos).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Último registro" }));
    expect(await screen.findByText("24/24")).toBeTruthy();
    expect(screen.getAllByText(/PASTO 24/).length).toBeGreaterThan(0);
  });

  it("TP-08 as opções dos filtros são da fazenda inteira; Novo não oferece a área com planejamento aberto", async () => {
    await abrir();
    fireEvent.click(screen.getByRole("combobox", { name: "Filtrar por modelo" }));
    expect((await screen.findAllByRole("option")).map((o) => o.textContent)).toEqual(expect.arrayContaining(["ANTIGO", "REFORMA"]));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Novo" }));
    fireEvent.click(await screen.findByRole("combobox", { name: /^Modelo/ }));
    fireEvent.click(await screen.findByRole("option", { name: "REFORMA" }));
    fireEvent.click(screen.getByRole("combobox", { name: /^Áreas/ }));
    expect(screen.queryAllByRole("checkbox").map((c) => c.closest("label")?.textContent ?? "").filter((x) => /PASTO/.test(x))).toEqual([expect.stringMatching(/PASTO 99/)]);
  });

  it("TP-09 a lista inteira só é lida ao abrir o Custo por pasto", async () => {
    await abrir();
    expect(m.inteira).not.toHaveBeenCalled();
    await menu("Custo por pasto");
    const janela = await screen.findByTestId("dialogo-custo-por-pasto");
    await waitFor(() => expect(within(janela).getAllByText(/^PASTO \d+/)).toHaveLength(25));
    expect(m.inteira).toHaveBeenCalledTimes(1);
  });

  it("TP-10 a internet falha ao trazer o resto: diz, e não exporta pela metade", async () => {
    await abrir();
    m.falharDepoisDe = 1;
    await menu("Exportar (CSV)");
    await waitFor(() => expect(m.aviso).toHaveBeenCalled());
    expect(m.csv).not.toHaveBeenCalled();
    expect(linhas()).toHaveLength(10);
    // A internet voltou: pedir de novo funciona.
    m.falharDepoisDe = Infinity;
    await menu("Exportar (CSV)");
    await waitFor(() => expect(m.csv).toHaveBeenCalledTimes(1));
    expect(m.csv.mock.calls[0][2]).toHaveLength(24);
  });

  it("TP-11 a pílula Início só aparece com poucos dias na lista inteira, não numa página", async () => {
    const pilula = () => [...document.querySelectorAll(".b1-fr__chips .b1-fr-chip__btn")].some((b) => /^Início/.test(b.textContent));
    await abrir();
    expect(pilula()).toBe(true); // 9 dias diferentes
    cleanup();
    m.processos = Array.from({ length: 30 }, (_, i) => planejamento(i + 1, { data_inicio: `2027-01-${String((i < 10 ? 1 : i - 8)).padStart(2, "0")}` })).sort(compararNaLista);
    await abrir();
    expect(linhas()).toHaveLength(10);
    expect(pilula()).toBe(false);
  });
});
