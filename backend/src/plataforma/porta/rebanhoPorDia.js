/**
 * Fonte calculada: quanto o rebanho mudou em cada dia, por categoria. A soma vem pronta do banco e a transferência entre
 * pastos se anula no próprio dia: a média do rebanho não precisa ler o livro inteiro, e não para de responder quando ele
 * cresce.
 */
import { Prisma } from '@prisma/client';

/** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
export const lerRebanhoPorDia = async ({ tx, clienteId, empresaId, periodo, limite }) => {
  const de = periodo?.de ? Prisma.sql`AND p.data_operacional >= ${periodo.de}::date` : Prisma.empty;
  const ate = periodo?.ate ? Prisma.sql`AND p.data_operacional <= ${periodo.ate}::date` : Prisma.empty;
  return tx.$queryRaw`
    SELECT p.data_operacional AS data, g.categoria AS categoria_oficial, SUM(p.delta)::int AS cabecas
    FROM "PartidaRebanho" p
    JOIN "EventoRebanho" e ON e.cliente_id = p.cliente_id AND e.empresa_id = p.empresa_id AND e.id = p.evento_id
    JOIN "PosicaoRebanho" g ON g.cliente_id = p.cliente_id AND g.empresa_id = p.empresa_id AND g.id = p.posicao_id
    WHERE p.cliente_id = ${clienteId} AND p.empresa_id = ${empresaId} AND p.ativa AND e.situacao = 'ativo' ${de} ${ate}
    GROUP BY p.data_operacional, g.categoria
    HAVING SUM(p.delta) <> 0
    ORDER BY p.data_operacional, g.categoria
    LIMIT ${limite}`;
};
