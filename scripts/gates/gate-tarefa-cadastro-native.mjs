#!/usr/bin/env node
/**
 * Gate: GrupoAtividade + TipoTarefa nativos (P5.0, D-PROD-45) e TipoAtividade
 * nativo (D-PROD-182: model, migration, porta e rotas).
 *
 * D-PROD-197 revê a D-PROD-182 só no ponto "TipoAtividade sem flags": o
 * TipoAtividade passa a TER as 8 flags de como a atividade funciona (`Boolean
 * @default(false)` no model, `BOOLEAN NOT NULL DEFAULT false` na migration, nas
 * rotas e na porta) e continua SEM os nomes que o TipoTarefa aposentou
 * (`pode_ter_produto`, `pode_ter_maquina`, `pode_ter_implemento`): nem no model,
 * nem em migration, nem no código da porta ou das rotas (lá eles caem no
 * `additionalProperties: false`, 400). O TipoTarefa não ganha flag nenhuma: nem
 * as 4 que saíram (D-PROD-181/183) nem as 8 do TipoAtividade.
 */

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { lerModels, campo } from './lib/prisma-schema.mjs';

const ROOT = process.env.TAREFA_CADASTRO_NATIVE_ROOT || process.cwd();

const SCHEMA = 'backend/prisma/schema.prisma';
const PROVIDER = 'src/apis/_providers/base44Provider.js';
const API_TAREFAS = 'src/apis/tarefas/tarefasApi.js';
const PORTA_GRUPO = 'src/apis/tarefas/grupoAtividadeNativePort.js';
const PORTA_TIPO = 'src/apis/tarefas/tipoTarefaNativePort.js';
/** D-PROD-181: nomes aposentados no TipoTarefa. */
const FLAGS_APOSENTADAS = Object.freeze(['pode_ter_produto', 'pode_ter_maquina', 'pode_ter_implemento']);
/** D-PROD-197: as 8 flags que eram do TipoAtividade (D-PROD-383: o TipoAtividade saiu); nenhuma vai para o TipoTarefa. */
const FLAGS_TIPO_ATIVIDADE = Object.freeze([
  'exige_area', 'exige_safra', 'exige_maquina', 'permite_implemento',
  'permite_produto', 'permite_servico', 'permite_mao_obra', 'exige_producao',
]);
/** D-PROD-181/183 + D-PROD-197: nada volta ao TipoTarefa — as 4 antigas e as 8 do antigo TipoAtividade (11 nomes). */
const FLAGS_PROIBIDAS_TIPO_TAREFA = Object.freeze([...new Set(['exige_area', ...FLAGS_APOSENTADAS, ...FLAGS_TIPO_ATIVIDADE])]);
const MIGRATIONS = 'backend/prisma/migrations';

const falhas = [];
const registrar = (codigo, mensagem) => falhas.push({ codigo, mensagem });

const caminho = (rel) => join(ROOT, rel);
const existe = (rel) => existsSync(caminho(rel));
const ler = (rel) => readFileSync(caminho(rel), 'utf8');
const semComentarios = (fonte) =>
  fonte.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1');

const verificarModel = (nome, uniqueExtra) => {
  const models = lerModels(ler(SCHEMA));
  const model = models.find((m) => m.nome === nome);
  if (!model) {
    registrar('P50-TAREFA-CADASTRO-MODEL', `schema sem model ${nome}`);
    return;
  }
  if (!campo(model, 'cliente_id')) {
    registrar('P50-TAREFA-CADASTRO-MODEL', `${nome} sem cliente_id`);
  }
  const uniqueId = model.uniques.some(
    (colunas) => colunas.length === 2 && colunas[0] === 'cliente_id' && colunas[1] === 'id'
  );
  if (!uniqueId) {
    registrar('P50-TAREFA-CADASTRO-MODEL', `${nome} precisa @@unique([cliente_id, id])`);
  }
  if (uniqueExtra && !model.uniques.some((colunas) => JSON.stringify(colunas) === JSON.stringify(uniqueExtra))) {
    registrar('P50-TAREFA-CADASTRO-MODEL', `${nome} precisa unique ${JSON.stringify(uniqueExtra)}`);
  }
};

const verificarMigration = () => {
  const dir = caminho(MIGRATIONS);
  const ok =
    existsSync(dir) &&
    readdirSync(dir).some((nome) => {
      const sql = join(dir, nome, 'migration.sql');
      return (
        existsSync(sql) &&
        /CREATE TABLE "GrupoAtividade"/.test(readFileSync(sql, 'utf8')) &&
        /CREATE TABLE "TipoTarefa"/.test(readFileSync(sql, 'utf8'))
      );
    });
  if (!ok) {
    registrar('P50-TAREFA-CADASTRO-MODEL', 'migration versionada ausente para GrupoAtividade/TipoTarefa');
  }
};

/** Todas as migrations versionadas: nome da pasta e instruções (sem comentários, espaços normalizados). */
const lerMigrations = () => {
  const dir = caminho(MIGRATIONS);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((nome) => existsSync(join(dir, nome, 'migration.sql')))
    .sort()
    .map((nome) => {
      const sql = readFileSync(join(dir, nome, 'migration.sql'), 'utf8');
      const instrucoes = sql.replace(/--[^\n]*/g, '').split(';').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
      return { nome, sql, instrucoes };
    });
};

/** D-PROD-181/183/197: nenhuma migration acrescenta ao TipoTarefa uma das flags proibidas. */
const verificarMigrationsTipoTarefa = () => {
  for (const m of lerMigrations()) {
    for (const st of m.instrucoes) {
      const noTipoTarefa = st.match(/^ALTER TABLE "TipoTarefa" ADD COLUMN "([A-Za-z0-9_]+)"/);
      if (noTipoTarefa && FLAGS_PROIBIDAS_TIPO_TAREFA.includes(noTipoTarefa[1])) {
        registrar('P50-TAREFA-CADASTRO-MODEL', `${m.nome} devolve ao TipoTarefa a flag ${noTipoTarefa[1]} (D-PROD-181/D-PROD-183/D-PROD-197)`);
      }
    }
  }
};

/**
 * D-PROD-383 apagou o TipoAtividade antigo; ATIVIDADES-A recomeça com um cadastro novo e simples. O model novo tem
 * de existir com cliente, grupo e nome, e NÃO traz de volta nada do antigo: as 8 flags (`exige_*`/`permite_*`) nem os
 * padrões de lançamento (centro de custo/resultado, unidade de produção, coeficiente, alvo).
 */
const COLUNAS_DO_TIPO_ATIVIDADE_ANTIGO = Object.freeze([
  ...FLAGS_TIPO_ATIVIDADE,
  'centro_custo_padrao_id', 'centro_resultado_padrao_id', 'unidade_producao_id', 'coeficiente_padrao', 'alvo',
]);
const verificarTipoAtividadeNovo = () => {
  const model = lerModels(ler(SCHEMA)).find((m) => m.nome === 'TipoAtividade');
  if (!model) {
    registrar('P50-TAREFA-CADASTRO-MODEL', 'model TipoAtividade ausente (ATIVIDADES-A: o cadastro novo)');
    return;
  }
  for (const campo of ['cliente_id', 'grupo_atividade_id', 'nome']) {
    if (!new RegExp(`^\\s+${campo}\\s`, 'm').test(model.corpo)) {
      registrar('P50-TAREFA-CADASTRO-MODEL', `TipoAtividade sem o campo ${campo}`);
    }
  }
  for (const antiga of COLUNAS_DO_TIPO_ATIVIDADE_ANTIGO) {
    if (new RegExp(`^\\s+${antiga}\\s`, 'm').test(model.corpo)) {
      registrar('P50-TAREFA-CADASTRO-MODEL', `TipoAtividade não pode ter de volta a coluna antiga ${antiga} (D-PROD-383; ATIVIDADES-A recomeça simples)`);
    }
  }
};

/** D-PROD-181/183 + D-PROD-197: o TipoTarefa não tem flag nenhuma (as 4 antigas nem as 8 do TipoAtividade). */
const verificarModelTipoTarefaSemFlags = () => {
  const model = lerModels(ler(SCHEMA)).find((m) => m.nome === 'TipoTarefa');
  if (!model) return; // verificarModel já registrou a ausência
  for (const flag of FLAGS_PROIBIDAS_TIPO_TAREFA) {
    if (campo(model, flag)) {
      registrar('P50-TAREFA-CADASTRO-MODEL', `TipoTarefa não pode ter a flag ${flag} (D-PROD-181/D-PROD-183/D-PROD-197)`);
    }
  }
};

const verificarSemBase44 = () => {
  const provider = semComentarios(ler(PROVIDER));
  for (const ent of ['GrupoAtividade', 'TipoTarefa']) {
    if (new RegExp(`base44\\.entities\\.${ent}\\b`).test(provider)) {
      registrar('P50-TAREFA-CADASTRO-BASE44', `${PROVIDER} ainda resolve ${ent} pela Base44`);
    }
    if (new RegExp(`comFronteira\\('${ent}'`).test(provider)) {
      registrar('P50-TAREFA-CADASTRO-BASE44', `${PROVIDER} ainda registra ${ent}`);
    }
  }
};

const verificarPortas = () => {
  for (const [rel, http] of [
    [PORTA_GRUPO, '/grupos-atividade'],
    [PORTA_TIPO, '/tipos-tarefa'],
  ]) {
    if (!existe(rel)) {
      registrar('P50-TAREFA-CADASTRO-PORT', `${rel} ausente`);
      continue;
    }
    const porta = semComentarios(ler(rel));
    if (!porta.includes(http)) {
      registrar('P50-TAREFA-CADASTRO-PORT', `${rel} não aponta para ${http}`);
    }
    if (!/tenantScoped\s*:\s*true/.test(porta)) {
      registrar('P50-TAREFA-CADASTRO-PORT', `${rel} sem tenantScoped: true`);
    }
  }

  const api = semComentarios(ler(API_TAREFAS));
  if (!/grupoAtividadePort/.test(api) || !/tipoTarefaPort/.test(api)) {
    registrar('P50-TAREFA-CADASTRO-PORT', `${API_TAREFAS} não usa as portas nativas`);
  }
  if (/tarefasProvider\.(listTipos|createTipo|listGrupos|createGrupo)/.test(api)) {
    registrar('P50-TAREFA-CADASTRO-PORT', `${API_TAREFAS} ainda delega cadastro ao tarefasProvider`);
  }
};

const verificarRotas = () => {
  for (const [rel, pathPrefix] of [
    ['backend/src/modules/gruposAtividade/grupoAtividadeRoutes.js', '/grupos-atividade'],
    ['backend/src/modules/tiposTarefa/tipoTarefaRoutes.js', '/tipos-tarefa'],
  ]) {
    if (!existe(rel)) {
      registrar('P50-TAREFA-CADASTRO-ROUTE', `${rel} ausente`);
      continue;
    }
    const rotas = semComentarios(ler(rel));
    if (!rotas.includes(pathPrefix)) {
      registrar('P50-TAREFA-CADASTRO-ROUTE', `${rel} não registra ${pathPrefix}`);
    }
    if (!/app\s*\.\s*autenticar/.test(rotas)) {
      registrar('P50-TAREFA-CADASTRO-ROUTE', `${rel} sem app.autenticar`);
    }
  }
};

if (!existe(SCHEMA)) {
  registrar('P50-TAREFA-CADASTRO-MODEL', SCHEMA);
} else {
  verificarModel('GrupoAtividade', ['cliente_id', 'nome_grupo']);
  verificarModel('TipoTarefa', ['cliente_id', 'grupo_atividade_id', 'nome_tipo']);
  verificarModelTipoTarefaSemFlags();
  verificarMigration();
  verificarMigrationsTipoTarefa();
  verificarTipoAtividadeNovo();
}
verificarSemBase44();
verificarPortas();
verificarRotas();

if (falhas.length) {
  console.error('gate:tarefa-cadastro-native — FALHOU\n');
  falhas.forEach((f) => console.error(`  - [${f.codigo}] ${f.mensagem}`));
  process.exit(1);
}

console.log('gate:tarefa-cadastro-native — PASSOU');
