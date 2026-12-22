#!/usr/bin/env node
/**
 * Apaga TUDO da conta demo dos revisores (Cliente `fazenda-demonstracao` e todas as linhas dele).
 *
 * Uso:
 *   node scripts/ops/limpar-demo-revisor.mjs                       # DRY-RUN: só conta linhas por tabela
 *   node scripts/ops/limpar-demo-revisor.mjs --executar            # apaga (uma transação)
 *   node scripts/ops/limpar-demo-revisor.mjs --emitir-sql=arq.sql  # grava o SQL, sem conectar
 *
 * Banco: DATABASE_URL ou MIGRATION_DATABASE_URL. Nunca imprime a URL. Para `--executar`, tem de ser a conexão do DONO das
 * tabelas: o papel do servidor não apaga a trilha de auditoria (D-PROD-703).
 *
 * Segurança: só `DELETE ... WHERE cliente_id = <id do cliente demo>` e `DELETE FROM "Cliente" WHERE id = ... AND codigo = ...`.
 * Aborta se o nome do cliente não for o da demo. Documentação: docs/conta-demo-revisor.md
 */

import { writeFileSync, chmodSync } from 'node:fs';
import { DEMO, identSql, lerArgs, ordenarFilhasPrimeiro, sqlLimpeza } from './demoRevisorLib.mjs';

const falhar = (m) => {
  console.error(`ops:limpar-demo-revisor — FALHOU\n\n  ${m}\n`);
  process.exit(1);
};

const args = lerArgs(process.argv.slice(2));
const executar = args.executar === true;

if (typeof args['emitir-sql'] === 'string') {
  writeFileSync(args['emitir-sql'], sqlLimpeza(), { mode: 0o600 });
  chmodSync(args['emitir-sql'], 0o600);
  console.log(`ops:limpar-demo-revisor — SQL gravado em ${args['emitir-sql']} (nada foi executado).`);
  process.exit(0);
}

const url = process.env.DATABASE_URL || process.env.MIGRATION_DATABASE_URL;
if (!url) falhar('defina DATABASE_URL (ou MIGRATION_DATABASE_URL), ou use --emitir-sql=ARQUIVO.');

const { PrismaClient } = await import('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url } } });

/** Contagem de linhas do cliente por tabela (só tabelas com linhas). */
const contar = async (tabelas, clienteId) => {
  const out = {};
  for (const t of tabelas) {
    const [{ n }] = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM public.${identSql(t)} WHERE cliente_id = $1`, clienteId);
    if (n > 0) out[t] = n;
  }
  return out;
};

const principal = async () => {
  const [cli] = await prisma.$queryRawUnsafe('SELECT id, nome FROM "Cliente" WHERE codigo = $1', DEMO.clienteCodigo);
  if (!cli) {
    console.log('ops:limpar-demo-revisor — cliente demo não existe: nada a fazer.');
    return;
  }
  if (cli.nome !== DEMO.clienteNome) falhar('o cliente com esse código não tem o nome da demo: abortado por segurança.');

  const tabelas = (
    await prisma.$queryRawUnsafe(
      `SELECT c.table_name AS t FROM information_schema.columns c
       JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
       WHERE c.table_schema = 'public' AND c.column_name = 'cliente_id'`
    )
  ).map((r) => r.t);
  const arestas = await prisma.$queryRawUnsafe(
    `SELECT cl.relname AS filha, pl.relname AS pai
     FROM pg_constraint k JOIN pg_class cl ON cl.oid = k.conrelid JOIN pg_class pl ON pl.oid = k.confrelid
     JOIN pg_namespace n ON n.oid = cl.relnamespace
     WHERE k.contype = 'f' AND n.nspname = 'public'`
  );
  const ordem = ordenarFilhasPrimeiro(tabelas, arestas);

  const antes = await contar(ordem, cli.id);
  const totalAntes = Object.values(antes).reduce((a, b) => a + b, 0);
  console.log(`ops:limpar-demo-revisor — ${executar ? 'EXECUTAR' : 'DRY-RUN'} — ${tabelas.length} tabelas com cliente_id; ${totalAntes} linhas do cliente demo`);
  for (const [t, n] of Object.entries(antes)) console.log(`  ${t}: ${n}`);
  if (!executar) {
    console.log('\n(dry-run: nada foi apagado; use --executar)');
    return;
  }

  const [{ pode }] = await prisma.$queryRawUnsafe(`SELECT has_table_privilege('public."AuditLog"', 'DELETE') AS pode`);
  if (!pode) falhar('esta conexão não pode apagar a trilha de auditoria: use a do dono das tabelas (a das migrations). Nada foi apagado.');

  // Passes com savepoint: tabela que ainda tem filha espera o passe seguinte (ciclos e auto-referências).
  await prisma.$transaction(
    async (tx) => {
      let pendentes = [...ordem];
      for (let passe = 0; pendentes.length && passe <= ordem.length; passe++) {
        const falhas = [];
        let apagou = false;
        for (const t of pendentes) {
          await tx.$executeRawUnsafe('SAVEPOINT limpeza');
          try {
            const n = await tx.$executeRawUnsafe(`DELETE FROM public.${identSql(t)} WHERE cliente_id = $1`, cli.id);
            if (n > 0) apagou = true;
            await tx.$executeRawUnsafe('RELEASE SAVEPOINT limpeza');
          } catch {
            await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT limpeza');
            falhas.push(t);
          }
        }
        if (falhas.length && !apagou) throw new Error(`dependências de FK não resolvidas em: ${falhas.join(', ')}`);
        pendentes = falhas;
      }
      if (pendentes.length) throw new Error(`tabelas não esvaziadas: ${pendentes.join(', ')}`);
      await tx.$executeRawUnsafe('DELETE FROM "Cliente" WHERE id = $1 AND codigo = $2', cli.id, DEMO.clienteCodigo);
    },
    { timeout: 300000, maxWait: 30000 }
  );

  const depois = await contar(ordem, cli.id);
  const [{ n: restaCliente }] = await prisma.$queryRawUnsafe('SELECT count(*)::int AS n FROM "Cliente" WHERE codigo = $1', DEMO.clienteCodigo);
  const totalDepois = Object.values(depois).reduce((a, b) => a + b, 0);
  console.log(`\nDepois: ${totalDepois} linhas nas tabelas do cliente; cliente demo ${restaCliente ? 'AINDA EXISTE' : 'removido'}.`);
  if (totalDepois || restaCliente) falhar('sobraram linhas.');
};

try {
  await principal();
} catch (e) {
  falhar(`${e.message?.split('\n')[0] ?? e}`);
} finally {
  await prisma.$disconnect();
}
