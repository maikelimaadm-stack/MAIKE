/** D-PROD-771 — onde a linha da tela não é o próprio registro: de quem são os vínculos dela. `null` = sem a ação. */
import { documentoDaLinha } from '@/lib/estoqueConsultaRegras';

/** @typedef {import('./vinculosBus').AlvoDosVinculos} AlvoDosVinculos */

export const TIPOS_DO_PONTO = Object.freeze(['PontoSuplementacao', 'Bebedouro']);
export const TIPOS_DO_MOVIMENTO = Object.freeze(['MovimentacaoEstoque', 'EntradaEstoque', 'SaidaEstoque', 'AjusteEstoque']);

/**
 * O ponto do mapa é preso pelo cocho, depósito ou bebedouro ligado a ele; o ponto simples não tem o que o prenda.
 * @param {any} ponto @returns {AlvoDosVinculos | null}
 */
export const vinculosDoPonto = (ponto) => {
  const bebedouro = ponto?.detalhe_bebedouro;
  if (bebedouro?.id) return { entidade: 'Bebedouro', id: String(bebedouro.id), nome: ponto.nome ?? bebedouro.nome ?? null };
  const suplementacao = ponto?.detalhe_suplementacao;
  return suplementacao?.id ? { entidade: 'PontoSuplementacao', id: String(suplementacao.id), nome: ponto.nome ?? suplementacao.nome_ponto ?? null } : null;
};

const DO_DOCUMENTO = Object.freeze(/** @type {Record<string, string>} */ ({ entrada: 'EntradaEstoque', saida: 'SaidaEstoque', ajuste: 'AjusteEstoque' }));

/** O movimento que nasceu de uma entrada, saída ou ajuste. Os outros se corrigem no lançamento de origem. @param {any} linha @returns {AlvoDosVinculos | null} */
export const vinculosDoMovimento = (linha) => {
  const doc = documentoDaLinha(linha);
  const entidade = doc && Object.hasOwn(DO_DOCUMENTO, doc.tipo) ? DO_DOCUMENTO[doc.tipo] : null;
  return entidade && doc?.id ? { entidade, id: String(doc.id) } : null;
};
