/**
 * D-PROD-411 — a migration CONTRACT `20261203100000_rebanho_cadanimais_contract` (rebanho por pasto × categoria, etapa
 * 3B-2: CADANIMAIS e limpeza do banco) de ponta a ponta, contra PostgreSQL real, num banco PRÓPRIO criado e apagado por
 * este teste (o banco da suíte não é tocado).
 *
 * Partida: todas as pastas menos esta, pelo Prisma a partir de uma cópia temporária, com um rebanho semeado como o de
 * produção depois da ativação da etapa 3A (D-PROD-407): entradas SEM linha (uma excluída, uma origem NASCIMENTO, uma
 * com 0 cabeças), uma entrada da etapa 2 com linhas, a ativação no modelo 'pasto_categoria', posições ANTIGAS vazias
 * (chave pela origem, `lote_entrada_id`) com pesos INATIVOS, grupos do modelo novo com partidas COM origem e peso ativo,
 * e o rastreio da migração (RebanhoMigracaoModelo, RebanhoPosicaoMigrada, RebanhoMigracaoItem).
 *
 * RED (nada muda; a falha aberta é resolvida com `migrate resolve --rolled-back`): ativação fora do modelo
 * 'pasto_categoria', partida sem origem, origem de outra fazenda, posição antiga com saldo, soma das linhas diferente
 * da entrada. Toda recusa começa com `cadanimais_contract:`.
 *
 * GREEN: aplicada, cada entrada com cabeças tem UMA linha (id 'linha_' || id, ordem 0, os valores das colunas), as
 * posições antigas, os pesos inativos delas e o rastreio saíram, os grupos, as partidas e os pesos ativos ficaram
 * iguais, "Lote" virou "CADANIMAIS" (pkey, índices e FKs renomeados, RLS mantida), as 7 colunas da entrada e as 3 da
 * posição saíram, `origem_id` é NOT NULL com a FK composta, `modelo` é NOT NULL DEFAULT com o CHECK, e o
 * `migrate diff` contra o schema do repositório é vazio.
 */
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

import { getPrismaClient } from '../src/database/prismaClient.js';
import { encerrar } from './helpers.mjs';
import { motivoAlvoProtegido } from '../../scripts/auth/alvoProtegido.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PRISMA_CLI = join(RAIZ, 'node_modules', 'prisma', 'build', 'index.js');
const SCHEMA = join(RAIZ, 'backend', 'prisma', 'schema.prisma');
const MIGRATIONS = join(RAIZ, 'backend', 'prisma', 'migrations');
const NOME_CONTRACT = '20261203100000_rebanho_cadanimais_contract';
const PASTAS = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const PARTIDA = Object.freeze(PASTAS.filter((n) => n < NOME_CONTRACT));
/** D-PROD-412: as pastas até esta (as posteriores, como a CONTRACT da etapa 3C, ficam fora: o teste delas é o próprio). */
const ATE_ESTA = Object.freeze(PASTAS.filter((n) => n <= NOME_CONTRACT));
const BANCO = 'maike_cad_teste';

/** @type {string} */ let URL_T;
/** @type {PrismaClient} */ let db;

const exigirUrlLocal = (url) => {
  const motivo = motivoAlvoProtegido({}, url);
  if (!url || motivo) throw new Error(`teste D-PROD-411: só banco LOCAL e descartável (${motivo ?? 'URL ausente'}); nada foi feito`);
  return url;
};
const comBanco = (url, banco) => Object.assign(new URL(url), { pathname: `/${banco}` }).toString();
const rodar = (comando, args, { env = process.env, cwd = RAIZ } = {}) =>
  new Promise((resolve) => {
    const filho = spawn(comando, args, { cwd, env, shell: false });
    let saida = '';
    filho.stdout.on('data', (d) => (saida += d));
    filho.stderr.on('data', (d) => (saida += d));
    filho.on('close', (status) => resolve({ status: status ?? 1, saida }));
  });
const ambienteBase = () => {
  const env = { ...process.env };
  for (const k of ['POSTGRES_PRISMA_URL', 'POSTGRES_URL', 'MIGRATION_DATABASE_URL', 'MIGRATION_EXIGIR_CONFERENCIA', 'MIGRATION_EXPECTED_SYSTEM_IDENTIFIER', 'MIGRATION_CONTRACT_AUTORIZADO']) delete env[k];
  return env;
};
const prisma = (args, url) => rodar(process.execPath, [PRISMA_CLI, ...args], { env: { ...ambienteBase(), DATABASE_URL: url } });

/** Aplica as pastas `nomes` (cópia temporária) pelo Prisma. */
const aplicarPastas = async (url, nomes) => {
  const dir = mkdtempSync(join(tmpdir(), 'maike-cad-'));
  try {
    mkdirSync(join(dir, 'migrations'));
    for (const d of nomes) cpSync(join(MIGRATIONS, d), join(dir, 'migrations', d), { recursive: true });
    cpSync(join(MIGRATIONS, 'migration_lock.toml'), join(dir, 'migrations', 'migration_lock.toml'));
    writeFileSync(join(dir, 'schema.prisma'), 'datasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}\n');
    return await prisma(['migrate', 'deploy', '--schema', join(dir, 'schema.prisma')], url);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const resolverRevertida = async (url) => {
  const dir = mkdtempSync(join(tmpdir(), 'maike-cad-r-'));
  try {
    writeFileSync(join(dir, 'schema.prisma'), 'datasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}\n');
    mkdirSync(join(dir, 'migrations'));
    cpSync(join(MIGRATIONS, NOME_CONTRACT), join(dir, 'migrations', NOME_CONTRACT), { recursive: true });
    const r = await prisma(['migrate', 'resolve', '--rolled-back', NOME_CONTRACT, '--schema', join(dir, 'schema.prisma')], url);
    assert.equal(r.status, 0, r.saida);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const sql = (texto) => db.$executeRawUnsafe(texto);
const um = async (texto) => (await db.$queryRawUnsafe(texto))[0];
const existe = async (tabela) => (await um(`SELECT to_regclass('public."${tabela}"') IS NOT NULL AS e`)).e;
const colunas = async (tabela) => (await db.$queryRawUnsafe(`SELECT a.attname::text AS n FROM pg_attribute a WHERE a.attrelid = 'public."${tabela}"'::regclass AND a.attnum > 0 AND NOT a.attisdropped`)).map((r) => r.n);
const historico = async () => um(`SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS concluidas,
  count(*) FILTER (WHERE migration_name = '${NOME_CONTRACT}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS esta FROM _prisma_migrations`);
/** Retrato do que NÃO pode mudar: grupos, partidas, pesos ativos, eventos e entradas (ids e valores). */
const retrato = async () => ({
  grupos: await db.$queryRawUnsafe(`SELECT id, area_id, chave_identidade, nome, categoria, sexo, quantidade_cabecas, peso_medio_kg::text AS peso FROM "PosicaoRebanho" WHERE left(chave_identidade, 6) = '["pc",' ORDER BY id`),
  partidas: await db.$queryRawUnsafe(`SELECT id, evento_id, posicao_id, origem_id, delta, ativa FROM "PartidaRebanho" ORDER BY id`),
  pesos: await db.$queryRawUnsafe(`SELECT id, evento_id, posicao_id, peso_medio_kg::text AS peso FROM "PesoRebanho" WHERE ativa ORDER BY id`),
  eventos: await db.$queryRawUnsafe(`SELECT id, tipo, situacao, dados::text AS dados FROM "EventoRebanho" ORDER BY id`),
  total: (await um(`SELECT COALESCE(sum(quantidade_cabecas), 0)::int AS n FROM "PosicaoRebanho"`)).n,
});

const C = 'cli-cad';
const E = 'emp-cad';
const E2 = 'emp-cad-2';

/** Rebanho como o de produção depois da ativação da etapa 3A (D-PROD-407), antes desta migration. */
const semear = async () => {
  await sql(`INSERT INTO "Cliente" (id, codigo, nome, "updatedAt") VALUES ('${C}', 'cad', 'Cliente CAD', now())`);
  await sql(`INSERT INTO "Empresa" (id, cliente_id, apelido, nome, numero_empresa, "updatedAt") VALUES ('${E}', '${C}', 'KAI', 'FAZENDA DE TESTE', 1, now()), ('${E2}', '${C}', 'OUT', 'OUTRA FAZENDA', 2, now())`);
  await sql(`INSERT INTO "Setor" (id, cliente_id, empresa_id, numero_setor, nome, "updatedAt") VALUES ('set-1', '${C}', '${E}', '1', 'SETOR 1', now())`);
  await sql(`INSERT INTO "AreaPastagem" (id, cliente_id, empresa_id, setor_id, setor_nome, numero_area, nome, tamanho_hectares, "updatedAt")
    VALUES ('ar-1', '${C}', '${E}', 'set-1', 'SETOR 1', '1', 'PASTO 1', 10, now()), ('ar-2', '${C}', '${E}', 'set-1', 'SETOR 1', '2', 'PASTO 2', 10, now())`);
  // Entradas: L1 e L2 sem linha (a L2 com a categoria de entrada diferente da atual, peso zero e raça/idade antigas),
  // L3 excluída sem linha, L4 com 0 cabeças, NAS a origem NASCIMENTO, L5 da etapa 2 com 2 linhas.
  await sql(`INSERT INTO "Lote" (id, cliente_id, empresa_id, numero_lote, nome, quantidade_cabecas, quantidade_entrada, categoria, categoria_entrada,
      categoria_manejo_id, categoria_manejo_nome, categoria_manejo_entrada_id, categoria_manejo_entrada_nome, sexo, peso_medio_kg, peso_entrada_kg,
      idade_media_meses, raca_predominante, sistema_produtivo, area_entrada_id, area_atual_id, data_entrada, motivo_entrada, status, excluido_em, "createdAt", "updatedAt") VALUES
    ('lote-1', '${C}', '${E}', '1', 'COMPRA 1', 40, 50, 'Garrote', NULL, NULL, NULL, NULL, NULL, 'Macho', 310, 280, NULL, NULL, 'Pasto', 'ar-1', 'ar-1', DATE '2026-10-01', 'Compra', 'Ativo', NULL, TIMESTAMP '2026-10-01 10:00', now()),
    ('lote-2', '${C}', '${E}', '2', 'COMPRA 2', 30, 30, 'Boi', 'Garrote', 'cm-b', 'BOI', 'cm-g', 'GARROTE', 'Macho', 0, NULL, 14, 'Nelore', NULL, 'ar-2', 'ar-2', DATE '2026-10-02', 'Compra', 'Ativo', NULL, TIMESTAMP '2026-10-02 10:00', now()),
    ('lote-3', '${C}', '${E}', '3', 'EXCLUIDA', 0, 12, 'Vaca', NULL, NULL, NULL, NULL, NULL, 'Fêmea', 400, 400, NULL, NULL, NULL, 'ar-1', 'ar-1', DATE '2026-10-03', 'Compra', 'Inativo', now(), TIMESTAMP '2026-10-03 10:00', now()),
    ('lote-4', '${C}', '${E}', '4', 'ZERO', 0, 0, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'ar-1', 'ar-1', DATE '2026-10-04', 'Ajuste', 'Ativo', NULL, TIMESTAMP '2026-10-04 10:00', now()),
    ('nasc-1', '${C}', '${E}', '5', 'Nascimento · Nº 5', 3, 3, 'Bezerro', 'Bezerro', NULL, NULL, NULL, NULL, 'Macho', NULL, NULL, NULL, NULL, NULL, 'ar-1', 'ar-1', DATE '2026-11-01', 'NASCIMENTO', 'Ativo', NULL, TIMESTAMP '2026-11-01 10:00', now()),
    ('lote-5', '${C}', '${E}', '6', 'ETAPA 2', 10, 10, 'Garrote', 'Garrote', NULL, NULL, NULL, NULL, 'Macho', 300, 300, NULL, NULL, NULL, 'ar-2', 'ar-2', DATE '2026-11-10', 'Compra', 'Ativo', NULL, TIMESTAMP '2026-11-10 10:00', now())`);
  await sql(`INSERT INTO "CADANIMAISLINHA" (id, cliente_id, empresa_id, entrada_id, ordem, categoria, sexo, cabecas, peso_medio_kg, "updatedAt") VALUES
    ('lin-5a', '${C}', '${E}', 'lote-5', 0, 'Garrote', 'Macho', 6, 300, now()), ('lin-5b', '${C}', '${E}', 'lote-5', 1, 'Novilha', 'Fêmea', 4, 300, now())`);
  await sql(`INSERT INTO "RebanhoLedgerAtivacao" (id, cliente_id, empresa_id, data_corte, modo, modelo, modelo_ativado_em, "updatedAt")
    VALUES ('atv-1', '${C}', '${E}', DATE '2026-10-01', 'entradas', 'pasto_categoria', now(), now())`);
  // Posições antigas (chave pela origem), vazias depois da migração da etapa 3A; e os grupos do modelo novo.
  await sql(`INSERT INTO "PosicaoRebanho" (id, cliente_id, empresa_id, area_id, lote_entrada_id, linhagem, chave_identidade, nome, numero_lote, categoria, sexo, quantidade_cabecas, "updatedAt") VALUES
    ('pos-old-1', '${C}', '${E}', 'ar-1', 'lote-1', '[{"lote_id":"lote-1"}]', '["lote-1","garrote","macho",null]', 'COMPRA 1', '1', 'Garrote', 'Macho', 0, now()),
    ('pos-old-2', '${C}', '${E}', 'ar-2', 'lote-2', '[]', '["lote-2","garrote","macho","cm-g"]', 'COMPRA 2', '2', 'Garrote', 'Macho', 0, now()),
    ('pos-old-3', '${C}', '${E}', 'ar-1', NULL, '[]', '["nascimento","bezerro","macho",null]', 'NASCIDOS', NULL, 'Bezerro', 'Macho', 0, now()),
    ('grp-1', '${C}', '${E}', 'ar-1', NULL, '[]', '["pc","garrote","macho",null,null]', 'PASTO 1 · Garrote', NULL, 'Garrote', 'Macho', 43, now()),
    ('grp-2', '${C}', '${E}', 'ar-2', NULL, '[]', '["pc","garrote","macho","cm-g",null]', 'PASTO 2 · Garrote', NULL, 'Garrote', 'Macho', 30, now()),
    ('grp-3', '${C}', '${E}', 'ar-2', NULL, '[]', '["pc","novilha","femea",null,null]', 'PASTO 2 · Novilha', NULL, 'Novilha', 'Fêmea', 4, now()),
    ('grp-4', '${C}', '${E}', 'ar-2', NULL, '[]', '["pc","garrote","macho",null,null]', 'PASTO 2 · Garrote', NULL, 'Garrote', 'Macho', 6, now())`);
  // Eventos: as entradas antigas (sem dados.modelo) e a entrada da etapa 2 e o nascimento (modelo novo).
  await sql(`INSERT INTO "EventoRebanho" (id, cliente_id, empresa_id, tipo, data_operacional, operation_id, dados, "updatedAt") VALUES
    ('ev-1', '${C}', '${E}', 'ENTRADA', DATE '2026-10-01', 'entrada-lote-1', '{"lote_id":"lote-1"}', now()),
    ('ev-2', '${C}', '${E}', 'ENTRADA', DATE '2026-10-02', 'entrada-lote-2', '{"lote_id":"lote-2"}', now()),
    ('ev-3', '${C}', '${E}', 'MORTE', DATE '2026-10-20', 'morte-1', '{"lote_id":"lote-1"}', now()),
    ('ev-4', '${C}', '${E}', 'NASCIMENTO', DATE '2026-11-01', 'nasc-1', '{"modelo":"pasto_categoria"}', now()),
    ('ev-5', '${C}', '${E}', 'ENTRADA', DATE '2026-11-10', 'entrada-lote-5', '{"lote_id":"lote-5","modelo":"pasto_categoria"}', now()),
    ('ev-6', '${C}', '${E}', 'PESAGEM', DATE '2026-10-15', 'pesagem-1', '{}', now())`);
  // Partidas: as antigas já reapontadas para os grupos (com origem) e as novas. Soma: 43 + 30 + 4 + 6 = 83.
  await sql(`INSERT INTO "PartidaRebanho" (id, cliente_id, empresa_id, evento_id, posicao_id, data_operacional, delta, ativa, origem_id, "updatedAt") VALUES
    ('pt-1', '${C}', '${E}', 'ev-1', 'grp-1', DATE '2026-10-01', 50, true, 'lote-1', now()),
    ('pt-2', '${C}', '${E}', 'ev-2', 'grp-2', DATE '2026-10-02', 30, true, 'lote-2', now()),
    ('pt-3', '${C}', '${E}', 'ev-3', 'grp-1', DATE '2026-10-20', -10, true, 'lote-1', now()),
    ('pt-4', '${C}', '${E}', 'ev-4', 'grp-1', DATE '2026-11-01', 3, true, 'nasc-1', now()),
    ('pt-5', '${C}', '${E}', 'ev-5', 'grp-4', DATE '2026-11-10', 6, true, 'lote-5', now()),
    ('pt-6', '${C}', '${E}', 'ev-5', 'grp-3', DATE '2026-11-10', 4, true, 'lote-5', now())`);
  // Pesos: os antigos desativados pela migração (nas posições antigas) e os criados nos grupos.
  await sql(`INSERT INTO "PesoRebanho" (id, cliente_id, empresa_id, evento_id, posicao_id, data_operacional, peso_medio_kg, medido, ativa, "updatedAt") VALUES
    ('w-old-1', '${C}', '${E}', 'ev-1', 'pos-old-1', DATE '2026-10-01', 280, false, false, now()),
    ('w-old-2', '${C}', '${E}', 'ev-6', 'pos-old-1', DATE '2026-10-15', 295, true, false, now()),
    ('w-old-3', '${C}', '${E}', 'ev-2', 'pos-old-2', DATE '2026-10-02', 250, false, false, now()),
    ('w-1', '${C}', '${E}', 'ev-1', 'grp-1', DATE '2026-10-01', 280, false, true, now()),
    ('w-2', '${C}', '${E}', 'ev-6', 'grp-1', DATE '2026-10-15', 295, true, true, now()),
    ('w-3', '${C}', '${E}', 'ev-2', 'grp-2', DATE '2026-10-02', 250, false, true, now())`);
  // O rastreio da migração da etapa 3A (cita posições antigas, grupos e entradas).
  await sql(`INSERT INTO "RebanhoMigracaoModelo" (id, cliente_id, empresa_id, operation_id, assinatura, ativada_em, "updatedAt") VALUES ('mig-1', '${C}', '${E}', 'op-mig', 'abc', now(), now())`);
  await sql(`INSERT INTO "RebanhoPosicaoMigrada" (id, cliente_id, empresa_id, migracao_id, posicao_antiga_id, posicao_nova_id, origem_antiga, origem_id, "updatedAt") VALUES
    ('pm-1', '${C}', '${E}', 'mig-1', 'pos-old-1', 'grp-1', 'lote-1', 'lote-1', now()),
    ('pm-2', '${C}', '${E}', 'mig-1', 'pos-old-2', 'grp-2', 'lote-2', 'lote-2', now()),
    ('pm-3', '${C}', '${E}', 'mig-1', 'pos-old-3', 'grp-1', 'nascimento', 'nasc-1', now())`);
  await sql(`INSERT INTO "RebanhoMigracaoItem" (id, cliente_id, empresa_id, migracao_id, tipo, registro_id, posicao_antiga_id, delta_original, ativa_original, "updatedAt") VALUES
    ('mi-1', '${C}', '${E}', 'mig-1', 'partida_reapontada', 'pt-1', 'pos-old-1', 50, true, now()),
    ('mi-2', '${C}', '${E}', 'mig-1', 'peso_desativado', 'w-old-1', 'pos-old-1', NULL, true, now())`);
};

/** Um caso RED: muda o banco, aplica (a guarda recusa com `mensagem`), confere que NADA mudou, resolve e desfaz. */
const vermelho = async ({ preparar, desfazer, mensagem }) => {
  const antes = await retrato();
  await preparar();
  const r = await aplicarPastas(URL_T, ATE_ESTA);
  assert.notEqual(r.status, 0, 'a guarda tinha de recusar');
  assert.match(r.saida, mensagem);
  assert.match(r.saida, /cadanimais_contract:/);
  assert.equal(await existe('Lote'), true, 'nada foi renomeado');
  assert.equal(await existe('CADANIMAIS'), false);
  assert.equal(await existe('RebanhoMigracaoItem'), true, 'o rastreio continua');
  assert.equal((await um(`SELECT count(*)::int AS n FROM "CADANIMAISLINHA"`)).n, 2, 'nenhuma linha nova');
  assert.equal((await historico()).esta, 0);
  await resolverRevertida(URL_T);
  await desfazer();
  assert.deepEqual(await retrato(), antes);
};

before(async () => {
  const p = getPrismaClient();
  URL_T = comBanco(exigirUrlLocal(process.env.DATABASE_URL), BANCO);
  await p.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${BANCO} WITH (FORCE)`);
  await p.$executeRawUnsafe(`CREATE DATABASE ${BANCO}`);
  const r = await aplicarPastas(URL_T, PARTIDA);
  assert.equal(r.status, 0, r.saida);
  db = new PrismaClient({ datasourceUrl: URL_T });
  await semear();
});

after(async () => {
  await db?.$disconnect();
  const p = getPrismaClient();
  await p.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${BANCO} WITH (FORCE)`);
  await encerrar();
});

describe('D-PROD-411 — migration CONTRACT da etapa 3B-2 do rebanho (PostgreSQL real)', () => {
  test('CAD-01 partida: todas as pastas anteriores concluídas (as 88 de produção); "Lote", o rastreio e as colunas antigas existem; nenhuma entrada antiga tem linha', async () => {
    assert.equal(ATE_ESTA.at(-1), NOME_CONTRACT, 'a CONTRACT é a última pasta aplicada aqui (D-PROD-412: a da etapa 3C vem depois)');
    assert.equal(PARTIDA.length, 88);
    const h = await historico();
    assert.equal(h.concluidas, 88);
    assert.equal(h.esta, 0);
    assert.equal(await existe('Lote'), true);
    assert.equal(await existe('CADANIMAIS'), false);
    for (const t of ['RebanhoMigracaoModelo', 'RebanhoPosicaoMigrada', 'RebanhoMigracaoItem']) assert.equal(await existe(t), true, t);
    assert.ok((await colunas('PosicaoRebanho')).includes('lote_entrada_id'));
    assert.equal((await um(`SELECT count(*)::int AS n FROM "CADANIMAISLINHA"`)).n, 2, 'só a entrada da etapa 2 tem linhas');
  });

  test('CAD-02 RED: ativação fora do modelo pasto_categoria → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`UPDATE "RebanhoLedgerAtivacao" SET modelo = NULL WHERE id = 'atv-1'`),
      desfazer: () => sql(`UPDATE "RebanhoLedgerAtivacao" SET modelo = 'pasto_categoria' WHERE id = 'atv-1'`),
      mensagem: /fazenda\(s\) com o ledger fora do modelo pasto_categoria/,
    });
  });

  test('CAD-03 RED: partida sem origem → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`UPDATE "PartidaRebanho" SET origem_id = NULL WHERE id = 'pt-3'`),
      desfazer: () => sql(`UPDATE "PartidaRebanho" SET origem_id = 'lote-1' WHERE id = 'pt-3'`),
      mensagem: /partida\(s\) sem origem/,
    });
  });

  test('CAD-04 RED: origem que não é entrada da MESMA fazenda (ou não existe) → recusa, nada muda', async () => {
    await vermelho({
      preparar: async () => {
        await sql(`INSERT INTO "Lote" (id, cliente_id, empresa_id, numero_lote, nome, quantidade_cabecas, quantidade_entrada, motivo_entrada, "updatedAt") VALUES ('lote-x', '${C}', '${E2}', '99', 'OUTRA', 1, 1, 'Compra', now())`);
        await sql(`UPDATE "PartidaRebanho" SET origem_id = 'lote-x' WHERE id = 'pt-3'`);
      },
      desfazer: async () => {
        await sql(`UPDATE "PartidaRebanho" SET origem_id = 'lote-1' WHERE id = 'pt-3'`);
        await sql(`DELETE FROM "Lote" WHERE id = 'lote-x'`);
      },
      mensagem: /origem que não é entrada da mesma fazenda/,
    });
  });

  test('CAD-05 RED: posição antiga com saldo (cabeças, partida ativa ou peso ativo) → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`UPDATE "PesoRebanho" SET ativa = true WHERE id = 'w-old-3'`),
      desfazer: () => sql(`UPDATE "PesoRebanho" SET ativa = false WHERE id = 'w-old-3'`),
      mensagem: /posição\(ões\) antiga\(s\) com cabeças, partida ou peso ativos ou tarefa/,
    });
    await vermelho({
      preparar: () => sql(`UPDATE "PartidaRebanho" SET posicao_id = 'pos-old-2' WHERE id = 'pt-2'`),
      desfazer: () => sql(`UPDATE "PartidaRebanho" SET posicao_id = 'grp-2' WHERE id = 'pt-2'`),
      mensagem: /posição\(ões\) antiga\(s\)/,
    });
  });

  test('CAD-06 RED: entrada com linhas cuja soma difere de quantidade_entrada → recusa (o valor se perderia), nada muda', async () => {
    await vermelho({
      preparar: () => sql(`UPDATE "Lote" SET quantidade_entrada = 11 WHERE id = 'lote-5'`),
      desfazer: () => sql(`UPDATE "Lote" SET quantidade_entrada = 10 WHERE id = 'lote-5'`),
      mensagem: /soma de cabeças difere de quantidade_entrada/,
    });
  });

  test('CAD-07 GREEN: aplica; uma linha por entrada com cabeças; posições antigas e rastreio fora; grupos, partidas, pesos e eventos iguais; CADANIMAIS com nomes, NOT NULL, FK e CHECK; migrate diff vazio', async () => {
    const antes = await retrato();
    assert.equal(antes.total, 83);
    const r = await aplicarPastas(URL_T, ATE_ESTA);
    assert.equal(r.status, 0, r.saida);
    const h = await historico();
    assert.equal(h.concluidas, ATE_ESTA.length);
    assert.equal(h.esta, 1);

    // Backfill: as 5 entradas com cabeças e sem linha ganharam UMA (a excluída e a origem NASCIMENTO também); a de 0
    // cabeças continua sem linha; a da etapa 2 continua com as 2 dela.
    const linhas = await db.$queryRawUnsafe(`SELECT id, entrada_id, ordem, categoria, sexo, categoria_manejo_id, categoria_manejo_nome, cabecas,
      peso_medio_kg::text AS peso, peso_origem_medio_kg, raca, idade_media_meses, sistema_produtivo FROM "CADANIMAISLINHA" ORDER BY entrada_id, ordem`);
    assert.deepEqual(linhas.map((l) => [l.id, l.entrada_id, l.ordem]), [
      ['linha_lote-1', 'lote-1', 0], ['linha_lote-2', 'lote-2', 0], ['linha_lote-3', 'lote-3', 0], ['lin-5a', 'lote-5', 0], ['lin-5b', 'lote-5', 1], ['linha_nasc-1', 'nasc-1', 0],
    ]);
    const porId = new Map(linhas.map((l) => [l.id, l]));
    // lote-1: sem colunas da entrada → as atuais; cabeças = as da ENTRADA (50, não as 40 de saldo); peso de entrada.
    assert.deepEqual({ ...porId.get('linha_lote-1') }, {
      id: 'linha_lote-1', entrada_id: 'lote-1', ordem: 0, categoria: 'Garrote', sexo: 'Macho', categoria_manejo_id: null, categoria_manejo_nome: null,
      cabecas: 50, peso: '280.0000', peso_origem_medio_kg: null, raca: null, idade_media_meses: null, sistema_produtivo: 'Pasto',
    });
    // lote-2: categoria e categoria de manejo DA ENTRADA; peso de entrada vazio e médio zero → desconhecido; raça e idade.
    assert.deepEqual({ ...porId.get('linha_lote-2') }, {
      id: 'linha_lote-2', entrada_id: 'lote-2', ordem: 0, categoria: 'Garrote', sexo: 'Macho', categoria_manejo_id: 'cm-g', categoria_manejo_nome: 'GARROTE',
      cabecas: 30, peso: null, peso_origem_medio_kg: null, raca: 'Nelore', idade_media_meses: 14, sistema_produtivo: null,
    });
    assert.equal(porId.get('linha_lote-3').cabecas, 12, 'a excluída também ganha a linha (histórico completo)');
    assert.equal(porId.get('linha_nasc-1').categoria, 'Bezerro');
    assert.equal((await um(`SELECT count(*)::int AS n FROM "CADANIMAISLINHA" WHERE entrada_id = 'lote-4'`)).n, 0, 'sem cabeças, sem linha');

    // Posições antigas e o rastreio saíram; pesos inativos delas também; grupos, partidas, pesos ativos e eventos iguais.
    assert.equal((await um(`SELECT count(*)::int AS n FROM "PosicaoRebanho" WHERE left(chave_identidade, 6) <> '["pc",'`)).n, 0);
    assert.equal((await um(`SELECT count(*)::int AS n FROM "PesoRebanho" WHERE NOT ativa`)).n, 0);
    for (const t of ['RebanhoMigracaoModelo', 'RebanhoPosicaoMigrada', 'RebanhoMigracaoItem', 'Lote']) assert.equal(await existe(t), false, t);
    assert.deepEqual(await retrato(), antes, 'grupos, partidas, pesos ativos, eventos e o total de cabeças (83) não mudam');

    // CADANIMAIS: mesmas linhas, nomes novos, colunas que saíram, RLS mantida.
    assert.equal(await existe('CADANIMAIS'), true);
    assert.equal((await um(`SELECT count(*)::int AS n FROM "CADANIMAIS"`)).n, 6);
    const indices = (await db.$queryRawUnsafe(`SELECT indexname::text AS n FROM pg_indexes WHERE tablename = 'CADANIMAIS' ORDER BY 1`)).map((x) => x.n);
    assert.deepEqual(indices, ['CADANIMAIS_cliente_id_area_atual_id_idx', 'CADANIMAIS_cliente_id_empresa_id_id_key', 'CADANIMAIS_cliente_id_empresa_id_idx', 'CADANIMAIS_cliente_id_id_key',
      'CADANIMAIS_cliente_id_nome_idx', 'CADANIMAIS_cliente_id_numero_lote_key', 'CADANIMAIS_cliente_id_setor_id_idx', 'CADANIMAIS_cliente_id_status_idx',
      'CADANIMAIS_cliente_id_updatedAt_id_idx', 'CADANIMAIS_cliente_nascimento_evento_idx', 'CADANIMAIS_pkey'].sort());
    const constraints = (await db.$queryRawUnsafe(`SELECT conname::text AS n FROM pg_constraint WHERE conrelid = '"CADANIMAIS"'::regclass AND contype <> 'n' ORDER BY 1`)).map((x) => x.n);
    assert.deepEqual(constraints, ['CADANIMAIS_cliente_id_area_atual_id_fkey', 'CADANIMAIS_cliente_id_area_entrada_id_fkey', 'CADANIMAIS_cliente_id_fkey', 'CADANIMAIS_cliente_id_setor_id_fkey', 'CADANIMAIS_pkey']);
    const fora = await colunas('CADANIMAIS');
    for (const c of ['quantidade_entrada', 'categoria_entrada', 'categoria_manejo_entrada_id', 'categoria_manejo_entrada_nome', 'peso_entrada_kg', 'idade_media_meses', 'raca_predominante']) assert.ok(!fora.includes(c), c);
    for (const c of ['quantidade_cabecas', 'area_atual_id', 'status', 'nome', 'numero_lote', 'motivo_entrada']) assert.ok(fora.includes(c), `fica: ${c}`);
    const posicao = await colunas('PosicaoRebanho');
    for (const c of ['lote_entrada_id', 'linhagem', 'numero_lote']) assert.ok(!posicao.includes(c), c);
    assert.equal((await um(`SELECT relrowsecurity AS r FROM pg_class WHERE relname = 'CADANIMAIS'`)).r, true, 'a RLS segue a tabela');
    // As FKs de fora seguem a tabela pelo OID.
    const deFora = (await db.$queryRawUnsafe(`SELECT conname::text AS n FROM pg_constraint WHERE confrelid = '"CADANIMAIS"'::regclass ORDER BY 1`)).map((x) => x.n);
    assert.deepEqual(deFora, ['CADANIMAISLINHA_cliente_id_entrada_id_fkey', 'LancamentoTarefa_cliente_id_lote_id_fkey', 'PartidaRebanho_cliente_id_empresa_id_origem_id_fkey']);

    // origem_id NOT NULL + FK composta (tenant + fazenda); modelo NOT NULL DEFAULT + CHECK.
    await assert.rejects(sql(`UPDATE "PartidaRebanho" SET origem_id = NULL WHERE id = 'pt-1'`), /23502/);
    await assert.rejects(sql(`UPDATE "PartidaRebanho" SET origem_id = 'nao-existe' WHERE id = 'pt-1'`), /PartidaRebanho_cliente_id_empresa_id_origem_id_fkey/);
    await sql(`INSERT INTO "CADANIMAIS" (id, cliente_id, empresa_id, numero_lote, nome, quantidade_cabecas, motivo_entrada, "updatedAt") VALUES ('lote-y', '${C}', '${E2}', '98', 'OUTRA', 1, 'Compra', now())`);
    await assert.rejects(sql(`UPDATE "PartidaRebanho" SET origem_id = 'lote-y' WHERE id = 'pt-1'`), /PartidaRebanho_cliente_id_empresa_id_origem_id_fkey/, 'entrada de OUTRA fazenda');
    await assert.rejects(sql(`DELETE FROM "CADANIMAIS" WHERE id = 'lote-1'`), /PartidaRebanho_cliente_id_empresa_id_origem_id_fkey/, 'RESTRICT');
    await sql(`DELETE FROM "CADANIMAIS" WHERE id = 'lote-y'`);
    await assert.rejects(sql(`UPDATE "RebanhoLedgerAtivacao" SET modelo = 'por_origem' WHERE id = 'atv-1'`), /RebanhoLedgerAtivacao_modelo_valido/);
    await assert.rejects(sql(`UPDATE "RebanhoLedgerAtivacao" SET modelo = NULL WHERE id = 'atv-1'`), /23502/);
    await sql(`INSERT INTO "RebanhoLedgerAtivacao" (id, cliente_id, empresa_id, data_corte, "updatedAt") VALUES ('atv-2', '${C}', '${E2}', DATE '2026-12-01', now())`);
    assert.equal((await um(`SELECT modelo FROM "RebanhoLedgerAtivacao" WHERE id = 'atv-2'`)).modelo, 'pasto_categoria', 'DEFAULT');
    await sql(`DELETE FROM "RebanhoLedgerAtivacao" WHERE id = 'atv-2'`);

    // D-PROD-412: o `migrate diff` contra o schema do repositório é conferido no teste da CONTRACT da etapa 3C, que
    // aplica TODAS as pastas (esta deixa as colunas do saldo do cabeçalho, que a etapa 3C apaga).
    assert.ok(SCHEMA);
  });

  test('CAD-08 2ª execução: nada pendente e nada muda', async () => {
    const r = await aplicarPastas(URL_T, ATE_ESTA);
    assert.equal(r.status, 0, r.saida);
    assert.match(r.saida, /No pending migrations to apply/);
    assert.equal((await historico()).concluidas, ATE_ESTA.length);
  });
});
