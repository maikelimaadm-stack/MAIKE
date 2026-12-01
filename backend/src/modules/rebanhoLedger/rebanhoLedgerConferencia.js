/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — a CONFERÊNCIA da migração (e da volta), na mesma transação.
 *
 * Desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 3 (item 4) e plano, seção 4.2. Pacote WP-C implementa
 * (a volta, WP-E, usa a mesma conferência com `sentido: 'volta'`).
 *
 * Compara o modelo antigo com o novo, lidos do BANCO depois de gravar:
 *  - Σ cabeças no fim de cada dia por empresa, pasto, categoria e pasto × categoria;
 *  - partida a partida (mesmo evento, data, `ativa`, Σ partes = delta);
 *  - origem: nenhuma negativa em dia nenhum, conservação, contra a `linhagem` nas junções e contra as cabeças da
 *    entrada;
 *  - peso por grupo por dia (tolerância 0,0001 kg);
 *  - eventos por (tipo, situação, data) — não podem mudar;
 *  - `Lote` antigas sem alteração.
 * Até 200 diferenças no relatório. Quem chama recusa com 409 REBANHO_MIGRACAO_DIVERGENTE (ou REBANHO_VOLTA_DIVERGENTE)
 * quando `diferencas` não está vazia.
 */

/**
 * @typedef {{ dia: string, empresa: number, por_area: Record<string, number>, por_categoria: Record<string, number>, por_area_categoria: Record<string, number> }} TotalDoDia
 * @typedef {{ totais: {antes: TotalDoDia[], depois: TotalDoDia[]}, diferencas: Array<Record<string, unknown>>, avisos: Array<Record<string, unknown>> }} ResultadoDaConferencia
 */

/**
 * @param {import('@prisma/client').Prisma.TransactionClient | any} tx
 * @param {{ clienteId: string, empresaId: string, migracaoId?: string|null, antes: any, reconstrucao?: any, sentido?: 'migracao'|'volta', limite?: number }} p
 *   `antes` = o instantâneo lido antes de gravar (o modelo antigo); `reconstrucao` = o resultado de `reconstruir`
 * @returns {Promise<ResultadoDaConferencia>}
 */
export const conferir = async (tx, p) => {
  throw Object.assign(new Error('modelo pasto × categoria: conferir ainda não implementado (etapa 3A)'), {
    codigo: 'NAO_IMPLEMENTADO',
    detalhes: { empresa_id: p?.empresaId ?? null, transacao: Boolean(tx) },
  });
};
