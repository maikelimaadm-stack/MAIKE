// @vitest-environment jsdom
/**
 * D-PROD-440 (fatia 4) — o formulário de MOVER não pergunta nada sobre o cocho, com ou sem a permissão
 * "Lançar suplementação" (antes: PR #199 / R4 escondia a pergunta de quem não tinha a permissão). Saíram a pergunta
 * "Deseja fechar o consumo antes de mover?", a etapa que pedia a sobra e a de "aproveitar sobra no destino".
 * Fica só um aviso INFORMATIVO do cocho do destino, que não bloqueia.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";

// Cocho do pasto de ORIGEM com ciclo aberto; o pasto B tem o cocho P07 com ciclo aberto (base 420, 39,6 kg/dia).
const dados = vi.hoisted(() => ({
  pontos: [
    { id: "p1", empresa_id: "emp-1", nome_ponto: "COCHO 1", categoria_ponto: "COCHO", area_vinculada_ids: ["area-a"], status: "Ativo" },
    { id: "p7", empresa_id: "emp-1", nome_ponto: "P07", categoria_ponto: "COCHO", area_vinculada_ids: ["area-b"], status: "Ativo" },
  ],
  eventos: [
    { id: "ev-1", empresa_id: "emp-1", area_id: "area-a", dias_periodo: null, ponto_suplementacao_id: "p1", quantidade_total_kg: 100, sobra_kg: 0, data_lancamento: "2026-10-26" },
    { id: "ev-7", empresa_id: "emp-1", area_id: "area-b", area_ids: ["area-b"], dias_periodo: null, ponto_suplementacao_id: "p7", quantidade_total_kg: 420, sobra_kg: 0, consumo_esperado_pv_kg: 39.6, data_lancamento: "2026-11-01" },
  ],
}));
const fechar = vi.hoisted(() => vi.fn());

vi.mock("@/services/mapaService", () => ({
  listarIconesDaEmpresa: vi.fn(async () => []),
  listarTodosPontosSuplementacao: vi.fn(async () => dados.pontos),
}));
vi.mock("@/services/loteManejoService", () => ({
  listarEventosSuplementacao: vi.fn(async () => dados.eventos),
}));
vi.mock("@/services/suplementacaoService", () => ({ fecharPeriodoSuplementacao: fechar, prepararFechamentoPeriodo: fechar, aplicarFechamentoSeAindaAberto: fechar }));
// Referências estáveis (um array novo a cada render faria os efeitos do formulário rodarem sem parar).
const SETOR_AREAS = vi.hoisted(() => ({ setores: [], areas: [{ id: "area-a", nome: "PASTO A" }, { id: "area-b", nome: "PASTO B" }, { id: "area-c", nome: "PASTO C" }], getAreasBySetor: () => [] }));
vi.mock("@/hooks/useSetorAreas", () => ({ default: () => SETOR_AREAS }));
// D-PROD-567: o "hoje" do Mover é o da fazenda (`useHojeDaFazenda`), não mais o `getTodayLocalDate` do aparelho.
vi.mock("@/components/lotes/hojeDaFazenda", async (importOriginal) => ({ ...(await importOriginal()), useHojeDaFazenda: () => ({ hoje: "2026-11-04", fuso: null }) }));

import FormularioMovimentacaoLote from "@/components/lotes/FormularioMovimentacaoLote";

const AREA_ORIGEM = { id: "area-a", nome: "PASTO A" };
const LOTE = { id: "l1", nome: "BASE", categoria: "BOI", quantidade_cabecas: 10, area_atual_id: "area-a", status: "Ativo" };
const LOTES = [LOTE];
const montar = (props) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FormularioMovimentacaoLote lotesOriginais={LOTES} areaOrigem={AREA_ORIGEM} onSubmit={vi.fn()} onCancel={vi.fn()} {...props} />
    </QueryClientProvider>
  );

const semPerguntaDoCocho = () => {
  expect(screen.queryByText(/Deseja fechar o consumo antes de mover/)).toBeNull();
  expect(screen.queryByText("Fechar consumo")).toBeNull();
  expect(screen.queryByText(/Aproveitar sobra/)).toBeNull();
  expect(screen.queryByText(/Sobra no cocho/)).toBeNull();
  expect(screen.queryByRole("alertdialog")).toBeNull();
};

beforeEach(() => {
  localStorage.setItem("empresa_selecionada_id", "emp-1");
  fechar.mockReset();
});
afterEach(cleanup);

describe("D-PROD-440 — mover sem perguntas do cocho", () => {
  it("origem com cocho aberto, com ou sem a permissão: nenhuma pergunta; vai direto para a movimentação", async () => {
    for (const podeLancarSuplementacao of [true, false, undefined]) {
      montar({ podeLancarSuplementacao });
      expect(await screen.findByText("Data da Movimentação")).toBeTruthy();
      await waitFor(() => expect(screen.queryByTestId("aviso-cocho-destino")).toBeNull());
      semPerguntaDoCocho();
      expect(screen.queryByTestId("consumo-aberto-sem-permissao")).toBeNull();
      cleanup();
    }
    expect(fechar).not.toHaveBeenCalled();
  });

  it("confirmar com cocho aberto na origem e no destino: envia sem perguntar e sem nada do cocho no envio", async () => {
    const onSubmit = vi.fn(async () => {});
    montar({ onSubmit, areaDestinoPreSelecionada: "area-b" });
    await screen.findByTestId("aviso-cocho-destino");
    fireEvent.submit(screen.getByTestId("mov-rota").closest("form"));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    semPerguntaDoCocho();
    const enviado = onSubmit.mock.calls[0][0];
    expect(enviado).not.toHaveProperty("fechamentos_consumo");
    expect(enviado).not.toHaveProperty("sobras_destino_aproveitar");
    expect(enviado).not.toHaveProperty("sobras_cocho");
    expect(fechar).not.toHaveBeenCalled();
  });

  it("aviso informativo: cocho do destino com o saldo estimado do nível; pasto sem cocho diz isso", async () => {
    montar({ areaDestinoPreSelecionada: "area-b" });
    // 420 − 39,6 × 3 dias = 301,2 → "~301 kg".
    expect((await screen.findByTestId("aviso-cocho-destino")).textContent).toBe("Cocho P07 com ~301 kg (estimado)");
    cleanup();
    montar({ areaDestinoPreSelecionada: "area-c" });
    expect((await screen.findByTestId("aviso-cocho-destino")).textContent).toBe("Pasto destino sem cocho");
  });

  it("a chave de mover o lote inteiro alterna a edição parcial", async () => {
    montar({});
    const chave = await screen.findByRole("switch", { name: "Mover todos?" });
    expect(chave.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    fireEvent.click(chave);
    expect(chave.getAttribute("aria-checked")).toBe("false");
    expect(screen.getAllByRole("checkbox").length).toBeGreaterThan(0);
    fireEvent.click(chave);
    expect(chave.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(fechar).not.toHaveBeenCalled();
  });

  it("o formulário não tem mais as perguntas nem a permissão que as escondia", () => {
    const form = readFileSync("src/components/lotes/FormularioMovimentacaoLote.jsx", "utf8");
    expect(form).not.toMatch(/verificarEventosAbertos|handleFecharEventos|buscarSobrasDestinoPendentes|confirmar_consumo|AlertDialog|podeLancarSuplementacao/);
    expect(readFileSync("src/components/mapa/DetalhesLote.jsx", "utf8")).not.toContain("podeLancarSuplementacao");
  });
});
