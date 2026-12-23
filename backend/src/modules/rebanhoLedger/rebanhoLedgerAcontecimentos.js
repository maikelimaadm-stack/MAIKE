/**
 * O que aconteceu com o rebanho, uma linha por acontecimento e grupo (D-PROD-808): morte, abate, nascimento, pesagem,
 * mudança de categoria, transferência, entrada. SOMENTE LEITURA do livro. As partidas de um grupo vêm separadas por origem
 * das cabeças; aqui elas se juntam, para "morreram 5" ser uma linha só. A pesagem não mexe em cabeças e vem do peso medido.
 */
import { Prisma } from '@prisma/client';

/**
 * @param {any} tx
 * @param {{ clienteId: string, empresaId: string, de?: string|null, ate?: string|null, eventos?: string[]|null, limite: number }} pedido
 * @returns {Promise<Array<{ evento: string, grupo: string, data: Date, tipo: string, cabecas: number|null, peso: any, pasto: string|null, setor: string|null, categoria: string|null, categoria_oficial: string|null, sexo: string|null, causa: string|null, destino: string|null }>>}
 */
export const acontecimentosDoRebanho = (tx, { clienteId, empresaId, de = null, ate = null, eventos = null, limite }) => {
  const recorte = Prisma.join([
    Prisma.sql`x.cliente_id = ${clienteId} AND x.empresa_id = ${empresaId} AND x.ativa`,
    ...(de ? [Prisma.sql`x.data_operacional >= ${de}::date`] : []),
    ...(ate ? [Prisma.sql`x.data_operacional <= ${ate}::date`] : []),
    ...(eventos ? [Prisma.sql`x.evento_id = ANY(${eventos}::text[])`] : []),
  ], ' AND ');
  const daLinha = (/** @type {string} */ campo) => Prisma.sql`(
      SELECT string_agg(DISTINCT l->>${campo}, ', ')
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.dados->'linhas') = 'array' THEN e.dados->'linhas' ELSE '[]'::jsonb END) l
      WHERE lower(l->>'categoria') = lower(g.categoria) AND l->>${campo} <> '')`;
  return tx.$queryRaw`
    WITH cabecas AS (
      SELECT x.evento_id, x.posicao_id, SUM(x.delta)::int AS cabecas
      FROM "PartidaRebanho" x WHERE ${recorte} GROUP BY x.evento_id, x.posicao_id
    ), pesos AS (
      SELECT DISTINCT ON (x.evento_id, x.posicao_id) x.evento_id, x.posicao_id, x.peso_medio_kg
      FROM "PesoRebanho" x WHERE ${recorte} ORDER BY x.evento_id, x.posicao_id, x."createdAt" DESC
    )
    SELECT e.id AS evento, g.id AS grupo, e.data_operacional AS data, e.tipo, c.cabecas, w.peso_medio_kg AS peso,
           a.nome AS pasto, a.setor_nome AS setor, g.categoria_manejo_nome AS categoria, g.categoria AS categoria_oficial, g.sexo,
           CASE WHEN e.tipo = 'MORTE' THEN ${daLinha('causa_morte')} END AS causa,
           CASE WHEN e.tipo = 'ABATE' THEN ${daLinha('destino')} END AS destino
    FROM cabecas c
    FULL JOIN pesos w ON w.evento_id = c.evento_id AND w.posicao_id = c.posicao_id
    JOIN "EventoRebanho" e ON e.cliente_id = ${clienteId} AND e.empresa_id = ${empresaId} AND e.id = COALESCE(c.evento_id, w.evento_id)
    JOIN "PosicaoRebanho" g ON g.cliente_id = ${clienteId} AND g.empresa_id = ${empresaId} AND g.id = COALESCE(c.posicao_id, w.posicao_id)
    LEFT JOIN "AreaPastagem" a ON a.cliente_id = ${clienteId} AND a.id = g.area_id
    WHERE e.situacao = 'ativo' AND (COALESCE(c.cabecas, 0) <> 0 OR e.tipo = 'PESAGEM')
    ORDER BY e.data_operacional, e.registrado_em, e.id, g.id
    LIMIT ${limite}`;
};
