/**
 * D-PROD-458 — o gado de cada pasto DIA A DIA, num módulo puro (sem React, sem rede).
 *
 * Fonte: a leitura do registro do rebanho (`GET /medicoes-forragem/ocupacao`, chave `ocupacaoPastos` do cache do mapa).
 * Por grupo do pasto: as cabeças no início da janela e as mudanças por dia, e o peso no início e as pesagens por dia.
 *
 *  - Cabeças no dia d = cabeças no início + as mudanças até d (inclusive). Como no cocho: quem ENTRA no dia d já come
 *    aqui no dia d; quem SAI no dia d não come mais aqui no dia d.
 *  - Peso no dia d = a última pesagem até d; antes da primeira, o peso do início; sem nenhuma, o peso atual do grupo.
 *  - UA no dia d = Σ UA dos grupos (cabeças × UA por cabeça pela regra da fazenda).
 *  - Consumo do pasto num período (d1, d2] = Σ UA de cada dia × 10 kg MS ÷ hectares (kg MS/ha).
 *
 * Grupo sem como medir a UA (sem peso e sem categoria que diga) conta em `semUa`: o consumo fica por baixo, e quem usa
 * a conta decide se ela vale.
 */
import { diasEntre, ehDiaValido, somarDias } from '@/lib/diaCivil';
import { KG_MS_POR_UA_DIA, REGRA_UA_PESO, uaDoGrupo } from './unidadeAnimal';

/**
 * @typedef {{ id: string, area_id: string, categoria_manejo_id?: string|null, peso_atual?: number|null,
 *   cabecas_inicio?: number, peso_inicio?: number|null, mudancas?: Array<{ dia: string, delta: number }>,
 *   pesos?: Array<{ dia: string, peso: number }> }} GrupoNoTempo
 */

/** @param {unknown} v @returns {number|null} */
const positivo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Os grupos que passaram pelo pasto (a leitura vem da fazenda inteira).
 * @param {GrupoNoTempo[]|null|undefined} ocupacao @param {unknown} areaId
 * @returns {GrupoNoTempo[]}
 */
export const gruposDoPasto = (ocupacao, areaId) =>
  (Array.isArray(ocupacao) ? ocupacao : []).filter((g) => g && areaId != null && String(g.area_id) === String(areaId));

/**
 * Cabeças do grupo no dia.
 * @param {GrupoNoTempo} grupo @param {string} dia
 */
export const cabecasNoDia = (grupo, dia) => {
  let cab = Number(grupo?.cabecas_inicio) || 0;
  for (const m of Array.isArray(grupo?.mudancas) ? grupo.mudancas : []) {
    if (m && String(m.dia) <= dia) cab += Number(m.delta) || 0;
  }
  return Math.max(0, cab);
};

/**
 * Peso médio do grupo no dia (kg), ou null.
 * @param {GrupoNoTempo} grupo @param {string} dia
 */
export const pesoNoDia = (grupo, dia) => {
  const pesos = (Array.isArray(grupo?.pesos) ? grupo.pesos : []).filter((p) => p && positivo(p.peso) !== null);
  let ultimo = null;
  for (const p of pesos) if (String(p.dia) <= dia && (ultimo === null || String(p.dia) >= String(ultimo.dia))) ultimo = p;
  if (ultimo) return Number(ultimo.peso);
  const inicio = positivo(grupo?.peso_inicio);
  if (inicio !== null) return inicio;
  if (pesos.length) return Number([...pesos].sort((a, b) => String(a.dia).localeCompare(String(b.dia)))[0].peso);
  return positivo(grupo?.peso_atual);
};

/**
 * O gado do pasto no dia: cabeças, UA e as cabeças sem como medir a UA.
 * @param {GrupoNoTempo[]} grupos do pasto @param {string} dia
 * @param {import('./unidadeAnimal').RegraUa} [regra]
 * @returns {{ cabecas: number, ua: number, semUa: number }}
 */
export const gadoNoDia = (grupos, dia, regra = REGRA_UA_PESO) => {
  let cabecas = 0;
  let ua = 0;
  let semUa = 0;
  for (const g of Array.isArray(grupos) ? grupos : []) {
    const cab = cabecasNoDia(g, dia);
    if (cab <= 0) continue;
    cabecas += cab;
    const u = uaDoGrupo({ quantidade_cabecas: cab, peso_medio_kg: pesoNoDia(g, dia), categoria_manejo_id: g.categoria_manejo_id }, regra);
    if (u === null) semUa += cab;
    else ua += u;
  }
  return { cabecas, ua, semUa };
};

/**
 * O que o gado comeu no pasto nos dias (de, ate] (o dia `de` não entra; o dia `ate` entra).
 * @param {{ grupos: GrupoNoTempo[], de: string, ate: string, hectares: number|null, regra?: import('./unidadeAnimal').RegraUa }} p
 * @returns {{ kgMsHa: number, uaDias: number, diasComGado: number, cabecaDiasSemUa: number } | null}
 */
export const consumoNoPeriodo = ({ grupos, de, ate, hectares, regra = REGRA_UA_PESO }) => {
  const ha = positivo(hectares);
  if (ha === null || !ehDiaValido(de) || !ehDiaValido(ate)) return null;
  const total = diasEntre(de, ate);
  if (total === null || total < 0) return null;
  let uaDias = 0;
  let diasComGado = 0;
  let cabecaDiasSemUa = 0;
  for (let i = 1; i <= total; i += 1) {
    const g = gadoNoDia(grupos, somarDias(de, i), regra);
    if (g.cabecas > 0) diasComGado += 1;
    uaDias += g.ua;
    cabecaDiasSemUa += g.semUa;
  }
  return { kgMsHa: (uaDias * KG_MS_POR_UA_DIA) / ha, uaDias, diasComGado, cabecaDiasSemUa };
};
