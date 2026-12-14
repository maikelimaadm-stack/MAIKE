/**
 * D-PROD-536 — correções de configuração do mapa:
 *  COR-01 "Definir cor" em lote nunca manda um desenho que não seja o gravado inteiro (registro sem coords = só a cor)
 *  COR-02 com o desenho gravado, ele volta exato (mesmo formato), com `coordenadas.cor` nova e a versão vista
 *  REN-01 "Reatribuir códigos" em ordem natural ("PASTO 2" antes de "PASTO 10")
 *  REN-02 colisão com área fora da seleção para antes de gravar
 *  RESP-01 filtro "Responsável" vale para qualquer um dos responsáveis da tarefa, pelo id
 *  RESP-02 opções do filtro: um por usuário (id), nome como rótulo; tarefa antiga só com nome continua
 *  TIPO-01 ruas/satélite salvo volta ao abrir (satélite sem preferência)
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { buildColorBatchPayload, planRenumeracao } from "@/lib/maplibre/selecaoAreasMapa.js";
import { filtrarTarefasDoMapa, responsaveisDasTarefas, SEM_RESPONSAVEL } from "@/domain/mapa/mapaGeralDerivados";
import { tipoDeMapaSalvo } from "@/lib/mapaGeralFiltrosStorage";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const svc = vi.hoisted(() => ({ atualizarArea: vi.fn(), renumerarAreas: vi.fn() }));
vi.mock("@/services/mapaService", () => ({
  atualizarArea: (...a) => svc.atualizarArea(...a),
  renumerarAreas: (...a) => svc.renumerarAreas(...a),
}));

const QUADRADO = [
  [0, -56.1],
  [0, -56.09],
  [-0.01, -56.09],
  [-0.01, -56.1],
];

beforeEach(() => {
  svc.atualizarArea.mockReset();
  svc.atualizarArea.mockImplementation(async (id) => ({ id }));
  svc.renumerarAreas.mockReset();
  svc.renumerarAreas.mockImplementation(async (itens) => itens);
  toast.success.mockClear();
  toast.error.mockClear();
});
afterEach(() => cleanup());

describe("D-PROD-536 — cor em lote", () => {
  it("COR-01 sem coords carregadas, ou com vértice ilegível: só a cor, nunca `coordenadas`", () => {
    expect(buildColorBatchPayload({ id: "a", cor: "#111" }, "#222")).toEqual({ cor: "#222" });
    expect(buildColorBatchPayload({ id: "a", coordenadas: null }, "#222")).toEqual({ cor: "#222" });
    expect(buildColorBatchPayload({ id: "a", coordenadas: { coords: [], cor: "#111" } }, "#222")).toEqual({ cor: "#222" });
    const quebrada = { id: "a", coordenadas: { coords: [...QUADRADO, ["x", "y"]], cor: "#111" } };
    expect(buildColorBatchPayload(quebrada, "#222")).toEqual({ cor: "#222" });
  });

  it("COR-02 desenho inteiro volta exato, com a cor nova e a versão vista", () => {
    const objetos = QUADRADO.map(([lat, lng]) => ({ lat, lng }));
    const area = { id: "a", updated_date: "2026-12-01T10:00:00.000Z", coordenadas: { coords: objetos, cor: "#111", extra: 1 } };
    const payload = buildColorBatchPayload(area, "#222");
    expect(payload).toEqual({
      cor: "#222",
      coordenadas: { coords: objetos, cor: "#222", extra: 1 },
      versao_esperada: "2026-12-01T10:00:00.000Z",
    });
    expect(payload.coordenadas.coords).not.toBe(objetos);
    expect(payload.coordenadas.coords[0]).toEqual({ lat: 0, lng: -56.1 });
    // A cópia do aparelho (sem internet) não manda versão local.
    expect(buildColorBatchPayload({ ...area, _isOffline: true }, "#222").versao_esperada).toBeUndefined();
  });

  it("COR-01 na janela do cadastro: registro sem coords não apaga o desenho", async () => {
    const { default: AcoesEmLoteAreas } = await import("@/components/mapa/cadastro/AcoesEmLoteAreas");
    const comDesenho = { id: "a1", nome: "PASTO 1", updated_date: "2026-12-01T10:00:00.000Z", coordenadas: { coords: QUADRADO, cor: "#111" } };
    const semDesenho = { id: "a2", nome: "PASTO 2", cor: "#111" };
    const onAplicado = vi.fn();
    render(<AcoesEmLoteAreas acao="cor" areas={[comDesenho, semDesenho]} setores={[]} onFechar={() => {}} onAplicado={onAplicado} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Aplicar" })));
    await waitFor(() => expect(onAplicado).toHaveBeenCalledTimes(1));
    const porId = Object.fromEntries(svc.atualizarArea.mock.calls.map(([id, dados]) => [id, dados]));
    expect(Object.keys(porId.a2)).toEqual(["cor"]);
    expect(porId.a1.coordenadas.coords).toEqual(QUADRADO);
    expect(porId.a1.coordenadas.cor).toBe(porId.a1.cor);
    expect(porId.a1.versao_esperada).toBe("2026-12-01T10:00:00.000Z");
  });
});

describe("D-PROD-536 — reatribuir códigos", () => {
  const sel = [
    { id: "p10", nome: "PASTO 10", numero_area: "30" },
    { id: "p2", nome: "PASTO 2", numero_area: "31" },
    { id: "p1", nome: "PASTO 1", numero_area: "32" },
  ];

  it("REN-01 ordem natural do nome", () => {
    const r = planRenumeracao(sel, ["p10", "p2", "p1"], 1);
    expect(r.ok).toBe(true);
    expect(r.ok && r.plan).toEqual([
      { id: "p1", numero_area: "1" },
      { id: "p2", numero_area: "2" },
      { id: "p10", numero_area: "3" },
    ]);
  });

  it("REN-02 na janela: colisão com área fora da seleção não grava nada", async () => {
    const { default: AcoesEmLoteAreas } = await import("@/components/mapa/cadastro/AcoesEmLoteAreas");
    const fora = { id: "x", nome: "RESERVA", numero_area: "2" };
    const onAplicado = vi.fn();
    render(<AcoesEmLoteAreas acao="renumerar" areas={sel} todasAreas={[...sel, fora]} setores={[]} onFechar={() => {}} onAplicado={onAplicado} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Aplicar" })));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Conflito: código 2/)));
    expect(svc.renumerarAreas).not.toHaveBeenCalled();
    expect(onAplicado).not.toHaveBeenCalled();
  });

  it("REN-01 na janela: sem colisão, uma chamada só, em ordem natural", async () => {
    const { default: AcoesEmLoteAreas } = await import("@/components/mapa/cadastro/AcoesEmLoteAreas");
    const onAplicado = vi.fn();
    render(<AcoesEmLoteAreas acao="renumerar" areas={sel} todasAreas={[...sel, { id: "x", nome: "RESERVA", numero_area: "9" }]} setores={[]} onFechar={() => {}} onAplicado={onAplicado} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Aplicar" })));
    await waitFor(() => expect(onAplicado).toHaveBeenCalledTimes(1));
    expect(svc.renumerarAreas).toHaveBeenCalledWith([
      { id: "p1", numero_area: "1" },
      { id: "p2", numero_area: "2" },
      { id: "p10", numero_area: "3" },
    ]);
  });
});

describe("D-PROD-536 — filtro Responsável por id", () => {
  const T = [
    { id: "t1", responsavel_id: "u1", responsavel: "ANA", responsaveis: [{ usuario_id: "u1", nome: "ANA" }, { usuario_id: "u2", nome: "BRUNO" }] },
    { id: "t2", responsavel_id: "u3", responsavel: "ANA", responsaveis: [{ usuario_id: "u3", nome: "ANA" }] },
    // Cópia do aparelho, só com os ids gravados.
    { id: "t3", responsavel_id: "u2", responsavel: "BRUNO", responsaveis_ids: ["u2", "u4"] },
    { id: "t4", responsavel: "CARLOS" },
    { id: "t5" },
  ];
  const ids = (filtro) => filtrarTarefasDoMapa(T, { filtroTarefaResponsavel: filtro }).map((t) => t.id);

  it("RESP-01 qualquer responsável da tarefa, pelo id (homônimos separados)", () => {
    expect(ids(["u2"])).toEqual(["t1", "t3"]);
    expect(ids(["u1"])).toEqual(["t1"]);
    expect(ids(["u3"])).toEqual(["t2"]);
    expect(ids(["u4"])).toEqual(["t3"]);
    expect(ids("u2")).toEqual(["t1", "t3"]);
    expect(ids(["CARLOS", SEM_RESPONSAVEL])).toEqual(["t4", "t5"]);
    // Preferência salva antes (pelo nome) continua valendo.
    expect(ids(["BRUNO"])).toEqual(["t1", "t3"]);
    expect(ids("todos")).toHaveLength(5);
  });

  it("RESP-02 opções: um por usuário, nome como rótulo, sem responsável no fim", () => {
    expect(responsaveisDasTarefas(T)).toEqual([
      { valor: "u1", rotulo: "ANA" },
      { valor: "u3", rotulo: "ANA" },
      { valor: "u2", rotulo: "BRUNO" },
      { valor: "CARLOS", rotulo: "CARLOS" },
      { valor: "u4", rotulo: "Responsável sem nome" },
      { valor: SEM_RESPONSAVEL, rotulo: "Sem responsável" },
    ]);
  });
});

describe("D-PROD-536 — ruas/satélite lembrado", () => {
  it("TIPO-01 o salvo volta; sem preferência válida, satélite", () => {
    expect(tipoDeMapaSalvo({ mapType: "roadmap" })).toBe("roadmap");
    expect(tipoDeMapaSalvo({ mapType: "satellite" })).toBe("satellite");
    expect(tipoDeMapaSalvo({ mapType: "outro" })).toBe("satellite");
    expect(tipoDeMapaSalvo(null)).toBe("satellite");
    expect(tipoDeMapaSalvo({})).toBe("satellite");
  });
});
