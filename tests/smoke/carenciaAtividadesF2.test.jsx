// @vitest-environment jsdom
/**
 * ATIVIDADES-F2 — carência: o aviso ao mover gado para pasto em carência (pergunta "Mover mesmo assim?"), a faixa no
 * pasto e o texto no processo (lista e detalhe).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const servicos = vi.hoisted(() => ({ listarPastosEmCarencia: vi.fn() }));
vi.mock("@/services/tarefaCadastroService", () => servicos);
const confirmacao = vi.hoisted(() => ({ confirmar: vi.fn() }));
vi.mock("@/lib/maikeConfirmar", () => ({ confirmar: (...a) => confirmacao.confirmar(...a), avisar: vi.fn() }));
vi.mock("@/services/mapaService", () => ({ listarIconesDaEmpresa: vi.fn(async () => []), listarTodosPontosSuplementacao: vi.fn(async () => []) }));
vi.mock("@/services/loteManejoService", () => ({ listarEventosSuplementacao: vi.fn(async () => []) }));
const SETOR_AREAS = vi.hoisted(() => ({ setores: [], areas: [{ id: "area-a", nome: "PASTO A" }, { id: "area-b", nome: "PASTO B" }, { id: "area-c", nome: "PASTO C" }], getAreasBySetor: () => [] }));
vi.mock("@/hooks/useSetorAreas", () => ({ default: () => SETOR_AREAS }));
vi.mock("../../src/components/utils/pecuariaUtils", async (importOriginal) => ({ ...(await importOriginal()), getTodayLocalDate: () => "2027-06-15" }));

import FormularioMovimentacaoLote, { carenciaNoDestino } from "@/components/lotes/FormularioMovimentacaoLote";
import AvisoCarenciaPasto from "@/components/mapa/detalhes-lote/AvisoCarenciaPasto";
import EtapasDoProcesso from "@/components/processos-area/EtapasDoProcesso";
import { getProcessoAreaFieldValue, compararProcessosParaOrdenar } from "@/components/processos-area/TabelaProcessosArea";
import { textoDaCarencia } from "@/components/processos-area/opcoesProcessoArea";

const CARENCIAS = [{ area_id: "area-b", area_nome: "PASTO B", ate: "2027-07-01" }];
const LOTES = [{ id: "l1", nome: "BASE", categoria: "BOI", quantidade_cabecas: 10, area_atual_id: "area-a", status: "Ativo" }];
const montarMover = (props) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FormularioMovimentacaoLote lotesOriginais={LOTES} areaOrigem={{ id: "area-a", nome: "PASTO A" }} onSubmit={vi.fn()} onCancel={vi.fn()} {...props} />
    </QueryClientProvider>,
  );
const enviar = () => fireEvent.submit(screen.getByTestId("mov-rota").closest("form"));

beforeEach(() => {
  localStorage.setItem("empresa_selecionada_id", "emp-1");
  servicos.listarPastosEmCarencia.mockReset().mockResolvedValue(CARENCIAS);
  confirmacao.confirmar.mockReset();
});
afterEach(cleanup);

describe("ATIVIDADES-F2 — mover gado para pasto em carência", () => {
  it("carenciaNoDestino: só o pasto da lista, e só até a data final (inclusive)", () => {
    expect(carenciaNoDestino({ areaId: "area-b", carencias: CARENCIAS, data: "2027-06-15" })).toBe("2027-07-01");
    expect(carenciaNoDestino({ areaId: "area-b", carencias: CARENCIAS, data: "2027-07-01" })).toBe("2027-07-01");
    expect(carenciaNoDestino({ areaId: "area-b", carencias: CARENCIAS, data: "2027-07-02" })).toBeNull();
    expect(carenciaNoDestino({ areaId: "area-c", carencias: CARENCIAS, data: "2027-06-15" })).toBeNull();
    expect(carenciaNoDestino({ areaId: "area-b", carencias: null, data: "2027-06-15" })).toBeNull();
  });

  it("destino em carência: mostra o aviso e pergunta; Voltar não move", async () => {
    confirmacao.confirmar.mockResolvedValue(false);
    const onSubmit = vi.fn(async () => {});
    montarMover({ onSubmit, areaDestinoPreSelecionada: "area-b" });
    expect((await screen.findByTestId("aviso-carencia-destino")).textContent).toBe("Pasto em carência até 01/07/2027");
    enviar();
    await waitFor(() => expect(confirmacao.confirmar).toHaveBeenCalledTimes(1));
    expect(confirmacao.confirmar.mock.calls[0][0]).toMatchObject({
      titulo: "Pasto em carência",
      descricao: "O pasto PASTO B está em carência até 01/07/2027. Mover o gado mesmo assim?",
      textoConfirmar: "Mover mesmo assim",
    });
    await Promise.resolve();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("confirmando, move", async () => {
    confirmacao.confirmar.mockResolvedValue(true);
    const onSubmit = vi.fn(async () => {});
    montarMover({ onSubmit, areaDestinoPreSelecionada: "area-b" });
    await screen.findByTestId("aviso-carencia-destino");
    enviar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });

  it("destino sem carência, ou sem a lista (sem internet): move sem perguntar", async () => {
    const onSubmit = vi.fn(async () => {});
    montarMover({ onSubmit, areaDestinoPreSelecionada: "area-c" });
    await waitFor(() => expect(servicos.listarPastosEmCarencia).toHaveBeenCalledWith("emp-1"));
    expect(screen.queryByTestId("aviso-carencia-destino")).toBeNull();
    enviar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    cleanup();
    servicos.listarPastosEmCarencia.mockRejectedValue(new Error("sem rede"));
    const onSubmit2 = vi.fn(async () => {});
    montarMover({ onSubmit: onSubmit2, areaDestinoPreSelecionada: "area-b" });
    await waitFor(() => expect(servicos.listarPastosEmCarencia).toHaveBeenCalled());
    enviar();
    await waitFor(() => expect(onSubmit2).toHaveBeenCalledTimes(1));
    expect(confirmacao.confirmar).not.toHaveBeenCalled();
  });
});

describe("ATIVIDADES-F2 — o pasto e o processo mostram a carência", () => {
  it("a faixa do pasto aparece só no pasto em carência", async () => {
    render(<AvisoCarenciaPasto areaId="area-b" empresaId="emp-1" />);
    expect((await screen.findByTestId("pasto-em-carencia")).textContent).toBe("Em carência até 01/07/2027");
    cleanup();
    render(<AvisoCarenciaPasto areaId="area-c" empresaId="emp-1" />);
    await waitFor(() => expect(servicos.listarPastosEmCarencia).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("pasto-em-carencia")).toBeNull();
  });

  it("o processo: coluna, texto e o prazo de cada lançamento", () => {
    expect(textoDaCarencia({ ate: "2027-07-01", ativa: true })).toBe("Em carência até 01/07/2027");
    expect(textoDaCarencia({ ate: "2027-05-31", ativa: false })).toBe("Carência até 31/05/2027");
    expect(textoDaCarencia(null)).toBe("");
    expect(getProcessoAreaFieldValue({ carencia: { ate: "2027-07-01", ativa: true } }, "carencia")).toBe("Em carência até 01/07/2027");
    expect(compararProcessosParaOrdenar({ carencia: { ate: "2027-07-01" } }, { carencia: { ate: "2027-06-01" } }, "carencia")).toBeGreaterThan(0);

    const processo = {
      id: "pa1",
      situacao: "ABERTO",
      carencia: { ate: "2027-07-01", ativa: true },
      etapas: [
        {
          id: "e1",
          ordem: 1,
          tipo_atividade_nome: "HERBICIDA",
          situacao: "EM_ANDAMENTO",
          medido_em: "HA",
          pode: {},
          apontamentos: [{ id: "ap1", data: "2027-06-01", quantidade: 5, medido_em: "HA", carencia: { dias: 30, ate: "2027-07-01" } }],
        },
      ],
    };
    render(<EtapasDoProcesso processo={processo} />);
    expect(screen.getByTestId("processo-carencia").textContent).toBe("Em carência até 01/07/2027");
    expect(screen.getByTestId("processo-etapa-0-apontamento-0-carencia").textContent).toBe("Carência de 30 dias, até 01/07/2027");
  });
});
