/**
 * Execução de UMA regra em SQL (D-PROD-702): a parte comum a todas — filtro de fazenda, ordem pela chave, continuação e
 * limite. Cada regra (`regras/*.js`) entrega só o `WITH … x AS (…)`, com as colunas `chave` (única e estável),
 * `empresa_id`, `entidade`, `registro_id`, `motivo` (um ou mais, separados por vírgula; vazio ou nulo = está certo),
 * `esperado` e `encontrado` (JSON).
 *
 * Tudo que vem do pedido ou da sessão entra como parâmetro. O que se interpola como texto nas regras são nomes de tabela
 * e coluna, constantes do código.
 */
import { Prisma } from '@prisma/client';

/**
 * Número do JSON → texto decimal, como o resto da casa devolve quantidade e valor: o `JSON.parse` do JavaScript
 * arredondaria um decimal de 18 dígitos. Só roda nas linhas já cortadas pelo limite.
 * @param {string} coluna constante do código
 */
const numerosEmTexto = (coluna) => {
  const c = Prisma.raw(`y.${coluna}`);
  return Prisma.sql`(SELECT jsonb_object_agg(e.k, CASE WHEN jsonb_typeof(e.v) = 'number' THEN to_jsonb(e.v #>> '{}') ELSE e.v END) FROM jsonb_each(${c}) AS e(k, v)) AS ${Prisma.raw(coluna)}`;
};

/**
 * @param {any} tx transação só de leitura já aberta
 * @param {import('./catalogoRegras.js').RegraSql} regra
 * @param {{ clienteId: string, empresaId: string|null, desde: string|null, limite: number }} p
 * @returns {Promise<{ linhas: Array<{ chave: string, empresa_id: string|null, entidade: string, registro_id: string, motivo: string, esperado: any, encontrado: any }>, proximo: string|null }>}
 *   `proximo`: a chave de onde continuar, ou nulo no fim
 */
export const consultarRegra = async (tx, regra, { clienteId, empresaId, desde, limite }) => {
  const linhas = /** @type {any[]} */ (await tx.$queryRaw`${regra.consulta(clienteId)}
    SELECT y.chave, y.empresa_id, y.entidade, y.registro_id, y.motivo, ${numerosEmTexto('esperado')}, ${numerosEmTexto('encontrado')}
      FROM (
        SELECT x.chave::text AS chave, x.empresa_id::text AS empresa_id, x.entidade::text AS entidade, x.registro_id::text AS registro_id, x.motivo::text AS motivo, x.esperado, x.encontrado
          FROM x
         WHERE COALESCE(x.motivo, '') <> ''${empresaId === null ? Prisma.empty : Prisma.sql` AND x.empresa_id = ${empresaId}`}${desde === null ? Prisma.empty : Prisma.sql` AND x.chave > ${desde}`}
         ORDER BY x.chave LIMIT ${limite + 1}::int
      ) y
     ORDER BY y.chave`);
  const cortadas = linhas.slice(0, limite);
  return { linhas: cortadas, proximo: linhas.length > limite ? cortadas[cortadas.length - 1].chave : null };
};
