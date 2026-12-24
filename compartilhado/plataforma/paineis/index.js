/** Painel (D-PROD-857) — a superfície pública. */
import { criarComparar } from '../palavras.js';
import { OPERACOES_DO_PAINEL } from './alteracoes.js';
import { TIPO_PAINEL, conferirPainel, painelVazio } from './definicao.js';

export { FORMATO_PAINEL, LARGURAS, LIMITES_PAINEL, MOSTRAS, TIPO_PAINEL, conferirPainel, oQueMostra, painelVazio } from './definicao.js';
export { ALTERACOES_DO_PAINEL, OPERACOES_DO_PAINEL, aplicarNoPainel } from './alteracoes.js';

export const compararPaineis = criarComparar({ periodo: 'o período', partes: 'o que aparece' });

/** O tipo para o ciclo comum das definições. O que é definição é de todos: o relatório só da pessoa não serve. */
export const TIPO_DE_DEFINICAO_PAINEL = Object.freeze({
  id: TIPO_PAINEL, nome: 'Painel', vazia: painelVazio, operacoes: OPERACOES_DO_PAINEL, comparar: compararPaineis,
  conferir: (/** @type {any} */ doc, /** @type {any} */ contexto = {}) => conferirPainel(doc, { ...contexto, paraTodos: true }),
});
