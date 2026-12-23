/**
 * Rebanho por pasto × categoria, etapa 5 (D-PROD-412) — os outros módulos leem e gravam no rebanho novo (app).
 *
 *  - Tarefas: o painel do grupo filtra por `posicao_id` (antes comparava a entrada com o grupo) e grava `posicao_id`.
 *  - Cocho: o fechamento reparte o consumo pelas cabeças × dias do rebanho do pasto (`GET /rebanho/periodo`), com o
 *    peso do grupo para a linha lançada sem peso; sem internet, o rateio simples pelas cabeças do lançamento.
 *  - Bebedouro: "Animais consumindo água" vem dos grupos do pasto (a mesma fonte do mapa).
 */
import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const ler = (p) => readFileSync(p, "utf8");

const listarTarefasDaEmpresa = vi.fn(async () => [
  { id: "t1", titulo: "Olhar bebedouro", status: "Pendente", prioridade: "Alta", posicao_id: "g1", lote_id: null, posicao_nome: "PASTO 04 · Boi" },
  { id: "t2", titulo: "Consertar cerca", status: "Pendente", prioridade: "Alta", posicao_id: "g2", lote_id: null },
]);
vi.mock("@/services/tarefasMapaService", () => ({
  listarTarefasDaEmpresa: (...a) => listarTarefasDaEmpresa(...a),
  listarIconesPorTipo: vi.fn(async () => []),
  criarTarefa: vi.fn(),
  atualizarTarefa: vi.fn(),
  excluirTarefa: vi.fn(),
  enviarAnexo: vi.fn(),
}));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/components/offline/IndexedDBManager", () => ({ saveTarefaOffline: vi.fn(), saveTarefaImageOffline: vi.fn() }));

const suplementacao = { listLotesSuplementacao: vi.fn(), listLotesRebanho: vi.fn(async () => []), listMovimentacoesPecuarias: vi.fn(async () => []) };
vi.mock("@/apis/suplementacao", async (importOriginal) => ({ ...(await importOriginal()), ...suplementacao }));
const lotesApi = { consultarCabecasNoPeriodoServidor: vi.fn() };
vi.mock("@/apis/lotes", async (importOriginal) => ({ ...(await importOriginal()), ...lotesApi }));
const cache = { refreshMapaCacheEntry: vi.fn() };
vi.mock("@/services/mapaCacheService", async (importOriginal) => ({ ...(await importOriginal()), ...cache }));

const { default: TarefasMapaPanel } = await import("@/components/mapa/TarefasMapaPanel");
const { alocacoesPeloRebanhoDoPasto } = await import("@/components/suplementacao/timeWeightedAllocation");
const { calcularFechamentoDePeriodo } = await import("@/components/utils/consumoUtils");
const { calcularAlocacoesDoPeriodo } = await import("@/services/suplementacaoService");
const { listarGruposComCabecas, gruposAtendidosPeloBebedouro } = await import("@/services/bebedouroRebanhoService");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Etapa 5 — tarefas no grupo do pasto", () => {
  it("o painel aberto num grupo mostra só as tarefas daquele grupo (posicao_id)", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><TarefasMapaPanel loteId="g1" loteNome="PASTO 04 · Boi" onClose={() => {}} /></QueryClientProvider>);
    expect(await screen.findByText(/^OLHAR BEBEDOURO$/i)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/^CONSERTAR CERCA$/i)).toBeNull());
  });

  it("o formulário e o envio gravam posicao_id (não lote_id nem lote_nome); a porta aceita os dois na fila antiga", () => {
    const painel = ler("src/components/mapa/TarefasMapaPanel.jsx");
    expect(painel).toMatch(/filter\(\(t\) => t\.posicao_id === loteId\)/);
    expect(painel).not.toMatch(/t\.lote_id === loteId/);
    expect(painel).toMatch(/posicao_id: data\.posicao_id \|\| \(edicao \? null : loteId\)/);
    expect(painel).not.toMatch(/lote_id: data\.lote_id/);
    const form = ler("src/components/mapa/FormularioTarefaMapa.jsx");
    expect(form).toMatch(/posicao_id: source\.posicao_id \|\| lugar\.loteId/);
    expect(form).not.toMatch(/lote_id: source\.lote_id/);
    const porta = ler("src/apis/tarefas/lancamentoTarefaNativePort.js");
    expect(porta).toMatch(/'posicao_id',/);
    expect(porta).toMatch(/'lote_id',/);
  });
});

describe("Etapa 5 — fechamento do cocho pelo rebanho do pasto", () => {
  it("alocação pelas cabeças × dias de cada grupo (soma 100% e fecha o consumo)", () => {
    const r = alocacoesPeloRebanhoDoPasto({
      periodos: [
        { posicao_id: "g1", cabecas_dia: 300, dias_ativos: 10, cabecas_inicio: 30, peso_medio_kg: 400 },
        { posicao_id: "g2", cabecas_dia: 100, dias_ativos: 5, cabecas_inicio: 0, peso_medio_kg: null },
      ],
      consumoTotalPeriodo: 800,
    });
    expect(r.map((a) => a.loteId)).toEqual(["g1", "g2"]);
    expect(r[0].percentualParticipacao).toBeCloseTo(0.75);
    expect(r[0].consumoTotalLotePeriodoKg).toBeCloseTo(600);
    expect(r[0].consumoPorCabecaDiaKg).toBeCloseTo(2);
    expect(r[1].consumoTotalLotePeriodoKg).toBeCloseTo(200);
    expect(r[0].pesoMedioKg).toBe(400);
    expect(alocacoesPeloRebanhoDoPasto({ periodos: [{ posicao_id: "g1", cabecas_dia: 0 }], consumoTotalPeriodo: 10 })[0].percentualParticipacao).toBe(0);
  });

  it("o fechamento acha a alocação pela posicao_id da linha (antes, pela lote_id que ficou nula)", () => {
    const evento = { id: "e1", quantidade_total_kg: 900, sobra_kg: 0, total_cabecas_afetadas: 40, data_lancamento: "2026-10-01" };
    const lotesDoEvento = [
      { id: "s1", lote_id: null, posicao_id: "g1", cabecas_na_area: 20 },
      { id: "s2", lote_id: null, posicao_id: "g2", cabecas_na_area: 20 },
    ];
    const alocacoes = alocacoesPeloRebanhoDoPasto({
      periodos: [{ posicao_id: "g1", cabecas_dia: 300, dias_ativos: 10 }, { posicao_id: "g2", cabecas_dia: 100, dias_ativos: 5 }],
      consumoTotalPeriodo: 800,
    });
    const f = calcularFechamentoDePeriodo({ evento, diasPeriodo: 10, sobraFinal: 100, lotesDoEvento, alocacoes });
    const [p1, p2] = f.patchesDeLote;
    expect(p1.patch.percentual_consumo_lote).toBeCloseTo(0.75, 6);
    expect(p1.patch.consumo_total_lote_periodo_kg).toBeCloseTo(600, 6);
    expect(p1.patch.animal_dias_periodo).toBe(300);
    expect(p2.patch.percentual_consumo_lote).toBeCloseTo(0.25, 6);
    // Sem alocação (sem internet): o rateio simples pelas cabeças do lançamento, como sempre.
    const simples = calcularFechamentoDePeriodo({ evento, diasPeriodo: 10, sobraFinal: 100, lotesDoEvento, alocacoes: [] });
    expect(simples.patchesDeLote[0].patch.percentual_consumo_lote).toBeCloseTo(0.5, 6);
  });

  it("o serviço pede ao servidor as cabeças-dia dos grupos do lançamento, no período certo", async () => {
    suplementacao.listLotesSuplementacao.mockResolvedValue([
      { id: "s1", suplementacao_evento_id: "e1", posicao_id: "g1", lote_id: null },
      { id: "s2", suplementacao_evento_id: "e1", posicao_id: "g2", lote_id: null },
      { id: "s3", suplementacao_evento_id: "outro", posicao_id: "g9" },
    ]);
    lotesApi.consultarCabecasNoPeriodoServidor.mockResolvedValue({ posicoes: [{ posicao_id: "g1", cabecas_dia: 30, dias_ativos: 3 }, { posicao_id: "g2", cabecas_dia: 10, dias_ativos: 1 }] });
    const evento = { id: "e1", empresa_id: "emp-1", data_lancamento: "2026-10-01" };
    const r = await calcularAlocacoesDoPeriodo({ evento, diasPeriodo: 3, consumoTotal: 40 });
    expect(lotesApi.consultarCabecasNoPeriodoServidor).toHaveBeenCalledWith({ empresaId: "emp-1", de: "2026-10-01", ate: "2026-10-04", posicaoIds: ["g1", "g2"] });
    expect(r.map((a) => [a.loteId, a.consumoTotalLotePeriodoKg])).toEqual([["g1", 30], ["g2", 10]]);
    // O cadastro de entrada congelado não é lido.
    expect(suplementacao.listLotesRebanho).not.toHaveBeenCalled();
  });

  it("sem internet (erro na consulta): lista vazia — o fechamento cai no rateio simples", async () => {
    suplementacao.listLotesSuplementacao.mockResolvedValue([{ id: "s1", suplementacao_evento_id: "e1", posicao_id: "g1" }]);
    lotesApi.consultarCabecasNoPeriodoServidor.mockRejectedValue(new Error("sem rede"));
    const r = await calcularAlocacoesDoPeriodo({ evento: { id: "e1", empresa_id: "emp-1", data_lancamento: "2026-10-01" }, diasPeriodo: 3, consumoTotal: 40 });
    expect(r).toEqual([]);
  });

  it("o formulário de lançamento grava o grupo (posicao_id) em cada linha", () => {
    const form = ler("src/components/suplementacao/FormularioLancamentoSuplementacao.jsx");
    expect(form).toMatch(/posicao_id: lote\.posicao_id \?\? null/);
  });
});

describe("Etapa 5 — bebedouro pelos grupos do pasto", () => {
  it("lê os grupos da mesma fonte do mapa e soma as cabeças dos pastos do bebedouro", async () => {
    cache.refreshMapaCacheEntry.mockResolvedValue([
      { id: "g1", status: "Ativo", area_atual_id: "a1", quantidade_cabecas: 120 },
      { id: "g2", status: "Ativo", area_atual_id: "a2", quantidade_cabecas: 69 },
      { id: "g3", status: "Ativo", area_atual_id: "a9", quantidade_cabecas: 50 },
      { id: "g4", status: "Inativo", area_atual_id: "a1", quantidade_cabecas: 0 },
    ]);
    const grupos = await listarGruposComCabecas("emp-1");
    expect(cache.refreshMapaCacheEntry).toHaveBeenCalledWith("lotes", "emp-1");
    expect(grupos.map((g) => g.id)).toEqual(["g1", "g2", "g3"]);
    expect(gruposAtendidosPeloBebedouro(grupos, ["a1", "a2"]).cabecas).toBe(189);
    expect(await listarGruposComCabecas(null)).toEqual([]);
  });

  it("o detalhe do bebedouro não lê mais o cadastro de entrada (Lote.area_atual_id)", () => {
    const det = ler("src/components/bebedouros/DetalhesBebedouro.jsx");
    expect(det).not.toMatch(/listarTodosLotes/);
    expect(det).toMatch(/gruposAtendidosPeloBebedouro\(grupos, areaIdsBebedouro\)/);
  });
});

describe("Etapa 5 — histórico: registros de sanidade, nutrição e manejo técnico no grupo", () => {
  it("o registro novo casa com o grupo pelo posicao_id; o antigo (lote_id, grupo que saiu) segue legível sem quebrar", async () => {
    const { idDoGrupoDoRegistro, filtrarRegistrosDeLote, ESCOPO_LOTES } = await import("@/domain/lotes/historicoMovimentacoes");
    expect(idDoGrupoDoRegistro({ posicao_id: "g1", lote_id: null })).toBe("g1");
    expect(idDoGrupoDoRegistro({ lote_id: "l7" })).toBe("l7");
    expect(idDoGrupoDoRegistro({})).toBeUndefined();
    const registros = [
      { id: "m1", empresa_id: "emp-1", posicao_id: "g1", lote_id: null, origens: [{ origem_id: "e1", cabecas: 6 }] },
      { id: "m2", empresa_id: "emp-1", posicao_id: "posicao-antiga", lote_nome: "LOTE 7" },
      { id: "m3", empresa_id: "emp-1", lote_id: "entrada-1" },
    ];
    const contexto = { empresaId: "emp-1", escopo: ESCOPO_LOTES, lotes: [{ id: "g1", nome: "PASTO 04 · Boi" }] };
    const r = filtrarRegistrosDeLote({ registros, loteId: idDoGrupoDoRegistro, loteNome: (x) => x.lote_nome, criadoEm: () => null, contexto });
    expect(r.map((x) => [x.registro.id, x.vinculo])).toEqual([["m1", "id"]]);
    const fonte = ler("src/components/lotes/HistoricoMovimentacoes.jsx");
    expect(fonte).not.toMatch(/loteId: \(r\) => r\.lote_id/);
  });
});
