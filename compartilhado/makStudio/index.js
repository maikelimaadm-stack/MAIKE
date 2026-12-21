/** MAK Studio — a porta do núcleo: servidor e telas importam daqui. */
export * from './constantes.js';
export * from './tipos.js';
export * from './catalogo.js';
export * from './motor.js';
export * from './acesso.js';
export * from './definicao.js';
export * from './registro.js';
export * from './versoes.js';
export * from './alteracoes.js';
export * from './aplicativo.js';

import { conferirAplicativo } from './aplicativo.js';
import { conferirModulo } from './definicao.js';

/** @param {any} documento @param {import('./definicao.js').ContextoDaDefinicao} [contexto] */
export const conferirDefinicao = (documento, contexto = {}) => (documento?.tipo === 'aplicativo' ? conferirAplicativo(documento, contexto) : conferirModulo(documento, contexto));
