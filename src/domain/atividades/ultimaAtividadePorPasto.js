/**
 * D-PROD-561 — a última atividade lançada em cada pasto, para a aba "Atividades" do Mapa Geral: a cor do pasto e o
 * texto embaixo do nome. Puro: sem React e sem rede.
 *
 * - Até 30 dias: "recente" (verde). De 31 a 90 dias: "media" (aviso, amarelo). Mais de 90 dias ou nenhuma: "antiga"
 *   (cinza neutro).
 * - O texto: "ROÇADA · hoje", "ROÇADA · 1 dia", "ROÇADA · 12 dias" ou "Nada lançado".
 * - Entram os lançamentos do planejamento e os sem planejamento que têm pasto. O lançamento sem áreas (com centro de
 *   custo) não pinta pasto nenhum. Lançamento com data depois de hoje conta como de hoje.
 */

import { diasEntre } from "@/domain/atividades/datasPrevistasProcessoArea";
import { maisNovoPrimeiro } from "@/domain/atividades/lancarAtividadeLogica";
import { t } from "@/lib/i18n";

/** Dias até onde o pasto fica verde. */
export const DIAS_RECENTE = 30;
/** Dias até onde o pasto fica amarelo (depois, cinza). */
export const DIAS_MEDIA = 90;

/** @typedef {"recente" | "media" | "antiga"} FaixaDaAtividade */
/** @typedef {{ area_id: string, tipo_nome: string, data: string, dias: number, faixa: FaixaDaAtividade }} UltimaAtividade */

/**
 * A faixa de cor pelos dias desde a última atividade (null = nada lançado).
 * @param {number|null} dias
 * @returns {FaixaDaAtividade}
 */
export const faixaDaAtividade = (dias) => {
  if (dias === null || !Number.isFinite(dias)) return "antiga";
  if (dias <= DIAS_RECENTE) return "recente";
  if (dias <= DIAS_MEDIA) return "media";
  return "antiga";
};

/**
 * A última atividade de cada pasto (a de maior data; no mesmo dia, a lançada por último).
 * @param {any[]} historico itens de `historicoDeLancamentos` (ou qualquer lista com `area_id`, `data` e `tipo_nome`)
 * @param {string} hoje `AAAA-MM-DD` da fazenda
 * @returns {Map<string, UltimaAtividade>}
 */
export const ultimaAtividadePorPasto = (historico, hoje) => {
  /** @type {Map<string, UltimaAtividade>} */
  const porPasto = new Map();
  /** @type {Map<string, any>} */
  const maisNovos = new Map();
  for (const item of Array.isArray(historico) ? historico : []) {
    const areaId = item?.area_id === null || item?.area_id === undefined ? "" : String(item.area_id);
    const data = String(item?.data || "").slice(0, 10);
    if (!areaId || !/^\d{4}-\d{2}-\d{2}$/.test(data)) continue;
    const atual = maisNovos.get(areaId);
    if (atual && maisNovoPrimeiro(atual, item) <= 0) continue;
    maisNovos.set(areaId, item);
    const entre = hoje ? diasEntre(data, hoje) : null;
    const dias = entre === null || !Number.isFinite(entre) ? 0 : Math.max(0, entre);
    porPasto.set(areaId, { area_id: areaId, tipo_nome: String(item?.tipo_nome || "Atividade").toUpperCase(), data, dias, faixa: faixaDaAtividade(dias) });
  }
  return porPasto;
};

/**
 * O texto embaixo do nome do pasto: "ROÇADA · hoje", "ROÇADA · 12 dias" ou "Nada lançado".
 * @param {UltimaAtividade|null|undefined} ultima
 */
export const textoDaUltimaAtividade = (ultima) => {
  if (!ultima) return t("activities.nadaLancado", "Nada lançado");
  const n = ultima.dias;
  const quando = n === 0 ? t("common.hojeMinusculo", "hoje") : n === 1 ? t("activities.dia", "{{n}} dia", { n }) : t("activities.dias", "{{n}} dias", { n });
  return `${ultima.tipo_nome} · ${quando}`;
};

/**
 * A faixa do pasto no mapa (sem lançamento: "antiga", o cinza).
 * @param {Map<string, UltimaAtividade>} porPasto @param {string|number} areaId
 * @returns {FaixaDaAtividade}
 */
export const faixaDoPasto = (porPasto, areaId) => porPasto.get(String(areaId))?.faixa ?? "antiga";
