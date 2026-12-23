/** Fonte calculada: cada acontecimento do rebanho, por grupo, já com o nome do pasto e a causa (D-PROD-808). */
import { acontecimentosDoRebanho } from '../../modules/rebanhoLedger/rebanhoLedgerAcontecimentos.js';

/** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
export const lerAcontecimentosDoRebanho = async ({ tx, clienteId, empresaId, periodo, limite, registros = null }) => (await acontecimentosDoRebanho(tx, {
  clienteId, empresaId, de: periodo?.de, ate: periodo?.ate, eventos: registros, limite,
})).map(({ evento, grupo, peso, cabecas, ...l }) => ({
  // Um acontecimento pode mexer em vários grupos: a linha é do grupo, e o registro que o fato aponta é o acontecimento.
  _id: `${evento}|${grupo}`, _registro: evento, ...l, evento_id: evento, grupo_id: grupo, peso_medio: peso,
  cabecas: cabecas === null ? null : Math.abs(cabecas), sentido: !cabecas ? null : cabecas > 0 ? 'ENTROU' : 'SAIU',
}));
