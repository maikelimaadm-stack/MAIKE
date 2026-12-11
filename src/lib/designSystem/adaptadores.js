/** Adaptadores de apresentação: nenhum deles altera domínio, rotas ou identificação do host.
 * Unidades: pressionar/retornar/superficie em milissegundos (número); deslocar em px (string com unidade).
 * Os tokens CSS gravados levam sempre unidade (ms/px), igual a ds-tokens.css. */
/** @typedef {'web'|'ios'|'android'|'windows'} PlataformaDs */
const perfil = (pressionar, retornar, deslocar, curva, superficie, referencia) => Object.freeze({
  pressionar, retornar, deslocar, curva, superficie, referencia,
});
export const ADAPTADORES_DS = Object.freeze({
  web: perfil(75, 130, '.5px', 'ease-out', 160, 'Web acessível'),
  ios: perfil(110, 220, '1.25px', 'cubic-bezier(.2,.9,.3,1.15)', 240, 'UIKit e recursos confirmados do host'),
  android: perfil(75, 150, '.8px', 'cubic-bezier(.2,0,0,1)', 200, 'Material Design 3 — referência de comportamento'),
  windows: perfil(80, 140, '.5px', 'cubic-bezier(.1,.9,.2,1)', 160, 'Fluent 2 — referência de comportamento'),
});
/** @param {string} plataforma */
export function adaptadorDs(plataforma) {
  return ADAPTADORES_DS[plataforma] || ADAPTADORES_DS.web;
}
/** Instala somente tokens de movimento e devolve restauração exata; perfis explícitos pertencem ao Lab.
 * @param {HTMLElement} raiz @param {string} plataforma @param {number} [velocidade] */
export function aplicarAdaptadorDs(raiz, plataforma, velocidade = 1) {
  const a = adaptadorDs(plataforma);
  const fator = Number.isFinite(velocidade) ? Math.max(0, Math.min(4, velocidade)) : 1;
  const tokens = {
    '--ds-motion-press-duration': `${a.pressionar * fator}ms`,
    '--ds-motion-return-duration': `${a.retornar * fator}ms`,
    '--ds-motion-press-offset': fator === 0 ? '0px' : a.deslocar,
    '--ds-motion-return-curve': a.curva,
    '--ds-motion-surface-duration': `${a.superficie * fator}ms`,
  };
  const anteriores = Object.keys(tokens).map((k) => [k, raiz.style.getPropertyValue(k), raiz.style.getPropertyPriority(k)]);
  for (const [k, v] of Object.entries(tokens)) raiz.style.setProperty(k, v);
  return () => anteriores.forEach(([k, v, p]) => v ? raiz.style.setProperty(k, v, p) : raiz.style.removeProperty(k));
}
