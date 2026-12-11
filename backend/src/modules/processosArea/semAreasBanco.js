/**
 * D-PROD-560 — o banco já tem a migration 20261221100000_atividades_sem_areas? (o centro de custo do lançamento avulso
 * e as leituras anuláveis da máquina entram juntos, na mesma transação, então uma coluna diz pelas duas.)
 *
 * Antes da migration aplicada, o código novo não pode dar 500: o lançamento com pasto e com horas segue igual (sem ler
 * nem gravar as colunas novas) e o "Sem áreas" e a máquina sem horas viram uma recusa clara (422). A pergunta é ao
 * catálogo do PostgreSQL (`pg_attribute`, não depende de permissão na tabela). O "sim" fica guardado para sempre (a
 * migration não volta); o "não", por 30 segundos, para a migration aplicada valer sem reiniciar o servidor.
 */

const NAO_VALE_POR_MS = 30_000;
/** @type {{ sim: boolean, ate: number } | null} */
let guardado = null;

/**
 * @param {{ $queryRaw: Function }} db cliente Prisma ou transação
 * @returns {Promise<boolean>}
 */
export const bancoTemSemAreas = async (db) => {
  if (guardado && (guardado.sim || guardado.ate > Date.now())) return guardado.sim;
  const [linha] = /** @type {Array<{ n: number }>} */ (
    await db.$queryRaw`SELECT count(*)::int AS n FROM pg_attribute
      WHERE attrelid = to_regclass('public."ApontamentoAtividade"') AND attname = 'centro_custo_id' AND attnum > 0 AND NOT attisdropped`
  );
  const sim = Number(linha?.n ?? 0) > 0;
  guardado = { sim, ate: Date.now() + NAO_VALE_POR_MS };
  return sim;
};
