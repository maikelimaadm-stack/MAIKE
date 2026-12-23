/** Depósitos: valem para todas as fazendas do cliente, por isso a leitura é própria em vez da comum, que é de uma fazenda. */

/** @param {{ com_extras?: boolean }} [o] `com_extras`: traz também os campos criados no MAK Studio */
export const lerDepositos = ({ com_extras = false } = {}) => async (/** @type {import('../../catalogoDados/contratoFonte.js').PedidoDeLeitura} */ { tx, clienteId, recorte, limite, registros }) => {
  const linhas = await tx.localEstoque.findMany({
    where: { AND: [{ cliente_id: clienteId }, ...(registros ? [{ id: { in: registros } }] : []), ...(recorte.local_id ? [{ id: recorte.local_id }] : [])] },
    select: { id: true, numero_local: true, nome: true, descricao: true, capacidade: true, ativo: true, ...(com_extras ? { extras: true } : {}) }, orderBy: { id: 'asc' }, take: limite,
  });
  return linhas.map((/** @type {any} */ l) => ({ ...l, _id: l.id, local_id: l.id, numero: l.numero_local }));
};
