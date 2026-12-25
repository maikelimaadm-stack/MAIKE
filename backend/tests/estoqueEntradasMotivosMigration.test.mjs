/**
 * D-PROD-259 — a migration CONTRACT `20261119200000_estoque_entradas_motivos` (o motivo da Entrada vem do cadastro
 * MotivoEntradaEstoque; fornecedor, centros, lote e validade) de ponta a ponta, contra PostgreSQL real, num banco
 * PRÓPRIO criado e apagado por este teste (o banco da suíte não é tocado).
 *
 * Partida: todas as pastas menos esta CONTRACT, pelo Prisma a partir de uma cópia temporária (hoje, a de produção: as
 * Entradas do Estoque, D-PROD-257, por último). D-PROD-264: a saída manual do Estoque (EXPAND, `20261120100000_estoque_saidas`)
 * veio depois desta e fica fora da partida (produção a aplica depois dela); sobe no GREEN, junto, pela ordem dos nomes.
 * D-PROD-265: a data de término do apontamento (CONTRACT aditiva, `20261120200000_apontamento_data_termino`), posterior à saída, idem.
 * D-PROD-272: o ajuste de inventário (EXPAND, `20261120300000_estoque_ajustes`), posterior à data de término, idem.
 * D-PROD-274: os campos por tipo (EXPAND, `20261121100000_atividade_campos_por_tipo`), posterior ao ajuste de inventário, idem.
 *
 * RED (nada muda; a falha aberta é resolvida com `migrate resolve --rolled-back`): uma entrada já gravada (as 3 tabelas
 * têm de estar VAZIAS) e uma coluna nova já presente. Toda recusa começa com `guarda:`.
 *
 * GREEN: aplicada, o histórico fecha com todas as pastas, a tabela nova nasce com RLS sem FORCE (e a política do papel
 * do backend quando ele existe), o CHECK do motivo tem as 2 naturezas, a justificativa não é mais exigida, o CHECK do
 * fornecedor recusa fornecedor na implantação e o `migrate diff` contra o schema do repositório é vazio.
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
const NOME_CONTRACT = '20261119200000_estoque_entradas_motivos';
const PASTAS = readdirSync(MIGRATIONS, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
/** D-PROD-264: a EXPAND da saída manual do Estoque, posterior a esta CONTRACT (fora da partida, como em produção). */
const NOME_SAIDAS = '20261120100000_estoque_saidas';
/** D-PROD-272: a EXPAND do ajuste de inventário, posterior à saída manual e à data de término (também fora da partida, como em produção). */
const NOME_AJUSTES = '20261120300000_estoque_ajustes';
/** A partida de produção no dia desta CONTRACT: as pastas anteriores a ela (a D-PROD-264 ainda não existia). */
const PARTIDA = Object.freeze(PASTAS.filter((n) => n < NOME_CONTRACT));
const existeSaidas = async () => (await db.$queryRawUnsafe(`SELECT to_regclass('public."SaidaEstoque"') IS NOT NULL AS e`))[0].e;
/** D-PROD-265: a CONTRACT aditiva da data de término do apontamento, também posterior (fora da partida). */
const NOME_DATA_TERMINO = '20261120200000_apontamento_data_termino';
const existeAjustes = async () => (await db.$queryRawUnsafe(`SELECT to_regclass('public."AjusteEstoque"') IS NOT NULL AS e`))[0].e;
/** D-PROD-274: a EXPAND dos campos por tipo, também posterior (fora da partida). */
const NOME_CAMPOS_POR_TIPO = '20261121100000_atividade_campos_por_tipo';
/** D-PROD-276: a EXPAND da reforma de pastagem, também posterior (fora da partida). */
const NOME_REFORMA = '20261122100000_reforma_planejamento';
/** D-PROD-279: a EXPAND do produto do implemento, também posterior (fora da partida). */
const NOME_PRODUTO_IMPLEMENTO = '20261124100000_tipo_implemento_produto';
/** D-PROD-282: a CONTRACT aditiva do controle de lote, também posterior (fora da partida). */
const NOME_CONTROLE_LOTE = '20261124200000_estoque_controle_lote';
/** D-PROD-283: a EXPAND do insumo por jato, também posterior (fora da partida). */
const NOME_INSUMO_JATO = '20261125100000_insumo_por_jato';
/** D-PROD-288: a CONTRACT das unidades de conversão do produto, também posterior (fora da partida). */
const NOME_UNIDADES_CONVERSAO = '20261125200000_produto_unidades_conversao';
/** D-PROD-297: a EXPAND do produto do implemento no bem, também posterior (fora da partida). */
const NOME_BEM_PRODUTO = '20261126100000_bem_implemento_produto';
/** D-PROD-310: a EXPAND da unidade convertida, também posterior (fora da partida). */
const NOME_UNIDADE_CONVERTIDA = '20261126200000_unidade_convertida_lancamentos';
/** D-PROD-315: a EXPAND dos índices da sincronização, também posterior (fora da partida). */
const NOME_SINC_INDICES = '20261126300000_sincronizacao_incremental_indices';
/** D-PROD-323: a EXPAND da mistura no implemento, também posterior (fora da partida). */
const NOME_DM = '20261127100000_diario_maquina';
/** D-PROD-371: a CONTRACT do estoque na unidade do cadastro, também posterior (fora da partida). */
const NOME_EUC = '20261127200000_estoque_unidade_cadastro';
/** D-PROD-383: a CONTRACT que apaga as atividades, também posterior (fora da partida). */
const NOME_REMOVER_ATIVIDADES = '20261128100000_remover_atividades';
/** D-PROD-392: a EXPAND das tarefas no padrão de campo, também posterior (fora da partida). */
const NOME_TAREFAS_PADRAO_CAMPO = '20261130200000_tarefas_padrao_campo';
/** D-PROD-396: a EXPAND das linhas da entrada de animais, também posterior (fora da partida). */
const NOME_ENTRADA_ANIMAIS_LINHAS = '20261201100000_entrada_animais_linhas';
/** D-PROD-400: a EXPAND do modelo pasto × categoria do rebanho, também posterior (fora da partida). */
const NOME_REBANHO_MODELO_PASTO_CATEGORIA = '20261202100000_rebanho_modelo_pasto_categoria';
/** D-PROD-411: a CONTRACT da etapa 3B-2 do rebanho (CADANIMAIS e limpeza do banco), também posterior (fora da partida). */
const NOME_REBANHO_CADANIMAIS = '20261203100000_rebanho_cadanimais_contract';
/** D-PROD-413: a CONTRACT da etapa 3C do rebanho (o saldo e o nome saem do cabeçalho da entrada), também posterior. */
const NOME_REBANHO_CADANIMAIS_CABECALHO = '20261204100000_rebanho_cadanimais_cabecalho_contract';
/** D-PROD-415: a CONTRACT da etapa 3D do rebanho (os renomes da entrada de animais), também posterior. */
const NOME_REBANHO_CADANIMAIS_RENOMES = '20261205100000_rebanho_cadanimais_renomes_contract';
/** D-PROD-437: a EXPAND da leitura de cocho com sobra (5 colunas anuláveis na LEITURACOCHO), também posterior. */
const NOME_LEITURA_COCHO_SOBRA = '20261206100000_leitura_cocho_sobra';
/** D-PROD-438: a EXPAND do fator de consumo do grupo (1 coluna anulável na PosicaoRebanho), também posterior. */
const NOME_POSICAO_FATOR_CONSUMO = '20261207100000_posicao_rebanho_fator_consumo';
/** ATIVIDADES-A: a EXPAND do tipo de atividade, também posterior (fora da partida). */
const NOME_TIPO_ATIVIDADE_CADASTRO = '20261208100000_tipo_atividade_cadastro';
/** D-PROD-442: a CONTRACT da coluna "acesso" da leitura de cocho (sai a coluna da LEITURACOCHO), também posterior. */
const NOME_LEITURA_COCHO_ACESSO = '20261209100000_leitura_cocho_acesso_contract';
/** MAIKE-UA-FORRAGEM: a EXPAND da UA e da forragem (16 colunas anuláveis na Empresa, na CADCATEGORIA e na CADCULTURAS), também posterior. */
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
const BANCO = 'maike_eem_teste';
const PAPEL_BACKEND = 'maike_vercel';

/** @type {string} */ let URL_T;
/** @type {PrismaClient} */ let db;
let criouPapel = false;
let comPapel = false;

const exigirUrlLocal = (url) => {
  const motivo = motivoAlvoProtegido({}, url);
  if (!url || motivo) throw new Error(`teste D-PROD-259: só banco LOCAL e descartável (${motivo ?? 'URL ausente'}); nada foi feito`);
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
  const dir = mkdtempSync(join(tmpdir(), 'maike-eem-'));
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
  const dir = mkdtempSync(join(tmpdir(), 'maike-eem-r-'));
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

const colunas = async (tabela) => (await db.$queryRawUnsafe(`SELECT a.attname::text AS n FROM pg_attribute a WHERE a.attrelid = 'public."${tabela}"'::regclass AND a.attnum > 0 AND NOT a.attisdropped`)).map((r) => r.n);
const historico = async () => (await db.$queryRawUnsafe(`SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS concluidas,
  count(*) FILTER (WHERE migration_name = '${NOME_CONTRACT}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS esta FROM _prisma_migrations`))[0];
const existeMotivos = async () => (await db.$queryRawUnsafe(`SELECT to_regclass('public."MotivoEntradaEstoque"') IS NOT NULL AS e`))[0].e;

before(async () => {
  const p = getPrismaClient();
  URL_T = comBanco(exigirUrlLocal(process.env.DATABASE_URL), BANCO);
  const superusuario = (await p.$queryRawUnsafe(`SELECT rolsuper FROM pg_roles WHERE rolname = current_user`))[0].rolsuper;
  comPapel = (await p.$queryRawUnsafe(`SELECT 1 FROM pg_roles WHERE rolname = '${PAPEL_BACKEND}'`)).length > 0;
  if (!comPapel && superusuario) {
    await p.$executeRawUnsafe(`CREATE ROLE ${PAPEL_BACKEND} NOLOGIN`);
    criouPapel = true;
    comPapel = true;
  }
  await p.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${BANCO} WITH (FORCE)`);
  await p.$executeRawUnsafe(`CREATE DATABASE ${BANCO}`);
  const r = await aplicarPastas(URL_T, PARTIDA);
  assert.equal(r.status, 0, r.saida);
  db = new PrismaClient({ datasourceUrl: URL_T });
});

after(async () => {
  await db?.$disconnect();
  const p = getPrismaClient();
  await p.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${BANCO} WITH (FORCE)`);
  if (criouPapel) await p.$executeRawUnsafe(`DROP ROLE IF EXISTS ${PAPEL_BACKEND}`);
  await encerrar();
});

describe('D-PROD-259 — migration CONTRACT dos motivos das Entradas (PostgreSQL real)', () => {
  test('EEM-01 partida: todas as pastas anteriores a esta concluídas (as 69 de produção no dia dela); a tabela dos motivos, as colunas novas e a saída manual (D-PROD-264, posterior) não existem', async () => {
    const h = await historico();
    assert.deepEqual(PASTAS.filter((n) => n > NOME_CONTRACT), [NOME_SAIDAS, NOME_DATA_TERMINO, NOME_AJUSTES, NOME_CAMPOS_POR_TIPO, NOME_REFORMA, NOME_PRODUTO_IMPLEMENTO, NOME_CONTROLE_LOTE, NOME_INSUMO_JATO, NOME_UNIDADES_CONVERSAO, NOME_BEM_PRODUTO, NOME_UNIDADE_CONVERTIDA, NOME_SINC_INDICES, NOME_DM, NOME_EUC, NOME_REMOVER_ATIVIDADES, NOME_TAREFAS_PADRAO_CAMPO, NOME_ENTRADA_ANIMAIS_LINHAS, NOME_REBANHO_MODELO_PASTO_CATEGORIA, NOME_REBANHO_CADANIMAIS, NOME_REBANHO_CADANIMAIS_CABECALHO, NOME_REBANHO_CADANIMAIS_RENOMES, NOME_LEITURA_COCHO_SOBRA, NOME_POSICAO_FATOR_CONSUMO, NOME_TIPO_ATIVIDADE_CADASTRO, NOME_LEITURA_COCHO_ACESSO, NOME_UA_FORRAGEM, NOME_MODELO_PROCESSO_CADASTRO, NOME_PROCESSO_AREA, NOME_APONTAMENTO_ETAPA, NOME_ATIVIDADES_PRODUTOS, NOME_ATIVIDADES_MAQUINA_MAO_DE_OBRA, NOME_CULTURA_SITUACAO, NOME_EXCLUIR_CONTA, NOME_DONO_ORGANIZACAO, NOME_REGISTRO_GLOBAL, NOME_ATIVIDADES_AVULSA, NOME_ESTOQUE_CUSTO_CASAS, NOME_ATIVIDADES_SEM_AREAS, NOME_ESTOQUE_LINHAS_REPETIDAS, NOME_ESTOQUE_ENTRADA_DESPESAS, NOME_LOTE_OPERACIONAL, NOME_ESTOQUE_REPOSICAO, NOME_MAK_AUTOMACOES, NOME_MAK_CONHECIMENTO, NOME_MAQUINAS_SERVICO, NOME_MAK_CONVERSA, NOME_MAK_POPS, NOME_MAK_TAREFAS, NOME_MANUTENCAO_BEM, NOME_FINANCEIRO_VALORES, NOME_ESTOQUE_ENTRADA_AJUSTES, NOME_ESTOQUE_FINANCEIRO_VINCULOS, NOME_FINANCEIRO_ITEM_LOTE, NOME_CUSTOS_MAQUINA_CASAS, NOME_INDICES_VOLUME, NOME_LIXEIRA, NOME_ABASTECIMENTO_UNICO, NOME_AUTOMACOES_CONDICAO, NOME_RELATORIOS_IMPORTADOR, NOME_STUDIO_REGISTROS, NOME_MAK_DOCUMENTOS_CANAIS, NOME_CAMPOS_EXTRAS, NOME_STUDIO_COMENTARIOS, NOME_STUDIO_VISOES, NOME_STUDIO_DOCUMENTOS, NOME_STUDIO_EFEITO_REAL, NOME_MANUTENCAO_RESPONSAVEL, ...NOMES_CAMPOS_EXTRAS_LANCAMENTOS], 'D-PROD-264, D-PROD-265, D-PROD-272, D-PROD-274, D-PROD-276, D-PROD-282 e D-PROD-288: as pastas posteriores a esta são a saída manual do Estoque, a data de término do apontamento, o ajuste de inventário, os campos por tipo a reforma, o produto do implemento o controle de lote, o insumo por jato e as unidades de conversão');
    // D-PROD-413: a CONTRACT da etapa 3C do rebanho, também posterior: agora 21.
    // D-PROD-415: a CONTRACT da etapa 3D do rebanho, também posterior: agora 22.
    // D-PROD-437: a EXPAND da leitura de cocho com sobra, também posterior: agora 23.
    // D-PROD-438: a EXPAND do fator de consumo do grupo, também posterior: agora 24.
    // D-PROD-442: a CONTRACT da coluna "acesso" da leitura de cocho, também posterior: agora 25.
    // ATIVIDADES-A: a EXPAND do tipo de atividade (20261208100000), antes dela: agora 26.
    // MAIKE-UA-FORRAGEM: a EXPAND da UA e da forragem, também posterior: agora 27.
    // ATIVIDADES-B: a EXPAND do modelo de processo, também posterior: agora 28.
    // ATIVIDADES-C: a EXPAND do processo na área, também posterior: agora 29.
    // ATIVIDADES-D: a EXPAND do lançamento da etapa, também posterior: agora 30.
    // ATIVIDADES-E1: a EXPAND dos produtos na atividade, também posterior: agora 31.
    // ATIVIDADES-E2: a EXPAND da máquina e da mão de obra no lançamento, também posterior: agora 32.
    // MAIKE-SITUACAO-CAPIM: a EXPAND do crescimento do capim por situação, também posterior: agora 33.
    // MAIKE-EXCLUIR-CONTA: a EXPAND da exclusão de conta (excluido_em em Usuario e Cliente), também posterior: agora 34.
    // MAIKE-DONO-ORGANIZACAO: a EXPAND do dono da organização (Cliente.dono_usuario_id), também posterior: agora 35.
    // ID Global: a EXPAND da registro_global, também posterior: agora 36.
    // D-PROD-531: a EXPAND do lançamento sem planejamento, também posterior: agora 37.
    // D-PROD-552: a CONTRACT do custo com 8 casas, também posterior: agora 38.
    // D-PROD-560: a CONTRACT do lançamento sem áreas, também posterior: agora 39.
    // D-PROD-574: a CONTRACT das linhas repetidas do estoque, também posterior: agora 40.
    // D-PROD-575: a EXPAND do lote operacional independente, também posterior: agora 41.
    // D-PROD-576: o rateio de despesas na entrada, também posterior: agora 42.
    // D-PROD-578: a EXPAND do ponto de reposição por depósito, também posterior: agora 43.
    // D-PROD-591: a EXPAND das automações do MAK IA, também posterior: agora 44.
    // D-PROD-592: a EXPAND da base de conhecimento do MAK IA, também posterior: agora 45.
    // D-PROD-608: a CONTRACT aditiva das máquinas do serviço, também posterior: agora 46.
    // D-PROD-623: a EXPAND da conversa do MAK IA no servidor, também posterior: agora 47.
    // D-PROD-627: a EXPAND da vigência dos POPs do MAK IA, também posterior: agora 48.
    // D-PROD-629: a EXPAND das tarefas longas do MAK IA, também posterior: agora 49.
    // D-PROD-644: a EXPAND da manutenção do bem, também posterior: agora 50.
    // D-PROD-671: a EXPAND dos vínculos Estoque × Financeiro, também posterior: agora 53.
    // D-PROD-673: o lote na linha do lançamento, também posterior: agora 54.
    // D-PROD-679: a CONTRACT dos custos de máquina com 4 casas, também posterior: agora 55.
    // D-PROD-703: a rastreabilidade e os índices, também posterior: agora 56.
    // D-PROD-730: a lixeira, também posterior: agora 57.
    // D-PROD-760: o abastecimento único, também posterior: agora 58.
    // D-PROD-731: a CONTRACT aditiva das automações com condição, também posterior: agora 59.
    // D-PROD-732 e D-PROD-733: a EXPAND dos relatórios e do importador, também posterior: agora 60.
    // D-PROD-741: os registros do MAK Studio, também posterior: agora 61.
    // D-PROD-755 e D-PROD-756: os documentos e os canais do MAK IA, também posterior: agora 62.
    // D-PROD-748: os campos a mais nos cadastros, também posterior: agora 63.
    // D-PROD-817: os comentários e as visões guardadas do MAK Studio, também posteriores: agora 65.
    // D-PROD-818: PDF e planilha num campo do MAK Studio, também posterior: agora 66.
    // D-PROD-869: o efeito de verdade marcado no MAK Studio, também posterior: agora 67.
    // D-PROD-870: o usuário responsável pela manutenção, também posterior: agora 68.
    // D-PROD-875: os campos a mais nos três lançamentos (três EXPAND), também posteriores: agora 71.
    assert.equal(PARTIDA.length, PASTAS.length - 71);
    assert.equal(PARTIDA.length, 69);
    assert.equal(h.concluidas, PARTIDA.length);
    assert.equal(h.esta, 0);
    assert.equal(await existeSaidas(), false);
    assert.equal(await existeAjustes(), false);
    assert.equal(await existeMotivos(), false);
    assert.ok(!(await colunas('EntradaEstoque')).includes('motivo_id'));
  });

  test('EEM-02 RED: com uma entrada já gravada a guarda recusa e NADA muda; resolvida, a migration volta a pender', async () => {
    await db.$transaction([
      db.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`),
      db.$executeRawUnsafe(`INSERT INTO "EntradaEstoque" (id, cliente_id, empresa_id, numero, status, motivo, data_entrada, "updatedAt", confirmada_em)
        VALUES ('eem-x', 'c-x', 'e-x', '1', 'CONFIRMADA', 'SALDO_IMPLANTACAO', DATE '2026-11-19', now(), now())`),
    ]);
    const r = await aplicarPastas(URL_T, PASTAS);
    assert.notEqual(r.status, 0, 'a guarda tinha de recusar');
    assert.match(r.saida, /guarda: as Entradas do Estoque já têm lançamentos/);
    assert.equal(await existeMotivos(), false, 'nada foi criado');
    assert.equal(await existeSaidas(), false, 'D-PROD-264: a posterior não sobe sem esta');
    assert.equal(await existeAjustes(), false, 'D-PROD-272: nem o ajuste de inventário');
    assert.ok(!(await colunas('EntradaEstoque')).includes('fornecedor_id'));
    await resolverRevertida(URL_T);
    await db.$executeRawUnsafe(`DELETE FROM "EntradaEstoque" WHERE id = 'eem-x'`);
  });

  test('EEM-03 RED: com uma coluna nova já presente a guarda recusa e nada muda', async () => {
    await db.$executeRawUnsafe(`ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "lote_fabricante" VARCHAR(64)`);
    const r = await aplicarPastas(URL_T, PASTAS);
    assert.notEqual(r.status, 0);
    assert.match(r.saida, /guarda: coluna nova já presente nas Entradas/);
    assert.equal(await existeMotivos(), false);
    await resolverRevertida(URL_T);
    await db.$executeRawUnsafe(`ALTER TABLE "EntradaEstoqueItem" DROP COLUMN "lote_fabricante"`);
  });

  test('EEM-04 GREEN: aplica; histórico fechado; tabela nova com RLS sem FORCE; CHECKs novos; justificativa livre; migrate diff vazio', async () => {
    const r = await aplicarPastas(URL_T, PASTAS);
    assert.equal(r.status, 0, r.saida);
    const h = await historico();
    assert.equal(h.concluidas, PASTAS.length);
    assert.equal(h.esta, 1);
    assert.equal(await existeSaidas(), true, 'D-PROD-264: a saída manual (EXPAND) sobe depois desta, pela ordem dos nomes');
    // D-PROD-265: a data de término do apontamento subiu depois, pela ordem dos nomes; D-PROD-383: e o apontamento saiu por último.
    assert.equal((await db.$queryRawUnsafe(`SELECT to_regclass('public."AtividadeApontamento"') IS NULL AS e`))[0].e, true, 'D-PROD-383: as atividades saem com a última CONTRACT');
    assert.equal(await existeAjustes(), true, 'D-PROD-272: e o ajuste de inventário (EXPAND) depois dela');
    for (const c of ['motivo_id', 'fornecedor_id', 'centro_custo_id', 'centro_resultado_id']) assert.ok((await colunas('EntradaEstoque')).includes(c), c);
    for (const c of ['lote_fabricante', 'data_validade']) assert.ok((await colunas('EntradaEstoqueItem')).includes(c), c);
    const [seg] = await db.$queryRawUnsafe(`SELECT relrowsecurity AS rls, relforcerowsecurity AS force FROM pg_class WHERE oid = 'public."MotivoEntradaEstoque"'::regclass`);
    assert.deepEqual(seg, { rls: true, force: false });
    if (comPapel) {
      const pol = await db.$queryRawUnsafe(`SELECT polname::text AS n FROM pg_policy WHERE polrelid = 'public."MotivoEntradaEstoque"'::regclass`);
      assert.deepEqual(pol.map((x) => x.n), ['maike_backend_all']);
    }
    const checks = await db.$queryRawUnsafe(`SELECT conname::text AS n, pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conrelid = 'public."EntradaEstoque"'::regclass AND contype = 'c' ORDER BY conname`);
    const porNome = Object.fromEntries(checks.map((c) => [c.n, c.d]));
    assert.match(porNome.EntradaEstoque_motivo_check, /SALDO_IMPLANTACAO.*ENTRADA/);
    assert.ok(!porNome.EntradaEstoque_motivo_check.includes('DOACAO'));
    assert.equal(porNome.EntradaEstoque_justificativa_check, undefined, 'a justificativa não é mais exigida pelo banco');
    assert.ok(porNome.EntradaEstoque_fornecedor_check);
    const diff = await prisma(['migrate', 'diff', '--from-url', URL_T, '--to-schema-datamodel', SCHEMA, '--exit-code'], URL_T);
    assert.equal(diff.status, 0, `migrate diff não está vazio:\n${diff.saida}`);
  });

  test('EEM-05 2ª execução: nada pendente e nada muda', async () => {
    const r = await aplicarPastas(URL_T, PASTAS);
    assert.equal(r.status, 0, r.saida);
    assert.match(r.saida, /No pending migrations to apply/);
    assert.equal((await historico()).concluidas, PASTAS.length);
  });
});
