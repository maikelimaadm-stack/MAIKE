/** Service dos Vínculos (D-PROD-770): o que prende um registro. Somente leitura; a regra é toda do servidor. */

import { getVinculos } from '@/apis/vinculos';

/** @typedef {Awaited<ReturnType<typeof getVinculos>>} VinculosDoRegistro */
/** @typedef {VinculosDoRegistro['grupos'][number]} GrupoDeVinculos */

/** @param {string} entidade @param {string} id */
export const lerVinculos = (entidade, id) => getVinculos(entidade, id);

/** Mais uma página de um grupo. @param {string} entidade @param {string} id @param {string} grupo @param {string} cursor */
export const lerMaisDoGrupo = async (entidade, id, grupo, cursor) => {
  const r = await getVinculos(entidade, id, { grupo, cursor });
  const g = r.grupos.find((x) => x.chave === grupo);
  return { itens: g?.itens ?? [], proximo_cursor: g?.proximo_cursor ?? null };
};
