/**
 * ATIVIDADES-G1 (D-PROD-510) — lógica pura de "Lançar atividade": agrupamento Atrasadas/Hoje/Próximas, aviso de
 * horímetro, aviso de estoque, prefill de insumo e "Repetir último lançamento". Dados sintéticos.
 */
import { describe, expect, it } from "vitest";
import {
  agruparEtapasPendentes,
  avisoDoHorimetro,
  avisosDeEstoque,
  doseDoUltimoLancamento,
  montarRepeticao,
  quantidadeDoInsumo,
  ultimoAvulsoDoPastoETipo,
  ultimoLancamentoDaEtapa,
} from "@/domain/atividades/lancarAtividadeLogica";
import { andamentoDoProcesso } from "@/domain/atividades/datasPrevistasProcessoArea";

const HOJE = "2026-12-10";

/** Planejamento sintético: início em 2026-12-01; etapas com dias_apos_anterior 0, 5, 3 (sem atraso: 12-01, 12-06, 12-09). */
const processo = (over = {}) => ({
  id: "p1",
  situacao: "ABERTO",
  area_nome: "PASTO 1",
  data_inicio: "2026-12-01",
  etapas: [
    { id: "e1", tipo_atividade_nome: "ROÇADA", situacao: "PENDENTE", dias_apos_anterior: 0 },
    { id: "e2", tipo_atividade_nome: "ADUBAÇÃO", situacao: "EM_ANDAMENTO", dias_apos_anterior: 5 },
    { id: "e3", tipo_atividade_nome: "CALAGEM", situacao: "FEITA", dias_apos_anterior: 3 },
  ],
  ...over,
});

describe("agruparEtapasPendentes", () => {
  it("separa Atrasadas (antes de hoje), Hoje e Próximas, ignorando etapa feita", () => {
    const grupos = agruparEtapasPendentes([processo()], HOJE);
    // e1 = 12-01 (atrasada, 9 dias) e empurra a e2 para hoje + 5 = 12-15, como no Planejamento. e3 feita: fica de fora.
    expect(grupos.atrasadas.map((i) => i.etapa_id)).toEqual(["e1"]);
    expect(grupos.hoje).toEqual([]);
    expect(grupos.proximas.map((i) => [i.etapa_id, i.data_prevista])).toEqual([["e2", "2026-12-15"]]);
    expect(grupos.atrasadas[0].dias_atraso).toBe(9);
  });

  it("põe a etapa de hoje em Hoje e a futura em Próximas", () => {
    const p = processo({
      data_inicio: "2026-12-10",
      etapas: [
        { id: "a", tipo_atividade_nome: "A", situacao: "PENDENTE", dias_apos_anterior: 0 },
        { id: "b", tipo_atividade_nome: "B", situacao: "PENDENTE", dias_apos_anterior: 4 },
      ],
    });
    const g = agruparEtapasPendentes([p], HOJE);
    expect(g.hoje.map((i) => i.etapa_id)).toEqual(["a"]);
    expect(g.proximas.map((i) => i.etapa_id)).toEqual(["b"]);
    expect(g.proximas[0].data_prevista).toBe("2026-12-14");
  });

  it("a data e o atraso são os mesmos do Planejamento: a etapa feita com atraso e a que está atrasada empurram as seguintes", () => {
    const etapa = (id, dias, extra = {}) => ({ id, ordem: Number(id), dias_apos_anterior: dias, situacao: "PENDENTE", tipo_atividade_nome: `T${id}`, apontamentos: [], ...extra });
    const p = { id: "p", situacao: "ABERTO", area_id: "a", area_nome: "PASTO", data_inicio: "2027-06-01" };
    const feitaTarde = { ...p, etapas: [etapa("1", 0, { situacao: "FEITA", data_conclusao: "2027-06-11" }), etapa("2", 5), etapa("3", 3)] };
    const g = agruparEtapasPendentes([feitaTarde], "2027-06-13");
    expect(g.atrasadas).toEqual([]);
    expect(g.proximas.map((i) => [i.data_prevista, i.dias_atraso])).toEqual([["2027-06-16", 0], ["2027-06-19", 0]]);
    const atrasada = agruparEtapasPendentes([feitaTarde], "2027-06-18");
    expect(atrasada.atrasadas.map((i) => [i.data_prevista, i.dias_atraso])).toEqual([["2027-06-16", 2]]);
    expect(atrasada.proximas.map((i) => i.data_prevista)).toEqual(["2027-06-21"]);
    const servidor = andamentoDoProcesso(feitaTarde.data_inicio, feitaTarde.etapas, "2027-06-18");
    expect(servidor.etapas.map((e) => e.data_prevista)).toEqual(["2027-06-01", "2027-06-16", "2027-06-21"]);
  });

  it("ignora planejamento que não está ABERTO", () => {
    const g = agruparEtapasPendentes([processo({ situacao: "CONCLUIDO" }), processo({ id: "p2", situacao: "CANCELADO" })], HOJE);
    expect(g.atrasadas.length + g.hoje.length + g.proximas.length).toBe(0);
  });

  it("junta etapas de vários pastos, com o pasto em cada item", () => {
    const g = agruparEtapasPendentes([processo(), processo({ id: "p2", area_nome: "PASTO 2" })], HOJE);
    // Ordem por data prevista (a mais atrasada primeiro), depois pelo nome do pasto.
    expect(g.atrasadas.map((i) => i.area_nome)).toEqual(["PASTO 1", "PASTO 2"]);
    expect(g.proximas.map((i) => i.area_nome)).toEqual(["PASTO 1", "PASTO 2"]);
  });
});

describe("avisoDoHorimetro", () => {
  it("avisa quando a leitura final não passa da inicial", () => {
    expect(avisoDoHorimetro({ inicial: 100, final: 90, dataAnterior: "2026-12-09", data: HOJE })).toMatch(/não é maior que a inicial/);
    expect(avisoDoHorimetro({ inicial: 100, final: 100 })).toMatch(/não é maior/);
  });

  it("avisa quando o uso passa de 24 h por dia desde a última leitura", () => {
    // 2 dias sem leitura: limite 48 h. Uso de 60 h passa.
    expect(avisoDoHorimetro({ inicial: 100, final: 160, dataAnterior: "2026-12-08", data: HOJE })).toMatch(/mais de 24 h por dia/);
    // Uso de 40 h em 2 dias: sem aviso.
    expect(avisoDoHorimetro({ inicial: 100, final: 140, dataAnterior: "2026-12-08", data: HOJE })).toBeNull();
  });

  it("sem leitura anterior ou sem final, não avisa o salto", () => {
    expect(avisoDoHorimetro({ inicial: 100, final: 500, dataAnterior: null, data: HOJE })).toBeNull();
    expect(avisoDoHorimetro({ inicial: null, final: 50 })).toBeNull();
  });
});

describe("avisosDeEstoque", () => {
  const linhas = [
    { produto_id: "P1", produto_nome: "Calcário", local_estoque_id: "D1", local_nome: "Galpão", quantidade_estoque: 120 },
    { produto_id: "P2", produto_nome: "Ureia", local_estoque_id: "D1", local_nome: "Galpão", quantidade_estoque: 10 },
    { produto_id: "P3", produto_nome: "Sal", local_estoque_id: "D2", local_nome: "Cocho", quantidade_estoque: 5 },
  ];

  it("avisa só o insumo sem saldo suficiente no depósito escolhido", () => {
    const avisos = avisosDeEstoque(linhas, { "P1|D1": 100, "P2|D1": 50, "P3|D2": 5 });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(/CALCÁRIO em GALPÃO/);
    expect(avisos[0]).toMatch(/saldo é 100/);
  });

  it("não avisa quando o saldo não é conhecido (o servidor confere ao gravar)", () => {
    expect(avisosDeEstoque(linhas, {})).toEqual([]);
  });

  it("aceita saldo como Map", () => {
    expect(avisosDeEstoque([linhas[2]], new Map([["P3|D2", 1]]))).toHaveLength(1);
  });
});

describe("quantidadeDoInsumo (prefill)", () => {
  it("dose por ha × ha lançados", () => {
    expect(quantidadeDoInsumo(2.5, 10)).toBe(25);
    expect(quantidadeDoInsumo("0.3333", 3)).toBe(0.9999);
  });

  it("dose × área trabalhada quando a unidade não é hectare", () => {
    expect(quantidadeDoInsumo(0.5, 40)).toBe(20);
  });

  it("sem dose ou sem base, não preenche", () => {
    expect(quantidadeDoInsumo(null, 10)).toBeNull();
    expect(quantidadeDoInsumo(2, 0)).toBeNull();
    expect(quantidadeDoInsumo(2, null)).toBeNull();
  });
});

describe("Repetir último lançamento", () => {
  const ultimo = {
    id: "a1",
    medido_em: "HA",
    quantidade: 10,
    produtos: [{ produto_id: "P1", produto_nome: "Calcário", local_estoque_id: "D1", unidade: "KG", quantidade: 25 }],
    maquinas: [{ bem_id: "B1", bem_nome: "TRATOR", implemento_bem_id: "I1", implemento_nome: "GRADE", leitura_final: 1200, leitura_inicial: 1100 }],
    mao_de_obra: [{ parceiro_id: "F1", parceiro_nome: "JOÃO", unidade: "DIARIA", quantidade: 2 }],
  };

  it("copia máquina, implemento, funcionários e insumos; a leitura fica em branco", () => {
    const r = montarRepeticao(ultimo);
    expect(r.maquinas).toEqual([
      { bem_id: "B1", bem_nome: "TRATOR", implemento_bem_id: "I1", implemento_nome: "GRADE", leitura_final: "", leitura_inicial: "", confirmar_salto: false },
    ]);
    expect(r.mao_de_obra).toEqual([{ parceiro_id: "F1", parceiro_nome: "JOÃO", unidade: "DIARIA", quantidade: "2" }]);
    expect(r.produtos[0]).toMatchObject({ produto_id: "P1", local_estoque_id: "D1", unidade: "KG", dose: 2.5, manual: false });
  });

  it("tira a dose por ha do lançamento (quantidade do insumo ÷ ha lançados)", () => {
    expect(doseDoUltimoLancamento(25, 10, "HA")).toBe(2.5);
    expect(doseDoUltimoLancamento(25, 10, "HORA")).toBeNull();
  });

  it("sem dose para tirar, copia a quantidade como manual", () => {
    const r = montarRepeticao({ ...ultimo, medido_em: "HORA" });
    expect(r.produtos[0]).toMatchObject({ quantidade: "25", dose: null, manual: true });
  });

  it("D-PROD-554: a dose sai da quantidade em unidade de estoque, não da unidade do lançamento", () => {
    // 2 SC de 50 KG em 10 ha: 100 KG de estoque, dose 10 KG/ha (antes saía 0,2 e a tela mostrava 0,04 SC).
    const emSaco = { ...ultimo, produtos: [{ ...ultimo.produtos[0], unidade: "SC", quantidade: 2, quantidade_estoque: 100, unidade_estoque: "KG" }] };
    expect(montarRepeticao(emSaco).produtos[0]).toMatchObject({ unidade: "SC", dose: 10, manual: false });
  });

  it("D-PROD-554: sem a quantidade em estoque e com outra unidade, vai como manual na unidade do lançamento", () => {
    const antigo = { ...ultimo, produtos: [{ ...ultimo.produtos[0], unidade: "SC", quantidade: 2, unidade_estoque: "KG" }] };
    expect(montarRepeticao(antigo).produtos[0]).toMatchObject({ unidade: "SC", quantidade: "2", dose: null, manual: true });
    const mesma = { ...ultimo, produtos: [{ ...ultimo.produtos[0], unidade_estoque: "KG" }] };
    expect(montarRepeticao(mesma).produtos[0]).toMatchObject({ dose: 2.5, manual: false });
  });

  it("acha o último lançamento da etapa e o último avulso do mesmo pasto e tipo", () => {
    expect(ultimoLancamentoDaEtapa({ apontamentos: [{ id: "x" }, { id: "y" }] })).toEqual({ id: "y" });
    expect(ultimoLancamentoDaEtapa({ apontamentos: [] })).toBeNull();
    const avulsos = [
      { id: "1", area_id: "A", tipo_atividade_id: "T", data: "2026-12-01" },
      { id: "2", area_id: "A", tipo_atividade_id: "T", data: "2026-12-05" },
      { id: "3", area_id: "B", tipo_atividade_id: "T", data: "2026-12-09" },
    ];
    expect(ultimoAvulsoDoPastoETipo(avulsos, "A", "T").id).toBe("2");
    expect(ultimoAvulsoDoPastoETipo(avulsos, "C", "T")).toBeNull();
    const mesmoDia = [
      { id: "tarde", area_id: "A", tipo_atividade_id: "T", data: "2026-12-05", created_date: "2026-12-05T18:00:00.000Z" },
      { id: "manha", area_id: "A", tipo_atividade_id: "T", data: "2026-12-05", created_date: "2026-12-05T09:00:00.000Z" },
    ];
    expect(ultimoAvulsoDoPastoETipo(mesmoDia, "A", "T").id).toBe("tarde");
  });
});
