/**
 * O que uma pessoa pode ver do que as automações deixam (aviso ou proposta): cada um guarda de que dados veio (`fonte`) e que
 * campos cita (`campos`), e a permissão é relida a cada consulta. Uma regra só, para os dois nunca divergirem.
 */
import { createHash } from 'node:crypto';

import { Prisma } from '@prisma/client';

import { camposPermitidos } from '../catalogoDados/catalogoDados.js';
import { camposPorTabela, indicadorPermitido } from '../indicadores/calcularIndicadores.js';

/** A origem de quem só olha os fatos: `campos` são os tipos de fato. */
export const ORIGEM_FATOS = 'fatos';
export const lista = (/** @type {readonly string[]} */ v) => Prisma.sql`${v}::text[]`;

/**
 * De onde veio o que uma automação deixou ao olhar este indicador. O da pessoa pode mudar de lista e de campos sem mudar de
 * código: a marca dos dados vai junto, para o aviso antigo do Financeiro nunca abrir com a permissão do Estoque.
 * @param {any} i
 */
export const origemDoIndicador = (i) => {
  if (!i.proprio) return `indicador:${i.id}`;
  const usa = Object.entries(camposPorTabela(i)).map(([nome, campos]) => [i.tabelas[nome].fonte, [...campos].sort()]);
  return `indicador:${i.id}#${createHash('sha256').update(JSON.stringify(usa)).digest('hex').slice(0, 12)}`;
};

/** @typedef {{ modulos: string[], fontes: Array<{ id: string, campos: string[] }>, indicadores: string[] }} OQueVe */

/** @param {{ catalogo: ReadonlyMap<string, any>, indicadores: ReadonlyMap<string, any> }} tudo @param {any} pessoa @returns {OQueVe} */
export const oQueVe = ({ catalogo, indicadores }, pessoa) => ({
  modulos: pessoa.modulos(),
  fontes: [
    ...[...catalogo.values()].flatMap((f) => { const c = camposPermitidos(f, pessoa.permite); return c ? [{ id: f.id, campos: [...new Set([...c.map((x) => x.id), ...(f.no_registro ?? [])])] }] : []; }),
    { id: ORIGEM_FATOS, campos: [...pessoa.fatos(), ...[...catalogo.values()].flatMap((f) => f.fatos ?? [])].map((/** @type {any} */ f) => f.tipo) },
  ],
  indicadores: [...indicadores.values()].filter((i) => indicadorPermitido(i, { indicadores, catalogo, permite: pessoa.permite })).map(origemDoIndicador),
});

/** O pedaço da consulta que só deixa passar o que a pessoa vê; a tabela se chama `a`. @param {OQueVe} visivel */
export const origemVisivel = (visivel) => Prisma.sql`(
  a.fonte = ANY(${lista(visivel.indicadores)})
  OR ${Prisma.join(visivel.fontes.map((f) => Prisma.sql`(a.fonte = ${f.id} AND a.campos <@ ${lista(f.campos)})`), ' OR ')}
)`;

/** O mesmo, para uma origem só, fora do banco. @param {OQueVe} visivel @param {{ fonte: string, campos: readonly string[] }} origem */
export const veOrigem = (visivel, { fonte, campos }) => visivel.indicadores.includes(fonte) || visivel.fontes.some((f) => f.id === fonte && campos.every((c) => f.campos.includes(c)));
