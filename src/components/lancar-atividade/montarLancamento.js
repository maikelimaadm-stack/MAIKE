import { hojeNoFuso } from "@/lib/diaCivil";
import { ultimoAvulsoDoPastoETipo, ultimoLancamentoDaEtapa } from "@/domain/atividades/lancarAtividadeLogica";

/**
 * ATIVIDADES-G1 (D-PROD-510) — quem monta o que o formulário de lançar recebe (a etapa, o processo, o último
 * lançamento). Funções puras: a tela e o fluxo reutilizável usam as mesmas.
 */

/** O planejamento com o "hoje" da fazenda (o da lista; sem ele, o do aparelho). @param {any} processo */
export const comHoje = (processo) => ({ ...processo, hoje: processo?.hoje || hojeNoFuso(null) || "" });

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

/** Lançar uma etapa pendente do planejamento. @param {any} item (uma linha de `agruparEtapasPendentes`) */
export const lancamentoDoPlanejamento = (item) => ({
  tipo: "lancar",
  origem: "planejamento",
  chave: `lancar-${item.chave}`,
  processo: comHoje(item.processo),
  etapa: item.etapa,
  processoId: item.processo.id,
  etapaId: item.etapa.id,
  ultimo: ultimoLancamentoDaEtapa(item.etapa),
});

/** Lançar sem planejamento: pasto + tipo escolhidos. @param {{ area: any, tipo: any }} escolha @param {any[]} avulsos */
export const lancamentoSemPlanejamento = ({ area, tipo }, avulsos) => ({
  tipo: "lancar",
  origem: "avulsa",
  chave: `avulsa-${area.id}-${tipo.id}-${Date.now()}`,
  processo: { area_nome: area.nome, hoje: hojeNoFuso(null) || "", area_trabalhada_ha: null },
  etapa: etapaAvulsa(tipo),
  areaId: String(area.id),
  tipoId: String(tipo.id),
  ultimo: ultimoAvulsoDoPastoETipo(avulsos, String(area.id), String(tipo.id)),
});

/** Editar um lançamento da lista (planejamento ou sem planejamento). @param {any} item @param {any[]} tipos */
export const lancamentoDeEdicao = (item, tipos) => {
  if (item.origem === "planejamento") {
    return {
      tipo: "editar",
      origem: "planejamento",
      chave: `editar-${item.chave}`,
      processo: comHoje(item.processo),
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
    processo: { area_nome: item.area_nome, hoje: hojeNoFuso(null) || "", area_trabalhada_ha: null },
    etapa: etapaAvulsa(tipo),
    apontamento: item.apontamento,
    apontamentoId: item.id,
  };
};
