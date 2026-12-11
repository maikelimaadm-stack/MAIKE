#!/usr/bin/env node
/**
 * Seed da conta demo dos revisores das lojas ("Fazenda Demonstração").
 *
 * Uso:
 *   node scripts/ops/seed-demo-revisor.mjs                       # DRY-RUN: só leitura, imprime o plano
 *   node scripts/ops/seed-demo-revisor.mjs --executar            # cria o que faltar (idempotente)
 *   --fase=conta|dados|tudo   (padrão tudo)
 *   --api=URL                 (padrão API_PADRAO; env MAIKE_API_URL)
 *   --credenciais=ARQUIVO     (env DEMO_REVISOR_CREDENCIAIS; padrão ~/.config/maike/demo-revisor.cred)
 *   --emitir-sql=ARQUIVO      fase conta sem conectar: grava o SQL equivalente
 *
 * Fase conta: Prisma (DATABASE_URL ou MIGRATION_DATABASE_URL). Fase dados: só API HTTP, logando como o revisor.
 * Nunca imprime senha, hash, token nem URL de banco. Documentação: docs/conta-demo-revisor.md
 */

import { homedir } from 'node:os';
import { join } from 'node:path';
import { chmodSync, writeFileSync } from 'node:fs';
import {
  API_PADRAO, DEMO, criarCliente, gerarSenha, gravarCredenciais, lerArgs, lerCredenciais, novoCuid, sqlConta,
} from './demoRevisorLib.mjs';
import { semearDados } from './demoRevisorSeedDados.mjs';

const falhar = (m) => {
  console.error(`ops:seed-demo-revisor — FALHOU\n\n  ${m}\n`);
  process.exit(1);
};

const args = lerArgs(process.argv.slice(2));
const fase = args.fase || 'tudo';
if (!['conta', 'dados', 'tudo'].includes(fase)) falhar('--fase deve ser conta, dados ou tudo.');
const executar = args.executar === true;
const api = args.api || process.env.MAIKE_API_URL || API_PADRAO;
const arqCred = args.credenciais || process.env.DEMO_REVISOR_CREDENCIAIS || join(homedir(), '.config', 'maike', 'demo-revisor.cred');
const arqSql = typeof args['emitir-sql'] === 'string' ? args['emitir-sql'] : null;

console.log(`ops:seed-demo-revisor — ${executar ? 'EXECUTAR' : 'DRY-RUN'} — fase=${fase} — api=${api}`);

/** Credenciais: lê do arquivo; se faltar e houver permissão de escrita, gera e grava (chmod 600). */
const obterCredenciais = ({ podeGerar }) => {
  let cred = lerCredenciais(arqCred);
  if (!cred && podeGerar) {
    cred = { login: DEMO.usuarioLogin, senha: gerarSenha() };
    gravarCredenciais(arqCred, cred, api.replace(/\/api\/native\/?$/, ''));
    console.log(`  credenciais geradas e gravadas em ${arqCred} (chmod 600)`);
  }
  return cred;
};

/** Fase conta via Prisma: cria Cliente e Usuario se faltarem; nunca altera existentes. */
const faseConta = async () => {
  console.log('\n[conta]');
  if (arqSql) {
    const cred = obterCredenciais({ podeGerar: true });
    const { gerarSenhaHash } = await import('../../backend/src/modules/auth/authService.js');
    const sql = sqlConta({ clienteId: novoCuid(), usuarioId: novoCuid(), senhaHash: await gerarSenhaHash(cred.senha) });
    writeFileSync(arqSql, sql, { mode: 0o600 });
    chmodSync(arqSql, 0o600);
    console.log(`  SQL gravado em ${arqSql} (chmod 600; contém o hash — apague após aplicar). Nada foi conectado.`);
    return;
  }
  const url = process.env.DATABASE_URL || process.env.MIGRATION_DATABASE_URL;
  if (!url) {
    if (executar) falhar('fase conta: defina DATABASE_URL (ou MIGRATION_DATABASE_URL), ou use --emitir-sql=ARQUIVO.');
    console.log('  sem DATABASE_URL: não foi possível verificar o banco. Plano: criaria Cliente e Usuario se não existirem.');
    return;
  }
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const cliente = await prisma.cliente.findUnique({ where: { codigo: DEMO.clienteCodigo } });
    const emUso = await prisma.usuario.findFirst({
      where: { ativo: true, login: { equals: DEMO.usuarioLogin, mode: 'insensitive' }, ...(cliente ? { NOT: { cliente_id: cliente.id } } : {}) },
      select: { id: true },
    });
    if (emUso) falhar('o login demo já é usado por conta ATIVA de outro cliente: abortado.');
    const usuario = cliente
      ? await prisma.usuario.findFirst({ where: { cliente_id: cliente.id, login: { equals: DEMO.usuarioLogin, mode: 'insensitive' } }, select: { id: true } })
      : null;
    console.log(`  Cliente '${DEMO.clienteCodigo}': ${cliente ? 'já existe' : 'criaria 1'}`);
    console.log(`  Usuario '${DEMO.usuarioLogin}': ${usuario ? 'já existe (não é alterado)' : 'criaria 1'}`);
    if (!executar || (cliente && usuario)) return;

    const cred = obterCredenciais({ podeGerar: true });
    const { gerarSenhaHash } = await import('../../backend/src/modules/auth/authService.js');
    const senhaHash = await gerarSenhaHash(cred.senha);
    await prisma.$transaction(async (tx) => {
      const c = cliente ?? (await tx.cliente.create({ data: { codigo: DEMO.clienteCodigo, nome: DEMO.clienteNome, ativo: true } }));
      if (!usuario) {
        await tx.usuario.create({
          data: { cliente_id: c.id, nome: DEMO.usuarioNome, login: DEMO.usuarioLogin, senha_hash: senhaHash, ativo: true, papel_tenant: 'administrador', troca_senha_pendente: false },
        });
      }
    });
    console.log('  conta criada.');
  } finally {
    await prisma.$disconnect();
  }
};

const principal = async () => {
  if (fase === 'conta' || fase === 'tudo') await faseConta();
  if (fase === 'dados' || fase === 'tudo') {
    console.log('\n[dados]');
    const cred = obterCredenciais({ podeGerar: false });
    const cliente = criarCliente({ base: api });
    let logou = false;
    if (cred) {
      const r = await cliente.login(cred.login, cred.senha);
      logou = r.ok;
      if (!r.ok) console.log(`  login do revisor recusado (HTTP ${r.status}${r.codigo ? `, ${r.codigo}` : ''}).`);
    } else {
      console.log(`  arquivo de credenciais ausente (${arqCred}).`);
    }
    if (!logou && executar) falhar('fase dados: não foi possível entrar como o revisor (rode a fase conta antes e confira as credenciais).');
    if (!logou) console.log('  DRY-RUN sem leitura: o plano abaixo assume que nada existe ainda.');
    await semearDados({ cliente, executar, logado: logou });
  }
};

try {
  await principal();
} catch (e) {
  falhar(String(e.message ?? e).split('\n')[0]);
}
