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
  custoDoAnoDasLancadas,
  descansoDoPasto,
  detalheDoTipo,
  diasSemAtividade,
  gruposDaPesquisa,
  nomeDoGrupo,
  numeroComCasas,
  operadorDaLancada,
  semAcento,
  servicoDaEtapa,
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

describe("o id do serviço e quando a sequência termina", () => {
  const HOJE = "2026-12-17";
  const maquina = (id, servico_id, extra = {}) => ({ id, servico_id, ativo: true, ...extra });
  const dia = (maquina_servico_id, data) => ({ id: `d-${maquina_servico_id}-${data}`, maquina_servico_id, data });
  const conclusao = (servico_id, data, extra = {}) => ({ servico_id, area_id: "a1", tipo_atividade_id: "t1", data, criado_em: `${data}T12:00:00.000Z`, ...extra });
  const servicos = (lista, ligacoes) => servicosSemPlanejamentoEmAndamento(lista, "a1", 20, HOJE, ligacoes);

  it("sem nada ligado, o id é o do mais antigo já gravado no servidor; com data anterior, muda para ele", () => {
    expect(servicos([avulso("v10", "2026-12-10", 2)])[0].servicoId).toBe("v10");
    expect(servicos([avulso("v10", "2026-12-10", 2), avulso("v8", "2026-12-08", 1)])[0]).toMatchObject({ servicoId: "v8", servicosIds: ["v8"], total: 3 });
    expect(servicos([avulso("v10", "2026-12-10", 2), avulso("aguardando:x", "2026-12-08", 1, { _aguardando: true })])[0].servicoId).toBe("v10");
  });

  it("o lançamento que tem a máquina, o diário ou a máquina que saiu é o serviço, nesta ordem", () => {
    const lista = [avulso("v10", "2026-12-10", 2), avulso("v9", "2026-12-09", 1), avulso("v8", "2026-12-08", 1)];
    const saiu = { ativo: false, saiu_em: "2026-12-11T00:00:00.000Z" };
    expect(servicos(lista, { escala: [maquina("m1", "v10")] })[0]).toMatchObject({ servicoId: "v10", servicosIds: ["v10"], ids: ["v10", "v9", "v8"] });
    expect(servicos(lista, { escala: [maquina("m1", "v10", saiu), maquina("m2", "v9", saiu)], diario: [dia("m1", "2026-12-10")] })[0]).toMatchObject({ servicoId: "v10", servicosIds: ["v10", "v9"] });
    expect(servicos(lista, { escala: [maquina("m1", "v10", saiu), maquina("m2", "v9")], diario: [dia("m1", "2026-12-10")] })[0].servicoId).toBe("v9");
  });

  it("a conclusão termina a sequência: o de antes dela não volta, o de depois é outro serviço", () => {
    const lista = [avulso("novo", "2026-12-12", 2), avulso("v5", "2026-12-05", 3), avulso("v1", "2026-12-01", 5)];
    expect(servicos(lista, { conclusoes: [conclusao("v1", "2026-12-08")] }).map((s) => [s.servicoId, s.ids])).toEqual([["novo", ["novo"]]]);
    expect(servicos(lista.slice(1), { conclusoes: [conclusao("v1", "2026-12-08")] })).toEqual([]);
    // Lançado com data de antes da conclusão, mesmo gravado depois: é do serviço que já terminou.
    expect(servicos([avulso("v6", "2026-12-06", 1, { created_date: "2026-12-15T00:00:00.000Z" }), ...lista.slice(1)], { conclusoes: [conclusao("v1", "2026-12-08")] })).toEqual([]);
    // Dois serviços concluídos em seguida, e um terceiro aberto.
    expect(servicos([avulso("v16", "2026-12-16", 1), ...lista], { conclusoes: [conclusao("v1", "2026-12-08"), conclusao("novo", "2026-12-14")] }).map((s) => s.servicoId)).toEqual(["v16"]);
  });

  it("no mesmo dia da conclusão, vale a hora em que o lançamento foi gravado", () => {
    const base = avulso("v1", "2026-12-08", 5, { created_date: "2026-12-08T08:00:00.000Z" });
    const conclusoes = [conclusao("v1", "2026-12-08")];
    expect(servicos([avulso("tarde", "2026-12-08", 1, { created_date: "2026-12-08T15:00:00.000Z" }), base], { conclusoes }).map((s) => s.servicoId)).toEqual(["tarde"]);
    expect(servicos([avulso("cedo", "2026-12-08", 1, { created_date: "2026-12-08T09:00:00.000Z" }), base], { conclusoes })).toEqual([]);
  });

  it("concluído continua concluído quando o lançamento dele é excluído, e quando a máquina segurou um intervalo longo", () => {
    expect(servicos([avulso("v5", "2026-12-05", 3)], { conclusoes: [conclusao("excluido", "2026-12-08")] })).toEqual([]);
    const lista = [avulso("v50", "2026-12-10", 1, { created_date: "2026-12-10T08:00:00.000Z" }), avulso("v1", "2026-10-20", 5, { created_date: "2026-10-20T08:00:00.000Z" })];
    const ligada = { escala: [maquina("m1", "v1")] };
    expect(servicos(lista, ligada)).toMatchObject([{ servicoId: "v1", total: 6 }]);
    expect(servicos(lista, { escala: [maquina("m1", "v1", { ativo: false, saiu_em: "2026-12-12T12:00:00.000Z" })], conclusoes: [conclusao("v1", "2026-12-12")] })).toEqual([]);
  });

  it("com máquina ou diário, os 98% e os 45 dias não tiram o serviço; o igual começado depois fica à parte", () => {
    expect(servicos([avulso("v1", "2026-12-10", 20)], { escala: [maquina("m1", "v1")] })).toMatchObject([{ servicoId: "v1", pct: 100 }]);
    expect(servicos([avulso("v1", "2026-10-01", 4)], { escala: [maquina("m1", "v1")] })).toHaveLength(1);
    const comDiario = { escala: [maquina("m1", "v1", { ativo: false, saiu_em: "2026-10-05T00:00:00.000Z" })], diario: [dia("m1", "2026-10-04")] };
    expect(servicos([avulso("v1", "2026-10-01", 4)], comDiario)).toHaveLength(1);
    const dois = [avulso("v2", "2026-12-10", 1), avulso("v1", "2026-10-01", 4)];
    expect(servicos(dois, comDiario).map((s) => [s.servicoId, s.total])).toEqual([["v2", 1], ["v1", 4]]);
    // Concluir o antigo não fecha o novo, e vice-versa.
    expect(servicos(dois, { ...comDiario, conclusoes: [conclusao("v1", HOJE)] }).map((s) => s.servicoId)).toEqual(["v2"]);
    expect(servicos(dois, { ...comDiario, conclusoes: [conclusao("v2", HOJE)] }).map((s) => s.servicoId)).toEqual(["v1"]);
  });

  it("o diário conta como trabalho: o intervalo de 30 dias corre do último registro", () => {
    const lista = [avulso("v2", "2026-12-10", 1), avulso("v1", "2026-10-25", 4)];
    const escala = [maquina("m1", "v1", { ativo: false, saiu_em: "2026-11-30T00:00:00.000Z" })];
    expect(servicos(lista, { escala, diario: [dia("m1", "2026-11-30")] })).toMatchObject([{ servicoId: "v1", ids: ["v2", "v1"] }]);
    expect(servicos(lista, { escala })).toMatchObject([{ servicoId: "v2", ids: ["v2"] }]);
  });

  it("a conclusão de outro tipo ou de outro pasto não termina a sequência", () => {
    const lista = [avulso("v1", "2026-12-10", 4)];
    expect(servicos(lista, { conclusoes: [conclusao("x", "2026-12-12", { area_id: "a2" }), conclusao("y", "2026-12-12", { tipo_atividade_id: "t9" })] })).toHaveLength(1);
  });

  it("a etapa do planejamento: os dias não separam, só a conclusão; encerrada, só com máquina no serviço", () => {
    const etapa = { apontamentos: [{ id: "p1", data: "2026-08-01" }, { id: "p2", data: "2026-12-10" }] };
    expect(servicoDaEtapa({ apontamentos: [] }, {})).toBeNull();
    expect(servicoDaEtapa(etapa, {})).toMatchObject({ servicoId: "p1" });
    expect(servicoDaEtapa(etapa, {}, true)).toBeNull();
    expect(servicoDaEtapa(etapa, { escala: [maquina("m1", "p2")] }, true)).toMatchObject({ servicoId: "p2" });
    expect(servicoDaEtapa(etapa, { conclusoes: [conclusao("p1", "2026-08-05")] })).toMatchObject({ servicoId: "p2" });
    expect(servicoDaEtapa(etapa, { conclusoes: [conclusao("p1", "2026-12-12")] })).toBeNull();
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

  it("o custo do ano: a lançada no ano da data dela; o diário das máquinas, no ano do registro", () => {
    const viradaDoAno = { data: "2026-12-20", custo: { total: 180, diario_por_ano: { 2026: 50, 2027: 30 } } };
    const comum = { data: "2027-01-05", custo: { total: "10.10" } };
    expect(custoDoAnoDasLancadas([viradaDoAno, comum, { data: "2026-01-01", custo: null }], "2026")).toBe(150);
    expect(custoDoAnoDasLancadas([viradaDoAno, comum], "2027")).toBe(40.1);
    expect(custoDasLancadas([viradaDoAno, comum])).toBeCloseTo(190.1);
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
