/**
 * D-PROD-458 — a CAPACIDADE do pasto, calculada pela forragem (módulo puro).
 *
 * Decisão do proprietário: a calculada vale em tudo (% da capacidade, aviso, cores da ocupação no mapa, Insights); a
 * digitada no cadastro do pasto (`capacidade_maxima`) fica só como referência, mostrada ao lado.
 *
 *   capacidade do mês (UA) = crescimento do mês (kg MS/ha/dia) × hectares ÷ 10 kg MS por UA por dia
 *
 * É a lotação em que o gado come o que o capim cresce: a massa não baixa (os dias de pastejo ficam "sem limite"). O
 * crescimento é o que vale para a cultura do pasto (o de partida misturado com o medido na fazenda,
 * `crescimentoDaFazenda.js`). Área de infraestrutura não tem capacidade.
 */
import { KG_MS_POR_UA_DIA } from './unidadeAnimal';
import { mesDoDia } from './massaDeForragem';
import { crescimentoQueVale, hectaresDoPasto } from './crescimentoDaFazenda';

/** @param {unknown} v @returns {number|null} */
const positivo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** A área tem forragem (não é infraestrutura)? @param {any} area */
export const ehPasto = (area) => Boolean(area) && String(area?.tipo_cultura ?? '').trim().toLowerCase() !== 'infraestrutura';

/**
 * A capacidade do mês, a partir do crescimento que vale.
 * @param {{ area: any, crescimentoKgHaDia: number|null }} p
 * @returns {{ ua: number, uaHa: number, hectares: number, crescimentoKgHaDia: number, digitada: number|null } | null}
 */
export const capacidadeDoMes = ({ area, crescimentoKgHaDia }) => {
  if (!ehPasto(area)) return null;
  const hectares = hectaresDoPasto(area);
  if (hectares === null || crescimentoKgHaDia === null || crescimentoKgHaDia === undefined || !Number.isFinite(Number(crescimentoKgHaDia))) return null;
  const uaHa = Math.max(0, Number(crescimentoKgHaDia)) / KG_MS_POR_UA_DIA;
  return { ua: uaHa * hectares, uaHa, hectares, crescimentoKgHaDia: Number(crescimentoKgHaDia), digitada: positivo(area?.capacidade_maxima) };
};

/**
 * A capacidade de cada pasto da fazenda no mês de `hoje` (para o mapa e os Insights).
 * @param {{ areas: any[], culturas: any[], medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[], hoje: string }} p
 * @returns {Record<string, ReturnType<typeof capacidadeDoMes> & { origem: string }>}
 */
export const capacidadesDaFazenda = ({ areas, culturas, medidos = [], hoje }) => {
  const mes = mesDoDia(hoje);
  /** @type {Record<string, any>} */
  const porArea = {};
  if (!mes) return porArea;
  const culturasPorId = new Map((Array.isArray(culturas) ? culturas : []).filter((c) => c?.id).map((c) => [String(c.id), c]));
  for (const area of Array.isArray(areas) ? areas : []) {
    if (!area?.id || !ehPasto(area)) continue;
    const cultura = (area.cultura_id && culturasPorId.get(String(area.cultura_id))) || area.cultura || null;
    const crescimento = crescimentoQueVale(cultura, mes, medidos);
    const cap = capacidadeDoMes({ area, crescimentoKgHaDia: crescimento?.kg_ms_ha_dia ?? null });
    if (cap) porArea[String(area.id)] = { ...cap, origem: crescimento?.origem ?? 'SUGESTAO' };
  }
  return porArea;
};

/**
 * Situação da lotação pela % da capacidade (as mesmas faixas de antes): até 70% "baixa", até 110% "ideal", acima
 * "superlotação".
 * @param {number|null} pct
 * @returns {'baixa'|'ideal'|'superlotacao'|null}
 */
export const faixaDaCapacidade = (pct) => {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  if (pct <= 70) return 'baixa';
  if (pct <= 110) return 'ideal';
  return 'superlotacao';
};
