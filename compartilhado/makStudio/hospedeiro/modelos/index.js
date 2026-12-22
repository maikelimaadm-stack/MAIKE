/**
 * Os modelos prontos do MAIKE. Modelo novo é um arquivo de dados aqui e uma linha nesta lista.
 * @type {readonly import('../../modelos.js').Modelo[]}
 */
import { CHECKLIST_DE_MAQUINAS } from './checklistDeMaquinas.js';
import { SAIDA_DE_MADEIRA } from './saidaDeMadeira.js';

export const MODELOS_DO_MAIKE = Object.freeze([SAIDA_DE_MADEIRA, CHECKLIST_DE_MAQUINAS]);
