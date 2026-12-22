/** D-PROD-756 — quanto cada canal, empresa e pessoa gastou: o uso da IA (trilha) e as mensagens que saíram (envios). Só quem administra lê. */
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { exigirAdminTenant } from '../../shared/auth/exigirAdminTenant.js';
import { ACAO_USO, ENTIDADE_USO } from '../assistente/assistenteCusto.js';

/** @param {any} contexto @param {number} dias */
export const custosPorCanal = async (contexto, dias) => {
  const { clienteId } = exigirAuthContext(contexto?.auth);
  await exigirAdminTenant(contexto);
  const desde = new Date(Date.now() - dias * 86_400_000);
  const prisma = getPrismaClient();
  const [ia, mensagens] = await Promise.all([
    prisma.$queryRaw`
      SELECT CASE WHEN "origem" = 'whatsapp' THEN 'whatsapp' ELSE 'app' END AS canal, "dados_novos"->>'empresa_id' AS empresa_id, "usuario_id",
             COUNT(*)::int AS pedidos, COALESCE(SUM(("dados_novos"->>'custo_usd')::numeric), 0)::float8 AS custo_usd
      FROM "AuditLog" WHERE "cliente_id" = ${clienteId} AND "entidade" = ${ENTIDADE_USO} AND "acao" = ${ACAO_USO} AND "createdAt" >= ${desde}
      GROUP BY 1, 2, 3 ORDER BY 5 DESC`,
    prisma.$queryRaw`
      SELECT e."canal", e."empresa_id", v."usuario_id", COUNT(*)::int AS mensagens, COUNT(*) FILTER (WHERE e."cobrada")::int AS cobradas
      FROM "EnvioCanal" e JOIN "VinculoCanal" v ON v."cliente_id" = e."cliente_id" AND v."id" = e."vinculo_id"
      WHERE e."cliente_id" = ${clienteId} AND e."createdAt" >= ${desde} AND e."modo" <> 'simulado' AND e."id_externo" IS NOT NULL
      GROUP BY 1, 2, 3 ORDER BY 4 DESC`,
  ]);
  return { desde: desde.toISOString(), ia, mensagens };
};
