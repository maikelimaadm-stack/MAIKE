/**
 * Etapa 5 (D-PROD-412) — o rebanho que bebe num bebedouro.
 *
 * Os grupos do rebanho (pasto × categoria) vêm da MESMA fonte do mapa: o saldo do rebanho por pasto
 * (`/rebanho/posicoes`), guardado no aparelho (sem internet, vale a última cópia). Antes vinham do cadastro de entrada
 * (`Lote.area_atual_id`), que não acompanha as movimentações.
 */

import { refreshMapaCacheEntry } from './mapaCacheService';

/**
 * Grupos com cabeças da fazenda.
 * @param {string|null|undefined} empresaId
 * @returns {Promise<any[]>}
 */
export const listarGruposComCabecas = async (empresaId) => {
  if (!empresaId) return [];
  const itens = await refreshMapaCacheEntry('lotes', empresaId);
  return (Array.isArray(itens) ? itens : []).filter((g) => g?.status === 'Ativo' && Number(g?.quantidade_cabecas || 0) > 0);
};

/**
 * Grupos que bebem num bebedouro: os dos pastos ligados a ele (o pasto do grupo é `area_atual_id`).
 * @param {any[]} grupos
 * @param {string[]} areaIds
 * @returns {{ grupos: any[], cabecas: number }}
 */
export const gruposAtendidosPeloBebedouro = (grupos, areaIds) => {
  const pastos = new Set((areaIds || []).filter(Boolean));
  const atendidos = (grupos || []).filter((g) => pastos.has(g?.area_atual_id ?? g?.area_id));
  return { grupos: atendidos, cabecas: atendidos.reduce((t, g) => t + Number(g?.quantidade_cabecas || 0), 0) };
};
