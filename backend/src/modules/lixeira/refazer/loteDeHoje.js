/**
 * D-PROD-730 — o lote que uma linha guardada usava, como ele se chama hoje.
 *
 * O lote nasce com a entrada do Estoque e sai com ela. Se ela voltou pela lixeira, o mesmo produto está no lote da entrada
 * nova: sem seguir esse caminho, a saída que o usava nunca mais voltaria. (A compra da Central cujo lote alguém usou não
 * pode ser excluída, nem depois de o uso ser desfeito: ali o lote nunca muda.)
 */

/**
 * @param {any} db cliente do Prisma ou transação @param {string} clienteId @param {string} loteId
 * @returns {Promise<string>} o lote de hoje; o mesmo, se a entrada dele não saiu e voltou
 */
export const loteDeHoje = async (db, clienteId, loteId) => {
  const linha = await db.entradaEstoqueItem.findFirst({
    where: { cliente_id: clienteId, estoque_lote_nota_id: loteId, movimentacao_estorno_id: { not: null } }, select: { entrada_id: true, ordem: true },
  });
  const voltou = linha && await db.itemLixeira.findFirst({
    where: { cliente_id: clienteId, entidade: 'EntradaEstoque', registro_id: linha.entrada_id, situacao: 'RESTAURADO' }, select: { restaurado_como_id: true },
  });
  const nova = voltou?.restaurado_como_id && await db.entradaEstoqueItem.findFirst({
    where: { cliente_id: clienteId, entrada_id: voltou.restaurado_como_id, ordem: linha.ordem }, orderBy: { revisao_inicio: 'desc' }, select: { estoque_lote_nota_id: true },
  });
  return nova && nova.estoque_lote_nota_id ? loteDeHoje(db, clienteId, nova.estoque_lote_nota_id) : loteId;
};

/**
 * As linhas do corpo de lançar com os lotes de hoje.
 * @template {{ lotes?: Array<{ estoque_lote_nota_id: string, quantidade: any }> }} L
 * @param {any} db @param {string} clienteId @param {L[]} linhas @returns {Promise<L[]>}
 */
export const comLotesDeHoje = async (db, clienteId, linhas) => {
  const novas = [];
  for (const l of linhas) {
    const lotes = [];
    for (const f of l.lotes ?? []) lotes.push({ ...f, estoque_lote_nota_id: await loteDeHoje(db, clienteId, f.estoque_lote_nota_id) });
    novas.push(l.lotes ? { ...l, lotes } : l);
  }
  return novas;
};
