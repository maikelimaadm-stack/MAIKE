#!/usr/bin/env node
/**
 * D-PROD-528 — dá o ID Global aos lançamentos que já existiam. Ver idGlobalNumerarAntigosLib.mjs.
 *
 * Uso:
 *   node scripts/ops/id-global-numerar-antigos.mjs --sql            imprime o SQL (para o SQL Editor), nada é gravado
 *   ID_GLOBAL_CONFIRM=sim ID_GLOBAL_DATABASE_URL='...' node scripts/ops/id-global-numerar-antigos.mjs --aplicar
 *
 * Segurança: só lê ID_GLOBAL_DATABASE_URL (nunca DATABASE_URL) e não imprime a URL. Alvo fora de localhost exige
 * ID_GLOBAL_EXPECTED_SYSTEM_IDENTIFIER igual ao do banco. Idempotente.
 *
 * Exit: 0 ok · 1 falha técnica · 2 uso incorreto · 3 recusado (nada gravado)
 */

import { PrismaClient } from '@prisma/client';

import { numerarLancamentosAntigos, sqlCompleto } from './idGlobalNumerarAntigosLib.mjs';

const NOME = 'id-global-numerar-antigos';
const args = process.argv.slice(2);
const uso = (msg) => {
  console.error(`${NOME}: ${msg}`);
  process.exit(2);
};

if (args.length !== 1 || !['--sql', '--aplicar'].includes(args[0])) uso('use --sql ou --aplicar');
if (args[0] === '--sql') {
  console.log(sqlCompleto());
  process.exit(0);
}

const url = process.env.ID_GLOBAL_DATABASE_URL;
if (!url) uso('ID_GLOBAL_DATABASE_URL ausente');
if (process.env.ID_GLOBAL_CONFIRM !== 'sim') uso('--aplicar exige ID_GLOBAL_CONFIRM=sim');
let host;
try {
  host = new URL(url).hostname;
} catch {
  uso('ID_GLOBAL_DATABASE_URL inválida');
}

const prisma = new PrismaClient({ datasources: { db: { url } } });
try {
  if (!['localhost', '127.0.0.1', '::1'].includes(String(host))) {
    const esperado = process.env.ID_GLOBAL_EXPECTED_SYSTEM_IDENTIFIER;
    if (!esperado) uso('alvo remoto exige ID_GLOBAL_EXPECTED_SYSTEM_IDENTIFIER');
    const [{ sid }] = await prisma.$queryRaw`SELECT system_identifier::text AS sid FROM pg_control_system()`;
    if (sid !== esperado) {
      console.error(`${NOME}: RECUSADO — system_identifier do alvo não confere; nada gravado`);
      process.exit(3);
    }
  }
  const [{ existe }] = await prisma.$queryRaw`SELECT to_regclass('public.registro_global') IS NOT NULL AS existe`;
  if (!existe) {
    console.error(`${NOME}: RECUSADO — aplique antes a migration 20261218100000_registro_global; nada gravado`);
    process.exit(3);
  }
  const n = await numerarLancamentosAntigos(prisma);
  console.log(`${NOME}: ${n} lançamento(s) antigo(s) numerado(s)`);
} catch (e) {
  console.error(`${NOME}: falha — ${e?.message ?? e}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
