/**
 * As entradas de animais, uma linha por entrada, com cabeças, peso e valor da compra (D-PROD-842). SOMENTE LEITURA do cadastro
 * da entrada. O nascimento também cria uma origem na mesma tabela: é manejo, e fica de fora. A excluída também.
 */
import { Prisma } from '@prisma/client';

import { DIVISOR_ARROBA_PADRAO, TIPOS_DE_ENTRADA } from './compraDaEntrada.js';

/**
 * `evento`: o acontecimento que ela gravou no livro do rebanho; nulo na que veio de antes do livro. As contas de peso são as da
 * tela da entrada: o do cabeçalho ou, sem ele, a soma das linhas, só quando todas têm peso. Paga-se pelo peso da origem.
 * @param {any} tx
 * @param {{ clienteId: string, empresaId: string, de?: string|null, ate?: string|null, eventos?: string[]|null, limite: number, com_extras?: boolean }} pedido
 * @returns {Promise<any[]>}
 */
export const entradasDeAnimais = (tx, { clienteId, empresaId, de = null, ate = null, eventos = null, limite, com_extras = false }) => {
  const onde = Prisma.join([
    Prisma.sql`x.cliente_id = ${clienteId} AND x.empresa_id = ${empresaId} AND x.excluido_em IS NULL AND x.nascimento_evento_id IS NULL AND x.data_entrada IS NOT NULL`,
    ...(de ? [Prisma.sql`x.data_entrada >= ${de}::date`] : []),
    ...(ate ? [Prisma.sql`x.data_entrada <= ${ate}::date`] : []),
    ...(eventos ? [Prisma.sql`e.id = ANY(${eventos}::text[])`] : []),
  ], ' AND ');
  return tx.$queryRaw`
    SELECT x.id, e.id AS evento, x.data_entrada AS data, x.numero_entrada AS numero, l.cabecas, l.categorias,
           CASE WHEN x.tipo = ANY(${[...TIPOS_DE_ENTRADA]}::text[]) THEN x.tipo ELSE 'Outros' END AS motivo,
           NULLIF(COALESCE(f.nome, x.fornecedor_nome), '') AS fornecedor, NULLIF(x.cidade_origem, '') AS cidade, NULLIF(x.estado_origem, '') AS estado,
           COALESCE(a.nome, x.area_destino_nome) AS pasto, COALESCE(a.setor_nome, x.setor_nome) AS setor,
           p.origem AS peso_pago, p.chegada AS peso_chegada, p.pesado - p.chegada AS quebra, p.origem / COALESCE(NULLIF(x.divisor_arroba, 0), ${DIVISOR_ARROBA_PADRAO}::numeric) AS arrobas,
           x.valor_total_compra AS valor, x.valor_frete AS frete, x.valor_comissao AS comissao, x.valor_outras_despesas AS outras,
           x.valor_total_compra + COALESCE(x.valor_frete, 0) + COALESCE(x.valor_comissao, 0) + COALESCE(x.valor_outras_despesas, 0) AS custo${com_extras ? Prisma.sql`, x.extras` : Prisma.empty}
    FROM "CADANIMAIS" x
    JOIN LATERAL (
      SELECT SUM(i.cabecas)::int AS cabecas, STRING_AGG(DISTINCT COALESCE(NULLIF(i.categoria_manejo_nome, ''), i.categoria), ', ') AS categorias,
             CASE WHEN COUNT(i.peso_medio_kg) = COUNT(*) THEN SUM(i.peso_medio_kg * i.cabecas) END AS chegada,
             CASE WHEN COUNT(i.peso_origem_medio_kg) = COUNT(*) THEN SUM(i.peso_origem_medio_kg * i.cabecas) END AS origem
      FROM "CADANIMAISLINHA" i WHERE i.cliente_id = x.cliente_id AND i.entrada_id = x.id
    ) l ON true
    CROSS JOIN LATERAL (
      SELECT COALESCE(x.peso_chegada_total_kg, l.chegada) AS chegada, COALESCE(x.peso_origem_total_kg, l.origem) AS pesado, COALESCE(x.peso_origem_total_kg, l.origem, x.peso_chegada_total_kg, l.chegada) AS origem
    ) p
    LEFT JOIN "EventoRebanho" e ON e.cliente_id = x.cliente_id AND e.empresa_id = x.empresa_id AND e.tipo = 'ENTRADA' AND e.situacao = 'ativo' AND e.dados->>'lote_id' = x.id
    LEFT JOIN "AreaPastagem" a ON a.cliente_id = x.cliente_id AND a.id = x.area_destino_id
    LEFT JOIN "Fornecedor" f ON f.cliente_id = x.cliente_id AND f.id = x.fornecedor_id
    WHERE ${onde}
    ORDER BY x.data_entrada, x.numero_entrada, x.id
    LIMIT ${limite}`;
};
