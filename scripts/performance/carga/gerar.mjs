#!/usr/bin/env node
/**
 * Enche um banco LOCAL e descartável com dados sintéticos (D-PROD-701). Uso (ver README.md):
 *   PERF_TEST_LOCAL=sim DATABASE_URL=postgresql://…@localhost:5432/maike_perf node scripts/performance/carga/gerar.mjs pequeno
 *
 * O banco precisa existir, estar VAZIO e com as migrations aplicadas. A trava roda antes de abrir conexão; o próprio SQL
 * confere de novo o nome do banco, os papéis de banco hospedado e se já há cliente. Precisa do `psql`.
 */

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { descreverUrl } from '../benchGuard.mjs';
import { ARQUIVOS_SQL, CENARIOS, validarAmbienteCarga, variaveisDoCenario } from './cenarios.mjs';

const falhar = (/** @type {string} */ msg) => {
  console.error(`carga: RECUSADO — ${msg}`);
  process.exit(2);
};

const guard = validarAmbienteCarga(process.env);
if (!guard.ok) falhar(/** @type {{ motivo: string }} */ (guard).motivo);
const url = /** @type {{ url: string }} */ (guard).url;
const variaveis = variaveisDoCenario(process.argv[2]);
if (!variaveis) falhar(`cenário inválido: use ${Object.keys(CENARIOS).join(', ')}.`);

const SQL = join(dirname(fileURLToPath(import.meta.url)), 'sql');
/** A senha vai pelo ambiente: a linha de comando aparece na lista de processos. */
const u = new URL(url);
const ambiente = { ...process.env, PGPASSWORD: decodeURIComponent(u.password) };
u.password = '';

/** @param {string[]} args */
const psql = (args) => {
  const r = spawnSync('psql', [u.toString(), '-v', 'ON_ERROR_STOP=1', ...args], { stdio: 'inherit', env: ambiente });
  if (r.error) falhar(`psql não rodou (${/** @type {any} */ (r.error).code}).`);
  if (r.status !== 0) process.exit(r.status ?? 1);
};

console.error(`carga: ${process.argv[2]} em ${descreverUrl(url)}`);
for (const arquivo of ARQUIVOS_SQL) {
  const t0 = performance.now();
  // Um arquivo por transação: se falhar, nada dele fica.
  psql([.../** @type {string[]} */ (variaveis).flatMap((v) => ['-v', v]), '-q', '-1', '-f', join(SQL, arquivo)]);
  console.error(`carga: ${arquivo} em ${Math.round(performance.now() - t0)} ms`);
}
psql(['-q', '-c', 'DROP SCHEMA gerador CASCADE']);
psql(['-q', '-c', 'VACUUM ANALYZE']);
psql(['-f', join(SQL, '99-conferencia.sql')]);
