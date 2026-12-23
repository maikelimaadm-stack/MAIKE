/** MAK Studio — o número digitado, lido de um jeito só: no formulário, no limite, na condição e na conta. */
import { lerNumeroLocal } from '@/lib/dinheiroDecimal';
import { campoAutomatico, casasDoCampo, lerValor, vazio } from '../../../compartilhado/makStudio/tipos.js';

/** Partes inteiras de qualquer número escrito no Studio. */
export const INTEIROS_NA_TELA = 14;

/** Lê com o sinal; se o negativo serve, quem diz é o campo. @param {unknown} texto @param {number} casas @returns {string|null} com ponto; `null` = não é número */
export const lerNumero = (texto, casas) => {
  const escrito = String(texto ?? '').trim();
  const negativo = /^[-−]/.test(escrito);
  const r = lerNumeroLocal(negativo ? escrito.slice(1) : escrito, undefined, { casas, inteiros: INTEIROS_NA_TELA });
  if (!r.ok) return null;
  return negativo && r.valor !== '0' ? `-${r.valor}` : String(r.valor);
};
/** O campo pode ficar negativo? O calculado pode; os outros, conforme o mínimo ou o tipo. @param {Record<string, any>} c */
export const aceitaNegativo = (c) => campoAutomatico(/** @type {any} */ (c)) || (vazio(c.minimo) ? lerValor({ tipo: c.tipo }, '-1').ok : String(c.minimo).startsWith('-'));
/** O número escrito para comparar com o campo, ou `null` se não serve. @param {Record<string, any>} c @param {string} texto */
export const lerNumeroDoCampo = (c, texto) => {
  const n = lerNumero(texto, casasDoCampo(/** @type {any} */ (c)));
  return n?.startsWith('-') && !aceitaNegativo(c) ? null : n;
};
/** O teclado de números do iPhone não tem o sinal de menos. @param {Record<string, any>|undefined} c @returns {"text"|"decimal"} */
export const tecladoDoNumero = (c) => (c && aceitaNegativo(c) && /iP(hone|ad|od)/.test(globalThis.navigator?.userAgent ?? '') ? 'text' : 'decimal');
