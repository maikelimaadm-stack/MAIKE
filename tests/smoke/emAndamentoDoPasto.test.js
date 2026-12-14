/**
 * D-PROD-573 — o "Em andamento" de UM pasto (o que o toque na área mostra nos Detalhes da Área e nas Atividades do
 * pasto): só as etapas começadas e os avulsos abertos DAQUELE pasto. Dados sintéticos.
 */
import { describe, expect, it } from "vitest";
import { atividadesEmAndamento, emAndamentoDoPasto } from "@/domain/atividades/atividadesEmAndamento";

const processos = [
  {
    id: "p1",
    situacao: "ABERTO",
    area_id: "a1",
    area_nome: "Pasto 1",
    etapas: [
      { id: "e1", ordem: 1, situacao: "EM_ANDAMENTO", tipo_atividade_nome: "Roçada", apontamentos: [{ quantidade: 4 }] },
      { id: "e2", ordem: 2, situacao: "PENDENTE", tipo_atividade_nome: "Calagem" },
    ],
  },
  {
    id: "p2",
    situacao: "ABERTO",
    area_id: "a2",
    area_nome: "Pasto 2",
    etapas: [{ id: "e3", ordem: 1, situacao: "EM_ANDAMENTO", tipo_atividade_nome: "Plantio" }],
  },
];

const avulsos = [
  { id: "v1", em_andamento: true, area_id: "a1", area_nome: "Pasto 1", tipo_atividade_id: "t1", tipo_atividade_nome: "Roçada", quantidade: 2, data: "2026-12-10" },
  { id: "v2", em_andamento: true, area_id: "a2", area_nome: "Pasto 2", tipo_atividade_id: "t1", tipo_atividade_nome: "Roçada", quantidade: 3, data: "2026-12-10" },
  { id: "v3", em_andamento: false, area_id: "a1", area_nome: "Pasto 1", tipo_atividade_id: "t2", tipo_atividade_nome: "Adubação", quantidade: 1, data: "2026-12-09" },
];

describe("emAndamentoDoPasto", () => {
  it("traz só as etapas começadas e os avulsos abertos do pasto", () => {
    const doPasto = emAndamentoDoPasto(processos, avulsos, "a1");
    expect(doPasto.planejamento.map((i) => i.etapa.id)).toEqual(["e1"]);
    expect(doPasto.avulsos.map((i) => i.ids[0])).toEqual(["v1"]);
    expect(doPasto.total).toBe(2);
  });

  it("a etapa começada carrega o tipo e o que já foi feito", () => {
    const [etapa] = emAndamentoDoPasto(processos, avulsos, "a1").planejamento;
    expect(etapa.tipo_nome).toBe("Roçada");
    expect(etapa.ordem).toBe(1);
    expect(etapa.feito).toBe(4);
  });

  it("sem nada em andamento no pasto, o cartão fica vazio", () => {
    expect(emAndamentoDoPasto(processos, avulsos, "a3")).toEqual({ planejamento: [], avulsos: [], total: 0 });
  });

  it("a soma dos pastos é o total da tela Atividades", () => {
    const total = atividadesEmAndamento(processos, avulsos).total;
    const soma = ["a1", "a2"].reduce((t, id) => t + emAndamentoDoPasto(processos, avulsos, id).total, 0);
    expect(soma).toBe(total);
  });
});
