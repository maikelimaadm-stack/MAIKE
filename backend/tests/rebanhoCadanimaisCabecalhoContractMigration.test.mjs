/**
 * D-PROD-413 — a migration CONTRACT `20261204100000_rebanho_cadanimais_cabecalho_contract` (rebanho por pasto ×
 * categoria, etapa 3C: sai o caminho da fazenda sem ledger e, com ele, o saldo e o nome do cabeçalho da entrada) de
 * ponta a ponta, contra PostgreSQL real, num banco PRÓPRIO criado e apagado por este teste (o banco da suíte não é
 * tocado).
 *
 * Partida: todas as pastas menos esta, pelo Prisma a partir de uma cópia temporária, com um rebanho como o de produção
 * depois da etapa 3B-2: duas fazendas, as duas com a ativação do ledger no modelo 'pasto_categoria'; entradas com o
 * saldo antigo no cabeçalho (cabeças, categoria, sexo, peso, área atual, situação e nome) e as linhas delas; uma entrada
 * excluída, a origem NASCIMENTO e uma entrada com 0 cabeças sem linha; grupos com partidas (com origem), pesos e
 * eventos; uma tarefa no grupo do pasto (`posicao_id`, como a etapa 5 grava) com `lote_id` nulo.
 *
 * RED (nada muda; a falha aberta é resolvida com `migrate resolve --rolled-back`): fazenda COM entrada ou grupo e sem a
 * ativação do ledger, entrada com cabeças no cabeçalho e sem nenhuma linha, função que cita "CADANIMAIS", tarefa que
 * ainda cita uma entrada (`lote_id`). Toda recusa
 * começa com `cadanimais_cabecalho:`.
 *
 * GREEN: aplicada, a fazenda VAZIA sem a ativação ganha a ativação (as outras ficam como estão), as 10 colunas, a FK da área atual e os 3 índices saíram,
 * e as colunas `lote_id`/`lote_nome` da tarefa com a FK e o índice delas; as entradas (ids e o resto do cabeçalho),
 * as linhas, os grupos, as partidas, os pesos e os eventos ficaram iguais (o total de cabeças também); a RLS
 * segue (o `migrate diff` contra o schema do repositório é do teste da etapa 3D, D-PROD-415). A 2ª execução não muda nada.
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
const NOME_CONTRACT = '20261204100000_rebanho_cadanimais_cabecalho_contract';
const PASTAS = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const PARTIDA = Object.freeze(PASTAS.filter((n) => n < NOME_CONTRACT));
/** D-PROD-415: as pastas até esta (as posteriores, como a CONTRACT dos renomes da etapa 3D, ficam fora: o teste delas é o próprio). */
const ATE_ESTA = Object.freeze(PASTAS.filter((n) => n <= NOME_CONTRACT));
const BANCO = 'maike_cab_teste';
const COLUNAS_QUE_SAEM = Object.freeze(['nome', 'quantidade_cabecas', 'categoria', 'categoria_manejo_id', 'categoria_manejo_nome', 'sexo', 'peso_medio_kg', 'area_atual_id', 'area_atual_nome', 'status']);

/** @type {string} */ let URL_T;
/** @type {PrismaClient} */ let db;

const exigirUrlLocal = (url) => {
  const motivo = motivoAlvoProtegido({}, url);
  if (!url || motivo) throw new Error(`teste D-PROD-413: só banco LOCAL e descartável (${motivo ?? 'URL ausente'}); nada foi feito`);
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
  const dir = mkdtempSync(join(tmpdir(), 'maike-cab-'));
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
  const dir = mkdtempSync(join(tmpdir(), 'maike-cab-r-'));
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
const colunas = async (tabela) => (await db.$queryRawUnsafe(`SELECT a.attname::text AS n FROM pg_attribute a WHERE a.attrelid = 'public."${tabela}"'::regclass AND a.attnum > 0 AND NOT a.attisdropped`)).map((r) => r.n);
const historico = async () => um(`SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS concluidas,
  count(*) FILTER (WHERE migration_name = '${NOME_CONTRACT}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS esta FROM _prisma_migrations`);
/** Retrato do que NÃO pode mudar: o resto do cabeçalho das entradas, as linhas, os grupos, as partidas, os pesos e os eventos. */
const retrato = async () => ({
  entradas: await db.$queryRawUnsafe(`SELECT id, empresa_id, numero_lote, motivo_entrada, origem, data_entrada::text AS data, area_entrada_id, area_entrada_nome,
    setor_id, fornecedor_nome, excluido_em IS NOT NULL AS excluida, nascimento_evento_id FROM "CADANIMAIS" ORDER BY id`),
  linhas: await db.$queryRawUnsafe(`SELECT id, entrada_id, ordem, categoria, sexo, categoria_manejo_id, cabecas, peso_medio_kg::text AS peso FROM "CADANIMAISLINHA" ORDER BY id`),
  grupos: await db.$queryRawUnsafe(`SELECT id, area_id, chave_identidade, nome, categoria, sexo, quantidade_cabecas, peso_medio_kg::text AS peso FROM "PosicaoRebanho" ORDER BY id`),
  partidas: await db.$queryRawUnsafe(`SELECT id, evento_id, posicao_id, origem_id, delta, ativa FROM "PartidaRebanho" ORDER BY id`),
  pesos: await db.$queryRawUnsafe(`SELECT id, evento_id, posicao_id, peso_medio_kg::text AS peso, ativa FROM "PesoRebanho" ORDER BY id`),
  eventos: await db.$queryRawUnsafe(`SELECT id, tipo, situacao, dados::text AS dados FROM "EventoRebanho" ORDER BY id`),
  tarefas: await db.$queryRawUnsafe(`SELECT id, empresa_id, titulo, posicao_id, area_id FROM "LancamentoTarefa" ORDER BY id`),
  total: (await um(`SELECT COALESCE(sum(quantidade_cabecas), 0)::int AS n FROM "PosicaoRebanho"`)).n,
});

const C = 'cli-cab';
const E = 'emp-cab';
const E2 = 'emp-cab-2';
/** Fazenda VAZIA sem a ativação (só em banco de teste): a migration a ativa. */
const E3 = 'emp-cab-3';

/** Rebanho como o de produção depois da etapa 3B-2 (toda fazenda no ledger; o cabeçalho ainda com o saldo antigo). */
const semear = async () => {
  await sql(`INSERT INTO "Cliente" (id, codigo, nome, "updatedAt") VALUES ('${C}', 'cab', 'Cliente CAB', now())`);
  await sql(`INSERT INTO "Empresa" (id, cliente_id, apelido, nome, numero_empresa, "updatedAt") VALUES ('${E}', '${C}', 'KAI', 'FAZENDA DE TESTE', 1, now()), ('${E2}', '${C}', 'OUT', 'OUTRA FAZENDA', 2, now()),
    ('${E3}', '${C}', 'VAZ', 'FAZENDA VAZIA', 3, now())`);
  await sql(`INSERT INTO "RebanhoLedgerAtivacao" (id, cliente_id, empresa_id, data_corte, modo, modelo_ativado_em, "updatedAt")
    VALUES ('atv-1', '${C}', '${E}', DATE '2026-10-01', 'entradas', now(), now()), ('atv-2', '${C}', '${E2}', DATE '2026-12-01', 'entradas', now(), now())`);
  await sql(`INSERT INTO "Setor" (id, cliente_id, empresa_id, numero_setor, nome, "updatedAt") VALUES ('set-1', '${C}', '${E}', '1', 'SETOR 1', now())`);
  await sql(`INSERT INTO "AreaPastagem" (id, cliente_id, empresa_id, setor_id, setor_nome, numero_area, nome, tamanho_hectares, "updatedAt")
    VALUES ('ar-1', '${C}', '${E}', 'set-1', 'SETOR 1', '1', 'PASTO 1', 10, now()), ('ar-2', '${C}', '${E}', 'set-1', 'SETOR 1', '2', 'PASTO 2', 10, now())`);
  // Entradas com o saldo antigo no cabeçalho (o de L1 ficou diferente da entrada: 40 de 50, na área 2 — valor morto).
  await sql(`INSERT INTO "CADANIMAIS" (id, cliente_id, empresa_id, numero_lote, nome, quantidade_cabecas, categoria, categoria_manejo_id, categoria_manejo_nome,
      sexo, peso_medio_kg, area_entrada_id, area_entrada_nome, area_atual_id, area_atual_nome, setor_id, data_entrada, motivo_entrada, origem, fornecedor_nome,
      status, excluido_em, nascimento_evento_id, "createdAt", "updatedAt") VALUES
    ('lote-1', '${C}', '${E}', '1', 'COMPRA 1', 40, 'Garrote', NULL, NULL, 'Macho', 310, 'ar-1', 'PASTO 1', 'ar-2', 'PASTO 2', 'set-1', DATE '2026-10-01', 'Compra', 'COMPRA', 'FAZ. BOA VISTA', 'Ativo', NULL, NULL, TIMESTAMP '2026-10-01 10:00', now()),
    ('lote-2', '${C}', '${E}', '2', 'COMPRA 2', 30, 'Garrote', 'cm-g', 'GARROTE', 'Macho', 250, 'ar-2', 'PASTO 2', 'ar-2', 'PASTO 2', 'set-1', DATE '2026-10-02', 'Compra', 'COMPRA', NULL, 'Ativo', NULL, NULL, TIMESTAMP '2026-10-02 10:00', now()),
    ('lote-3', '${C}', '${E}', '3', 'EXCLUIDA', 0, 'Vaca', NULL, NULL, 'Fêmea', 400, 'ar-1', 'PASTO 1', 'ar-1', 'PASTO 1', 'set-1', DATE '2026-10-03', 'Compra', 'COMPRA', NULL, 'Inativo', now(), NULL, TIMESTAMP '2026-10-03 10:00', now()),
    ('lote-4', '${C}', '${E}', '4', 'ZERO', 0, NULL, NULL, NULL, NULL, NULL, 'ar-1', 'PASTO 1', 'ar-1', 'PASTO 1', 'set-1', DATE '2026-10-04', 'Ajuste', 'AJUSTE', NULL, 'Ativo', NULL, NULL, TIMESTAMP '2026-10-04 10:00', now()),
    ('nasc-1', '${C}', '${E}', '5', 'Nascimento · Nº 5', 3, 'Bezerro', NULL, NULL, 'Macho', NULL, 'ar-1', 'PASTO 1', 'ar-1', 'PASTO 1', 'set-1', DATE '2026-11-01', 'NASCIMENTO', 'NASCIMENTO', NULL, 'Ativo', NULL, 'ev-4', TIMESTAMP '2026-11-01 10:00', now()),
    ('lote-5', '${C}', '${E}', '6', 'ETAPA 2', 10, 'Garrote', NULL, NULL, 'Macho', 300, 'ar-2', 'PASTO 2', 'ar-2', 'PASTO 2', 'set-1', DATE '2026-11-10', 'Compra', 'COMPRA', NULL, 'Ativo', NULL, NULL, TIMESTAMP '2026-11-10 10:00', now())`);
  await sql(`INSERT INTO "CADANIMAISLINHA" (id, cliente_id, empresa_id, entrada_id, ordem, categoria, sexo, categoria_manejo_id, cabecas, peso_medio_kg, "updatedAt") VALUES
    ('linha_lote-1', '${C}', '${E}', 'lote-1', 0, 'Garrote', 'Macho', NULL, 50, 280, now()),
    ('linha_lote-2', '${C}', '${E}', 'lote-2', 0, 'Garrote', 'Macho', 'cm-g', 30, 250, now()),
    ('linha_lote-3', '${C}', '${E}', 'lote-3', 0, 'Vaca', 'Fêmea', NULL, 12, 400, now()),
    ('linha_nasc-1', '${C}', '${E}', 'nasc-1', 0, 'Bezerro', 'Macho', NULL, 3, NULL, now()),
    ('lin-5a', '${C}', '${E}', 'lote-5', 0, 'Garrote', 'Macho', NULL, 6, 300, now()),
    ('lin-5b', '${C}', '${E}', 'lote-5', 1, 'Novilha', 'Fêmea', NULL, 4, 300, now())`);
  await sql(`INSERT INTO "PosicaoRebanho" (id, cliente_id, empresa_id, area_id, chave_identidade, nome, categoria, sexo, quantidade_cabecas, peso_medio_kg, "updatedAt") VALUES
    ('grp-1', '${C}', '${E}', 'ar-1', '["pc","garrote","macho",null,null]', 'PASTO 1 · Garrote', 'Garrote', 'Macho', 43, 295, now()),
    ('grp-2', '${C}', '${E}', 'ar-2', '["pc","garrote","macho","cm-g",null]', 'PASTO 2 · Garrote', 'Garrote', 'Macho', 30, 250, now()),
    ('grp-3', '${C}', '${E}', 'ar-2', '["pc","novilha","femea",null,null]', 'PASTO 2 · Novilha', 'Novilha', 'Fêmea', 4, 300, now()),
    ('grp-4', '${C}', '${E}', 'ar-2', '["pc","garrote","macho",null,null]', 'PASTO 2 · Garrote', 'Garrote', 'Macho', 6, 300, now())`);
  await sql(`INSERT INTO "EventoRebanho" (id, cliente_id, empresa_id, tipo, data_operacional, operation_id, dados, "updatedAt") VALUES
    ('ev-1', '${C}', '${E}', 'ENTRADA', DATE '2026-10-01', 'entrada-lote-1', '{"lote_id":"lote-1","modelo":"pasto_categoria"}', now()),
    ('ev-2', '${C}', '${E}', 'ENTRADA', DATE '2026-10-02', 'entrada-lote-2', '{"lote_id":"lote-2","modelo":"pasto_categoria"}', now()),
    ('ev-3', '${C}', '${E}', 'MORTE', DATE '2026-10-20', 'morte-1', '{"modelo":"pasto_categoria"}', now()),
    ('ev-4', '${C}', '${E}', 'NASCIMENTO', DATE '2026-11-01', 'nasc-1', '{"modelo":"pasto_categoria"}', now()),
    ('ev-5', '${C}', '${E}', 'ENTRADA', DATE '2026-11-10', 'entrada-lote-5', '{"lote_id":"lote-5","modelo":"pasto_categoria"}', now())`);
  // Partidas (todas com origem). Soma: 43 + 30 + 4 + 6 = 83 cabeças.
  await sql(`INSERT INTO "PartidaRebanho" (id, cliente_id, empresa_id, evento_id, posicao_id, data_operacional, delta, ativa, origem_id, "updatedAt") VALUES
    ('pt-1', '${C}', '${E}', 'ev-1', 'grp-1', DATE '2026-10-01', 50, true, 'lote-1', now()),
    ('pt-2', '${C}', '${E}', 'ev-2', 'grp-2', DATE '2026-10-02', 30, true, 'lote-2', now()),
    ('pt-3', '${C}', '${E}', 'ev-3', 'grp-1', DATE '2026-10-20', -10, true, 'lote-1', now()),
    ('pt-4', '${C}', '${E}', 'ev-4', 'grp-1', DATE '2026-11-01', 3, true, 'nasc-1', now()),
    ('pt-5', '${C}', '${E}', 'ev-5', 'grp-4', DATE '2026-11-10', 6, true, 'lote-5', now()),
    ('pt-6', '${C}', '${E}', 'ev-5', 'grp-3', DATE '2026-11-10', 4, true, 'lote-5', now())`);
  await sql(`INSERT INTO "PesoRebanho" (id, cliente_id, empresa_id, evento_id, posicao_id, data_operacional, peso_medio_kg, medido, ativa, "updatedAt") VALUES
    ('w-1', '${C}', '${E}', 'ev-1', 'grp-1', DATE '2026-10-01', 280, false, true, now()),
    ('w-2', '${C}', '${E}', 'ev-2', 'grp-2', DATE '2026-10-02', 250, false, true, now())`);
  // Tarefa no grupo do pasto (etapa 5): `lote_id` nulo.
  await sql(`INSERT INTO "GrupoAtividade" (id, cliente_id, nome_grupo, "updatedAt") VALUES ('ga-1', '${C}', 'MANEJO', now())`);
  await sql(`INSERT INTO "TipoTarefa" (id, cliente_id, nome_tipo, grupo_atividade_id, grupo_atividade_nome, "updatedAt") VALUES ('tt-1', '${C}', 'OLHAR', 'ga-1', 'MANEJO', now())`);
  await sql(`INSERT INTO "LancamentoTarefa" (id, cliente_id, empresa_id, titulo, tipo, tipo_tarefa_id, tipo_tarefa_nome, posicao_id, area_id, "updatedAt")
    VALUES ('tar-1', '${C}', '${E}', 'OLHAR O GADO', 'Manejo', 'tt-1', 'OLHAR', 'grp-1', 'ar-1', now())`);
};

/** Um caso RED: muda o banco, aplica (a guarda recusa com `mensagem`), confere que NADA mudou, resolve e desfaz. */
const vermelho = async ({ preparar, desfazer, mensagem }) => {
  const antes = await retrato();
  await preparar();
  const r = await aplicarPastas(URL_T, ATE_ESTA);
  assert.notEqual(r.status, 0, 'a guarda tinha de recusar');
  assert.match(r.saida, mensagem);
  assert.match(r.saida, /cadanimais_cabecalho:/);
  const cols = await colunas('CADANIMAIS');
  for (const c of COLUNAS_QUE_SAEM) assert.ok(cols.includes(c), `nada saiu: ${c}`);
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

describe('D-PROD-413 — migration CONTRACT da etapa 3C do rebanho (PostgreSQL real)', () => {
  test('CAB-01 partida: todas as pastas anteriores concluídas (as 89 de produção); as 10 colunas, a FK e os 3 índices existem', async () => {
    assert.equal(ATE_ESTA.at(-1), NOME_CONTRACT, 'a CONTRACT é a última pasta aplicada aqui (D-PROD-415: a da etapa 3D vem depois)');
    assert.equal(PARTIDA.length, 89);
    const h = await historico();
    assert.equal(h.concluidas, 89);
    assert.equal(h.esta, 0);
    const cols = await colunas('CADANIMAIS');
    for (const c of COLUNAS_QUE_SAEM) assert.ok(cols.includes(c), c);
    const indices = (await db.$queryRawUnsafe(`SELECT indexname::text AS n FROM pg_indexes WHERE tablename = 'CADANIMAIS'`)).map((x) => x.n);
    for (const i of ['CADANIMAIS_cliente_id_area_atual_id_idx', 'CADANIMAIS_cliente_id_status_idx', 'CADANIMAIS_cliente_id_nome_idx']) assert.ok(indices.includes(i), i);
  });

  test('CAB-02 RED: fazenda COM entrada e grupo e sem a ativação do ledger → recusa, nada muda (nem a fazenda vazia é ativada)', async () => {
    await vermelho({
      preparar: () => sql(`DELETE FROM "RebanhoLedgerAtivacao" WHERE id = 'atv-1'`),
      desfazer: () => sql(`INSERT INTO "RebanhoLedgerAtivacao" (id, cliente_id, empresa_id, data_corte, modo, modelo_ativado_em, "updatedAt") VALUES ('atv-1', '${C}', '${E}', DATE '2026-10-01', 'entradas', now(), now())`),
      mensagem: /1 fazenda\(s\) com entrada ou grupo e sem a ativação do ledger/,
    });
    assert.equal((await um(`SELECT count(*)::int AS n FROM "RebanhoLedgerAtivacao" WHERE empresa_id = '${E3}'`)).n, 0, 'a fazenda vazia continua sem ativação');
  });

  test('CAB-03 RED: entrada com cabeças no cabeçalho e sem nenhuma linha (o que entrou se perderia) → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`DELETE FROM "CADANIMAISLINHA" WHERE id = 'linha_lote-2'`),
      desfazer: () => sql(`INSERT INTO "CADANIMAISLINHA" (id, cliente_id, empresa_id, entrada_id, ordem, categoria, sexo, categoria_manejo_id, cabecas, peso_medio_kg, "updatedAt")
        VALUES ('linha_lote-2', '${C}', '${E}', 'lote-2', 0, 'Garrote', 'Macho', 'cm-g', 30, 250, now())`),
      mensagem: /1 entrada\(s\) com cabeças no cabeçalho e sem nenhuma linha/,
    });
  });

  test('CAB-04 RED: função que cita "CADANIMAIS" pelo nome físico → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`CREATE FUNCTION public.cab_teste_cita() RETURNS bigint LANGUAGE sql AS 'SELECT count(*) FROM public."CADANIMAIS"'`),
      desfazer: () => sql(`DROP FUNCTION public.cab_teste_cita()`),
      mensagem: /função ou procedure cita a tabela das entradas/,
    });
  });

  test('CAB-04b RED: tarefa que ainda cita uma entrada (lote_id) → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`UPDATE "LancamentoTarefa" SET lote_id = 'lote-1', lote_nome = 'COMPRA 1' WHERE id = 'tar-1'`),
      desfazer: () => sql(`UPDATE "LancamentoTarefa" SET lote_id = NULL, lote_nome = NULL WHERE id = 'tar-1'`),
      mensagem: /1 tarefa\(s\) ainda citam uma entrada de animais/,
    });
    const cols = await colunas('LancamentoTarefa');
    assert.ok(cols.includes('lote_id') && cols.includes('lote_nome'), 'as colunas da tarefa ficam');
  });

  test('CAB-05 GREEN: aplica; as 10 colunas, a FK e os 3 índices saem; entradas, linhas, grupos, partidas, pesos e eventos iguais (83 cabeças); RLS (o migrate diff é do teste da etapa 3D)', async () => {
    const antes = await retrato();
    assert.equal(antes.total, 83);
    const r = await aplicarPastas(URL_T, ATE_ESTA);
    assert.equal(r.status, 0, r.saida);
    const h = await historico();
    assert.equal(h.concluidas, ATE_ESTA.length);
    assert.equal(h.esta, 1);

    // Toda fazenda no ledger: a vazia ganhou a ativação (modelo pasto_categoria, modo entradas); as outras, iguais.
    const ativacoes = await db.$queryRawUnsafe(`SELECT id, empresa_id, modo, modelo, data_corte::text AS corte FROM "RebanhoLedgerAtivacao" ORDER BY empresa_id`);
    assert.deepEqual(ativacoes.map((a) => [a.id, a.empresa_id, a.modo, a.modelo]), [['atv-1', E, 'entradas', 'pasto_categoria'], ['atv-2', E2, 'entradas', 'pasto_categoria'], [`ativacao_${E3}`, E3, 'entradas', 'pasto_categoria']]);
    assert.equal(ativacoes[0].corte, '2026-10-01');
    assert.equal((await um(`SELECT count(*)::int AS n FROM "Empresa" e WHERE NOT EXISTS (SELECT 1 FROM "RebanhoLedgerAtivacao" a WHERE a.empresa_id = e.id)`)).n, 0);

    const cols = await colunas('CADANIMAIS');
    for (const c of COLUNAS_QUE_SAEM) assert.ok(!cols.includes(c), `saiu: ${c}`);
    for (const c of ['numero_lote', 'motivo_entrada', 'area_entrada_id', 'area_entrada_nome', 'setor_id', 'setor_nome', 'sistema_produtivo', 'valor_por_cabeca', 'origem', 'identificador_nome']) {
      assert.ok(cols.includes(c), `fica: ${c}`);
    }
    const indices = (await db.$queryRawUnsafe(`SELECT indexname::text AS n FROM pg_indexes WHERE tablename = 'CADANIMAIS' ORDER BY 1`)).map((x) => x.n);
    assert.deepEqual(indices, ['CADANIMAIS_cliente_id_empresa_id_id_key', 'CADANIMAIS_cliente_id_empresa_id_idx', 'CADANIMAIS_cliente_id_id_key', 'CADANIMAIS_cliente_id_numero_lote_key',
      'CADANIMAIS_cliente_id_setor_id_idx', 'CADANIMAIS_cliente_id_updatedAt_id_idx', 'CADANIMAIS_cliente_nascimento_evento_idx', 'CADANIMAIS_pkey'].sort());
    const constraints = (await db.$queryRawUnsafe(`SELECT conname::text AS n FROM pg_constraint WHERE conrelid = '"CADANIMAIS"'::regclass AND contype <> 'n' ORDER BY 1`)).map((x) => x.n);
    assert.deepEqual(constraints, ['CADANIMAIS_cliente_id_area_entrada_id_fkey', 'CADANIMAIS_cliente_id_fkey', 'CADANIMAIS_cliente_id_setor_id_fkey', 'CADANIMAIS_pkey']);
    const deFora = (await db.$queryRawUnsafe(`SELECT conname::text AS n FROM pg_constraint WHERE confrelid = '"CADANIMAIS"'::regclass ORDER BY 1`)).map((x) => x.n);
    assert.deepEqual(deFora, ['CADANIMAISLINHA_cliente_id_entrada_id_fkey', 'PartidaRebanho_cliente_id_empresa_id_origem_id_fkey']);
    // O lote da tarefa saiu (colunas, FK e índice); a tarefa continua no grupo.
    const colsTarefa = await colunas('LancamentoTarefa');
    assert.ok(!colsTarefa.includes('lote_id') && !colsTarefa.includes('lote_nome'), 'lote_id e lote_nome da tarefa saíram');
    assert.ok(colsTarefa.includes('posicao_id'));
    assert.equal((await um(`SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'LancamentoTarefa_cliente_id_lote_id_fkey'`)).n, 0);
    assert.equal((await um(`SELECT to_regclass('public."LancamentoTarefa_cliente_id_lote_id_idx"') IS NULL AS r`)).r, true);
    assert.equal((await um(`SELECT relrowsecurity AS r FROM pg_class WHERE relname = 'CADANIMAIS'`)).r, true, 'a RLS segue a tabela');

    // GARANTIA: nada que vale muda — o total de cabeças vem dos grupos (83), não do cabeçalho (que dizia 40 + 30 + 3 + 10).
    assert.deepEqual(await retrato(), antes, 'entradas, linhas, grupos, partidas, pesos, eventos e o total de cabeças (83) não mudam');

    // A entrada nova (sem nome nem saldo) é gravada só com o cadastro.
    await sql(`INSERT INTO "CADANIMAIS" (id, cliente_id, empresa_id, numero_lote, motivo_entrada, "updatedAt") VALUES ('lote-n', '${C}', '${E2}', '97', 'Compra', now())`);
    await sql(`DELETE FROM "CADANIMAIS" WHERE id = 'lote-n'`);

    // D-PROD-415: o `migrate diff` contra o schema do repositório é conferido no teste da CONTRACT da etapa 3D, que
    // aplica TODAS as pastas (esta deixa os nomes antigos das colunas, que a etapa 3D renomeia).
    assert.ok(SCHEMA);
  });

  test('CAB-06 2ª execução: nada pendente e nada muda', async () => {
    const antes = await retrato();
    const r = await aplicarPastas(URL_T, ATE_ESTA);
    assert.equal(r.status, 0, r.saida);
    assert.match(r.saida, /No pending migrations to apply/);
    assert.equal((await historico()).concluidas, ATE_ESTA.length);
    assert.deepEqual(await retrato(), antes);
  });
});
