/** API dos Vínculos (D-PROD-770). Somente leitura, só online. */

import { assertArgument, runProviderCall } from '../_core/normalizeApiError.js';
import { operacoesNativas } from './vinculosNativePort.js';

/** @param {unknown} v */
const isId = (v) => typeof v === 'string' && v.trim().length > 0;
/** @param {unknown} v @returns {v is Record<string, any>} */
const isObjeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** @param {unknown} v */
const inteiro = (v) => (Number.isFinite(v) ? Number(v) : 0);

/** @param {any} g */
const normalizarGrupo = (g) => ({
  chave: String(g.chave ?? ''), rotulo: String(g.rotulo ?? ''), tipo_registro: String(g.tipo_registro ?? ''), total: inteiro(g.total),
  prende: g.prende !== false, detalhes: g.detalhes === true,
  itens: Array.isArray(g.itens) ? g.itens.filter(isObjeto) : [],
  proximo_cursor: typeof g.proximo_cursor === 'string' ? g.proximo_cursor : null,
});

/**
 * O que prende um registro (ou onde ele é usado). Com `grupo`, só aquele grupo, a partir do `cursor`.
 * @param {string} entidade @param {string} id @param {{ grupo?: string, cursor?: string }} [pagina]
 */
export const getVinculos = async (entidade, id, pagina = {}) => {
  const contexto = { operation: 'getVinculos', resource: 'Vinculos' };
  assertArgument(isId(entidade) && isId(id), 'id', contexto);
  const bruto = await runProviderCall(() => operacoesNativas.vinculos(entidade, id, pagina), contexto);
  const o = isObjeto(bruto) ? bruto : {};
  return {
    entidade: String(o.entidade ?? entidade), id: String(o.id ?? id), nome: typeof o.nome === 'string' ? o.nome : null,
    pode_excluir: o.pode_excluir === true, so_inativa: o.so_inativa === true, total: inteiro(o.total), total_que_prende: inteiro(o.total_que_prende),
    motivos: Array.isArray(o.motivos) ? o.motivos.filter(isObjeto).map((m) => ({ codigo: String(m.codigo ?? ''), mensagem: typeof m.mensagem === 'string' ? m.mensagem : null })) : [],
    grupos: Array.isArray(o.grupos) ? o.grupos.filter(isObjeto).map(normalizarGrupo) : [],
  };
};
