/**
 * D-PROD-704 — `schema.prisma` e as migrations descrevem o mesmo banco. O banco de teste nasce vazio e recebe todas as
 * migrations pelo runner de deploy; aqui o Prisma compara esse banco com o schema (`migrate diff`, só leitura) e a
 * diferença, em SQL, tem de ser a lista conhecida (hoje, nenhuma). Pega o campo, o tipo, o padrão, o índice ou a chave
 * que entrou de um lado só: o erro que só apareceria em produção.
 *
 * O Prisma não representa e por isso não compara: CHECK, gatilho, função, a condição de índice parcial, RLS e permissões.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { encerrar } from './helpers.mjs';
import { prisma } from './gestaoP3Cenario.mjs';

const RAIZ = fileURLToPath(new URL('../..', import.meta.url));
const SCHEMA = join(RAIZ, 'backend/prisma/schema.prisma');
/** Diferenças aceitas (uma instrução SQL por item), cada uma com o motivo ao lado. Nenhuma hoje. @type {string[]} */
const CONHECIDAS = [];

after(encerrar);

/** As instruções que levariam o banco das migrations ao schema. @param {string} schema @returns {string[]} */
const diferencas = (schema) => {
  const r = spawnSync(process.execPath, [join(RAIZ, 'node_modules/prisma/build/index.js'), 'migrate', 'diff', '--from-url', String(process.env.DATABASE_URL), '--to-schema-datamodel', schema, '--script'], { cwd: RAIZ, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.replace(/^--.*$/gm, '').split(/;\s*$/m).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
};

test('o banco feito pelas migrations é o do schema.prisma', async () => {
  const pastas = readdirSync(join(RAIZ, 'backend/prisma/migrations'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const aplicadas = /** @type {Array<{ nome: string }>} */ (await prisma().$queryRaw`SELECT migration_name AS nome FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1`);
  assert.deepEqual(aplicadas.map((x) => x.nome).sort(), pastas, 'o banco de teste está com todas as migrations (rode pelo test:backend)');
  assert.deepEqual(diferencas(SCHEMA), CONHECIDAS, 'schema.prisma e migrations divergem: falta uma migration, ou o schema não acompanhou a que entrou');
});

test('a conferência enxerga a diferença: campo, tabela e índice que só existem no schema', () => {
  const dir = mkdtempSync(join(tmpdir(), 'maike-schema-'));
  try {
    const original = readFileSync(SCHEMA, 'utf8');
    const trocar = (de, para) => {
      const novo = original.replace(de, para);
      assert.notEqual(novo, original, `o schema mudou: ${de}`);
      writeFileSync(join(dir, 'schema.prisma'), novo);
      return diferencas(join(dir, 'schema.prisma')).join('\n');
    };
    assert.match(trocar(/^model Setor \{$/m, 'model Setor {\n  campo_de_teste String?'), /ALTER TABLE "Setor" ADD COLUMN "campo_de_teste" TEXT/);
    assert.match(trocar(/$(?![\s\S])/, '\nmodel TabelaDeTeste {\n  id String @id\n  dono String\n\n  @@index([dono])\n}\n'), /CREATE TABLE "TabelaDeTeste"[\s\S]*CREATE INDEX "TabelaDeTeste_dono_idx"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
