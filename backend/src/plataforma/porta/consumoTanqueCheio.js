/** Fonte calculada: o consumo entre dois tanques cheios, pela mesma conta da tela de Abastecimentos. */
import { ErroPlataforma } from '../../../../compartilhado/plataforma/index.js';
import { intervalosDaFazenda } from '../../modules/patrimonio/abastecimentoConsumo.js';

/** @param {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} pedido */
export const lerConsumo = async ({ tx, clienteId, empresaId, periodo, recorte, limite }) => {
  const lidos = await intervalosDaFazenda(tx, clienteId, empresaId, { bemId: recorte.bem_id ?? null, de: periodo?.de ?? null, ate: periodo?.ate ?? '9999-12-31', limite });
  if (lidos.length >= limite) throw new ErroPlataforma('CONSULTA_GRANDE_DEMAIS', 'abastecimentos demais; use um período menor');
  // Sem leitura válida não há consumo: o intervalo fica de fora, nunca vira zero.
  const intervalos = lidos.filter((i) => i.situacao === 'CALCULADO');
  const ids = [...new Set(intervalos.map((i) => i.bem_id))];
  const bens = ids.length ? await tx.bemPatrimonial.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: ids } }, select: { id: true, nome: true } }) : [];
  const nomes = new Map(bens.map((b) => [b.id, b.nome]));
  return intervalos.map((i) => ({
    data: i.data, bem_id: i.bem_id, bem: nomes.get(i.bem_id) ?? null, medida: i.metrica,
    quantidade: i.quantidade, unidade: i.unidade, uso: i.intervalo, uso_unidade: i.metrica?.endsWith('_HORA') ? 'h' : 'km',
  }));
};
