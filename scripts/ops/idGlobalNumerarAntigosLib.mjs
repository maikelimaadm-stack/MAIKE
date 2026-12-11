/**
 * D-PROD-527 — numera os lançamentos que já existiam antes do ID Global.
 *
 * A regra é a mesma do gancho do auditService: um lançamento ganha número quando o evento de auditoria de CRIAÇÃO dele
 * existe (ACOES_DE_CRIACAO_POR_ENTIDADE). Para os antigos, o número sai do próprio AuditLog, por organização, na ordem
 * de criação (createdAt, depois id do evento para desempatar). O rastreio vem do evento: usuário e request_id; o
 * aparelho fica nulo (o cabeçalho não existia).
 *
 * Seguro:
 *   - só INSERT em "registro_global" (tabela nova) e o contador "IdGlobal" em "EntidadeCodigoSequencia";
 *   - idempotente: o que já tem número fica como está (unique [cliente_id, entidade, registro_id]);
 *   - continua depois do maior número já dado e do contador, e trava as linhas do contador na transação, então pode
 *     rodar com o app no ar sem repetir número;
 *   - no fim o contador aponta para o próximo número livre de cada organização.
 */

import { ACOES_DE_CRIACAO_POR_ENTIDADE, ENTIDADE_DA_SEQUENCIA } from '../../backend/src/modules/idGlobal/entidadesLancamento.js';

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** Os pares (entidade, ação) de criação, como lista SQL. */
export const paresDeCriacaoSql = () =>
  Object.entries(ACOES_DE_CRIACAO_POR_ENTIDADE)
    .flatMap(([entidade, acoes]) => acoes.map((acao) => `(${lit(entidade)}, ${lit(acao)})`))
    .join(', ');

const SEQ = lit(ENTIDADE_DA_SEQUENCIA);

/** 1. Trava o contador de todas as organizações (quem reservar número espera esta transação). */
export const SQL_TRAVAR_CONTADOR = `SELECT "id" FROM "EntidadeCodigoSequencia" WHERE "entidade" = ${SEQ} AND "escopo_tipo" = 'tenant' FOR UPDATE`;

/** 2. Numera os antigos, por organização, em ordem de criação. */
export const sqlNumerarAntigos = () => `
WITH eventos AS (
  SELECT DISTINCT ON (a."cliente_id", a."entidade", a."entidade_id")
         a."cliente_id", a."entidade", a."entidade_id", a."usuario_id", a."request_id", a."createdAt", a."id" AS evento_id
    FROM "AuditLog" a
   WHERE a."entidade_id" IS NOT NULL
     AND (a."entidade", a."acao") IN (${paresDeCriacaoSql()})
   ORDER BY a."cliente_id", a."entidade", a."entidade_id", a."createdAt", a."id"
),
faltando AS (
  SELECT e.* FROM eventos e
   WHERE NOT EXISTS (
     SELECT 1 FROM "registro_global" r
      WHERE r."cliente_id" = e."cliente_id" AND r."entidade" = e."entidade" AND r."registro_id" = e."entidade_id")
),
base AS (
  SELECT c."cliente_id",
         GREATEST(
           COALESCE((SELECT MAX(r."id_global") FROM "registro_global" r WHERE r."cliente_id" = c."cliente_id"), 0),
           COALESCE((SELECT s."proximo_valor" - 1 FROM "EntidadeCodigoSequencia" s
                      WHERE s."cliente_id" = c."cliente_id" AND s."entidade" = ${SEQ}
                        AND s."escopo_tipo" = 'tenant' AND s."escopo_id" = c."cliente_id"), 0)
         ) AS ultimo
    FROM (SELECT DISTINCT "cliente_id" FROM faltando) c
)
INSERT INTO "registro_global"
  ("id", "cliente_id", "id_global", "entidade", "registro_id", "usuario_id", "aparelho_id", "request_id", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text,
       f."cliente_id",
       b.ultimo + ROW_NUMBER() OVER (PARTITION BY f."cliente_id" ORDER BY f."createdAt", f.evento_id),
       f."entidade",
       f."entidade_id",
       CASE WHEN EXISTS (SELECT 1 FROM "Usuario" u WHERE u."cliente_id" = f."cliente_id" AND u."id" = f."usuario_id")
            THEN f."usuario_id" END,
       NULL,
       f."request_id",
       f."createdAt",
       CURRENT_TIMESTAMP
  FROM faltando f
  JOIN base b ON b."cliente_id" = f."cliente_id"`;

/** 3. O contador de cada organização passa a apontar para o próximo número livre. */
export const SQL_AJUSTAR_CONTADOR = `
INSERT INTO "EntidadeCodigoSequencia" ("id", "cliente_id", "entidade", "escopo_tipo", "escopo_id", "proximo_valor", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, r."cliente_id", ${SEQ}, 'tenant', r."cliente_id", MAX(r."id_global") + 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM "registro_global" r
 GROUP BY r."cliente_id"
ON CONFLICT ("cliente_id", "entidade", "escopo_tipo", "escopo_id")
DO UPDATE SET "proximo_valor" = GREATEST("EntidadeCodigoSequencia"."proximo_valor", EXCLUDED."proximo_valor"),
              "updatedAt" = CURRENT_TIMESTAMP`;

/** O script inteiro, numa transação, para o SQL Editor. */
export const sqlCompleto = () => ['BEGIN;', `${SQL_TRAVAR_CONTADOR};`, `${sqlNumerarAntigos()};`, `${SQL_AJUSTAR_CONTADOR};`, 'COMMIT;'].join('\n');

/**
 * Roda numa transação. Devolve quantos lançamentos ganharam número.
 * @param {import('@prisma/client').PrismaClient} prisma
 * @returns {Promise<number>}
 */
export const numerarLancamentosAntigos = (prisma) =>
  prisma.$transaction(async (tx) => {
    await tx.$queryRawUnsafe(SQL_TRAVAR_CONTADOR);
    const numerados = await tx.$executeRawUnsafe(sqlNumerarAntigos());
    await tx.$executeRawUnsafe(SQL_AJUSTAR_CONTADOR);
    return Number(numerados);
  });
