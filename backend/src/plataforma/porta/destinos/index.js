/** Os destinos do importador que existem no MAIKE. Entrar aqui é estar disponível para quem pode fazer a operação. */
import { DESTINO_DEPOSITOS } from './depositos.js';
import { DESTINO_ESTOQUE_INICIAL } from './estoqueInicial.js';
import { DESTINO_MAQUINAS } from './maquinas.js';
import { DESTINO_PARCEIROS } from './parceiros.js';
import { DESTINO_PRODUTOS } from './produtos.js';
import { DESTINO_SETORES } from './setores.js';

export const DESTINOS = Object.freeze([DESTINO_PRODUTOS, DESTINO_PARCEIROS, DESTINO_MAQUINAS, DESTINO_SETORES, DESTINO_DEPOSITOS, DESTINO_ESTOQUE_INICIAL]);
