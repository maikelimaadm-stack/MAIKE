/**
 * D-PROD-415 — a migration CONTRACT `20261205100000_rebanho_cadanimais_renomes_contract` (rebanho por pasto ×
 * categoria, etapa 3D: as colunas da entrada de animais ganham os nomes do plano) de ponta a ponta, contra PostgreSQL
 * real, num banco PRÓPRIO criado e apagado por este teste (o banco da suíte não é tocado).
 *
 * Partida: todas as pastas menos esta (as 90 de produção), pelo Prisma a partir de uma cópia temporária, com um
 * rebanho como o de produção depois da etapa 3C: entradas (uma excluída e a origem NASCIMENTO), linhas, grupos,
 * partidas, pesos e eventos.
 *
 * RED (nada muda; a falha aberta é resolvida com `migrate resolve --rolled-back`): função que cita "CADANIMAIS", uma
 * coluna de nome novo já existente, o índice único com outro nome. Toda recusa começa com `cadanimais_renomes:`.
 *
 * GREEN: aplicada, as 4 colunas têm os nomes novos com os MESMOS valores (nenhuma linha muda, nada é apagado), o
 * índice único e a FK têm os nomes novos e continuam valendo (número repetido na mesma conta e área inexistente são
 * recusados), a RLS segue, e o `migrate diff` contra o schema do repositório é vazio (D-PROD-437: depois de aplicar também
 * as pastas posteriores, como a EXPAND da leitura de cocho com sobra). A 2ª execução não muda nada.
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
const NOME_CONTRACT = '20261205100000_rebanho_cadanimais_renomes_contract';
const PASTAS = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const PARTIDA = Object.freeze(PASTAS.filter((n) => n < NOME_CONTRACT));
const ATE_ESTA = Object.freeze(PASTAS.filter((n) => n <= NOME_CONTRACT));
/** D-PROD-437: a EXPAND da leitura de cocho com sobra (5 colunas anuláveis na LEITURACOCHO), posterior a esta. */
const NOME_LEITURA_COCHO_SOBRA = '20261206100000_leitura_cocho_sobra';
/** D-PROD-438: a EXPAND do fator de consumo do grupo (1 coluna anulável na PosicaoRebanho), posterior a esta. */
const NOME_POSICAO_FATOR_CONSUMO = '20261207100000_posicao_rebanho_fator_consumo';
/** ATIVIDADES-A: a EXPAND do tipo de atividade, posterior a esta. */
const NOME_TIPO_ATIVIDADE_CADASTRO = '20261208100000_tipo_atividade_cadastro';
/** D-PROD-442: a CONTRACT da coluna "acesso" da leitura de cocho (sai a coluna da LEITURACOCHO), posterior a esta. */
const NOME_LEITURA_COCHO_ACESSO = '20261209100000_leitura_cocho_acesso_contract';
/** MAIKE-UA-FORRAGEM: a EXPAND da UA e da forragem (16 colunas anuláveis na Empresa, na CADCATEGORIA e na CADCULTURAS), posterior a esta. */
const NOME_UA_FORRAGEM = '20261210100000_ua_forragem';
// ATIVIDADES-B (Modelo de processo): EXPAND, a 97ª, depois da UA e da forragem.
const NOME_MODELO_PROCESSO_CADASTRO = '20261211100000_modelo_processo_cadastro';
// ATIVIDADES-C (Processo na área): EXPAND, a 98ª, depois do modelo de processo.
const NOME_PROCESSO_AREA = '20261212100000_processo_area';
// ATIVIDADES-D (Lançar a etapa): EXPAND, a 99ª, depois do processo na área.
const NOME_APONTAMENTO_ETAPA = '20261213100000_apontamento_atividade';
// ATIVIDADES-E1 (Produtos na atividade): EXPAND, a 100ª, depois do lançamento da etapa.
const NOME_ATIVIDADES_PRODUTOS = '20261214100000_atividades_produtos';
// ATIVIDADES-E2 (Máquina e mão de obra no lançamento): EXPAND, a 101ª, depois dos produtos na atividade.
const NOME_ATIVIDADES_MAQUINA_MAO_DE_OBRA = '20261215100000_atividades_maquina_mao_de_obra';
// MAIKE-SITUACAO-CAPIM (o crescimento do capim por situação): EXPAND, a 102ª, depois da máquina e da mão de obra.
const NOME_CULTURA_SITUACAO = '20261216100000_cultura_situacao';
const NOME_EXCLUIR_CONTA = '20261217100000_excluir_conta';
const NOME_DONO_ORGANIZACAO = '20261217200000_dono_organizacao';
// ID Global (o número sequencial de cada lançamento por organização): EXPAND, depois do dono da organização.
const NOME_REGISTRO_GLOBAL = '20261218100000_registro_global';
// D-PROD-531 — o lançamento de atividade sem planejamento: CONTRACT aditiva, depois do ID Global.
const NOME_ATIVIDADES_AVULSA = '20261219100000_atividades_avulsa';
// D-PROD-552 — o custo unitário do estoque com 8 casas: CONTRACT que só alarga, depois do lançamento avulso.
const NOME_ESTOQUE_CUSTO_CASAS = '20261220100000_estoque_custo_oito_casas';
// D-PROD-560 — o lançamento sem áreas e a máquina sem horas: CONTRACT aditiva, depois do custo com 8 casas.
const NOME_ATIVIDADES_SEM_AREAS = '20261221100000_atividades_sem_areas';
// D-PROD-574 — o mesmo produto em várias linhas da entrada e da saída: CONTRACT que tira 2 índices.
const NOME_ESTOQUE_LINHAS_REPETIDAS = '20261223100000_estoque_linhas_repetidas';
// D-PROD-576 — rateio de despesas na entrada de estoque: EXPAND com a tabela das despesas.
const NOME_ESTOQUE_ENTRADA_DESPESAS = '20261224100000_estoque_entrada_despesas';
// D-PROD-575 — o lote operacional independente: EXPAND da tabela LoteOperacional, depois das linhas repetidas do estoque (D-PROD-574).
const NOME_LOTE_OPERACIONAL = '20261225100000_lote_operacional_independente';
// D-PROD-578 — ponto de reposição por depósito: EXPAND com a tabela ProdutoReposicaoLocal, depois do lote operacional (D-PROD-575).
const NOME_ESTOQUE_REPOSICAO = '20261226100000_estoque_reposicao_local';
const NOME_MAK_AUTOMACOES = '20261227100000_mak_automacoes';
const NOME_MAK_CONHECIMENTO = '20261228100000_mak_conhecimento';
const NOME_MAQUINAS_SERVICO = '20261229100000_maquinas_do_servico';
// D-PROD-623 — a conversa do MAK IA no servidor: EXPAND com a tabela ConversaAssistente, depois das máquinas do serviço (D-PROD-608).
const NOME_MAK_CONVERSA = '20261230100000_mak_conversa';
// D-PROD-627 — a vigência dos POPs do MAK IA (P4): EXPAND com 7 colunas anuláveis, depois da conversa (D-PROD-623).
const NOME_MAK_POPS = '20261231100000_mak_pops_vigencia';
const NOME_MAK_TAREFAS = '20270101100000_mak_tarefas';
const NOME_MANUTENCAO_BEM = '20270103100000_manutencao_bem';
const NOME_FINANCEIRO_VALORES = '20270104100000_financeiro_valores_aquisicao';
const NOME_ESTOQUE_ENTRADA_AJUSTES = '20270104110000_estoque_entrada_ajustes';
const NOME_ESTOQUE_FINANCEIRO_VINCULOS = '20270105100000_estoque_financeiro_vinculos';
const NOME_FINANCEIRO_ITEM_LOTE = '20270106100000_financeiro_item_lote';
// D-PROD-679 — os custos de máquina com 4 casas: CONTRACT que só alarga, depois do lote na linha do lançamento.
const NOME_CUSTOS_MAQUINA_CASAS = '20270107100000_custos_maquina_quatro_casas';
const NOME_INDICES_VOLUME = '20270107110000_rastreabilidade_e_indices';
const NOME_LIXEIRA = '20270108100000_lixeira';
const NOME_ABASTECIMENTO_UNICO = '20270109100000_abastecimento_unico';
const NOME_AUTOMACOES_CONDICAO = '20270125100000_automacoes_com_condicao';
const NOME_RELATORIOS_IMPORTADOR = '20270130100000_relatorios_e_importador';
const NOME_STUDIO_REGISTROS = '20270201100000_studio_registros';
const NOME_MAK_DOCUMENTOS_CANAIS = '20270202100000_mak_documentos_e_canais';
const NOME_CAMPOS_EXTRAS = '20270203100000_campos_extras_nos_cadastros';
const NOME_STUDIO_COMENTARIOS = '20270204100000_studio_comentarios';
const NOME_STUDIO_VISOES = '20270204110000_studio_visoes';
const NOME_STUDIO_DOCUMENTOS = '20270204120000_studio_documentos';
const NOME_STUDIO_EFEITO_REAL = '20270204130000_studio_efeito_real';
const NOME_MANUTENCAO_RESPONSAVEL = '20270204140000_manutencao_responsavel';
/** D-PROD-875 (os campos a mais nos três lançamentos): EXPAND, uma coluna anulável em cada tabela. */
const NOMES_CAMPOS_EXTRAS_LANCAMENTOS = Object.freeze(['20270205100000_campos_extras_no_abastecimento', '20270205110000_campos_extras_na_atividade', '20270205120000_campos_extras_na_entrada_de_animais']);
/** D-PROD-437: as pastas posteriores a esta; sobem só antes do `migrate diff` (o schema do repositório já as tem). */
const POSTERIORES = Object.freeze(PASTAS.filter((n) => n > NOME_CONTRACT));
const BANCO = 'maike_ren_teste';
const ANTIGAS = Object.freeze(['numero_lote', 'motivo_entrada', 'area_entrada_id', 'area_entrada_nome']);
const NOVAS = Object.freeze(['numero_entrada', 'tipo', 'area_destino_id', 'area_destino_nome']);

/** @type {string} */ let URL_T;
/** @type {PrismaClient} */ let db;

const exigirUrlLocal = (url) => {
  const motivo = motivoAlvoProtegido({}, url);
  if (!url || motivo) throw new Error(`teste D-PROD-415: só banco LOCAL e descartável (${motivo ?? 'URL ausente'}); nada foi feito`);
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
  const dir = mkdtempSync(join(tmpdir(), 'maike-ren-'));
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
  const dir = mkdtempSync(join(tmpdir(), 'maike-ren-r-'));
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
const indices = async () => (await db.$queryRawUnsafe(`SELECT indexname::text AS n FROM pg_indexes WHERE tablename = 'CADANIMAIS' ORDER BY 1`)).map((x) => x.n);
const constraints = async () => (await db.$queryRawUnsafe(`SELECT conname::text AS n FROM pg_constraint WHERE conrelid = '"CADANIMAIS"'::regclass AND contype <> 'n' ORDER BY 1`)).map((x) => x.n);

/**
 * Retrato do que NÃO pode mudar, com as 4 colunas pelo NÚMERO da coluna (não pelo nome): o valor de cada linha nas
 * colunas que trocam de nome, o resto do cabeçalho, as linhas, os grupos, as partidas, os pesos e os eventos.
 * `nomes` diz como as 4 colunas se chamam no momento.
 */
const retrato = async (nomes) => ({
  entradas: await db.$queryRawUnsafe(`SELECT id, empresa_id, "${nomes[0]}" AS numero, "${nomes[1]}" AS tipo, "${nomes[2]}" AS area_id, "${nomes[3]}" AS area_nome,
    origem, data_entrada::text AS data, setor_id, fornecedor_nome, excluido_em IS NOT NULL AS excluida, nascimento_evento_id, "updatedAt"::text AS alterada FROM "CADANIMAIS" ORDER BY id`),
  linhas: await db.$queryRawUnsafe(`SELECT id, entrada_id, ordem, categoria, sexo, cabecas, peso_medio_kg::text AS peso FROM "CADANIMAISLINHA" ORDER BY id`),
  grupos: await db.$queryRawUnsafe(`SELECT id, area_id, chave_identidade, nome, categoria, sexo, quantidade_cabecas, peso_medio_kg::text AS peso FROM "PosicaoRebanho" ORDER BY id`),
  partidas: await db.$queryRawUnsafe(`SELECT id, evento_id, posicao_id, origem_id, delta, ativa FROM "PartidaRebanho" ORDER BY id`),
  pesos: await db.$queryRawUnsafe(`SELECT id, evento_id, posicao_id, peso_medio_kg::text AS peso, ativa FROM "PesoRebanho" ORDER BY id`),
  eventos: await db.$queryRawUnsafe(`SELECT id, tipo, situacao, dados::text AS dados FROM "EventoRebanho" ORDER BY id`),
  total: (await um(`SELECT COALESCE(sum(quantidade_cabecas), 0)::int AS n FROM "PosicaoRebanho"`)).n,
});

const C = 'cli-ren';
const E = 'emp-ren';

/** Rebanho como o de produção depois da etapa 3C (toda fazenda no ledger; o cabeçalho só com o cadastro). */
const semear = async () => {
  await sql(`INSERT INTO "Cliente" (id, codigo, nome, "updatedAt") VALUES ('${C}', 'ren', 'Cliente REN', now())`);
  await sql(`INSERT INTO "Empresa" (id, cliente_id, apelido, nome, numero_empresa, "updatedAt") VALUES ('${E}', '${C}', 'KAI', 'FAZENDA DE TESTE', 1, now())`);
  await sql(`INSERT INTO "RebanhoLedgerAtivacao" (id, cliente_id, empresa_id, data_corte, modo, modelo, modelo_ativado_em, "updatedAt")
    VALUES ('atv-1', '${C}', '${E}', DATE '2026-10-01', 'entradas', 'pasto_categoria', now(), now())`);
  await sql(`INSERT INTO "Setor" (id, cliente_id, empresa_id, numero_setor, nome, "updatedAt") VALUES ('set-1', '${C}', '${E}', '1', 'SETOR 1', now())`);
  await sql(`INSERT INTO "AreaPastagem" (id, cliente_id, empresa_id, setor_id, setor_nome, numero_area, nome, tamanho_hectares, "updatedAt")
    VALUES ('ar-1', '${C}', '${E}', 'set-1', 'SETOR 1', '1', 'PASTO 1', 10, now()), ('ar-2', '${C}', '${E}', 'set-1', 'SETOR 1', '2', 'PASTO 2', 10, now())`);
  await sql(`INSERT INTO "CADANIMAIS" (id, cliente_id, empresa_id, numero_lote, area_entrada_id, area_entrada_nome, setor_id, data_entrada, motivo_entrada, origem,
      fornecedor_nome, excluido_em, nascimento_evento_id, "createdAt", "updatedAt") VALUES
    ('lote-1', '${C}', '${E}', '1', 'ar-1', 'PASTO 1', 'set-1', DATE '2026-10-01', 'Compra', 'COMPRA', 'FAZ. BOA VISTA', NULL, NULL, TIMESTAMP '2026-10-01 10:00', TIMESTAMP '2026-10-01 10:00'),
    ('lote-2', '${C}', '${E}', '2', 'ar-2', 'PASTO 2', 'set-1', DATE '2026-10-02', 'Saldo inicial', 'SALDO', NULL, NULL, NULL, TIMESTAMP '2026-10-02 10:00', TIMESTAMP '2026-10-02 10:00'),
    ('lote-3', '${C}', '${E}', '3', 'ar-1', 'PASTO 1', 'set-1', DATE '2026-10-03', 'Compra', 'COMPRA', NULL, now(), NULL, TIMESTAMP '2026-10-03 10:00', TIMESTAMP '2026-10-03 10:00'),
    ('nasc-1', '${C}', '${E}', '4', 'ar-1', 'PASTO 1', 'set-1', DATE '2026-11-01', 'NASCIMENTO', 'NASCIMENTO', NULL, NULL, 'ev-3', TIMESTAMP '2026-11-01 10:00', TIMESTAMP '2026-11-01 10:00'),
    ('lote-5', '${C}', '${E}', '5', NULL, NULL, NULL, NULL, 'Ajuste', 'AJUSTE', NULL, NULL, NULL, TIMESTAMP '2026-11-10 10:00', TIMESTAMP '2026-11-10 10:00')`);
  await sql(`INSERT INTO "CADANIMAISLINHA" (id, cliente_id, empresa_id, entrada_id, ordem, categoria, sexo, cabecas, peso_medio_kg, "updatedAt") VALUES
    ('lin-1', '${C}', '${E}', 'lote-1', 0, 'Garrote', 'Macho', 50, 280, now()),
    ('lin-2', '${C}', '${E}', 'lote-2', 0, 'Vaca', 'Fêmea', 20, 400, now()),
    ('lin-3', '${C}', '${E}', 'lote-3', 0, 'Vaca', 'Fêmea', 12, 400, now()),
    ('lin-4', '${C}', '${E}', 'nasc-1', 0, 'Bezerro', 'Macho', 3, NULL, now())`);
  await sql(`INSERT INTO "PosicaoRebanho" (id, cliente_id, empresa_id, area_id, chave_identidade, nome, categoria, sexo, quantidade_cabecas, peso_medio_kg, "updatedAt") VALUES
    ('grp-1', '${C}', '${E}', 'ar-1', '["pc","garrote","macho",null,null]', 'PASTO 1 · Garrote', 'Garrote', 'Macho', 50, 280, now()),
    ('grp-2', '${C}', '${E}', 'ar-2', '["pc","vaca","femea",null,null]', 'PASTO 2 · Vaca', 'Vaca', 'Fêmea', 20, 400, now()),
    ('grp-3', '${C}', '${E}', 'ar-1', '["pc","bezerro","macho",null,null]', 'PASTO 1 · Bezerro', 'Bezerro', 'Macho', 3, NULL, now())`);
  await sql(`INSERT INTO "EventoRebanho" (id, cliente_id, empresa_id, tipo, data_operacional, operation_id, dados, "updatedAt") VALUES
    ('ev-1', '${C}', '${E}', 'ENTRADA', DATE '2026-10-01', 'entrada-lote-1', '{"lote_id":"lote-1","modelo":"pasto_categoria"}', now()),
    ('ev-2', '${C}', '${E}', 'ENTRADA', DATE '2026-10-02', 'entrada-lote-2', '{"lote_id":"lote-2","modelo":"pasto_categoria"}', now()),
    ('ev-3', '${C}', '${E}', 'NASCIMENTO', DATE '2026-11-01', 'nasc-1', '{"modelo":"pasto_categoria"}', now())`);
  // Soma: 50 + 20 + 3 = 73 cabeças.
  await sql(`INSERT INTO "PartidaRebanho" (id, cliente_id, empresa_id, evento_id, posicao_id, data_operacional, delta, ativa, origem_id, "updatedAt") VALUES
    ('pt-1', '${C}', '${E}', 'ev-1', 'grp-1', DATE '2026-10-01', 50, true, 'lote-1', now()),
    ('pt-2', '${C}', '${E}', 'ev-2', 'grp-2', DATE '2026-10-02', 20, true, 'lote-2', now()),
    ('pt-3', '${C}', '${E}', 'ev-3', 'grp-3', DATE '2026-11-01', 3, true, 'nasc-1', now())`);
  await sql(`INSERT INTO "PesoRebanho" (id, cliente_id, empresa_id, evento_id, posicao_id, data_operacional, peso_medio_kg, medido, ativa, "updatedAt") VALUES
    ('w-1', '${C}', '${E}', 'ev-1', 'grp-1', DATE '2026-10-01', 280, false, true, now())`);
};

/** Um caso RED: muda o banco, aplica (a guarda recusa com `mensagem`), confere que NADA mudou, resolve e desfaz. */
const vermelho = async ({ preparar, desfazer, mensagem }) => {
  const antes = await retrato(ANTIGAS);
  await preparar();
  const r = await aplicarPastas(URL_T, ATE_ESTA);
  assert.notEqual(r.status, 0, 'a guarda tinha de recusar');
  assert.match(r.saida, mensagem);
  assert.match(r.saida, /cadanimais_renomes:/);
  const cols = await colunas('CADANIMAIS');
  for (const c of ANTIGAS) assert.ok(cols.includes(c), `nada foi renomeado: ${c}`);
  assert.equal((await historico()).esta, 0);
  await resolverRevertida(URL_T);
  await desfazer();
  assert.deepEqual(await retrato(ANTIGAS), antes);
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

describe('D-PROD-415 — migration CONTRACT dos renomes da entrada de animais, etapa 3D do rebanho (PostgreSQL real)', () => {
  test('REN-01 partida: todas as pastas anteriores concluídas (as 90 de produção); as 4 colunas, o índice único e a FK têm os nomes antigos', async () => {
    assert.equal(ATE_ESTA.at(-1), NOME_CONTRACT, 'a CONTRACT é a última pasta aplicada aqui (D-PROD-437: a EXPAND da leitura de cocho com sobra vem depois)');
    // D-PROD-437: a EXPAND da leitura de cocho com sobra, também posterior: agora 1.
    // D-PROD-438: a EXPAND do fator de consumo do grupo, também posterior: agora 2.
    // ATIVIDADES-A: a EXPAND do tipo de atividade (20261208100000), também posterior: agora 3.
    // D-PROD-442: a CONTRACT da coluna "acesso" da leitura de cocho, também posterior: agora 4.
    // MAIKE-UA-FORRAGEM: a EXPAND da UA e da forragem, também posterior: agora 5.
    assert.deepEqual(POSTERIORES, [NOME_LEITURA_COCHO_SOBRA, NOME_POSICAO_FATOR_CONSUMO, NOME_TIPO_ATIVIDADE_CADASTRO, NOME_LEITURA_COCHO_ACESSO, NOME_UA_FORRAGEM, NOME_MODELO_PROCESSO_CADASTRO, NOME_PROCESSO_AREA, NOME_APONTAMENTO_ETAPA, NOME_ATIVIDADES_PRODUTOS, NOME_ATIVIDADES_MAQUINA_MAO_DE_OBRA, NOME_CULTURA_SITUACAO, NOME_EXCLUIR_CONTA, NOME_DONO_ORGANIZACAO, NOME_REGISTRO_GLOBAL, NOME_ATIVIDADES_AVULSA, NOME_ESTOQUE_CUSTO_CASAS, NOME_ATIVIDADES_SEM_AREAS, NOME_ESTOQUE_LINHAS_REPETIDAS, NOME_ESTOQUE_ENTRADA_DESPESAS, NOME_LOTE_OPERACIONAL, NOME_ESTOQUE_REPOSICAO, NOME_MAK_AUTOMACOES, NOME_MAK_CONHECIMENTO, NOME_MAQUINAS_SERVICO, NOME_MAK_CONVERSA, NOME_MAK_POPS, NOME_MAK_TAREFAS, NOME_MANUTENCAO_BEM, NOME_FINANCEIRO_VALORES, NOME_ESTOQUE_ENTRADA_AJUSTES, NOME_ESTOQUE_FINANCEIRO_VINCULOS, NOME_FINANCEIRO_ITEM_LOTE, NOME_CUSTOS_MAQUINA_CASAS, NOME_INDICES_VOLUME, NOME_LIXEIRA, NOME_ABASTECIMENTO_UNICO, NOME_AUTOMACOES_CONDICAO, NOME_RELATORIOS_IMPORTADOR, NOME_STUDIO_REGISTROS, NOME_MAK_DOCUMENTOS_CANAIS, NOME_CAMPOS_EXTRAS, NOME_STUDIO_COMENTARIOS, NOME_STUDIO_VISOES, NOME_STUDIO_DOCUMENTOS, NOME_STUDIO_EFEITO_REAL, NOME_MANUTENCAO_RESPONSAVEL, ...NOMES_CAMPOS_EXTRAS_LANCAMENTOS]);
    assert.equal(PARTIDA.length, 90);
    const h = await historico();
    assert.equal(h.concluidas, 90);
    assert.equal(h.esta, 0);
    const cols = await colunas('CADANIMAIS');
    for (const c of ANTIGAS) assert.ok(cols.includes(c), c);
    for (const c of NOVAS) assert.ok(!cols.includes(c), c);
    assert.ok((await indices()).includes('CADANIMAIS_cliente_id_numero_lote_key'));
    assert.ok((await constraints()).includes('CADANIMAIS_cliente_id_area_entrada_id_fkey'));
  });

  test('REN-02 RED: função que cita "CADANIMAIS" pelo nome físico → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`CREATE FUNCTION public.ren_teste_cita() RETURNS text LANGUAGE sql AS 'SELECT max(numero_lote) FROM public."CADANIMAIS"'`),
      desfazer: () => sql(`DROP FUNCTION public.ren_teste_cita()`),
      mensagem: /função ou procedure cita a tabela das entradas/,
    });
  });

  test('REN-03 RED: uma coluna de nome novo já existe → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`ALTER TABLE "CADANIMAIS" ADD COLUMN "tipo" varchar(32)`),
      desfazer: () => sql(`ALTER TABLE "CADANIMAIS" DROP COLUMN "tipo"`),
      mensagem: /já tem 1 das 4 colunas de nome novo/,
    });
  });

  test('REN-04 RED: o índice único do número com outro nome → recusa, nada muda', async () => {
    await vermelho({
      preparar: () => sql(`ALTER INDEX "CADANIMAIS_cliente_id_numero_lote_key" RENAME TO "CADANIMAIS_numero_outro"`),
      desfazer: () => sql(`ALTER INDEX "CADANIMAIS_numero_outro" RENAME TO "CADANIMAIS_cliente_id_numero_lote_key"`),
      mensagem: /o índice único do número ou a FK da área não existem com o nome antigo/,
    });
  });

  test('REN-05 GREEN: aplica; as 4 colunas, o índice e a FK com os nomes novos e os MESMOS valores; nada apagado; unique e FK valem; RLS; migrate diff vazio', async () => {
    const antes = await retrato(ANTIGAS);
    assert.equal(antes.total, 73);
    assert.equal(antes.entradas.length, 5);
    const r = await aplicarPastas(URL_T, ATE_ESTA);
    assert.equal(r.status, 0, r.saida);
    const h = await historico();
    assert.equal(h.concluidas, ATE_ESTA.length);
    assert.equal(h.esta, 1);

    const cols = await colunas('CADANIMAIS');
    for (const c of ANTIGAS) assert.ok(!cols.includes(c), `renomeada: ${c}`);
    for (const c of NOVAS) assert.ok(cols.includes(c), `existe: ${c}`);
    assert.deepEqual(await indices(), ['CADANIMAIS_cliente_id_empresa_id_id_key', 'CADANIMAIS_cliente_id_empresa_id_idx', 'CADANIMAIS_cliente_id_id_key', 'CADANIMAIS_cliente_id_numero_entrada_key',
      'CADANIMAIS_cliente_id_setor_id_idx', 'CADANIMAIS_cliente_id_updatedAt_id_idx', 'CADANIMAIS_cliente_nascimento_evento_idx', 'CADANIMAIS_pkey'].sort());
    assert.deepEqual(await constraints(), ['CADANIMAIS_cliente_id_area_destino_id_fkey', 'CADANIMAIS_cliente_id_fkey', 'CADANIMAIS_cliente_id_setor_id_fkey', 'CADANIMAIS_pkey']);
    const def = await um(`SELECT pg_get_indexdef('public."CADANIMAIS_cliente_id_numero_entrada_key"'::regclass) AS d`);
    assert.match(def.d, /UNIQUE INDEX .* \(cliente_id, numero_entrada\)/);
    const fk = await um(`SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'CADANIMAIS_cliente_id_area_destino_id_fkey'`);
    assert.match(fk.d, /FOREIGN KEY \(cliente_id, area_destino_id\) REFERENCES "AreaPastagem"\(cliente_id, id\)/);
    assert.equal((await um(`SELECT relrowsecurity AS r FROM pg_class WHERE relname = 'CADANIMAIS'`)).r, true, 'a RLS segue a tabela');

    // GARANTIA: nenhuma linha muda (nem o updatedAt) e nada é apagado — o valor de cada entrada nas 4 colunas é o mesmo.
    assert.deepEqual(await retrato(NOVAS), antes, 'entradas (com os 4 valores), linhas, grupos, partidas, pesos, eventos e o total (73) não mudam');

    // A unique [cliente_id, numero_entrada] continua valendo: o mesmo número na mesma conta é recusado.
    await assert.rejects(
      sql(`INSERT INTO "CADANIMAIS" (id, cliente_id, empresa_id, numero_entrada, tipo, "updatedAt") VALUES ('lote-dup', '${C}', '${E}', '1', 'Compra', now())`),
      (e) => /23505[\s\S]*\(cliente_id, numero_entrada\)=\(cli-ren, 1\) already exists/.test(String(e?.message ?? e)),
    );
    // E a FK da área: área que não existe é recusada.
    await assert.rejects(
      sql(`INSERT INTO "CADANIMAIS" (id, cliente_id, empresa_id, numero_entrada, tipo, area_destino_id, "updatedAt") VALUES ('lote-fk', '${C}', '${E}', '98', 'Compra', 'ar-x', now())`),
      (e) => /23503|CADANIMAIS_cliente_id_area_destino_id_fkey/.test(String(e?.message ?? e)),
    );
    // A entrada nova é gravada com os nomes novos.
    await sql(`INSERT INTO "CADANIMAIS" (id, cliente_id, empresa_id, numero_entrada, tipo, area_destino_id, area_destino_nome, "updatedAt") VALUES ('lote-n', '${C}', '${E}', '97', 'Compra', 'ar-2', 'PASTO 2', now())`);
    await sql(`DELETE FROM "CADANIMAIS" WHERE id = 'lote-n'`);

    // D-PROD-437: o schema do repositório já tem as pastas posteriores (a EXPAND da leitura de cocho com sobra e, desde a
    // D-PROD-438, a do fator de consumo do grupo; desde a D-PROD-442, a CONTRACT do acesso da leitura de cocho; desde a
    // MAIKE-UA-FORRAGEM, a EXPAND da UA e da forragem); elas sobem agora, depois desta, para o `migrate diff` comparar o
    // banco inteiro.
    const todas = await aplicarPastas(URL_T, PASTAS);
    assert.equal(todas.status, 0, todas.saida);
    assert.equal((await historico()).concluidas, PASTAS.length);
    const diff = await prisma(['migrate', 'diff', '--from-url', URL_T, '--to-schema-datamodel', SCHEMA, '--exit-code'], URL_T);
    assert.equal(diff.status, 0, `migrate diff não está vazio:\n${diff.saida}`);
  });

  test('REN-06 2ª execução: nada pendente e nada muda', async () => {
    const antes = await retrato(NOVAS);
    // D-PROD-437: o REN-05 já subiu as posteriores; a 2ª execução é de todas as pastas.
    const r = await aplicarPastas(URL_T, PASTAS);
    assert.equal(r.status, 0, r.saida);
    assert.match(r.saida, /No pending migrations to apply/);
    assert.equal((await historico()).concluidas, PASTAS.length);
    assert.deepEqual(await retrato(NOVAS), antes);
  });
});
