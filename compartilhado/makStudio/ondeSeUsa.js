/** MAK Studio — onde um campo é citado: para avisar antes de tirá-lo, na tela e na conversa. */

import { camposVivos } from './definicao.js';

/**
 * Os campos que uma conta, condição ou total cita, cada um como `campo`, ou `lista.campo` quando é de um item.
 * @param {any} x @param {string} [lista] a de que se está falando @returns {string[]}
 */
const citados = (x, lista = '') => {
  if (Array.isArray(x)) return x.flatMap((v) => citados(v, lista));
  if (x === null || typeof x !== 'object') return [];
  const [tabela, dentro] = [x.agregar === undefined ? x.itens : x.tabela, x.agregar === undefined ? ['campo'] : ['valor', 'peso', 'onde']];
  return Object.entries(x).flatMap(([k, v]) => {
    const onde = typeof tabela === 'string' && dentro.includes(k) ? `${tabela}.` : lista;
    return ['campo', 'tabela', 'vinculo', 'itens'].includes(k) && typeof v === 'string' ? [`${k === 'campo' || k === 'vinculo' ? onde : ''}${v}`] : citados(v, onde);
  });
};
/** @param {Record<string, any>} c */
const doCampo = (c) => [c.formula, c.total, c.visivel_se, c.obrigatorio_se, c.copiado_de, c.restrito_por];

/**
 * Integração desligada não conta. `titulo`: o campo dá nome ao registro (tirá-lo não quebra nada, só muda o nome).
 * @param {Record<string, any>} def @param {string} id `lista.campo` para o de dentro de um item
 * @returns {{ campos: Array<Record<string, any>>, regras: any[], aprovacao: boolean, etapas: boolean, integracoes: any[], titulo: boolean }}
 */
export const ondeSeUsa = (def, id) => {
  const cita = (/** @type {any} */ x) => citados(x).includes(id);
  const [lista, item] = id.split('.');
  const irmaos = item ? (def.campos?.find((/** @type {any} */ c) => c.id === lista)?.campos ?? []).filter((/** @type {any} */ f) => f.id !== item && f.aposentado !== true && citados(doCampo(f), `${lista}.`).includes(id)) : [];
  return {
    campos: [...irmaos, ...camposVivos(def).filter((c) => c.id !== id && cita(doCampo(c)))],
    regras: (def.regras ?? []).filter(cita), aprovacao: cita(def.fluxo?.aprovacao), etapas: cita(def.fluxo?.etapas),
    integracoes: (def.integracoes ?? []).filter((/** @type {any} */ x) => x.ativa !== false && cita(x)), titulo: (def.titulo ?? []).includes(id),
  };
};
