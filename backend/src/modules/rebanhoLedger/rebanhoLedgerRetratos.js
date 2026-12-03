/**
 * Rebanho por pasto × categoria, etapa 5 (D-PROD-412) — RETRATOS do rebanho para os outros módulos (só leitura).
 *
 *  - `origensDasPosicoesNaData`: o saldo por ORIGEM (entrada de animais) de cada grupo numa data (fim do dia), das
 *    partidas ativas. Sanidade, manejo técnico e suplementação gravam esse retrato no documento (`origens[]`), para o
 *    rastreio por procedência.
 *  - `cabecasNoPeriodo`: cabeças × dias de cada grupo num período (`GET /rebanho/periodo`). O fechamento do consumo do
 *    cocho reparte o consumo por essas cabeças-dia, em vez do cadastro de entrada congelado.
 *
 * Fica dentro do motor (rebanhoLedger/) porque lê as partidas por SQL (gate:rebanho-ssot).
 */

import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { compararOrigens } from './proporcional.js';
import { dataOperacionalValida, diaDoBanco, pesoNum } from './rebanhoLedgerNucleo.js';

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Período máximo da consulta de cabeças-dia (um ano e um dia). */
export const PERIODO_MAXIMO_DIAS = 367;
/** Grupos por consulta de cabeças-dia. */
export const GRUPOS_MAXIMOS = 200;

/**
 * @typedef {{ origem_id: string, cabecas: number }} RetratoDaOrigem
 */

/**
 * Saldo por origem (> 0) de cada grupo, no fim do dia `data` (ou hoje, com todas as partidas ativas, sem data).
 * Na ordem de desempate do proporcional (a entrada mais antiga primeiro).
 * @param {any} tx
 * @param {string} clienteId
 * @param {string[]} posicaoIds
 * @param {string|null} data AAAA-MM-DD ou null
 * @returns {Promise<Map<string, RetratoDaOrigem[]>>}
 */
export const origensDasPosicoesNaData = async (tx, clienteId, posicaoIds, data) => {
  const ids = [...new Set(posicaoIds.filter((id) => typeof id === 'string' && id))].sort();
  /** @type {Map<string, Array<RetratoDaOrigem & {data_entrada: Date|null, numero_entrada: string|null}>>} */
  const porPosicao = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return /** @type {any} */ (porPosicao);
  const dia = typeof data === 'string' && DIA.test(data) ? data : null;
  const linhas = /** @type {Array<{posicao_id: string, origem_id: string, saldo: number, data_entrada: Date|null, numero_entrada: string|null}>} */ (
    await tx.$queryRaw`
      SELECT x.posicao_id, x.origem_id, SUM(x.delta)::int AS saldo, l.data_entrada, l.numero_entrada
        FROM "PartidaRebanho" x
        LEFT JOIN "CADANIMAIS" l ON l.cliente_id = x.cliente_id AND l.id = x.origem_id
       WHERE x.cliente_id = ${clienteId} AND x.posicao_id = ANY(${ids}::text[]) AND x.ativa
         ${dia ? Prisma.sql`AND x.data_operacional <= ${dia}::date` : Prisma.empty}
       GROUP BY x.posicao_id, x.origem_id, l.data_entrada, l.numero_entrada
      HAVING SUM(x.delta) > 0`
  );
  for (const l of linhas) {
    porPosicao.get(l.posicao_id)?.push({ origem_id: l.origem_id, cabecas: l.saldo, data_entrada: l.data_entrada, numero_entrada: l.numero_entrada });
  }
  /** @type {Map<string, RetratoDaOrigem[]>} */
  const saida = new Map();
  for (const [id, lista] of porPosicao) {
    lista.sort((a, b) => compararOrigens(
      { origem_id: a.origem_id, saldo: a.cabecas, data_entrada: a.data_entrada ? diaDoBanco(a.data_entrada) : null, numero_entrada: a.numero_entrada },
      { origem_id: b.origem_id, saldo: b.cabecas, data_entrada: b.data_entrada ? diaDoBanco(b.data_entrada) : null, numero_entrada: b.numero_entrada },
    ));
    saida.set(id, lista.map((o) => ({ origem_id: o.origem_id, cabecas: o.cabecas })));
  }
  return saida;
};

/** @param {string} mensagem @param {string} campo */
const invalido = (mensagem, campo) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field: campo } });

/** Dias entre dois AAAA-MM-DD (fim − início). */
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000);

/**
 * `GET /rebanho/periodo` — cabeças-dia de cada grupo no período [de, ate): para cada dia do período, o saldo do grupo
 * no fim do dia (partidas ativas); `cabecas_dia` = a soma, `dias_ativos` = os dias com cabeças, `cabecas_inicio` = o
 * saldo no fim do dia `de`, `peso_medio_kg` = o último peso do grupo até o dia `de`. Grupo de outra fazenda ou que não
 * existe (documento antigo) não aparece. Sem o rebanho ativo na fazenda: lista vazia.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresa_id: string, de: string, ate: string, posicao_ids: string }} query
 */
export const cabecasNoPeriodo = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  const { empresa_id: empresaId, de, ate } = query;
  if (!DIA.test(String(de ?? '')) || !dataOperacionalValida(de)) throw invalido('de deve ser AAAA-MM-DD de calendário real', 'de');
  if (!DIA.test(String(ate ?? '')) || !dataOperacionalValida(ate)) throw invalido('ate deve ser AAAA-MM-DD de calendário real', 'ate');
  const dias = diasEntre(de, ate);
  if (dias < 1) throw invalido('o fim do período deve ser depois do início', 'ate');
  if (dias > PERIODO_MAXIMO_DIAS) throw invalido(`o período passa de ${PERIODO_MAXIMO_DIAS} dias`, 'ate');
  const ids = [...new Set(String(query.posicao_ids ?? '').split(',').map((s) => s.trim()).filter(Boolean))].sort();
  if (ids.length > GRUPOS_MAXIMOS) throw invalido(`no máximo ${GRUPOS_MAXIMOS} grupos por consulta`, 'posicao_ids');
  if (!ids.length) return { de, ate, posicoes: [] };
  const prisma = getPrismaClient();
  const linhas = /** @type {Array<{posicao_id: string, area_id: string, cabecas_dia: number, dias_ativos: number, cabecas_inicio: number, peso: any}>} */ (
    await prisma.$queryRaw`
      WITH dias AS (
        SELECT gs::date AS dia FROM generate_series(${de}::date, ${ate}::date - 1, interval '1 day') gs
      ), saldos AS (
        SELECT p.id AS posicao_id, d.dia,
               COALESCE((SELECT SUM(x.delta) FROM "PartidaRebanho" x
                          WHERE x.cliente_id = p.cliente_id AND x.posicao_id = p.id AND x.ativa AND x.data_operacional <= d.dia), 0)::int AS saldo
          FROM "PosicaoRebanho" p CROSS JOIN dias d
         WHERE p.cliente_id = ${auth.clienteId} AND p.empresa_id = ${empresaId} AND p.id = ANY(${ids}::text[])
      )
      SELECT p.id AS posicao_id, p.area_id,
             COALESCE(SUM(GREATEST(s.saldo, 0)), 0)::int AS cabecas_dia,
             (COUNT(*) FILTER (WHERE s.saldo > 0))::int AS dias_ativos,
             COALESCE(MAX(s.saldo) FILTER (WHERE s.dia = ${de}::date), 0)::int AS cabecas_inicio,
             (SELECT w.peso_medio_kg FROM "PesoRebanho" w WHERE w.cliente_id = p.cliente_id AND w.posicao_id = p.id AND w.ativa AND w.data_operacional <= ${de}::date
               ORDER BY w.data_operacional DESC, w."createdAt" DESC, w.id DESC LIMIT 1) AS peso
        FROM "PosicaoRebanho" p
        JOIN saldos s ON s.posicao_id = p.id
       WHERE p.cliente_id = ${auth.clienteId}
       GROUP BY p.id, p.area_id, p.cliente_id
       ORDER BY p.id`
  );
  return {
    de,
    ate,
    posicoes: linhas.map((l) => ({
      posicao_id: l.posicao_id,
      area_id: l.area_id,
      cabecas_dia: l.cabecas_dia,
      dias_ativos: l.dias_ativos,
      cabecas_inicio: l.cabecas_inicio,
      peso_medio_kg: pesoNum(l.peso),
    })),
  };
};
