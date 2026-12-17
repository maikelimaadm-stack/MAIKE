/**
 * Atividades do pasto (modelo do artefato) — as contas puras do painel: os serviços sem planejamento em andamento
 * (sequência de até 30 dias entre lançamentos, para depois de 45 dias parado, some ao chegar em 98% do pasto), o
 * descanso do pasto pelo tipo, os dias sem atividade, o custo, o operador, os grupos de operação (com pesquisa sem
 * acento) e a linha do serviço na escolha. Dados sintéticos.
 */
import { describe, expect, it } from "vitest";
import {
  DIAS_PARA_PARAR,
  custoDasLancadas,
  descansoDoPasto,
  detalheDoTipo,
  diasSemAtividade,
  gruposDaPesquisa,
  nomeDoGrupo,
  numeroComCasas,
  operadorDaLancada,
  semAcento,
  servicosSemPlanejamentoEmAndamento,
  tiposPorGrupo,
  unidadeCurta,
} from "@/components/lancar-atividade/servicosDoPasto";

const avulso = (id, data, quantidade, extra = {}) => ({ id, area_id: "a1", tipo_atividade_id: "t1", tipo_atividade_nome: "ROÇADA", data, quantidade, medido_em: "HA", ...extra });

describe("serviços sem planejamento em andamento", () => {
  it("junta os lançamentos em sequência (até 30 dias entre eles) e conta o que falta no pasto", () => {
    const lista = [avulso("v1", "2026-12-10", 4), avulso("v2", "2026-11-20", 3), avulso("v3", "2026-09-01", 9)];
    const [servico] = servicosSemPlanejamentoEmAndamento(lista, "a1", 20, "2026-12-17");
    expect(servico).toMatchObject({ tipoId: "t1", tipoNome: "ROÇADA", inicio: "2026-11-20", lancamentos: 2, total: 7, alvo: 20, pct: 35, ids: ["v1", "v2"] });
  });

  it(`parado há mais de ${DIAS_PARA_PARAR} dias, ou chegando em 98% do pasto, sai da lista`, () => {
    expect(servicosSemPlanejamentoEmAndamento([avulso("v1", "2026-10-01", 4)], "a1", 20, "2026-12-17")).toEqual([]);
    expect(servicosSemPlanejamentoEmAndamento([avulso("v1", "2026-12-10", 19.6)], "a1", 20, "2026-12-17")).toEqual([]);
    expect(servicosSemPlanejamentoEmAndamento([avulso("v1", "2026-12-10", 19.5)], "a1", 20, "2026-12-17")).toHaveLength(1);
  });

  it("só o pasto, só em hectares e só com o tamanho do pasto", () => {
    const lista = [avulso("v1", "2026-12-10", 2, { area_id: "a2" }), avulso("v2", "2026-12-10", 2, { medido_em: "HORA" })];
    expect(servicosSemPlanejamentoEmAndamento(lista, "a1", 20, "2026-12-17")).toEqual([]);
    expect(servicosSemPlanejamentoEmAndamento([avulso("v1", "2026-12-10", 2)], "a1", null, "2026-12-17")).toEqual([]);
  });

  it("mais de um tipo: o lançado por último primeiro", () => {
    const lista = [avulso("v1", "2026-12-01", 2), avulso("v2", "2026-12-12", 2, { tipo_atividade_id: "t2", tipo_atividade_nome: "ADUBAÇÃO" })];
    expect(servicosSemPlanejamentoEmAndamento(lista, "a1", 20, "2026-12-17").map((s) => s.tipoNome)).toEqual(["ADUBAÇÃO", "ROÇADA"]);
  });
});

describe("descanso, dias sem atividade, custo e operador", () => {
  const tipos = [
    { id: "t1", nome: "HERBICIDA", tem_carencia: true, dias_carencia: 30 },
    { id: "t2", nome: "ROÇADA", tem_carencia: false },
  ];

  it("o descanso é o prazo do tipo que termina mais tarde, enquanto não passou", () => {
    const lancadas = [
      { tipo_id: "t1", data: "2026-12-01", quantidade: 5 },
      { tipo_id: "t2", data: "2026-12-15", quantidade: 5 },
    ];
    expect(descansoDoPasto(lancadas, tipos, "2026-12-17")).toEqual({ ate: "2026-12-31", faltam: 14, tipoNome: "HERBICIDA", data: "2026-12-01", dias: 30 });
    expect(descansoDoPasto(lancadas, tipos, "2027-01-05")).toBeNull();
    expect(descansoDoPasto([{ tipo_id: "t1", data: "2026-12-01", quantidade: null }], tipos, "2026-12-17")).toBeNull(); // sem quantidade
    expect(descansoDoPasto(lancadas, tipos, null)).toBeNull();
  });

  it("dias sem atividade nunca negativo; sem atividade, nada", () => {
    expect(diasSemAtividade({ data: "2026-12-07" }, "2026-12-17")).toBe(10);
    expect(diasSemAtividade({ data: "2026-12-20" }, "2026-12-17")).toBe(0);
    expect(diasSemAtividade(null, "2026-12-17")).toBeNull();
  });

  it("o custo soma o total das lançadas; o operador cai para quem lançou e depois para '—'", () => {
    expect(custoDasLancadas([{ custo: { total: 10.5 } }, { custo: null }, { custo: { total: "4.5" } }])).toBe(15);
    expect(operadorDaLancada({ operador_nome: "JOÃO", usuario_nome: "ANA" })).toBe("JOÃO");
    expect(operadorDaLancada({ apontamento: { operador_nome: "PEDRO" } })).toBe("PEDRO");
    expect(operadorDaLancada({ usuario_nome: "ANA" })).toBe("ANA");
    expect(operadorDaLancada({})).toBe("—");
  });
});

describe("a escolha da operação e do serviço", () => {
  const tipos = [
    { id: "t1", nome: "ROÇADA MECÂNICA", grupo_atividade_nome: "ROÇAGEM", medido_em: "HA", pede_maquina: true },
    { id: "t2", nome: "ROÇADA MANUAL", grupo_atividade_nome: "ROÇAGEM", medido_em: "HA", pede_mao_de_obra: true },
    { id: "t3", nome: "PLANTIO DE SOJA", grupo_atividade_nome: "PLANTIO", vale_para: "LAVOURA", medido_em: "HA" },
    { id: "t4", nome: "CONSERTO", medido_em: "HORA", tem_carencia: true, dias_carencia: 7 },
  ];

  it("agrupa por operação; o pasto de pastagem não mostra os tipos de lavoura e vice-versa; sem grupo é 'Outras'", () => {
    const pastagem = tiposPorGrupo(tipos, "Pastagem");
    expect([...pastagem.keys()]).toEqual(["ROÇAGEM", "Outras"]);
    expect(pastagem.get("ROÇAGEM")?.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect([...tiposPorGrupo(tipos, "Lavoura de soja").keys()]).toEqual(["ROÇAGEM", "PLANTIO", "Outras"]);
  });

  it("a pesquisa não liga para acento e acha pelo grupo ou pelo tipo; mais tipos primeiro", () => {
    const grupos = tiposPorGrupo(tipos, "Pastagem");
    expect(gruposDaPesquisa(grupos, "").map(([g]) => g)).toEqual(["ROÇAGEM", "Outras"]);
    expect(gruposDaPesquisa(grupos, semAcento("roçagem")).map(([g]) => g)).toEqual(["ROÇAGEM"]);
    expect(gruposDaPesquisa(grupos, "conserto").map(([g]) => g)).toEqual(["Outras"]);
    expect(gruposDaPesquisa(grupos, "xyz")).toEqual([]);
  });

  it("os textos: grupo com a primeira maiúscula, a linha do serviço, a unidade e o número", () => {
    expect(nomeDoGrupo("ROÇAGEM")).toBe("Roçagem");
    expect(detalheDoTipo(tipos[0])).toBe("por hectare · pede máquina");
    expect(detalheDoTipo(tipos[3])).toBe("por hora · descanso de 7 dias");
    expect(unidadeCurta("HA")).toBe("ha");
    expect(unidadeCurta("OUTRA")).toBe("");
    expect(numeroComCasas(1234.5, 2)).toBe("1.234,50");
    expect(numeroComCasas(7)).toBe("7");
  });
});
