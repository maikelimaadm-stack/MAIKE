/**
 * Fonte calculada: quanto o rebanho mudou em cada dia, por categoria. A média do rebanho parte daqui e não precisa ler o
 * livro inteiro: não para de responder quando ele cresce.
 */
import { mudancasPorDia } from '../../modules/rebanhoLedger/rebanhoLedgerPorDia.js';

/** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
export const lerRebanhoPorDia = async ({ tx, clienteId, empresaId, periodo, limite }) => (await mudancasPorDia(tx, {
  clienteId, empresaId, de: periodo?.de, ate: periodo?.ate, limite,
})).map((l) => ({ data: l.data, categoria_oficial: l.categoria, cabecas: l.cabecas }));
