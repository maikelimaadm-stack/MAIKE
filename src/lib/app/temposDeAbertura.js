/**
 * Tempos da abertura do app (D-PROD-399, etapa 1e): quanto tempo, desde que a página começou, cada passo levou para
 * acontecer pela PRIMEIRA vez. Só para o canal de teste mostrar no selo — medir no celular em vez de supor.
 * Não guarda nada no aparelho e não manda nada para lugar nenhum.
 */

/** @type {Map<string, number>} */
const tempos = new Map();

export const EVENTO_TEMPOS_DE_ABERTURA = 'maike:tempos-de-abertura';

const agora = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : 0);

/**
 * Marca o passo (só a primeira vez conta).
 * @param {string} passo
 */
export const marcarTempoDeAbertura = (passo) => {
  if (tempos.has(passo)) return;
  tempos.set(passo, agora());
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENTO_TEMPOS_DE_ABERTURA));
};

/** Os passos marcados, na ordem em que aconteceram, em segundos com uma casa. @returns {Array<[string, string]>} */
export const temposDeAbertura = () =>
  [...tempos.entries()].sort((a, b) => a[1] - b[1]).map(([passo, ms]) => [passo, (ms / 1000).toFixed(1)]);
