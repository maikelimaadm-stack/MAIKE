/** Os destinos do importador que existem no MAIKE. Entrar aqui é estar disponível para quem pode fazer a operação. */
import { DESTINO_MAQUINAS } from './maquinas.js';
import { DESTINO_PARCEIROS } from './parceiros.js';
import { DESTINO_PRODUTOS } from './produtos.js';

export const DESTINOS = Object.freeze([DESTINO_PRODUTOS, DESTINO_PARCEIROS, DESTINO_MAQUINAS]);
