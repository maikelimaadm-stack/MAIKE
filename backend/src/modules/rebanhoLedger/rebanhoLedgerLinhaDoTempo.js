/**
 * D-PROD-703 — a parte do rebanho na linha do tempo de um registro (`auditoria/linhaDoTempoService.js`). SÓ LEITURA: mora
 * aqui porque as partidas só são tocadas dentro deste módulo.
 */

import { Prisma } from '@prisma/client';

/** @typedef {{ db: any, cli: string, emp: string }} Escopo */

/** O movimento do mapa, o evento do rebanho dele e quantas cabeças entraram ou saíram de cada grupo. */
export const linhaDoTempoDoMovimento = async (/** @type {Escopo} */ e, /** @type {string} */ id) => {
  const eventos = (await e.db.eventoRebanho.findMany({ where: { cliente_id: e.cli, empresa_id: e.emp, movimentacao_id: id }, select: { id: true } })).map((/** @type {any} */ v) => String(v.id));
  return {
    ligados: eventos.map((/** @type {string} */ evento) => ({ entidade: 'EventoRebanho', id: evento })),
    fatos: [
      Prisma.sql`SELECT x."createdAt", x.id::text, 'PartidaRebanho', x.posicao_id::text, (CASE WHEN x.delta >= 0 THEN 'entrada_no_grupo' ELSE 'saida_do_grupo' END), NULL::text,
          jsonb_build_object('posicao_id', x.posicao_id, 'grupo', p.nome, 'cabecas', x.delta, 'em_vigor', x.ativa)
        FROM "PartidaRebanho" x LEFT JOIN "PosicaoRebanho" p ON p.cliente_id = x.cliente_id AND p.id = x.posicao_id
       WHERE x.cliente_id = ${e.cli} AND x.empresa_id = ${e.emp} AND x.evento_id = ANY(${eventos}::text[])`,
    ],
  };
};

/** O grupo do pasto: a trilha dele e os eventos que mudaram as cabeças. */
export const linhaDoTempoDoGrupo = async (/** @type {Escopo} */ e, /** @type {string} */ id) => ({
  ligados: /** @type {Array<{ entidade: string, id: string }>} */ ([]),
  fatos: [
    Prisma.sql`SELECT v."createdAt", v.id::text, 'EventoRebanho', v.id::text, lower(v.tipo)::text, v.registrado_por_usuario_id::text,
        jsonb_build_object('movimentacao_id', v.movimentacao_id, 'cabecas', d.cabecas, 'em_vigor', d.em_vigor)
      FROM (SELECT x.evento_id, SUM(x.delta)::int AS cabecas, bool_or(x.ativa) AS em_vigor FROM "PartidaRebanho" x
             WHERE x.cliente_id = ${e.cli} AND x.empresa_id = ${e.emp} AND x.posicao_id = ${id} GROUP BY x.evento_id) d
      JOIN "EventoRebanho" v ON v.cliente_id = ${e.cli} AND v.id = d.evento_id`,
  ],
});
