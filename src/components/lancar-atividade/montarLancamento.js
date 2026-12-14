import { hojeNoFuso } from "@/lib/diaCivil";
import { ultimoAvulsoDoPastoETipo, ultimoLancamentoDaEtapa } from "@/domain/atividades/lancarAtividadeLogica";

/**
 * ATIVIDADES-G1 (D-PROD-510) — quem monta o que o formulário de lançar recebe (a etapa, o processo, o último
 * lançamento). Funções puras: a tela e o fluxo reutilizável usam as mesmas.
 */

/**
 * O planejamento com o "hoje" da fazenda. D-PROD-567: `hoje` é o dia no fuso da fazenda (`useHojeDaFazenda`); sem ele,
 * o da lista do servidor; sem os dois, o do aparelho.
 * @param {any} processo @param {string|null} [hoje]
 */
export const comHoje = (processo, hoje = null) => ({ ...processo, hoje: hoje || processo?.hoje || hojeNoFuso(null) || "" });

/** A etapa do formulário para um lançamento sem planejamento: não tem ordem nem terminou; pede produto, máquina e mão de obra. @param {{nome: string, medido_em?: string}} tipo */
export const etapaAvulsa = (tipo) => ({
  ordem: null,
  tipo_atividade_nome: tipo?.nome || "",
  pede_produto: true,
  pede_maquina: true,
  pede_mao_de_obra: true,
  medido_em: tipo?.medido_em || "HA",
  produtos_previstos: [],
});

/** Lançar uma etapa pendente do planejamento. @param {any} item (uma linha de `agruparEtapasPendentes`) @param {string|null} [hoje] o dia da fazenda */
export const lancamentoDoPlanejamento = (item, hoje = null) => ({
  tipo: "lancar",
  origem: "planejamento",
  chave: `lancar-${item.chave}`,
  processo: comHoje(item.processo, hoje),
  etapa: item.etapa,
  processoId: item.processo.id,
  etapaId: item.etapa.id,
  ultimo: ultimoLancamentoDaEtapa(item.etapa),
});

/**
 * Lançar sem planejamento: o tipo e, se veio de um pasto, o pasto (a tela abre em "Com áreas" com ele). D-PROD-561:
 * sem pasto, `onde` diz como a tela abre ("com_areas", sem pasto escolhido, ou "sem_areas", com o centro de custo).
 * @param {{ area?: any, tipo: any, onde?: string }} escolha @param {any[]} avulsos @param {string|null} [hoje] o dia da fazenda (D-PROD-567)
 */
export const lancamentoSemPlanejamento = ({ area = null, tipo, onde = "com_areas" }, avulsos, hoje = null) => ({
  tipo: "lancar",
  origem: "avulsa",
  chave: `avulsa-${area?.id ?? onde}-${tipo.id}-${Date.now()}`,
  processo: { area_nome: area?.nome || "", hoje: hoje || hojeNoFuso(null) || "", area_trabalhada_ha: null },
  etapa: etapaAvulsa(tipo),
  areaId: area ? String(area.id) : "",
  onde: area ? "com_areas" : onde,
  tipoId: String(tipo.id),
  ultimo: area ? ultimoAvulsoDoPastoETipo(avulsos, String(area.id), String(tipo.id)) : null,
});

/** Editar um lançamento da lista (planejamento ou sem planejamento). @param {any} item @param {any[]} tipos @param {string|null} [hoje] o dia da fazenda (D-PROD-567) */
export const lancamentoDeEdicao = (item, tipos, hoje = null) => {
  if (item.origem === "planejamento") {
    return {
      tipo: "editar",
      origem: "planejamento",
      chave: `editar-${item.chave}`,
      processo: comHoje(item.processo, hoje),
      etapa: item.etapa,
      apontamento: item.apontamento,
      processoId: item.processo.id,
      apontamentoId: item.id,
    };
  }
  const tipo = tipos.find((t) => String(t.id) === String(item.tipo_id)) ?? { nome: item.tipo_nome, medido_em: item.medido_em };
  return {
    tipo: "editar",
    origem: "avulsa",
    chave: `editar-${item.chave}`,
    processo: { area_nome: item.area_nome, hoje: hoje || hojeNoFuso(null) || "", area_trabalhada_ha: null },
    etapa: etapaAvulsa(tipo),
    apontamento: item.apontamento,
    apontamentoId: item.id,
    // D-PROD-561: o sem áreas abre com o centro de custo travado (não troca, como o pasto).
    onde: item.area_id ? "com_areas" : item.centro_custo_id ? "sem_areas" : "com_areas",
    centroCusto: item.centro_custo_id ? { id: String(item.centro_custo_id), nome: item.centro_custo_nome || "" } : null,
  };
};
