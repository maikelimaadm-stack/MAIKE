/**
 * D-PROD-561 — a regra pura da aba Atividades do Mapa Geral (a cor e o texto de cada pasto) e as regras puras da
 * lista de atividades sem áreas (filtro, etiqueta) e do lançamento (montar e o corpo do lote). Dados sintéticos.
 */
import { describe, expect, it } from "vitest";
import {
  DIAS_MEDIA,
  DIAS_RECENTE,
  faixaDaAtividade,
  faixaDoPasto,
  textoDaUltimaAtividade,
  ultimaAtividadePorPasto,
} from "@/domain/atividades/ultimaAtividadePorPasto";
import { historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { FILTROS_LANCADAS, FILTROS_ORIGEM, etiquetaDaLancada, filtrarLancadas, temPasto } from "@/components/lancar-atividade/regrasDaTela";
import { lancamentoDeEdicao, lancamentoSemPlanejamento } from "@/components/lancar-atividade/montarLancamento";
import { corpoDoAvulso, corpoDoAvulsoLote, maquinasDeEnvio } from "@/apis/tarefas/processoAreaNativePort";
import { notaDosPastos } from "@/components/lancar-atividade/OndeFoiFeita";

const HOJE = "2026-12-11";

describe("ultimaAtividadePorPasto", () => {
  it("as faixas: até 30 dias verde, de 31 a 90 amarelo, depois (ou nada) cinza", () => {
    expect(DIAS_RECENTE).toBe(30);
    expect(DIAS_MEDIA).toBe(90);
    expect(faixaDaAtividade(0)).toBe("recente");
    expect(faixaDaAtividade(30)).toBe("recente");
    expect(faixaDaAtividade(31)).toBe("media");
    expect(faixaDaAtividade(90)).toBe("media");
    expect(faixaDaAtividade(91)).toBe("antiga");
    expect(faixaDaAtividade(null)).toBe("antiga");
  });

  it("fica a de maior data de cada pasto; o sem áreas e o sem data não contam; data no futuro conta como hoje", () => {
    const historico = [
      { area_id: "a1", data: "2026-11-01", tipo_nome: "Adubação" },
      { area_id: "a1", data: "2026-12-06", tipo_nome: "Roçada" },
      { area_id: "a1", data: "2026-10-01", tipo_nome: "Calagem" },
      { area_id: "a2", data: "2026-10-12", tipo_nome: "Roçada" },
      { area_id: 3, data: "2026-12-20", tipo_nome: "Plantio" },
      { area_id: null, centro_custo_id: "cc1", data: "2026-12-10", tipo_nome: "Manutenção" },
      { area_id: "a4", data: "", tipo_nome: "Roçada" },
      { area_id: "a5", data: "2026-01-01", tipo_nome: "" },
    ];
    const m = ultimaAtividadePorPasto(historico, HOJE);
    expect([...m.keys()].sort()).toEqual(["3", "a1", "a2", "a5"]);
    expect(m.get("a1")).toEqual({ area_id: "a1", tipo_nome: "ROÇADA", data: "2026-12-06", dias: 5, faixa: "recente" });
    expect(m.get("a2")).toMatchObject({ dias: 60, faixa: "media" });
    expect(m.get("3")).toMatchObject({ dias: 0, faixa: "recente" });
    expect(m.get("a5")).toMatchObject({ tipo_nome: "ATIVIDADE", faixa: "antiga" });
    expect(faixaDoPasto(m, "a1")).toBe("recente");
    expect(faixaDoPasto(m, 3)).toBe("recente");
    expect(faixaDoPasto(m, "sem-nada")).toBe("antiga");
  });

  it("no mesmo dia, vale a lançada por último, do planejamento ou não; a que espera envio é a mais nova", () => {
    const a = { area_id: "a1", area_nome: "PASTO 1", data: "2026-12-11" };
    const ultima = (processos, avulsos) => ultimaAtividadePorPasto(historicoDeLancamentos(processos, avulsos), HOJE).get("a1")?.tipo_nome;
    // O servidor manda os sem planejamento do mais novo para o mais antigo e os da etapa ao contrário.
    const avulsos = [
      { ...a, id: "v2", tipo_atividade_nome: "Adubação", created_date: "2026-12-11T15:00:00.000Z" },
      { ...a, id: "v1", tipo_atividade_nome: "Roçada", created_date: "2026-12-11T10:00:00.000Z" },
    ];
    expect(ultima([], avulsos)).toBe("ADUBAÇÃO");
    const etapa = (tipo, created_date) => ({ tipo_atividade_nome: tipo, apontamentos: [{ id: tipo, data: a.data, created_date }] });
    const planejado = [{ id: "p1", area_id: "a1", area_nome: "PASTO 1", etapas: [etapa("Gradagem", "2026-12-11T09:00:00.000Z"), etapa("Plantio", "2026-12-11T18:00:00.000Z")] }];
    expect(ultima(planejado, avulsos)).toBe("PLANTIO");
    expect(ultima(planejado, [...avulsos, { ...a, id: "local", tipo_atividade_nome: "Calagem", _aguardando: true }])).toBe("CALAGEM");
    // Sem a hora do lançamento, fica a primeira da lista (a mais nova do servidor).
    expect(ultimaAtividadePorPasto([{ ...a, tipo_nome: "Nova" }, { ...a, tipo_nome: "Velha" }], HOJE).get("a1")?.tipo_nome).toBe("NOVA");
  });

  it("o texto: 'TIPO · hoje', 'TIPO · 1 dia', 'TIPO · N dias' ou 'Nada lançado'", () => {
    expect(textoDaUltimaAtividade(null)).toBe("Nada lançado");
    expect(textoDaUltimaAtividade(undefined)).toBe("Nada lançado");
    const base = { area_id: "a1", tipo_nome: "ROÇADA", data: HOJE, faixa: /** @type {const} */ ("recente") };
    expect(textoDaUltimaAtividade({ ...base, dias: 0 })).toBe("ROÇADA · hoje");
    expect(textoDaUltimaAtividade({ ...base, dias: 1 })).toBe("ROÇADA · 1 dia");
    expect(textoDaUltimaAtividade({ ...base, dias: 12 })).toBe("ROÇADA · 12 dias");
  });

  it("em inglês e espanhol, os dias acompanham o idioma", async () => {
    const { trocarIdioma } = await import("@/lib/i18n");
    const textos = () => [0, 1, 12].map((dias) => textoDaUltimaAtividade({ area_id: "a1", tipo_nome: "ROÇADA", data: HOJE, faixa: "recente", dias }));
    try {
      await trocarIdioma("en-US");
      expect(textos()).toEqual(["ROÇADA · today", "ROÇADA · 1 day", "ROÇADA · 12 days"]);
      await trocarIdioma("es-419");
      expect(textos()).toEqual(["ROÇADA · hoy", "ROÇADA · 1 día", "ROÇADA · 12 días"]);
    } finally {
      await trocarIdioma("pt-BR");
    }
  });

  it("junto com o histórico: o planejamento e os sem planejamento com pasto pintam; o sem áreas não", () => {
    const processos = [{ id: "p1", area_id: "a1", area_nome: "PASTO 1", etapas: [{ tipo_atividade_nome: "Roçada", apontamentos: [{ id: "ap1", data: "2026-12-01" }] }] }];
    const avulsos = [
      { id: "v1", area_id: "a2", area_nome: "PASTO 2", tipo_atividade_nome: "Adubação", data: "2026-08-01" },
      { id: "v2", area_id: null, centro_custo_id: "cc1", centro_custo_nome: "OFICINA", tipo_atividade_nome: "Manutenção", data: "2026-12-11" },
    ];
    const m = ultimaAtividadePorPasto(historicoDeLancamentos(processos, avulsos), HOJE);
    expect(textoDaUltimaAtividade(m.get("a1"))).toBe("ROÇADA · 10 dias");
    expect(m.get("a2")?.faixa).toBe("antiga");
    expect(m.size).toBe(2);
  });
});

describe("lista de atividades sem áreas", () => {
  const itens = historicoDeLancamentos(
    [{ id: "p1", area_id: "a1", area_nome: "pasto 1", etapas: [{ tipo_atividade_nome: "Roçada", apontamentos: [{ id: "ap1", data: "2026-12-01" }] }] }],
    [
      { id: "v1", area_id: "a2", area_nome: "pasto 2", tipo_atividade_nome: "Adubação", data: "2026-12-02" },
      { id: "v2", area_id: null, centro_custo_id: "cc1", centro_custo_nome: "oficina", tipo_atividade_nome: "Manutenção", data: "2026-12-03" },
    ],
  );

  it("os filtros: Todas / Com áreas / Sem áreas na lista de todos; Todas / Planejado / Sem planejamento na do pasto", () => {
    expect(FILTROS_LANCADAS.map((f) => f.rotulo)).toEqual(["Todas", "Com áreas", "Sem áreas"]);
    expect(FILTROS_ORIGEM.map((f) => f.rotulo)).toEqual(["Todas", "Planejado", "Sem planejamento"]);
    expect(filtrarLancadas(itens, "todas")).toHaveLength(3);
    // O histórico vem do mais novo para o mais velho.
    expect(filtrarLancadas(itens, "com_areas").map((i) => i.id)).toEqual(["v1", "ap1"]);
    expect(filtrarLancadas(itens, "sem_areas").map((i) => i.id)).toEqual(["v2"]);
    expect(filtrarLancadas(itens, "planejamento").map((i) => i.id)).toEqual(["ap1"]);
    expect(filtrarLancadas(itens, "avulsa").map((i) => i.id)).toEqual(["v2", "v1"]);
  });

  it("a etiqueta: o pasto ou o centro de custo, em maiúsculas", () => {
    expect(itens.map(temPasto)).toEqual([false, true, true]);
    expect(itens.map(etiquetaDaLancada)).toEqual(["OFICINA", "PASTO 2", "PASTO 1"]);
  });
});

describe("montar o lançamento e o corpo", () => {
  const tipo = { id: "t1", nome: "ROÇADA", medido_em: "HA" };

  it("sem pasto: abre como pedido (Com áreas sem pasto ou Sem áreas); com pasto, sempre Com áreas", () => {
    expect(lancamentoSemPlanejamento({ tipo, onde: "sem_areas" }, [])).toMatchObject({ origem: "avulsa", areaId: "", onde: "sem_areas", ultimo: null, tipoId: "t1" });
    expect(lancamentoSemPlanejamento({ tipo }, [])).toMatchObject({ areaId: "", onde: "com_areas" });
    expect(lancamentoSemPlanejamento({ area: { id: "a1", nome: "PASTO 1" }, tipo, onde: "sem_areas" }, [])).toMatchObject({ areaId: "a1", onde: "com_areas" });
  });

  it("editar um sem áreas: vem com o centro de custo", () => {
    const item = { origem: "avulsa", chave: "av:v2", id: "v2", area_id: null, centro_custo_id: "cc1", centro_custo_nome: "OFICINA", tipo_id: "t1", apontamento: {} };
    expect(lancamentoDeEdicao(item, [tipo])).toMatchObject({ onde: "sem_areas", centroCusto: { id: "cc1", nome: "OFICINA" } });
    expect(lancamentoDeEdicao({ ...item, area_id: "a1", centro_custo_id: null }, [tipo])).toMatchObject({ onde: "com_areas", centroCusto: null });
  });

  it("o POST simples leva area_id OU centro_custo_id; o lote leva area_ids sem repetir e o operation_id", () => {
    const comCentro = corpoDoAvulso({ empresa_id: "e1", centro_custo_id: "cc1", area_id: "a1", tipo_atividade_id: "t1", data: HOJE, quantidade: null });
    expect(comCentro.centro_custo_id).toBe("cc1");
    expect(comCentro).not.toHaveProperty("area_id");
    const comArea = corpoDoAvulso({ empresa_id: "e1", area_id: "a1", tipo_atividade_id: "t1", data: HOJE, quantidade: 2 });
    expect(comArea.area_id).toBe("a1");
    expect(comArea).not.toHaveProperty("centro_custo_id");
    const lote = corpoDoAvulsoLote({ empresa_id: "e1", area_ids: ["a1", "a2", "a1", 3], tipo_atividade_id: "t1", data: HOJE, quantidade: 28, operation_id: "op-1" });
    expect(lote).toMatchObject({ empresa_id: "e1", area_ids: ["a1", "a2", "3"], tipo_atividade_id: "t1", operation_id: "op-1" });
    expect(lote).not.toHaveProperty("area_id");
  });

  it("a máquina sem hora final vai só com a máquina; com a final, a inicial vai junto", () => {
    expect(maquinasDeEnvio([{ bem_id: "m1", implemento_bem_id: "i1", leitura_inicial: "100", leitura_final: "" }])).toEqual([{ bem_id: "m1", implemento_bem_id: "i1" }]);
    expect(maquinasDeEnvio([{ bem_id: "m1", leitura_inicial: "100", leitura_final: "108" }])).toEqual([{ bem_id: "m1", leitura_final: "108", leitura_inicial: "100" }]);
  });

  it("a nota dos pastos", () => {
    expect(notaDosPastos([{ tamanho_hectares: 20 }])).toBe("1 pasto, 20 ha no total.");
    expect(notaDosPastos([{ tamanho_hectares: 20 }, { tamanho_hectares: 8.5 }])).toBe("2 pastos, 28,5 ha no total.");
  });
});
