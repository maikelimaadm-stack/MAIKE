/** MAK Studio — os registros de outros módulos que apontam para um registro: que campos fazem a ligação e se dá para incluir por ela. */

import { podeEditarCampo } from './acesso.js';
import { camposVivos } from './definicao.js';
import { acoesPossiveis } from './tela.js';

/** @typedef {{ modulo: import('./uso.js').Disponivel, campo: Record<string, any> }} Ligacao */

/**
 * Quem aponta para o módulo, entre os que esta pessoa usa. O campo que ela não vê chega sem dizer para onde aponta, e por isso
 * não entra. Um campo dentro de um item de lista também não: ele não tem índice para se procurar por ele.
 * @param {string} moduloId @param {readonly import('./uso.js').Disponivel[]} disponiveis @returns {Ligacao[]}
 */
export const quemAponta = (moduloId, disponiveis) => disponiveis.filter((m) => m.tipo === 'modulo').flatMap((modulo) => camposVivos(modulo.documento)
  .filter((c) => c.tipo === 'vinculo' && c.oculto !== true && c.alvo === `modulo:${moduloId}`).map((campo) => ({ modulo, campo })));

/** Esta pessoa pode lançar lá já com a ligação preenchida? @param {Ligacao} l */
export const podeIncluirLigado = ({ modulo, campo }) => acoesPossiveis(modulo.documento, null, modulo.acoes).includes('criar')
  && campo.somente_leitura !== true && campo.visivel !== false && podeEditarCampo(campo, modulo.grupos ?? null);

/** O valor do campo que liga a este registro. @param {Record<string, any>} campo @param {{ id: string, rotulo: string }} registro */
export const valorDaLigacao = (campo, { id, rotulo }) => (campo.multiplo === true ? [{ id, rotulo }] : { id, rotulo });
