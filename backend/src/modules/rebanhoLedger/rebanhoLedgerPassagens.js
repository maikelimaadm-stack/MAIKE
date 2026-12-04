/**
 * D-PROD-440 (cocho, fatia 4) — o que as PASSAGENS do cocho leem da linha do tempo do rebanho, e a anotação da mistura
 * de fator no fato.
 *
 * As passagens (`suplementacaoEventos/passagensCocho.js`) são reconstruídas pela linha do tempo das partidas do
 * rebanho nas posições do pasto do cocho. A leitura das partidas mora aqui, no motor do rebanho (gate `rebanho-ssot`:
 * só o motor fala das tabelas de partidas e pesos). Nada aqui escreve partida, peso ou posição.
 */

import { Prisma } from '@prisma/client';

import { comoData, diaDoBanco } from './rebanhoLedgerNucleo.js';

/**
 * Saldo de cada posição no FIM do dia (partidas ativas até o dia, inclusive). Posição sem partida → ausente (0).
 * @param {any} tx @param {string} clienteId @param {string[]} posicaoIds @param {string} dia
 * @returns {Promise<Map<string, number>>}
 */
export const saldosNoFimDoDia = async (tx, clienteId, posicaoIds, dia) => {
  const ids = [...new Set(posicaoIds.filter(Boolean))];
  if (!ids.length) return new Map();
  const linhas = /** @type {Array<{posicao_id: string, s: number}>} */ (await tx.$queryRaw`
    SELECT posicao_id, COALESCE(SUM(delta), 0)::int AS s FROM "PartidaRebanho"
     WHERE cliente_id = ${clienteId} AND posicao_id = ANY(${ids}::text[]) AND ativa AND data_operacional <= ${comoData(dia)}::date
     GROUP BY posicao_id`);
  return new Map(linhas.map((l) => [l.posicao_id, l.s]));
};

/**
 * Posições que têm alguma partida (ativa ou não) — as conhecidas da linha do tempo.
 * @param {any} tx @param {string} clienteId @param {string[]} posicaoIds
 * @returns {Promise<Set<string>>}
 */
export const posicoesComPartida = async (tx, clienteId, posicaoIds) => {
  const ids = [...new Set(posicaoIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const linhas = /** @type {Array<{posicao_id: string}>} */ (await tx.$queryRaw`
    SELECT DISTINCT posicao_id FROM "PartidaRebanho" WHERE cliente_id = ${clienteId} AND posicao_id = ANY(${ids}::text[])`);
  return new Set(linhas.map((l) => l.posicao_id));
};

/**
 * Partidas ATIVAS (de fatos ativos) das posições, com dia > `depoisDe` e, se houver, dia < `antesDe`, na ordem da
 * linha do tempo (dia, registrado_em, id do fato).
 * @param {any} tx @param {string} clienteId @param {string[]} posicaoIds
 * @param {{ depoisDe: string, antesDe?: string|null }} janela
 * @returns {Promise<Array<{ evento_id: string, tipo: string, dia: string, posicao_id: string, origem_id: string, delta: number }>>}
 */
export const partidasDoPeriodo = async (tx, clienteId, posicaoIds, { depoisDe, antesDe = null }) => {
  const ids = [...new Set(posicaoIds.filter(Boolean))];
  if (!ids.length) return [];
  const ate = antesDe ? Prisma.sql`AND x.data_operacional < ${comoData(antesDe)}::date` : Prisma.empty;
  const linhas = /** @type {Array<{evento_id: string, tipo: string, dia: Date, posicao_id: string, origem_id: string, delta: number}>} */ (await tx.$queryRaw`
    SELECT x.evento_id, e.tipo, x.data_operacional AS dia, x.posicao_id, x.origem_id, x.delta
      FROM "PartidaRebanho" x JOIN "EventoRebanho" e ON e.cliente_id = x.cliente_id AND e.id = x.evento_id
     WHERE x.cliente_id = ${clienteId} AND x.posicao_id = ANY(${ids}::text[]) AND x.ativa AND e.situacao = 'ativo'
       AND x.data_operacional > ${comoData(depoisDe)}::date ${ate}
     ORDER BY x.data_operacional, e.registrado_em, e.id, x.posicao_id, x.origem_id, x.id`);
  return linhas.map((l) => ({ ...l, dia: diaDoBanco(l.dia) }));
};

/**
 * Todas as partidas ATIVAS dos fatos (inclusive fora do pasto do cocho): de onde veio quem chegou.
 * @param {any} tx @param {string} clienteId @param {string[]} eventoIds
 * @returns {Promise<Array<{ evento_id: string, posicao_id: string, origem_id: string, delta: number }>>}
 */
export const partidasDosEventos = async (tx, clienteId, eventoIds) => {
  const ids = [...new Set(eventoIds.filter(Boolean))];
  if (!ids.length) return [];
  return /** @type {Promise<Array<{ evento_id: string, posicao_id: string, origem_id: string, delta: number }>>} */ (tx.$queryRaw`
    SELECT evento_id, posicao_id, origem_id, delta FROM "PartidaRebanho"
     WHERE cliente_id = ${clienteId} AND evento_id = ANY(${ids}::text[]) AND ativa
     ORDER BY evento_id, posicao_id, origem_id, id`);
};

/**
 * O fato do rebanho, com as posições das partidas dele (ativas ou não) e as áreas delas.
 * @param {any} tx @param {string} clienteId @param {string} eventoId
 * @returns {Promise<{ evento: any, posicaoIds: string[], areaIds: string[] } | null>}
 */
export const fatoComAreas = async (tx, clienteId, eventoId) => {
  const evento = await tx.eventoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: eventoId } } });
  if (!evento) return null;
  const linhas = /** @type {Array<{posicao_id: string, area_id: string|null}>} */ (await tx.$queryRaw`
    SELECT DISTINCT x.posicao_id, p.area_id FROM "PartidaRebanho" x
      LEFT JOIN "PosicaoRebanho" p ON p.cliente_id = x.cliente_id AND p.id = x.posicao_id
     WHERE x.cliente_id = ${clienteId} AND x.evento_id = ${eventoId}`);
  return {
    evento,
    posicaoIds: [...new Set(linhas.map((l) => l.posicao_id))].sort(),
    areaIds: [...new Set(linhas.map((l) => l.area_id).filter(Boolean))].sort(),
  };
};

/**
 * Anota no fato (`EventoRebanho.dados.fatores_misturados`) a mistura de fator de um grupo de destino: a primeira
 * anotação do grupo guarda o `antes`; as seguintes do mesmo fato só trocam o `depois`. O cancelamento desfaz por ela.
 * @param {any} tx @param {string} clienteId @param {string} eventoId
 * @param {{ posicao_id: string, antes: number|null, depois: number|null }} item
 */
export const anotarFatorMisturado = async (tx, clienteId, eventoId, item) => {
  const evento = await tx.eventoRebanho.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: eventoId } }, select: { dados: true } });
  if (!evento) return;
  const dados = evento.dados && typeof evento.dados === 'object' && !Array.isArray(evento.dados) ? evento.dados : {};
  const lista = Array.isArray(dados.fatores_misturados) ? dados.fatores_misturados.map((f) => ({ ...f })) : [];
  const existente = lista.find((f) => f?.posicao_id === item.posicao_id);
  if (existente) existente.depois = item.depois;
  else lista.push({ posicao_id: item.posicao_id, antes: item.antes, depois: item.depois });
  await tx.eventoRebanho.update({ where: { cliente_id_id: { cliente_id: clienteId, id: eventoId } }, data: { dados: { ...dados, fatores_misturados: lista } } });
};
