/**
 * D-PROD-836 — Quem mora no canto de baixo à direita avisa, e o botão do MAK IA dá o lugar.
 *
 * A pilha das listas no celular (lupa, visualização, ⚡ e "+") e a coluna do Mapa Geral (régua, "+" e Mover) usam o
 * mesmo canto do botão redondo do MAK IA. Sem combinar, um cobria o outro: na lista o "+" tapava o MAK IA, e no mapa o
 * MAK IA tapava o "+". O aviso é o atributo `data-mk-canto` no `<html>`; o lugar de cada caso está no CSS
 * (base1-design-ajustes.css, "O botão do MAK IA e o canto ocupado").
 */
import { useLayoutEffect } from 'react';

/** @typedef {'lista' | 'recolhido' | 'mapa' | 'mapa-editando'} CantoOcupado */

/** O último a chegar vale; ao sair, volta a valer quem já estava (uma lista aberta por cima do mapa, que segue montado). */
const ocupantes = /** @type {Array<{ canto: CantoOcupado }>} */ ([]);

const publicar = () => {
  const ultimo = ocupantes[ocupantes.length - 1];
  if (ultimo) document.documentElement.setAttribute('data-mk-canto', ultimo.canto);
  else document.documentElement.removeAttribute('data-mk-canto');
};

/** @param {CantoOcupado | null} canto o que ocupa o canto agora; `null` = nada */
export function useCantoDoMakIa(canto) {
  useLayoutEffect(() => {
    if (!canto) return undefined;
    const eu = { canto };
    ocupantes.push(eu);
    publicar();
    return () => {
      ocupantes.splice(ocupantes.indexOf(eu), 1);
      publicar();
    };
  }, [canto]);
}
