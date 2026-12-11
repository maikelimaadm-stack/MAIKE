/**
 * D-PROD-531 — a regra do dono para TODA lista de depósitos de um produto (lançamento ou movimento que tira o produto
 * de um depósito): só aparecem os depósitos que têm REGISTRO de estoque daquele produto, MESMO COM SALDO ZERO. Depósito
 * sem registro do produto não aparece.
 *
 * "Registro de estoque" é a mesma definição da aba Saldo do Estoque com "mostrar sem saldo" (`/estoque/saldo`,
 * `somente_com_saldo=false`): existe camada (`EstoqueLoteNota`) do produto no depósito, nesta fazenda, com situação
 * `Disponivel` ou `Esgotado`. A camada estornada (`Estornado`) não conta: a entrada foi desfeita.
 *
 * Este arquivo só LÊ e devolve os ids; quem filtra a lista na tela é `src/lib/depositosDoProduto.js` (o mesmo filtro em
 * todas as telas). Nada aqui recusa um lançamento: o motor continua conferindo o saldo ao gravar.
 */

/** As situações da camada que contam como registro do produto no depósito (as mesmas da aba Saldo). */
export const SITUACOES_COM_REGISTRO = Object.freeze(['Disponivel', 'Esgotado']);

/**
 * Os depósitos com registro de cada produto, nesta fazenda.
 * @param {any} db cliente Prisma ou transação
 * @param {string} clienteId do `auth_context`
 * @param {string} empresaId já conferida no tenant
 * @param {string[]} produtoIds
 * @returns {Promise<Map<string, string[]>>} produto → ids dos depósitos (ordenados); produto sem registro fica fora
 */
export const locaisComRegistroPorProduto = async (db, clienteId, empresaId, produtoIds) => {
  const ids = [...new Set((produtoIds ?? []).filter((v) => typeof v === 'string' && v))];
  /** @type {Map<string, string[]>} */
  const mapa = new Map();
  if (!ids.length) return mapa;
  const grupos = await db.estoqueLoteNota.groupBy({
    by: ['produto_id', 'local_estoque_id'],
    where: { cliente_id: clienteId, empresa_id: empresaId, produto_id: { in: ids }, status: { in: [...SITUACOES_COM_REGISTRO] } },
  });
  for (const g of grupos) {
    if (typeof g.produto_id !== 'string' || typeof g.local_estoque_id !== 'string') continue;
    const lista = mapa.get(g.produto_id) ?? [];
    lista.push(g.local_estoque_id);
    mapa.set(g.produto_id, lista);
  }
  for (const lista of mapa.values()) lista.sort();
  return mapa;
};
