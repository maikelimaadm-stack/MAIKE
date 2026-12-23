/**
 * O que liga um lançamento pronto do MAK Studio ao destino dele (D-PROD-813), sozinho num arquivo porque quem lista e confirma
 * os lançamentos prontos também precisa saber se o destino ainda está ligado.
 */
import { Prisma } from '@prisma/client';

import { efeitoLigado } from './studioLigado.js';

/**
 * `direcao`: receita e despesa são a mesma operação, e o pedido é que diz qual é. `seguraDesligado`: com o destino fora da chave, nem o
 * que já estava pronto pode ser confirmado; a saída de estoque segue a regra da D-PROD-775 (o que estava pronto continua na lista).
 * @type {ReadonlyArray<{ tipo: string, operacao: string, direcao?: 'RECEBER'|'PAGAR', seguraDesligado?: boolean }>}
 */
const DESTINOS = Object.freeze([
  { tipo: 'estoque.saida', operacao: 'estoque.saida.confirmar' },
  { tipo: 'manutencao.tarefa', operacao: 'manutencao.confirmar', seguraDesligado: true },
  { tipo: 'financeiro.receita', operacao: 'financeiro.criar', direcao: 'RECEBER', seguraDesligado: true },
  { tipo: 'financeiro.despesa', operacao: 'financeiro.criar', direcao: 'PAGAR', seguraDesligado: true },
]);
/** @param {string} tipo */
export const operacaoDoDestino = (tipo) => DESTINOS.find((d) => d.tipo === tipo)?.operacao ?? null;
/** @param {{ operacao: string, corpo: any }} p */
const destinoDaProposta = (p) => DESTINOS.find((d) => d.operacao === p.operacao && (!d.direcao || d.direcao === p.corpo?.direcao));
/** @param {{ operacao: string, corpo: any }} p @returns {string} */
export const tipoDaProposta = (p) => destinoDaProposta(p)?.tipo ?? p.operacao;

const fechados = () => DESTINOS.filter((d) => d.seguraDesligado && !efeitoLigado(d.tipo));
/** Veio do Studio, e o destino foi desligado: ninguém vê nem confirma. @param {{ automacao_id: string|null, fonte: string, operacao: string, corpo: any }} p */
export const seguraPorDesligado = (p) => !p.automacao_id && p.fonte.startsWith('studio.') && fechados().some((d) => d === destinoDaProposta(p));
/** O mesmo, dentro da consulta; a tabela se chama `a`. */
export const semOsDesligados = () => {
  const lista = fechados();
  if (!lista.length) return Prisma.empty;
  return Prisma.sql`AND NOT (a.automacao_id IS NULL AND a.fonte LIKE 'studio.%' AND (${Prisma.join(lista.map((d) => (d.direcao ? Prisma.sql`(a.operacao = ${d.operacao} AND a.corpo->>'direcao' = ${d.direcao})` : Prisma.sql`a.operacao = ${d.operacao}`)), ' OR ')}))`;
};
