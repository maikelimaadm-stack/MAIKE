/** Fonte calculada: cada entrada de animais, com o que se pagou (D-PROD-842). */
import { entradasDeAnimais } from '../../modules/lotes/entradasDeAnimais.js';

/** @param {{ com_extras?: boolean }} [o] `com_extras`: traz também os campos criados no MAK Studio (D-PROD-878) */
export const lerEntradasDeAnimais = ({ com_extras = false } = {}) => async (/** @type {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} */ { tx, clienteId, empresaId, periodo, limite, registros = null }) => (await entradasDeAnimais(tx, {
  clienteId, empresaId, de: periodo?.de, ate: periodo?.ate, eventos: registros, limite, com_extras,
  // O fato aponta para o acontecimento no livro do rebanho; a entrada de antes do livro não tem um.
})).map(({ id, evento, ...l }) => ({ _id: id, ...(evento ? { _registro: evento } : {}), entrada_id: id, ...l }));
