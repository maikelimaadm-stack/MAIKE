/**
 * Idiomas do conhecimento do produto (D-PROD-604). O padrão é o português; outro idioma entra com um arquivo com as
 * mesmas chaves de `ptBR.js` e uma linha aqui. Rótulo que faltar no idioma pedido cai no padrão.
 */

import { PT_BR } from './ptBR.js';

export const IDIOMA_PADRAO = 'pt-BR';

/** @type {Readonly<Record<string, typeof PT_BR>>} */
export const IDIOMAS = Object.freeze({ 'pt-BR': PT_BR });

/** O idioma pedido, se existir; senão o padrão. @param {unknown} idioma */
export const idiomaValido = (idioma) => (typeof idioma === 'string' && Object.hasOwn(IDIOMAS, idioma) ? idioma : IDIOMA_PADRAO);
