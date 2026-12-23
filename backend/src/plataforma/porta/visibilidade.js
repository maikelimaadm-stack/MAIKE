/**
 * O que uma pessoa pode ver do que as automações deixam (aviso ou proposta): cada um guarda de que dados veio (`fonte`) e que
 * campos cita (`campos`), e a permissão é relida a cada consulta. Uma regra só, para os dois nunca divergirem.
 */
import { Prisma } from '@prisma/client';

import { camposPermitidos } from '../catalogoDados/catalogoDados.js';
import { indicadorPermitido } from '../indicadores/calcularIndicadores.js';

/** A origem de quem só olha os fatos: `campos` são os tipos de fato. */
export const ORIGEM_FATOS = 'fatos';
export const lista = (/** @type {readonly string[]} */ v) => Prisma.sql`${v}::text[]`;

/** @typedef {{ modulos: string[], fontes: Array<{ id: string, campos: string[] }>, indicadores: string[] }} OQueVe */

/** @param {{ catalogo: ReadonlyMap<string, any>, indicadores: ReadonlyMap<string, any> }} tudo @param {any} pessoa @returns {OQueVe} */
export const oQueVe = ({ catalogo, indicadores }, pessoa) => ({
  modulos: pessoa.modulos(),
  fontes: [
    ...[...catalogo.values()].flatMap((f) => { const c = camposPermitidos(f, pessoa.permite); return c ? [{ id: f.id, campos: [...new Set([...c.map((x) => x.id), ...(f.no_registro ?? [])])] }] : []; }),
    { id: ORIGEM_FATOS, campos: [...pessoa.fatos(), ...[...catalogo.values()].flatMap((f) => f.fatos ?? [])].map((/** @type {any} */ f) => f.tipo) },
  ],
  indicadores: [...indicadores.values()].filter((i) => indicadorPermitido(i, { indicadores, catalogo, permite: pessoa.permite })).map((i) => `indicador:${i.id}`),
});

/** O pedaço da consulta que só deixa passar o que a pessoa vê; a tabela se chama `a`. @param {OQueVe} visivel */
export const origemVisivel = (visivel) => Prisma.sql`(
  a.fonte = ANY(${lista(visivel.indicadores)})
  OR ${Prisma.join(visivel.fontes.map((f) => Prisma.sql`(a.fonte = ${f.id} AND a.campos <@ ${lista(f.campos)})`), ' OR ')}
)`;

/** O mesmo, para uma origem só, fora do banco. @param {OQueVe} visivel @param {{ fonte: string, campos: readonly string[] }} origem */
export const veOrigem = (visivel, { fonte, campos }) => visivel.indicadores.includes(fonte) || visivel.fontes.some((f) => f.id === fonte && campos.every((c) => f.campos.includes(c)));
