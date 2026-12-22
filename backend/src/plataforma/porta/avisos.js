/** A central de avisos no banco do MAIKE. Tudo preso ao cliente e à fazenda; o que a pessoa não pode ver nem sai da consulta. */
import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { normalizarFusoIana } from '../../modules/rebanhoLedger/rebanhoLedgerTempo.js';
import { camposPermitidos } from '../catalogoDados/catalogoDados.js';
import { indicadorPermitido } from '../indicadores/calcularIndicadores.js';

/** @typedef {{ modulos: string[], fontes: Array<{ id: string, campos: string[] }>, indicadores: string[] }} OQueVe */
/** @typedef {{ pessoa: any, empresaId: string, visivel: OQueVe, desligadas?: string[] }} Pedido */

const lista = (/** @type {string[]} */ v) => Prisma.sql`${v}::text[]`;

/** Avisos da fazenda que são para a pessoa e que ela pode ver. @param {Pedido} p */
const alcance = ({ pessoa, empresaId, visivel }) => Prisma.sql`
  a.cliente_id = ${pessoa.clienteId} AND a.empresa_id = ${empresaId}
  AND (cardinality(a.destinatarios) = 0 OR ${pessoa.usuarioId} = ANY(a.destinatarios))
  AND (
    (a.fonte IS NULL AND (a.modulo = ANY(${lista(visivel.modulos)}) OR (a.modulo = 'automacoes' AND ${pessoa.usuarioId} = ANY(a.destinatarios))))
    OR a.fonte = ANY(${lista(visivel.indicadores)})
    ${visivel.fontes.length ? Prisma.sql`OR ${Prisma.join(visivel.fontes.map((f) => Prisma.sql`(a.fonte = ${f.id} AND a.campos <@ ${lista(f.campos)})`), ' OR ')}` : Prisma.empty}
  )`;
const DA_PESSOA = (/** @type {any} */ pessoa) => Prisma.sql`LEFT JOIN "AvisoDaPessoa" m ON m.cliente_id = a.cliente_id AND m.aviso_id = a.id AND m.usuario_id = ${pessoa.usuarioId}`;
/** Fora da lista normal: arquivado, ou adiado para depois de agora. */
const NA_LISTA = Prisma.sql`m.arquivado_em IS NULL AND (m.adiado_ate IS NULL OR m.adiado_ate <= now())`;
/** Adiado que voltou conta como novo outra vez. */
const NOVO = Prisma.sql`(m.lido_em IS NULL OR (m.adiado_ate IS NOT NULL AND m.adiado_ate > m.lido_em)) AND a.resolvido_em IS NULL`;
const ligado = (/** @type {string[]|undefined} */ desligadas) => (desligadas?.length ? Prisma.sql`AND (a.prioridade = 'critica' OR NOT (a.categoria = ANY(${lista(desligadas)})))` : Prisma.empty);

const cursorInvalido = () => new AppError('REQUEST_VALIDATION_FAILED', 'cursor inválido', { details: { field: 'depois' } });
const lerCursor = (/** @type {string} */ texto) => {
  try {
    const [t, i] = JSON.parse(Buffer.from(texto, 'base64url').toString('utf8'));
    const d = new Date(t);
    if (Number.isNaN(d.getTime()) || typeof i !== 'string' || i.length > 64) throw new Error('formato');
    return { t: d, i };
  } catch { throw cursorInvalido(); }
};
const iso = (/** @type {Date|null} */ d) => d?.toISOString() ?? null;

/** @param {{ oQueExiste: () => any }} o */
export const criarAvisosNoBanco = ({ oQueExiste }) => Object.freeze({
  /** @param {any} pessoa @returns {OQueVe} */
  oQueVe: (pessoa) => {
    const { catalogo, indicadores } = oQueExiste();
    return {
      modulos: pessoa.modulos(),
      fontes: [...catalogo.values()].flatMap((f) => { const c = camposPermitidos(f, pessoa.permite); return c ? [{ id: f.id, campos: c.map((x) => x.id) }] : []; }),
      indicadores: [...indicadores.values()].filter((i) => indicadorPermitido(i, { indicadores, catalogo, permite: pessoa.permite })).map((i) => `indicador:${i.id}`),
    };
  },
  cursorDe: (/** @type {any} */ item) => Buffer.from(JSON.stringify([item.criado_em, item.id]), 'utf8').toString('base64url'),

  /** @param {Pedido & { mostrar: string, categoria: string|null, prioridade: string|null, limite: number, depois: string|null }} p */
  listar: async (p) => {
    const c = p.depois ? lerCursor(p.depois) : null;
    const filtro = {
      novos: Prisma.sql`AND ${NA_LISTA} AND ${NOVO} ${ligado(p.desligadas)}`, todos: Prisma.sql`AND ${NA_LISTA} ${ligado(p.desligadas)}`,
      arquivados: Prisma.sql`AND m.arquivado_em IS NOT NULL`, adiados: Prisma.sql`AND m.arquivado_em IS NULL AND m.adiado_ate > now()`,
    }[/** @type {'todos'} */ (p.mostrar)];
    const linhas = /** @type {any[]} */ (await getPrismaClient().$queryRaw(Prisma.sql`
      SELECT a.id, a.modulo, a.categoria, a.prioridade, a.titulo, a.texto, a.dados, a.automacao_id, a.registro_tipo, a.registro_id, a.resolvido_em, a."createdAt" AS criado_em, m.lido_em, m.arquivado_em, m.adiado_ate, (${NOVO}) AS novo
        FROM "AvisoInterno" a ${DA_PESSOA(p.pessoa)}
       WHERE ${alcance(p)} ${filtro}
         ${p.categoria ? Prisma.sql`AND a.categoria = ${p.categoria}` : Prisma.empty} ${p.prioridade ? Prisma.sql`AND a.prioridade = ${p.prioridade}` : Prisma.empty}
         ${c ? Prisma.sql`AND (a."createdAt", a.id) < (${c.t}, ${c.i})` : Prisma.empty}
       ORDER BY a."createdAt" DESC, a.id DESC LIMIT ${p.limite}`));
    return linhas.map((l) => ({ ...l, criado_em: iso(l.criado_em), resolvido_em: iso(l.resolvido_em), lido_em: iso(l.lido_em), arquivado_em: iso(l.arquivado_em), adiado_ate: iso(l.adiado_ate) }));
  },
  /** @param {Pedido} p */
  contar: async (p) => {
    const [r] = /** @type {any[]} */ (await getPrismaClient().$queryRaw(Prisma.sql`
      SELECT count(*)::int AS total, (count(*) FILTER (WHERE a.prioridade = 'critica'))::int AS criticos
        FROM "AvisoInterno" a ${DA_PESSOA(p.pessoa)} WHERE ${alcance(p)} AND ${NA_LISTA} AND ${NOVO} ${ligado(p.desligadas)}`));
    return r;
  },
  /** Dos ids pedidos, os que a pessoa vê. @param {Pedido} p @param {string[]} ids @returns {Promise<string[]>} */
  queVe: async (p, ids) => (/** @type {any[]} */ (await getPrismaClient().$queryRaw(Prisma.sql`SELECT a.id FROM "AvisoInterno" a WHERE ${alcance(p)} AND a.id = ANY(${lista(ids)})`))).map((l) => l.id),
  /** @param {any} pessoa @param {string[]} ids @param {string} acao @param {Date|null} ate */
  marcar: async (pessoa, ids, acao, ate) => {
    const agora = new Date();
    const dados = /** @type {any} */ ({ ler: { lido_em: agora }, nao_ler: { lido_em: null }, arquivar: { arquivado_em: agora }, restaurar: { arquivado_em: null, adiado_ate: null }, adiar: { adiado_ate: ate, lido_em: agora } })[acao];
    await getPrismaClient().$transaction(async (tx) => {
      const chave = { cliente_id: pessoa.clienteId, usuario_id: pessoa.usuarioId };
      await tx.avisoDaPessoa.createMany({ data: ids.map((aviso_id) => ({ ...chave, aviso_id })), skipDuplicates: true });
      await tx.avisoDaPessoa.updateMany({ where: { ...chave, aviso_id: { in: ids } }, data: dados });
    });
  },
  /** @param {any} pessoa */
  preferencias: (pessoa) => getPrismaClient().preferenciaDeAviso.findUnique({ where: { cliente_id_usuario_id: { cliente_id: pessoa.clienteId, usuario_id: pessoa.usuarioId } } }),
  /** @param {any} pessoa @param {any} dados */
  guardarPreferencias: async (pessoa, dados) => {
    const chave = { cliente_id: pessoa.clienteId, usuario_id: pessoa.usuarioId };
    await getPrismaClient().preferenciaDeAviso.upsert({ where: { cliente_id_usuario_id: chave }, create: { ...chave, ...dados }, update: dados });
  },
  /** @param {any} pessoa @param {string} empresaId */
  horaDaFazenda: async (pessoa, empresaId) => {
    const e = await getPrismaClient().empresa.findUnique({ where: { cliente_id_id: { cliente_id: pessoa.clienteId, id: empresaId } }, select: { fuso_horario: true } });
    return Number(new Intl.DateTimeFormat('en-GB', { timeZone: normalizarFusoIana(e?.fuso_horario) || 'UTC', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  },
});
