/**
 * D-PROD-442 — a migration CONTRACT `20261209100000_leitura_cocho_acesso_contract` (cocho, fatia 5b: sai a coluna
 * "acesso" da leitura de cocho) de ponta a ponta, contra PostgreSQL real, num banco PRÓPRIO criado e apagado por este
 * teste (o banco da suíte não é tocado).
 *
 * Partida: todas as pastas menos esta (as 94 de produção: as 93 de antes + o tipo de atividade, D-PROD-444, que veio antes desta), pelo Prisma a partir de uma cópia temporária, com leituras
 * de cocho gravadas (acesso BOM e RUIM, com e sem a sobra, uma com observação). A guarda NÃO depende de a tabela estar
 * vazia: produção tinha 0 leituras no dia, mas aqui há leituras de propósito.
 *
 * RED (nada muda; a falha aberta é resolvida com `migrate resolve --rolled-back`): função que cita "LEITURACOCHO", o
 * CHECK do acesso com outro nome, a coluna ausente (com outro nome) e uma visão que depende da coluna (o DROP sem
 * CASCADE falha e desfaz também o DROP do CHECK). Toda recusa da guarda começa com `leitura_cocho_acesso:`.
 *
 * GREEN: aplicada, a coluna e o CHECK dela saem; escore, estrutura, a sobra, a observação e o resto de cada linha (até o
 * updatedAt) não mudam; os outros CHECKs valem; a leitura nova é gravada sem o acesso; a RLS segue; e o `migrate diff`
 * contra o schema do repositório é vazio. A 2ª execução não muda nada.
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
const NOME_CONTRACT = '20261209100000_leitura_cocho_acesso_contract';
const PASTAS = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const PARTIDA = Object.freeze(PASTAS.filter((n) => n < NOME_CONTRACT));
const ATE_ESTA = Object.freeze(PASTAS.filter((n) => n <= NOME_CONTRACT));
/** MAIKE-UA-FORRAGEM: a EXPAND da UA e da forragem (16 colunas anuláveis na Empresa, na CADCATEGORIA e na CADCULTURAS), posterior a esta. */
const NOME_UA_FORRAGEM = '20261210100000_ua_forragem';
/** As pastas posteriores a esta (nenhuma no dia dela; depois, a MAIKE-UA-FORRAGEM); sobem só antes do `migrate diff`. */
const POSTERIORES = Object.freeze(PASTAS.filter((n) => n > NOME_CONTRACT));
const BANCO = 'maike_lca_teste';

/** @type {string} */ let URL_T;
/** @type {PrismaClient} */ let db;

const exigirUrlLocal = (url) => {
  const motivo = motivoAlvoProtegido({}, url);
  if (!url || motivo) throw new Error(`teste D-PROD-442: só banco LOCAL e descartável (${motivo ?? 'URL ausente'}); nada foi feito`);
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
  const dir = mkdtempSync(join(tmpdir(), 'maike-lca-'));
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
  const dir = mkdtempSync(join(tmpdir(), 'maike-lca-r-'));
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
const colunas = async () => (await db.$queryRawUnsafe(`SELECT a.attname::text AS n FROM pg_attribute a WHERE a.attrelid = 'public."LEITURACOCHO"'::regclass AND a.attnum > 0 AND NOT a.attisdropped`)).map((r) => r.n);
const checks = async () => (await db.$queryRawUnsafe(`SELECT conname::text AS n FROM pg_constraint WHERE conrelid = '"LEITURACOCHO"'::regclass AND contype = 'c' ORDER BY 1`)).map((x) => x.n);
const historico = async () => um(`SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS concluidas,
  count(*) FILTER (WHERE migration_name = '${NOME_CONTRACT}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS esta FROM _prisma_migrations`);

/**
 * Retrato do que NÃO pode mudar: cada leitura em todas as colunas que ficam (até o updatedAt), os pontos e as empresas.
 * `comAcesso` junta o valor do acesso (só enquanto a coluna existe).
 */
const retrato = async (comAcesso) => ({
  leituras: await db.$queryRawUnsafe(`SELECT id, cliente_id, empresa_id, ponto_suplementacao_id, data_leitura::text AS dia, escore, estrutura, observacoes,
    registrado_por_nome, sobra_estimada_kg::text AS sobra_estimada, sobra_esperada_kg::text AS sobra_esperada, desvio_percentual::text AS desvio,
    motivo_desvio, cocho_precisa, "createdAt"::text AS criada, "updatedAt"::text AS alterada${comAcesso ? ', acesso' : ''} FROM "LEITURACOCHO" ORDER BY id`),
  pontos: await db.$queryRawUnsafe(`SELECT id, numero_ponto, nome_ponto, "updatedAt"::text AS alterado FROM "PontoSuplementacao" ORDER BY id`),
  empresas: (await um(`SELECT count(*)::int AS n FROM "Empresa"`)).n,
});

const C = 'cli-lca';
const E = 'emp-lca';

/** Leituras como as que o servidor antigo gravava (acesso NOT NULL, BOM ou RUIM). */
const semear = async () => {
  await sql(`INSERT INTO "Cliente" (id, codigo, nome, "updatedAt") VALUES ('${C}', 'lca', 'Cliente LCA', now())`);
  await sql(`INSERT INTO "Empresa" (id, cliente_id, apelido, nome, numero_empresa, "updatedAt") VALUES ('${E}', '${C}', 'KAI', 'FAZENDA DE TESTE', 1, now())`);
  await sql(`INSERT INTO "PontoSuplementacao" (id, cliente_id, empresa_id, numero_ponto, nome_ponto, "updatedAt") VALUES
    ('pt-1', '${C}', '${E}', '1', 'COCHO 1', TIMESTAMP '2026-11-01 10:00'), ('pt-2', '${C}', '${E}', '2', 'COCHO 2', TIMESTAMP '2026-11-01 10:00')`);
  await sql(`INSERT INTO "LEITURACOCHO" (id, cliente_id, empresa_id, ponto_suplementacao_id, data_leitura, escore, acesso, estrutura, observacoes, registrado_por_nome,
      sobra_estimada_kg, sobra_esperada_kg, desvio_percentual, motivo_desvio, cocho_precisa, "createdAt", "updatedAt") VALUES
    ('lc-1', '${C}', '${E}', 'pt-1', DATE '2026-11-20', 'ADEQUADO', 'BOM', 'BOA', NULL, 'Vaqueiro', NULL, NULL, NULL, NULL, NULL, TIMESTAMP '2026-11-20 07:00', TIMESTAMP '2026-11-20 07:00'),
    ('lc-2', '${C}', '${E}', 'pt-1', DATE '2026-11-21', 'VAZIO', 'RUIM', 'REPARO', 'atoleiro na entrada', 'Vaqueiro', NULL, NULL, NULL, NULL, NULL, TIMESTAMP '2026-11-21 07:00', TIMESTAMP '2026-11-21 07:30'),
    ('lc-3', '${C}', '${E}', 'pt-2', DATE '2026-12-01', 'CHEIO', 'BOM', 'QUEBRADA', NULL, NULL, 120.5, 80, 50.625, 'SOBROU', 'REDUZIR', TIMESTAMP '2026-12-01 06:00', TIMESTAMP '2026-12-01 06:00')`);
};

/** Um caso RED: muda o banco, aplica (a recusa sai com `mensagem`), confere que NADA mudou, resolve e desfaz. */
const vermelho = async ({ preparar, desfazer, mensagem, daGuarda = true }) => {
  const antes = await retrato(true);
  const checksAntes = await checks();
  await preparar();
  const r = await aplicarPastas(URL_T, ATE_ESTA);
  assert.notEqual(r.status, 0, 'a guarda tinha de recusar');
  assert.match(r.saida, mensagem);
  if (daGuarda) assert.match(r.saida, /leitura_cocho_acesso:/);
  assert.equal((await historico()).esta, 0);
  await resolverRevertida(URL_T);
  await desfazer();
  assert.ok((await colunas()).includes('acesso'), 'a coluna continua');
  assert.deepEqual(await checks(), checksAntes, 'o CHECK do acesso continua (nada foi desfeito pela metade)');
  assert.deepEqual(await retrato(true), antes);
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

describe('D-PROD-442 — migration CONTRACT da coluna "acesso" da leitura de cocho, fatia 5b (PostgreSQL real)', () => {
  test('LCA-01 partida: todas as pastas anteriores concluídas (as 94 de produção, com o tipo de atividade da D-PROD-444); a coluna e o CHECK do acesso existem; há leituras gravadas', async () => {
    assert.equal(ATE_ESTA.at(-1), NOME_CONTRACT, 'a CONTRACT é a última pasta aplicada aqui (MAIKE-UA-FORRAGEM: a EXPAND da UA e da forragem vem depois)');
    // No dia dela a CONTRACT era a última pasta do repositório. MAIKE-UA-FORRAGEM: a EXPAND da UA e da forragem, posterior: agora 1.
    // ATIVIDADES-B: a EXPAND do modelo de processo, também posterior: agora 2.
    // ATIVIDADES-C: a EXPAND do processo na área, também posterior: agora 3.
    // ATIVIDADES-D: a EXPAND do lançamento da etapa, também posterior: agora 4.
    assert.deepEqual(POSTERIORES, [NOME_UA_FORRAGEM, '20261211100000_modelo_processo_cadastro', '20261212100000_processo_area', '20261213100000_apontamento_atividade', '20261214100000_atividades_produtos', '20261215100000_atividades_maquina_mao_de_obra', '20261216100000_cultura_situacao', '20261217100000_excluir_conta', '20261217200000_dono_organizacao', '20261218100000_registro_global', '20261219100000_atividades_avulsa', '20261220100000_estoque_custo_oito_casas', '20261221100000_atividades_sem_areas', '20261223100000_estoque_linhas_repetidas', '20261224100000_estoque_entrada_despesas', '20261225100000_lote_operacional_independente', '20261226100000_estoque_reposicao_local', '20261227100000_mak_automacoes', '20261228100000_mak_conhecimento', '20261229100000_maquinas_do_servico', '20261230100000_mak_conversa', '20261231100000_mak_pops_vigencia', '20270101100000_mak_tarefas', '20270103100000_manutencao_bem', '20270104100000_financeiro_valores_aquisicao', '20270104110000_estoque_entrada_ajustes', '20270105100000_estoque_financeiro_vinculos', '20270106100000_financeiro_item_lote', '20270107100000_custos_maquina_quatro_casas', '20270107110000_rastreabilidade_e_indices', '20270108100000_lixeira', '20270109100000_abastecimento_unico', '20270125100000_automacoes_com_condicao', '20270130100000_relatorios_e_importador', '20270201100000_studio_registros', '20270202100000_mak_documentos_e_canais', '20270203100000_campos_extras_nos_cadastros', '20270204100000_studio_comentarios', '20270204110000_studio_visoes', '20270204120000_studio_documentos', '20270204130000_studio_efeito_real', '20270204140000_manutencao_responsavel', '20270205100000_campos_extras_no_abastecimento', '20270205110000_campos_extras_na_atividade', '20270205120000_campos_extras_na_entrada_de_animais']);
    assert.equal(PARTIDA.length, 94);
    const h = await historico();
    assert.equal(h.concluidas, 94);
    assert.equal(h.esta, 0);
    assert.ok((await colunas()).includes('acesso'));
    assert.deepEqual(await checks(), ['LEITURACOCHO_acesso_check', 'LEITURACOCHO_escore_check', 'LEITURACOCHO_estrutura_check']);
    const def = await um(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'LEITURACOCHO_acesso_check'`);
    assert.match(def.d, /'BOM'.*'RUIM'/);
    assert.equal((await um(`SELECT count(*)::int AS n FROM "LEITURACOCHO"`)).n, 3, 'a guarda não depende de a tabela estar vazia');
  });

  test('LCA-02 RED: função que cita "LEITURACOCHO" pelo nome físico → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`CREATE FUNCTION public.lca_teste_cita() RETURNS text LANGUAGE sql AS 'SELECT max(acesso) FROM public."LEITURACOCHO"'`),
      desfazer: () => sql(`DROP FUNCTION public.lca_teste_cita()`),
      mensagem: /função ou procedure cita a tabela das leituras de cocho \(lca_teste_cita\(\)\)/,
    });
  });

  test('LCA-03 RED: o CHECK do acesso com outro nome → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`ALTER TABLE "LEITURACOCHO" RENAME CONSTRAINT "LEITURACOCHO_acesso_check" TO "LEITURACOCHO_acesso_outro"`),
      desfazer: () => sql(`ALTER TABLE "LEITURACOCHO" RENAME CONSTRAINT "LEITURACOCHO_acesso_outro" TO "LEITURACOCHO_acesso_check"`),
      mensagem: /o CHECK do acesso não existe com o nome esperado/,
    });
  });

  test('LCA-04 RED: a coluna acesso ausente (outro nome) → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`ALTER TABLE "LEITURACOCHO" RENAME COLUMN "acesso" TO "acesso_outro"`),
      desfazer: () => sql(`ALTER TABLE "LEITURACOCHO" RENAME COLUMN "acesso_outro" TO "acesso"`),
      mensagem: /LEITURACOCHO não tem a coluna acesso: migration já aplicada ou schema fora do esperado/,
    });
  });

  test('LCA-05 RED: uma visão que depende da coluna → o DROP sem CASCADE falha e desfaz tudo (o CHECK também volta)', async () => {
    await vermelho({
      preparar: () => sql(`CREATE VIEW public.lca_teste_visao AS SELECT id, acesso FROM public."LEITURACOCHO"`),
      desfazer: () => sql(`DROP VIEW public.lca_teste_visao`),
      mensagem: /cannot drop column acesso of table "LEITURACOCHO" because other objects depend on it/,
      daGuarda: false,
    });
  });

  test('LCA-06 GREEN: aplica; a coluna e o CHECK do acesso saem; o resto de cada leitura não muda; os outros CHECKs valem; leitura nova sem acesso; RLS; migrate diff vazio', async () => {
    const antes = await retrato(false);
    assert.equal(antes.leituras.length, 3);
    const r = await aplicarPastas(URL_T, ATE_ESTA);
    assert.equal(r.status, 0, r.saida);
    const h = await historico();
    assert.equal(h.concluidas, ATE_ESTA.length);
    assert.equal(h.esta, 1);

    assert.ok(!(await colunas()).includes('acesso'), 'a coluna saiu');
    assert.deepEqual(await checks(), ['LEITURACOCHO_escore_check', 'LEITURACOCHO_estrutura_check'], 'só o CHECK do acesso saiu');
    assert.equal((await um(`SELECT relrowsecurity AS r FROM pg_class WHERE relname = 'LEITURACOCHO'`)).r, true, 'a RLS segue a tabela');

    // GARANTIA: nenhuma linha muda (nem o updatedAt) além de perder o acesso; nenhuma outra tabela é tocada.
    assert.deepEqual(await retrato(false), antes, 'escore, estrutura, a sobra, a observação, as datas, os pontos e as empresas não mudam');

    // Os outros CHECKs continuam valendo.
    await assert.rejects(
      sql(`INSERT INTO "LEITURACOCHO" (id, cliente_id, empresa_id, ponto_suplementacao_id, data_leitura, escore, estrutura, "updatedAt") VALUES ('lc-x', '${C}', '${E}', 'pt-1', DATE '2026-12-02', 'OTIMO', 'BOA', now())`),
      (e) => /23514|LEITURACOCHO_escore_check/.test(String(e?.message ?? e)),
    );
    // A leitura nova é gravada sem o acesso (antes, NOT NULL a recusaria).
    await sql(`INSERT INTO "LEITURACOCHO" (id, cliente_id, empresa_id, ponto_suplementacao_id, data_leitura, escore, estrutura, "updatedAt") VALUES ('lc-n', '${C}', '${E}', 'pt-2', DATE '2026-12-02', 'ADEQUADO', 'BOA', now())`);
    await sql(`DELETE FROM "LEITURACOCHO" WHERE id = 'lc-n'`);

    // MAIKE-UA-FORRAGEM: o schema do repositório já tem a pasta posterior (a EXPAND da UA e da forragem); ela sobe agora,
    // depois desta, para o `migrate diff` comparar o banco inteiro.
    const todas = await aplicarPastas(URL_T, PASTAS);
    assert.equal(todas.status, 0, todas.saida);
    assert.equal((await historico()).concluidas, PASTAS.length);
    const diff = await prisma(['migrate', 'diff', '--from-url', URL_T, '--to-schema-datamodel', SCHEMA, '--exit-code'], URL_T);
    assert.equal(diff.status, 0, `migrate diff não está vazio:\n${diff.saida}`);
  });

  test('LCA-07 2ª execução: nada pendente e nada muda', async () => {
    const antes = await retrato(false);
    const r = await aplicarPastas(URL_T, PASTAS);
    assert.equal(r.status, 0, r.saida);
    assert.match(r.saida, /No pending migrations to apply/);
    assert.equal((await historico()).concluidas, PASTAS.length);
    assert.deepEqual(await retrato(false), antes);
  });
});
