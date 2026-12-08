/**
 * D-PROD-465 — a CAPACIDADE DE SUPORTE de cada pasto, pelos dados DELE (módulo puro).
 *
 * A conta é a da Embrapa (capacidade de suporte = taxa de acúmulo × eficiência de pastejo ÷ consumo por UA):
 *
 *   capacidade (UA/ha) = crescimento medido no pasto (kg MS/ha/dia) × 50% de aproveitamento ÷ 10 kg MS por UA por dia
 *   capacidade (UA)    = capacidade (UA/ha) × hectares
 *
 *  - O crescimento é o MEDIDO NO PRÓPRIO PASTO (`crescimentosMedidos`: duas medições dele, de 7 a 60 dias uma da outra,
 *    com o que o gado comeu entre elas), dos pares que terminam nos últimos `DIAS_CAPACIDADE` dias, na média pelos
 *    dias. Os pares negativos entram na média (cortar só eles puxaria a média para cima); o resultado não fica abaixo
 *    de zero.
 *  - Os 50% são o aproveitamento do que cresce (o resto o gado pisa, perde ou seca): a Embrapa usa de 45% a 55%.
 *  - Sem crescimento medido no pasto, vale a capacidade DIGITADA no cadastro do pasto (`capacidade_maxima`, UA total).
 *  - Sem as duas, o pasto fica SEM capacidade: nada de número sugerido, que é igual para todo pasto da cultura.
 *
 * Área de infraestrutura não tem capacidade.
 */
import { diasEntre, ehDiaValido } from '@/lib/diaCivil';
import { KG_MS_POR_UA_DIA } from './unidadeAnimal';
import { DIAS_PAR_MAXIMO, DIAS_PAR_MINIMO, hectaresDoPasto } from './crescimentoDaFazenda';

/** Aproveitamento do que o capim cresce (eficiência de pastejo da Embrapa: 45% a 55%). */
export const EFICIENCIA_PASTEJO = 0.5;
/** Só os pares de medições que terminam nestes últimos dias contam (o crescimento muda com a época). */
export const DIAS_CAPACIDADE = 60;

/** @param {unknown} v @returns {number|null} */
const positivo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** A área tem forragem (não é infraestrutura)? @param {any} area */
export const ehPasto = (area) => Boolean(area) && String(area?.tipo_cultura ?? '').trim().toLowerCase() !== 'infraestrutura';

/**
 * O crescimento recente medido NO PRÓPRIO pasto: a média, pelos dias, dos pares do pasto que terminam nos últimos
 * `DIAS_CAPACIDADE` dias. Sem par → null.
 * @param {{ areaId: unknown, medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[], hoje: string }} p
 * @returns {{ kgMsHaDia: number, pares: number, dias: number, ate: string } | null}
 */
export const crescimentoDoPasto = ({ areaId, medidos = [], hoje }) => {
  if (areaId === null || areaId === undefined || !ehDiaValido(hoje)) return null;
  let dias = 0;
  let soma = 0;
  let pares = 0;
  let ate = '';
  for (const c of Array.isArray(medidos) ? medidos : []) {
    if (String(c?.area_id) !== String(areaId)) continue;
    const idade = diasEntre(c.ate, hoje);
    if (idade === null || idade < 0 || idade > DIAS_CAPACIDADE) continue;
    const d = Number(c.dias) || 0;
    const bruto = Number(c.bruto);
    if (d <= 0 || !Number.isFinite(bruto)) continue;
    dias += d;
    soma += d * bruto;
    pares += 1;
    if (c.ate > ate) ate = c.ate;
  }
  if (!dias) return null;
  return { kgMsHaDia: Math.max(0, Math.round((soma / dias) * 10) / 10), pares, dias, ate };
};

/**
 * @typedef {{ origem: 'MEDIDO'|'CADASTRO', ua: number, uaHa: number|null, hectares: number|null,
 *   crescimentoKgHaDia: number|null, pares: number, dias: number, ate: string|null, digitada: number|null }} CapacidadeDoPasto
 */

/**
 * A capacidade do pasto: a calculada pelo crescimento medido nele; sem ela, a digitada no cadastro; sem as duas, null.
 * @param {{ area: any, medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[], hoje: string }} p
 * @returns {CapacidadeDoPasto | null}
 */
export const capacidadeDoPasto = ({ area, medidos = [], hoje }) => {
  if (!ehPasto(area)) return null;
  const hectares = hectaresDoPasto(area);
  const digitada = positivo(area?.capacidade_maxima);
  const crescimento = hectares === null ? null : crescimentoDoPasto({ areaId: area?.id, medidos, hoje });
  if (crescimento && hectares !== null) {
    const uaHa = (crescimento.kgMsHaDia * EFICIENCIA_PASTEJO) / KG_MS_POR_UA_DIA;
    return {
      origem: 'MEDIDO',
      ua: uaHa * hectares,
      uaHa,
      hectares,
      crescimentoKgHaDia: crescimento.kgMsHaDia,
      pares: crescimento.pares,
      dias: crescimento.dias,
      ate: crescimento.ate,
      digitada,
    };
  }
  if (digitada !== null) {
    return { origem: 'CADASTRO', ua: digitada, uaHa: hectares === null ? null : digitada / hectares, hectares, crescimentoKgHaDia: null, pares: 0, dias: 0, ate: null, digitada };
  }
  return null;
};

/**
 * A capacidade de cada pasto da fazenda (para o mapa e os Insights): só os pastos com capacidade entram.
 * @param {{ areas: any[], medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[], hoje: string }} p
 * @returns {Record<string, CapacidadeDoPasto>}
 */
export const capacidadesDaFazenda = ({ areas, medidos = [], hoje }) => {
  /** @type {Record<string, CapacidadeDoPasto>} */
  const porArea = {};
  if (!ehDiaValido(hoje)) return porArea;
  for (const area of Array.isArray(areas) ? areas : []) {
    if (!area?.id) continue;
    const cap = capacidadeDoPasto({ area, medidos, hoje });
    if (cap) porArea[String(area.id)] = cap;
  }
  return porArea;
};

/** O que falta para calcular a capacidade do pasto, em uma frase (para a dica e o painel). */
export const TEXTO_SEM_CAPACIDADE = `Sem medição: meça o pasto 2 vezes, de ${DIAS_PAR_MINIMO} a ${DIAS_PAR_MAXIMO} dias uma da outra, ou digite a capacidade no cadastro do pasto.`;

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
