#!/usr/bin/env node
/**
 * Mede as leituras quentes em SQL, com EXPLAIN (ANALYZE, BUFFERS), num banco local da carga (D-PROD-701). Só lê.
 *   … node scripts/performance/carga/medir-consultas.mjs [filtro] [--plano]
 *
 * Cada consulta roda 5 vezes na mesma conexão e sai a mediana, com o cache quente. `PERF_SAIDA` grava o JSON.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { descreverUrl } from '../benchGuard.mjs';
import { mediana, r2, validarAmbienteCarga } from './cenarios.mjs';

const guard = validarAmbienteCarga(process.env);
if (!guard.ok) {
  console.error(`carga: RECUSADO — ${/** @type {{ motivo: string }} */ (guard).motivo}`);
  process.exit(2);
}
const url = /** @type {{ url: string }} */ (guard).url;
const VEZES = 5;
const filtro = process.argv.slice(2).find((a) => !a.startsWith('--'));
const comPlano = process.argv.includes('--plano');

const { PrismaClient } = await import('@prisma/client');
const unica = new URL(url);
unica.searchParams.set('connection_limit', '1');
const db = new PrismaClient({ datasources: { db: { url: unica.toString() } }, log: ['error'] });

/** Os valores da fazenda 1 (a do cliente grande). */
const [valores] = /** @type {any[]} */ (
  await db.$queryRaw`SELECT e.cliente_id AS cli, e.id AS emp,
    (SELECT id FROM "AreaPastagem" a WHERE a.empresa_id = e.id ORDER BY id LIMIT 1) AS area,
    (SELECT array_agg(id)::text FROM "PosicaoRebanho" p WHERE p.empresa_id = e.id AND p.quantidade_cabecas > 0) AS pos,
    (SELECT id FROM "PontoSuplementacao" a WHERE a.empresa_id = e.id ORDER BY id LIMIT 1) AS ponto,
    (SELECT id FROM "SuplementacaoEvento" a WHERE a.empresa_id = e.id ORDER BY id DESC LIMIT 1) AS sup,
    (SELECT id FROM "Usuario" u WHERE u.cliente_id = e.cliente_id ORDER BY id LIMIT 1) AS usr,
    (SELECT login FROM "Usuario" u WHERE u.cliente_id = e.cliente_id ORDER BY login DESC LIMIT 1) AS login
    FROM "Empresa" e WHERE e.numero_empresa = 1`
);
if (!valores) {
  console.error('carga: banco sem a carga (rode gerar.mjs antes).');
  await db.$disconnect();
  process.exit(2);
}

const arquivo = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'consultas', 'leituras.sql'), 'utf8');
const blocos = arquivo
  .split(/^-- @/m)
  .slice(1)
  .map((b) => {
    const [cabeca, ...resto] = b.split('\n');
    return { nome: cabeca.trim().split(/\s/)[0], sql: resto.join('\n').trim().replace(/;$/, '') };
  });

/** O que chama a atenção no plano: varredura inteira, muita linha descartada, ordenação grande. */
const observar = (/** @type {any} */ no, /** @type {Set<string>} */ obs) => {
  const lidas = (no['Actual Rows'] ?? 0) * (no['Actual Loops'] ?? 1) + (no['Rows Removed by Filter'] ?? 0);
  if (/Seq Scan$/.test(no['Node Type']) && lidas > 500) obs.add(`varre ${no['Relation Name']} (${lidas})`);
  else if ((no['Rows Removed by Filter'] ?? 0) * (no['Actual Loops'] ?? 1) > 500) obs.add(`${no['Index Name'] ?? no['Node Type']} descarta ${no['Rows Removed by Filter']}`);
  if (no['Index Name']) obs.add(`usa ${no['Index Name']}`);
  if (no['Node Type'] === 'Sort' && (no['Actual Rows'] > 500 || no['Sort Space Type'] === 'Disk')) obs.add(`ordena ${no['Actual Rows']} (${no['Sort Space Type']})`);
  for (const filho of no.Plans ?? []) observar(filho, obs);
};

/** @type {Record<string, unknown>} */
const resultado = {};
console.error(`carga: consultas em ${descreverUrl(url)} (mediana de ${VEZES})`);
for (const { nome, sql } of blocos) {
  if (filtro && !new RegExp(filtro).test(nome)) continue;
  const texto = sql.replace(/:(cli|emp|area|pos|ponto|sup|usr|login):/g, (_, k) => `'${String(valores[k]).replace(/'/g, "''")}'`);
  const planos = [];
  for (let i = 0; i < VEZES; i += 1) {
    const linhas = /** @type {any[]} */ (await db.$queryRawUnsafe(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${texto}`));
    planos.push(linhas[0]['QUERY PLAN'][0]);
  }
  const no = planos[planos.length - 1].Plan;
  const obs = new Set();
  observar(no, obs);
  const linha = {
    ms: r2(mediana(planos.map((p) => p['Execution Time']))),
    planejar_ms: r2(mediana(planos.map((p) => p['Planning Time']))),
    linhas: no['Actual Rows'],
    blocos: no['Shared Hit Blocks'] + no['Shared Read Blocks'],
    observacoes: [...obs],
  };
  resultado[nome] = linha;
  console.log(`${nome.padEnd(34)}${String(linha.ms).padStart(9)} ms ${String(linha.linhas).padStart(7)} linhas ${String(linha.blocos).padStart(7)} blocos  ${linha.observacoes.join('; ').slice(0, 200)}`);
  if (comPlano) console.log(JSON.stringify(no, null, 1));
}
if (process.env.PERF_SAIDA) writeFileSync(process.env.PERF_SAIDA, JSON.stringify(resultado, null, 2));
await db.$disconnect();
