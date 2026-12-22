#!/usr/bin/env node
/**
 * Mede as leituras do app pela API, com o Fastify REAL numa porta local e pessoas ao mesmo tempo (D-PROD-701).
 *   PERF_TEST_LOCAL=sim DATABASE_URL=…/maike_perf_medio node scripts/performance/carga/medir-api.mjs
 *
 * Cada "pessoa" pede as rotas de `rotas.mjs` em ordem sorteada (sempre a mesma sorte), uma atrás da outra, sem pausa: é
 * mais pesado do que gente usando o app. Cliente e servidor dividem a mesma máquina, então os números servem para
 * comparar antes e depois, não para prometer o tempo de produção.
 *
 *   PERF_PESSOAS  concorrências (padrão 1,10,50)      PERF_VOLTAS  voltas de cada pessoa no rodízio (padrão 2)
 *   PERF_RODADAS  repetições de tudo; sai a mediana (padrão 3)      PERF_ROTAS  filtro por nome (regex)
 *   PERF_SAIDA    grava o JSON, com cada rodada
 *
 * Só escreve o que a própria medição precisa: um usuário administrador sintético (senha em bcrypt), apagado no fim.
 */

import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import { performance } from 'node:perf_hooks';

import { config as carregarDotenv } from 'dotenv';

import { descreverUrl, servidoresPermitidos, validarIdentidadeConexao } from '../benchGuard.mjs';
import { mediana, percentil, r2, validarAmbienteCarga } from './cenarios.mjs';
import { rotasDaMedicao } from './rotas.mjs';

const falhar = (/** @type {string} */ msg) => {
  console.error(`carga: RECUSADO — ${msg}`);
  process.exit(2);
};

// O `.env` entra antes da trava, como o backend o lê: um alias remoto escondido nele também é recusado.
carregarDotenv({ quiet: true });
const guard = validarAmbienteCarga(process.env);
if (!guard.ok) falhar(/** @type {{ motivo: string }} */ (guard).motivo);
const { url, banco } = /** @type {{ url: string, banco: string }} */ (guard);
process.env.AUTH_SECRET ||= randomBytes(32).toString('hex');
process.env.FRONTEND_ORIGINS ||= 'http://localhost:5173';
// O limite de pedidos por minuto protege a produção; aqui todas as "pessoas" usam a mesma sessão. Só vale neste processo.
process.env.RATE_LIMIT_SESSAO_POR_MINUTO = '1000000';
process.env.RATE_LIMIT_IP_POR_MINUTO = '1000000';

const { env: envBackend } = await import('../../../backend/src/config/env.js');
if (envBackend.databaseUrl !== url || envBackend.nodeEnv === 'production') falhar('a configuração do backend não é a aprovada.');

const lista = (/** @type {string|undefined} */ v, /** @type {number[]} */ padrao) => {
  const n = (v ?? '').split(',').map(Number).filter((x) => Number.isInteger(x) && x > 0);
  return n.length ? n : padrao;
};
const PESSOAS = lista(process.env.PERF_PESSOAS, [1, 10, 50]);
const [VOLTAS] = lista(process.env.PERF_VOLTAS, [2]);
const [RODADAS] = lista(process.env.PERF_RODADAS, [3]);

const { getPrismaClient, closePrismaClient } = await import('../../../backend/src/database/prismaClient.js');
const { gerarSenhaHash } = await import('../../../backend/src/modules/auth/authService.js');
const { adquirirLockBench } = await import('../benchEscopo.mjs');
const prisma = getPrismaClient();

const [identidade] = /** @type {any[]} */ (
  await prisma.$queryRaw`SELECT current_database() AS banco, inet_server_addr()::text AS servidor,
    (SELECT count(*)::int FROM pg_roles WHERE rolname IN ('supabase_admin','authenticator','supabase_auth_admin')) AS "rolesSupabase"`
);
const conexao = validarIdentidadeConexao(identidade, banco, servidoresPermitidos(process.env.PERF_SERVIDOR_PERMITIDO));
if (!conexao.ok) {
  await closePrismaClient();
  falhar(`identidade da conexão: ${/** @type {{ motivo: string }} */ (conexao).motivo}`);
}
const trava = await adquirirLockBench(url);
if (!trava.ok) {
  await closePrismaClient();
  falhar('outra medição está ativa neste banco. Nada foi alterado.');
}

const fazenda = await prisma.empresa.findFirst({ where: { numero_empresa: 1 }, orderBy: { id: 'asc' }, select: { id: true, cliente_id: true } });
/** @type {{ id: string } | null} */
let pessoa = null;
/** @type {import('fastify').FastifyInstance | null} */
let app = null;

const limpar = async () => {
  if (app) await app.close().catch(() => {});
  app = null;
  if (pessoa && fazenda) {
    await prisma.auditLog.deleteMany({ where: { cliente_id: fazenda.cliente_id, usuario_id: pessoa.id } });
    await prisma.usuario.deleteMany({ where: { cliente_id: fazenda.cliente_id, id: pessoa.id } });
    pessoa = null;
  }
  await trava.liberar().catch(() => {});
  await closePrismaClient();
};
for (const sinal of ['SIGINT', 'SIGTERM']) process.once(sinal, () => void limpar().finally(() => process.exit(130)));

/** Sorteio repetível (LCG): a mesma ordem antes e depois. @param {number} semente */
const sorteio = (semente) => {
  let s = semente >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
};
const embaralhar = (/** @type {any[]} */ itens, /** @type {() => number} */ aleatorio) => {
  const a = [...itens];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(aleatorio() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

try {
  if (!fazenda) throw new Error('banco sem a carga (rode gerar.mjs antes)');
  const login = `medicao-${randomBytes(6).toString('hex')}`;
  const senha = randomBytes(12).toString('hex');
  pessoa = await prisma.usuario.create({
    data: { cliente_id: fazenda.cliente_id, nome: 'Medição', login, senha_hash: await gerarSenhaHash(senha), papel_tenant: 'administrador' },
    select: { id: true },
  });

  const { construirApp } = await import('../../../backend/src/app.js');
  const t0 = performance.now();
  app = await construirApp({ logger: false });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const montarMs = r2(performance.now() - t0);
  const base = `http://127.0.0.1:${/** @type {any} */ (app.server.address()).port}`;
  const entrada = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login, senha }) });
  const { token } = /** @type {any} */ (await entrada.json());
  if (!token) throw new Error(`login da medição falhou (${entrada.status})`);

  // A carga termina em 2026-12-20: a leitura por data e a sincronização pedem dias que existem nela.
  const todas = rotasDaMedicao({ empresa: fazenda.id, dia: '2026-12-10', desde: '2026-12-15T00:00:00.000Z' });
  const rotas = process.env.PERF_ROTAS ? todas.filter((r) => new RegExp(String(process.env.PERF_ROTAS)).test(r.nome)) : todas;
  if (!rotas.length) throw new Error('nenhuma rota com esse filtro');

  const pedir = async (/** @type {{ url: string }} */ rota) => {
    const ini = performance.now();
    try {
      const r = await fetch(`${base}${rota.url}`, { headers: { authorization: `Bearer ${token}` } });
      const bytes = (await r.arrayBuffer()).byteLength;
      return { ms: performance.now() - ini, bytes, status: r.status };
    } catch {
      return { ms: performance.now() - ini, bytes: 0, status: 0 };
    }
  };

  // Aquecimento: a primeira chamada de cada rota não entra na conta e mostra a rota que não responde 200.
  for (const rota of rotas) {
    const r = await pedir(rota);
    if (r.status !== 200) throw new Error(`${rota.nome} respondeu ${r.status} no aquecimento`);
  }

  /** Uma rodada com `pessoas` ao mesmo tempo. */
  const rodada = async (/** @type {number} */ pessoas, /** @type {number} */ numero) => {
    /** @type {Map<string, Array<{ ms: number, bytes: number, status: number }>>} */
    const medidas = new Map(rotas.map((r) => [r.nome, []]));
    // Com uma pessoa há poucas amostras: ela dá mais voltas.
    const voltas = pessoas === 1 ? VOLTAS * 5 : VOLTAS;
    const rodizio = rotas.flatMap((r) => Array.from({ length: r.peso }, () => r));
    const ini = performance.now();
    await Promise.all(
      Array.from({ length: pessoas }, async (_, i) => {
        const aleatorio = sorteio(1000 * numero + i + 1);
        for (let v = 0; v < voltas; v += 1) for (const rota of embaralhar(rodizio, aleatorio)) /** @type {any[]} */ (medidas.get(rota.nome)).push(await pedir(rota));
      })
    );
    const segundos = (performance.now() - ini) / 1000;
    const resumo = (/** @type {any[]} */ m) => ({
      pedidos: m.length,
      p50: r2(percentil(m.map((x) => x.ms), 50)),
      p95: r2(percentil(m.map((x) => x.ms), 95)),
      p99: r2(percentil(m.map((x) => x.ms), 99)),
      erros: m.filter((x) => x.status !== 200).length,
      kb: r2(m.reduce((s, x) => s + x.bytes, 0) / m.length / 1024),
    });
    const tudo = [...medidas.values()].flat();
    return { geral: { ...resumo(tudo), por_segundo: r2(tudo.length / segundos) }, rotas: Object.fromEntries([...medidas].map(([nome, m]) => [nome, resumo(m)])) };
  };

  const niveis = [];
  for (const pessoas of PESSOAS) {
    const rodadas = [];
    for (let k = 1; k <= RODADAS; k += 1) rodadas.push(await rodada(pessoas, k));
    const juntar = (/** @type {any[]} */ xs) =>
      Object.fromEntries(Object.keys(xs[0]).map((k) => [k, k === 'erros' || k === 'pedidos' ? xs.reduce((s, x) => s + x[k], 0) : mediana(xs.map((x) => x[k]))]));
    const nivel = {
      pessoas,
      geral: juntar(rodadas.map((r) => r.geral)),
      rotas: Object.fromEntries(rotas.map((r) => [r.nome, juntar(rodadas.map((x) => x.rotas[r.nome]))])),
      rodadas,
    };
    niveis.push(nivel);
    console.log(`\n${pessoas} pessoa(s): p50 ${nivel.geral.p50} · p95 ${nivel.geral.p95} · p99 ${nivel.geral.p99} ms · ${nivel.geral.por_segundo} pedidos/s · ${nivel.geral.erros} erros`);
    for (const [nome, r] of Object.entries(nivel.rotas)) {
      console.log(`  ${nome.padEnd(24)} p50 ${String(r.p50).padStart(9)}  p95 ${String(r.p95).padStart(9)}  p99 ${String(r.p99).padStart(9)}  ${String(r.kb).padStart(9)} KB  ${r.erros} erros`);
    }
  }

  const [{ versao }] = /** @type {any[]} */ (await prisma.$queryRaw`SELECT current_setting('server_version') AS versao`);
  const saida = {
    quando: new Date().toISOString(),
    ambiente: { processadores: os.cpus().length, carga_da_maquina: os.loadavg().map(r2), node: process.version, postgres: versao, banco: descreverUrl(url) },
    parametros: { PESSOAS, VOLTAS, RODADAS },
    montar_servidor_ms: montarMs,
    niveis,
  };
  if (process.env.PERF_SAIDA) writeFileSync(process.env.PERF_SAIDA, JSON.stringify(saida, null, 2));
} catch (erro) {
  console.error(`carga: ${/** @type {Error} */ (erro).message}`);
  process.exitCode = 1;
} finally {
  await limpar();
}
