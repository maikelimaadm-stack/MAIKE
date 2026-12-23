/** Fonte calculada: cada entrada de animais, com o que se pagou (D-PROD-842). */
import { entradasDeAnimais } from '../../modules/lotes/entradasDeAnimais.js';

/** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
export const lerEntradasDeAnimais = async ({ tx, clienteId, empresaId, periodo, limite, registros = null }) => (await entradasDeAnimais(tx, {
  clienteId, empresaId, de: periodo?.de, ate: periodo?.ate, eventos: registros, limite,
  // O fato aponta para o acontecimento no livro do rebanho; a entrada de antes do livro não tem um.
})).map(({ id, evento, ...l }) => ({ _id: id, ...(evento ? { _registro: evento } : {}), entrada_id: id, ...l }));
