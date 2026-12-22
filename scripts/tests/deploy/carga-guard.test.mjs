/**
 * D-PROD-701 — a carga sintética recusa banco errado ANTES de abrir conexão.
 *
 * Os três scripts de `scripts/performance/carga` rodam em processo filho, com ambiente limpo. Recusa = saída 2, a
 * palavra RECUSADO e nenhuma credencial no texto. Nenhum banco é usado.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { ARQUIVOS_SQL, CENARIOS, mediana, percentil, validarAmbienteCarga, variaveisDoCenario } from '../../performance/carga/cenarios.mjs';

const PASTA = 'scripts/performance/carga';
const SCRIPTS = Object.freeze([['gerar.mjs', 'pequeno'], ['medir-consultas.mjs'], ['medir-api.mjs']]);
const LOCAL = 'postgresql://perf:segredo-local@localhost:5433/maike_perf';
const REMOTO = 'postgresql://postgres:segredo-remoto@banco.exemplo.com:5432/maike_perf';
const HOSPEDADO = 'postgresql://postgres.abc:segredo-remoto@aws-0-sa-east-1.pooler.supabase.com:6543/postgres';

const rodar = (/** @type {readonly string[]} */ [script, ...args], /** @type {Record<string, string>} */ vars, dotenv = '') => {
  const cwd = mkdtempSync(join(tmpdir(), 'carga-guard-'));
  try {
    if (dotenv) writeFileSync(join(cwd, '.env'), dotenv);
    const r = spawnSync(process.execPath, [resolve(PASTA, script), ...args], { cwd, env: { PATH: process.env.PATH, HOME: cwd, ...vars }, encoding: 'utf8', timeout: 20000 });
    return { status: r.status, saida: `${r.stdout}\n${r.stderr}` };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
};
const recusado = (r, trecho) => {
  assert.equal(r.status, 2, r.saida);
  assert.match(r.saida, /RECUSADO/);
  assert.match(r.saida, trecho);
  assert.doesNotMatch(r.saida, /segredo-(local|remoto)/, 'credencial no texto');
};

describe('carga sintética — trava de ambiente', () => {
  for (const script of SCRIPTS) {
    test(`${script[0]}: recusa sem o opt-in, servidor remoto, banco hospedado, nome sem "perf" e alias diferente`, () => {
      recusado(rodar(script, { DATABASE_URL: LOCAL }), /PERF_TEST_LOCAL/);
      recusado(rodar(script, { PERF_TEST_LOCAL: 'sim', DATABASE_URL: REMOTO }), /não é local/);
      recusado(rodar(script, { PERF_TEST_LOCAL: 'sim', DATABASE_URL: HOSPEDADO }), /remoto/);
      recusado(rodar(script, { PERF_TEST_LOCAL: 'sim', DATABASE_URL: LOCAL.replace('maike_perf', 'maike_test') }), /"perf" no nome/);
      recusado(rodar(script, { PERF_TEST_LOCAL: 'sim', DATABASE_URL: LOCAL, POSTGRES_PRISMA_URL: REMOTO }), /POSTGRES_PRISMA_URL/);
    });
  }

  test('medir-api.mjs: o alias remoto escondido no .env também é recusado', () => {
    recusado(rodar(['medir-api.mjs'], { PERF_TEST_LOCAL: 'sim', DATABASE_URL: LOCAL }, `POSTGRES_PRISMA_URL=${REMOTO}\n`), /POSTGRES_PRISMA_URL/);
  });

  test('gerar.mjs: cenário que não existe é recusado', () => {
    for (const nome of ['', 'enorme', 'constructor']) recusado(rodar(['gerar.mjs', nome], { PERF_TEST_LOCAL: 'sim', DATABASE_URL: LOCAL }), /cenário inválido/);
  });

  test('o ambiente certo passa; os cenários e os arquivos do gerador existem', () => {
    const certo = validarAmbienteCarga({ PERF_TEST_LOCAL: 'sim', DATABASE_URL: LOCAL });
    assert.equal(certo.ok, true);
    assert.deepEqual(Object.keys(CENARIOS), ['pequeno', 'medio', 'longo', 'grande']);
    assert.deepEqual(variaveisDoCenario('pequeno'), ['n_cli=1', 'n_emp=3', 'n_cab=5000', 'n_usr=10', 'n_mov=10000']);
    for (const c of Object.values(CENARIOS)) assert.equal(c.fazendas % c.clientes, 0, 'fazendas divididas igualmente entre os clientes');
    for (const arquivo of [...ARQUIVOS_SQL, '99-conferencia.sql']) assert.ok(existsSync(join(PASTA, 'sql', arquivo)), arquivo);
  });

  test('percentil e mediana', () => {
    const v = Array.from({ length: 100 }, (_, i) => 100 - i);
    assert.deepEqual([percentil(v, 50), percentil(v, 95), percentil(v, 99), mediana([3, 1, 2]), percentil([], 50)], [50, 95, 99, 2, null]);
  });
});
