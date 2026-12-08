/**
 * D-PROD-223 — leitura (só leitura) da ocupação dos pastos pelo ledger do rebanho,
 * para o farol de forragem estimado pelos dias de descanso. Fica no módulo do
 * ledger (D-PROD-107): só ele toca `PartidaRebanho`; os outros módulos chamam esta
 * função.
 */
import { getPrismaClient } from '../../database/prismaClient.js';
import { comoData, diaDoBanco, pesoNum } from './rebanhoLedgerNucleo.js';

/**
 * D-PROD-223 — situação de ocupação de cada pasto da fazenda pelo ledger do rebanho
 * (`PartidaRebanho` ativas, somadas por pasto e dia operacional): o saldo de cabeças
 * acumulado no fim e o ÚLTIMO dia em que o saldo ficou em zero (a saída do último
 * lote). Pasto sem nenhuma partida não aparece (nunca ocupado pelo ledger). Só
 * leitura; o tenant é o do auth_context (quem chama o confere).
 * @param {string} clienteId
 * @param {string} empresaId
 * @returns {Promise<Array<{ area_id: string, saldo: number, ultima_saida: Date|null }>>}
 */
export const ocupacaoPorPasto = (clienteId, empresaId) =>
  getPrismaClient().$queryRaw`
    WITH por_dia AS (
      SELECT p.area_id, pr.data_operacional AS dia, SUM(pr.delta)::int AS delta
        FROM "PartidaRebanho" pr
        JOIN "PosicaoRebanho" p ON p.cliente_id = pr.cliente_id AND p.empresa_id = pr.empresa_id AND p.id = pr.posicao_id
       WHERE pr.cliente_id = ${clienteId} AND pr.empresa_id = ${empresaId} AND pr.ativa = true
       GROUP BY p.area_id, pr.data_operacional
    ), saldos AS (
      SELECT area_id, dia, SUM(delta) OVER (PARTITION BY area_id ORDER BY dia) AS saldo FROM por_dia
    )
    SELECT area_id,
           ((array_agg(saldo ORDER BY dia DESC))[1])::int AS saldo,
           MAX(dia) FILTER (WHERE saldo <= 0) AS ultima_saida
      FROM saldos
     GROUP BY area_id`;

/**
 * D-PROD-458 — o gado de cada pasto DIA A DIA, para a conta da forragem (o crescimento entre duas medições e a massa
 * de hoje). Por posição (o grupo do pasto): as cabeças no início da janela (`desde`) e as mudanças por dia depois
 * dele, e o peso no início e as observações por dia. Só partidas e pesos ATIVOS. Posição sem cabeça na janela não vem.
 * Só leitura; o tenant é o do auth_context (quem chama o confere).
 * @param {string} clienteId
 * @param {string} empresaId
 * @param {string} desde AAAA-MM-DD
 * @returns {Promise<Array<{ id: string, area_id: string, categoria_manejo_id: string|null, peso_atual: number|null,
 *   cabecas_inicio: number, peso_inicio: number|null, mudancas: Array<{ dia: string, delta: number }>,
 *   pesos: Array<{ dia: string, peso: number }> }>>}
 */
export const ocupacaoDiariaDosPastos = async (clienteId, empresaId, desde) => {
  const prisma = getPrismaClient();
  const inicio = comoData(desde);
  const iniciais = /** @type {Array<{ posicao_id: string, s: number }>} */ (await prisma.$queryRaw`
    SELECT posicao_id, SUM(delta)::int AS s FROM "PartidaRebanho"
     WHERE cliente_id = ${clienteId} AND empresa_id = ${empresaId} AND ativa AND data_operacional < ${inicio}::date
     GROUP BY posicao_id HAVING SUM(delta) <> 0`);
  const depois = /** @type {Array<{ posicao_id: string, dia: Date, delta: number }>} */ (await prisma.$queryRaw`
    SELECT posicao_id, data_operacional AS dia, SUM(delta)::int AS delta FROM "PartidaRebanho"
     WHERE cliente_id = ${clienteId} AND empresa_id = ${empresaId} AND ativa AND data_operacional >= ${inicio}::date
     GROUP BY posicao_id, data_operacional HAVING SUM(delta) <> 0
     ORDER BY posicao_id, data_operacional`);
  const ids = [...new Set([...iniciais.map((l) => l.posicao_id), ...depois.map((l) => l.posicao_id)])];
  if (!ids.length) return [];
  const posicoes = await prisma.posicaoRebanho.findMany({
    where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: ids } },
    select: { id: true, area_id: true, categoria_manejo_id: true, peso_medio_kg: true },
    orderBy: { id: 'asc' },
  });
  // O peso no início: a última observação ativa antes da janela; e as da janela, a última de cada dia.
  const pesosAntes = /** @type {Array<{ posicao_id: string, peso: unknown }>} */ (await prisma.$queryRaw`
    SELECT DISTINCT ON (w.posicao_id) w.posicao_id, w.peso_medio_kg AS peso
      FROM "PesoRebanho" w JOIN "EventoRebanho" ev ON ev.cliente_id = w.cliente_id AND ev.id = w.evento_id
     WHERE w.cliente_id = ${clienteId} AND w.empresa_id = ${empresaId} AND w.posicao_id = ANY(${ids}::text[]) AND w.ativa
       AND w.peso_medio_kg IS NOT NULL AND w.data_operacional < ${inicio}::date
     ORDER BY w.posicao_id, w.data_operacional DESC, ev.registrado_em DESC, ev.id DESC, w."createdAt" DESC, w.id DESC`);
  const pesosDepois = /** @type {Array<{ posicao_id: string, dia: Date, peso: unknown }>} */ (await prisma.$queryRaw`
    SELECT DISTINCT ON (w.posicao_id, w.data_operacional) w.posicao_id, w.data_operacional AS dia, w.peso_medio_kg AS peso
      FROM "PesoRebanho" w JOIN "EventoRebanho" ev ON ev.cliente_id = w.cliente_id AND ev.id = w.evento_id
     WHERE w.cliente_id = ${clienteId} AND w.empresa_id = ${empresaId} AND w.posicao_id = ANY(${ids}::text[]) AND w.ativa
       AND w.peso_medio_kg IS NOT NULL AND w.data_operacional >= ${inicio}::date
     ORDER BY w.posicao_id, w.data_operacional, ev.registrado_em DESC, ev.id DESC, w."createdAt" DESC, w.id DESC`);
  const inicial = new Map(iniciais.map((l) => [l.posicao_id, l.s]));
  const pesoInicial = new Map(pesosAntes.map((l) => [l.posicao_id, pesoNum(l.peso)]));
  return posicoes.map((p) => ({
    id: p.id,
    area_id: p.area_id,
    categoria_manejo_id: p.categoria_manejo_id ?? null,
    peso_atual: pesoNum(p.peso_medio_kg),
    cabecas_inicio: inicial.get(p.id) ?? 0,
    peso_inicio: pesoInicial.get(p.id) ?? null,
    mudancas: depois.filter((l) => l.posicao_id === p.id).map((l) => ({ dia: diaDoBanco(l.dia), delta: l.delta })),
    pesos: pesosDepois
      .filter((l) => l.posicao_id === p.id && pesoNum(l.peso) !== null)
      .map((l) => ({ dia: diaDoBanco(l.dia), peso: /** @type {number} */ (pesoNum(l.peso)) })),
  }));
};
