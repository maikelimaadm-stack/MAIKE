/** Fonte única de Reduce Motion: matchMedia('(prefers-reduced-motion: reduce)') (a media query CSS espelha a mesma preferência).
 * O Lab pode registrar UM override próprio (nunca usado em produção). */
/** @type {(() => boolean) | null} */
let overrideDoLab = null;
/** @param {(() => boolean) | null} fn @returns {() => void} desfaz o override */
export function definirOverrideMovimentoDoLab(fn) {
  overrideDoLab = fn;
  return () => { if (overrideDoLab === fn) overrideDoLab = null; };
}
/** @param {Window} [janela] */
export function movimentoReduzido(janela = typeof window === 'undefined' ? undefined : window) {
  if (overrideDoLab?.()) return true;
  return Boolean(janela?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}
