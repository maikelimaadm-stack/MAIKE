/**
 * ATIVIDADES-G1 (D-PROD-510) — telas de "Lançar atividade": as etapas pendentes (Atrasadas/Hoje/Próximas), a escolha
 * da avulsa (pasto + tipo), o histórico com filtro e sem R$ sem permissão, e o formulário no modo avulso.
 * Dados sintéticos; sem rede.
 */
import React from "react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import PlanejamentoPendentes from "@/components/lancar-atividade/PlanejamentoPendentes";
import DialogoEscolherAvulsa from "@/components/lancar-atividade/DialogoEscolherAvulsa";
import TabelaAtividades, { getAtividadeFieldValue } from "@/components/lancar-atividade/TabelaAtividades";
import { DialogoLancarEtapa } from "@/components/processos-area/DialogosEtapa";
import { agruparEtapasPendentes, historicoDeLancamentos, filtrarHistorico } from "@/domain/atividades/lancarAtividadeLogica";

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

afterEach(() => cleanup());

const HOJE = new Date().toISOString().slice(0, 10);
const processo = {
  id: "p1",
  situacao: "ABERTO",
  area_nome: "PASTO 1",
  area_id: "a1",
  data_inicio: "2020-01-01",
  etapas: [
    { id: "e1", ordem: 1, tipo_atividade_nome: "ROÇADA", tipo_atividade_id: "t1", situacao: "PENDENTE", dias_apos_anterior: 0, apontamentos: [] },
  ],
};

describe("PlanejamentoPendentes", () => {
  it("mostra a etapa atrasada e abre o lançamento ao tocar", () => {
    const onLancar = vi.fn();
    const grupos = agruparEtapasPendentes([processo], HOJE);
    render(<PlanejamentoPendentes grupos={grupos} onLancar={onLancar} />);
    expect(screen.getByText(/Atrasadas \(1\)/)).toBeTruthy();
    expect(screen.getByText(/ROÇADA/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("lancar-pendente-p1:e1"));
    expect(onLancar).toHaveBeenCalledWith(expect.objectContaining({ etapa_id: "e1", area_nome: "PASTO 1" }));
  });

  it("sem etapa pendente, diz para usar Sem planejamento", () => {
    render(<PlanejamentoPendentes grupos={{ atrasadas: [], hoje: [], proximas: [] }} onLancar={vi.fn()} />);
    expect(screen.getByTestId("lancar-planejamento-vazio").textContent).toMatch(/Sem planejamento/);
  });
});

describe("DialogoEscolherAvulsa", () => {
  const areas = [{ id: "a1", nome: "PASTO 1" }];
  const tipos = [{ id: "t1", nome: "ROÇADA", medido_em: "HA" }];

  it("não avança sem pasto e tipo, e avança com os dois", () => {
    const onContinuar = vi.fn();
    render(<DialogoEscolherAvulsa aberto areas={areas} tipos={tipos} onFechar={vi.fn()} onContinuar={onContinuar} />);
    fireEvent.click(screen.getByTestId("lancar-avulsa-continuar"));
    expect(onContinuar).not.toHaveBeenCalled();
    // O B1Select é um botão que abre a lista: escolhe-se clicando na opção, como a pessoa faz.
    fireEvent.click(screen.getByTestId("lancar-avulsa-pasto"));
    fireEvent.click(screen.getByText("PASTO 1"));
    fireEvent.click(screen.getByTestId("lancar-avulsa-tipo"));
    fireEvent.click(screen.getByText("ROÇADA"));
    fireEvent.click(screen.getByTestId("lancar-avulsa-continuar"));
    expect(onContinuar).toHaveBeenCalledWith({ area: areas[0], tipo: tipos[0] });
  });
});

describe("Atividades: a tabela (lista Base1) e o histórico", () => {
  const planejamentos = [processo];
  processo.etapas[0].apontamentos = [
    { id: "ap1", data: "2026-12-01", quantidade: 4, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [{ parceiro_nome: "JOÃO" }], custo: { total: 99.5 } },
  ];
  const avulsos = [
    { id: "av1", data: "2026-12-05", quantidade: 2, medido_em: "HA", area_id: "a2", area_nome: "PASTO 2", tipo_atividade_id: "t1", tipo_atividade_nome: "ROÇADA", produtos: [], maquinas: [{ bem_nome: "TRATOR 1" }], mao_de_obra: [] },
  ];
  const itens = historicoDeLancamentos(planejamentos, avulsos);
  const colunas = { showConfigColunas: false, setShowConfigColunas: vi.fn(), resetFiltersKey: 0, isLoading: false, viewMode: "table", cardFields: [], cardsPerRow: 1 };

  it("lista planejamento e sem planejamento na mesma tabela, com a origem de cada um", () => {
    render(<TabelaAtividades itens={itens} mostrarCusto={false} onEdit={vi.fn()} {...colunas} />);
    expect(screen.getByText("Sem planejamento")).toBeTruthy();
    expect(screen.getByText("Planejamento")).toBeTruthy();
    expect(screen.getByText("PASTO 2")).toBeTruthy();
  });

  it("o R$ só entra como coluna quando o servidor mandou o custo", () => {
    // A grade guarda as colunas visíveis por chave: cada render começa sem a preferência da anterior.
    localStorage.clear();
    const { unmount } = render(<TabelaAtividades itens={itens} mostrarCusto={false} onEdit={vi.fn()} {...colunas} />);
    expect(screen.queryByText("Custo")).toBeNull();
    unmount();
    localStorage.clear();
    render(<TabelaAtividades itens={itens} mostrarCusto onEdit={vi.fn()} {...colunas} />);
    expect(screen.getByText("Custo")).toBeTruthy();
  });

  it("o texto de cada coluna: data, pasto, origem, quanto fez e as pessoas e máquinas pelo nome", () => {
    const pl = itens.find((i) => i.origem === "planejamento");
    const av = itens.find((i) => i.origem === "avulsa");
    expect(getAtividadeFieldValue(pl, "origem")).toBe("Planejamento");
    expect(getAtividadeFieldValue(av, "origem")).toBe("Sem planejamento");
    expect(getAtividadeFieldValue(pl, "funcionarios")).toBe("JOÃO");
    expect(getAtividadeFieldValue(av, "maquinas")).toBe("TRATOR 1");
    expect(getAtividadeFieldValue(av, "data")).toBe("05/12/2026");
  });

  it("filtra por pasto e a lista de itens tem a ordem da data (mais nova primeiro)", () => {
    expect(itens.map((i) => i.id)).toEqual(["av1", "ap1"]);
    expect(filtrarHistorico(itens, { area_id: "a1" }).map((i) => i.id)).toEqual(["ap1"]);
    expect(filtrarHistorico(itens, { de: "2026-12-03" }).map((i) => i.id)).toEqual(["av1"]);
  });
});

describe("DialogoLancarEtapa no modo avulso", () => {
  const etapaAvulsa = { ordem: null, tipo_atividade_nome: "ROÇADA", pede_produto: false, pede_maquina: false, pede_mao_de_obra: false, medido_em: "HA", produtos_previstos: [] };
  const processoAvulso = { area_nome: "PASTO 2", hoje: "2026-12-10", area_trabalhada_ha: null };

  it("não mostra 'Terminou a etapa?' e nomeia só o tipo (sem etapa)", () => {
    render(<DialogoLancarEtapa aberto processo={processoAvulso} etapa={etapaAvulsa} avulsa onFechar={vi.fn()} onConfirmar={vi.fn()} />);
    expect(screen.queryByText("Terminou a etapa?")).toBeNull();
    expect(document.body.textContent).toMatch(/ROÇADA/);
    expect(screen.queryByText(/Etapa/)).toBeNull();
  });

  it("oferece 'Repetir último lançamento' quando há um último lançamento do mesmo pasto e tipo", () => {
    const ultimo = { id: "x", medido_em: "HA", quantidade: 3, produtos: [], maquinas: [], mao_de_obra: [] };
    render(<DialogoLancarEtapa aberto processo={processoAvulso} etapa={etapaAvulsa} avulsa ultimoLancamento={ultimo} onFechar={vi.fn()} onConfirmar={vi.fn()} />);
    expect(screen.getByTestId("lancar-etapa-repetir")).toBeTruthy();
  });

  it("sem último lançamento, não mostra o repetir", () => {
    render(<DialogoLancarEtapa aberto processo={processoAvulso} etapa={etapaAvulsa} avulsa onFechar={vi.fn()} onConfirmar={vi.fn()} />);
    expect(screen.queryByTestId("lancar-etapa-repetir")).toBeNull();
  });
});
