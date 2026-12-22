/**
 * Quanto o rebanho da fazenda mudou em cada dia, por categoria (D-PROD-734). SOMENTE LEITURA do livro: a soma sai pronta
 * do banco e a transferência entre pastos se anula no próprio dia.
 */
import { Prisma } from '@prisma/client';

/**
 * @param {any} tx @param {{ clienteId: string, empresaId: string, de?: string|null, ate?: string|null, limite: number }} pedido
 * @returns {Promise<Array<{ data: Date, categoria: string|null, cabecas: number }>>}
 */
export const mudancasPorDia = (tx, { clienteId, empresaId, de = null, ate = null, limite }) => {
  const desde = de ? Prisma.sql`AND p.data_operacional >= ${de}::date` : Prisma.empty;
  const fim = ate ? Prisma.sql`AND p.data_operacional <= ${ate}::date` : Prisma.empty;
  return tx.$queryRaw`
    SELECT p.data_operacional AS data, g.categoria, SUM(p.delta)::int AS cabecas
    FROM "PartidaRebanho" p
    JOIN "EventoRebanho" e ON e.cliente_id = p.cliente_id AND e.empresa_id = p.empresa_id AND e.id = p.evento_id
    JOIN "PosicaoRebanho" g ON g.cliente_id = p.cliente_id AND g.empresa_id = p.empresa_id AND g.id = p.posicao_id
    WHERE p.cliente_id = ${clienteId} AND p.empresa_id = ${empresaId} AND p.ativa AND e.situacao = 'ativo' ${desde} ${fim}
    GROUP BY p.data_operacional, g.categoria
    HAVING SUM(p.delta) <> 0
    ORDER BY p.data_operacional, g.categoria
    LIMIT ${limite}`;
};
