import { t } from "@/lib/i18n";
/**
 * Regras puras do lote no mapa (P1.2, D-PROD-18).
 *
 * Ficam a numeração de prévia e a área de um movimento. As decisões do manejo
 * feito pelo navegador (destino compatível, total × parcial, saldo e status da
 * origem, filhote, peso da pesagem) saíram na limpeza do código morto do
 * rebanho: o manejo é comando do servidor sobre os grupos (D-PROD-389) e o
 * cabeçalho da entrada não tem mais saldo (etapa 3C, D-PROD-413).
 *
 * Nada neste arquivo conhece provider, React, storage ou rede.
 */

/** Preview legado de numeração — criação real usa sequência no servidor (P5.1). */
export const proximoNumeroLote = (lotes) => {
  const maior = (lotes || []).reduce(
    (max, lote) => Math.max(max, parseInt(lote.numero_entrada ?? lote.numero_lote, 10) || 0),
    0
  );
  return String(maior + 1);
};

/**
 * Área de um registro de movimentação pelo ID, que é a fonte de verdade.
 *
 * O nome gravado é cópia de leitura e pode ter ficado vazio: o cliente o
 * tirava de um cache local de áreas que ainda não tinha a área recém-criada
 * (caso real: destino com id certo e `area_destino_nome: ""`).
 *
 * @param {any[]} areas áreas já carregadas
 * @param {string|null|undefined} areaId
 * @returns {object|null}
 */
export const areaPorId = (areas, areaId) =>
  (areaId && (areas || []).find((area) => area?.id === areaId)) || null;

/**
 * Nome legível da área de um movimento: o gravado; senão o da área pelo ID;
 * senão um rótulo curto com o fim do ID (nunca "-" mudo).
 *
 * @param {unknown} nomeGravado
 * @param {string|null|undefined} areaId
 * @param {any[]} areas
 * @returns {string}
 */
export const nomeDaAreaDoMovimento = (nomeGravado, areaId, areas) => {
  const gravado = String(nomeGravado ?? '').trim();
  if (gravado) return gravado;
  if (!areaId) return '';
  const nome = String(areaPorId(areas, areaId)?.nome ?? '').trim();
  return nome || t("livestock.area2", "Área …{{valor}}", { valor: String(areaId).slice(-6) });
};

