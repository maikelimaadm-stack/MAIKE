#!/usr/bin/env node
/**
 * Gate: R2E-P1 / D-PROD-107 — fonte única do saldo do rebanho.
 *
 * Absoluto, estático (sem banco). Falha se:
 *  P107-LEDGER-SEM-LOTE    o módulo do ledger cria/altera/apaga `Lote`
 *                          (`inserirLote`, `tx.entradaAnimais.create/update/upsert/delete*`)
 *                          — movimento nunca fabrica cadastro. EXCEÇÃO FECHADA
 *                          (D-PROD-400, origem NASCIMENTO do modelo pasto ×
 *                          categoria, D-PROD-389): só
 *                          `rebanhoLedgerOrigemNascimento.js` pode chamar
 *                          `tx.entradaAnimais.create(` — e só criando a origem com
 *                          `tipo: 'NASCIMENTO'` e `nascimento_evento_id`;
 *                          nenhuma outra escrita em `Lote`, nem nele;
 *  P107-LEDGER-PROJECAO    a projeção de posição é escrita fora do motor
 *                          (`posicaoRebanho.update*` de `quantidade_cabecas`,
 *                          `partidaRebanho.*` fora de `rebanhoLedger/`);
 *  P107-LEGADO-DELEGA      um dos quatro comandos do mapa não passa pelo guarda
 *                          único `await exigirEmpresaNoLedger(tx, auth.clienteId,
 *                          e.empresaId)` seguido de `*NoLedger(tx, contexto, e…)`
 *                          (R2E-R1 → PR174-R5: sem modelo legado; etapa 3C: empresa
 *                          sem a ativação recebe 409 REBANHO_LEDGER_INATIVO);
 *  P174-MAPA-SEM-LOTE      um arquivo de `movimentacoesMapa/` (os comandos do
 *                          mapa e o cancelamento entre eles) escreve em `Lote`
 *                          (`inserirLote`, `atualizarLote*`, `tx.entradaAnimais.create/
 *                          update/upsert/delete*`, `lote.updateMany`, SQL
 *                          INSERT/UPDATE/DELETE em "Lote") — Lote é só o
 *                          cadastro de entrada e nunca recebe efeito de manejo;
 *  P107-PATCH-LOTE         o PATCH de lote perdeu a recusa dos campos
 *                          operacionais no ledger;
 *  P107-MIGRATION          a migration do ledger perdeu os CHECKs de saldo;
 *  P110-EXCLUSAO-UNICA     apagar fisicamente um fato do ledger (`eventoRebanho.
 *                          delete*`, SQL DELETE em "EventoRebanho") fora do motor
 *                          único `rebanhoLedgerExclusao.js`, ou o motor deixou de
 *                          reverter pelo cancelamento certificado / o comando de
 *                          exclusão deixou de exigir admin + idempotência + trava
 *                          (D-PROD-110);
 *  P410-MODELO-UNICO       etapa 3B-1 (D-PROD-410): só existe o modelo pasto ×
 *                          categoria. Falha se o backend volta a citar o modelo
 *                          antigo (`ehPastoCategoria`, `modeloDaAtivacao`,
 *                          `MODELO_POR_ORIGEM`, `'por_origem'`), a trava
 *                          `REBANHO_MODELO_NOVO_ATIVACAO`, as rotas
 *                          `/rebanho/modelo-novo/*` ou `/comandos/juncao-lotes`;
 *                          se volta um arquivo da volta, da troca de modelo ou da
 *                          junção; se uma partida é gravada fora de
 *                          `inserirPartidasComOrigem` (`rebanhoLedgerOrigem.js`)
 *                          ou ela deixa de recusar partida sem `origem_id`; ou se
 *                          a ativação do ledger deixa de nascer com
 *                          `modelo: MODELO_PASTO_CATEGORIA`.
 *  P415-NOMES-DA-ENTRADA   etapa 3D (D-PROD-415): o model `EntradaAnimais` tem
 *                          `numero_entrada`, `tipo` e `area_destino_id/nome` (e a
 *                          unique [cliente_id, numero_entrada]) e não os nomes
 *                          antigos; a resposta da entrada (`comoLotePublico`) leva
 *                          o espelho dos nomes antigos até a janela do app acabar.
 *  P413-SEM-FAZENDA-SEM-LEDGER etapa 3C (D-PROD-413): toda fazenda está no
 *                          ledger. Falha se o model `EntradaAnimais` volta a ter
 *                          coluna de saldo do cabeçalho (`quantidade_cabecas`,
 *                          `categoria`, `categoria_manejo_id/nome`, `sexo`,
 *                          `peso_medio_kg`, `area_atual_id/nome`, `status`) ou
 *                          `nome`, ou o model `LancamentoTarefa` volta a ter
 *                          `lote_id`/`lote_nome`; se volta a rota `/rebanho/ativacao`, a ativação
 *                          de fazenda antiga (`saldo_abertura`, `ativarLedger`,
 *                          `ativarEmpresaNaTransacao`), o código
 *                          `REBANHO_CUTOVER_PENDENTE` ou o script de cutover; se a
 *                          criação da empresa deixa de ativar o ledger
 *                          (`ativarEmpresaNova`); ou se o cadastro da entrada deixa
 *                          de passar por `registrarEntrada` (que recusa sem a
 *                          ativação).
 *  REBANHO-LOTE-OPERACIONAL   MAIKE-REBANHO-LOTES-01: o lote operacional é dimensão independente
 *                          do mesmo ledger único (nunca saldo independente).
 *                          Falha se `LoteOperacional` perder a unique
 *                          `[cliente_id, empresa_id, nome_normalizado]` ou ganhar
 *                          coluna de saldo; se `PosicaoRebanho` perder
 *                          `lote_operacional_id`; se `chaveDoGrupo` ou
 *                          `moldeDoGrupo` perderem `lote_operacional_id`; se
 *                          algum arquivo fora de `rebanhoLedgerLoteOperacional.js`
 *                          escrever em `LoteOperacional`; se qualquer arquivo
 *                          editar `PosicaoRebanho.lote_operacional_id` in-place
 *                          sem partidas; ou se o motor de lote operacional perder
 *                          idempotência, trava da empresa, `inserirPartidasComOrigem`
 *                          ou sincronização de cochos.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.env.REBANHO_SSOT_ROOT || process.cwd();
const ler = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const semComentarios = (f) => f.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
const falhas = [];
const falha = (codigo, msg) => falhas.push(`${codigo}: ${msg}`);

const LEDGER_DIR = 'backend/src/modules/rebanhoLedger';
const arquivosJs = (dir) => {
  const abs = join(ROOT, dir);
  if (!existsSync(abs)) return [];
  return readdirSync(abs).flatMap((n) => {
    const rel = `${dir}/${n}`;
    return statSync(join(ROOT, rel)).isDirectory() ? arquivosJs(rel) : n.endsWith('.js') ? [rel] : [];
  });
};

const ledger = arquivosJs(LEDGER_DIR);
if (!ledger.length) falha('P107-LEDGER-SEM-LOTE', `módulo ausente: ${LEDGER_DIR}`);
/**
 * D-PROD-411: o model Lote passou a EntradaAnimais (tabela CADANIMAIS); as regras valem para os dois nomes.
 * D-PROD-400 (D-PROD-389): a origem NASCIMENTO do modelo pasto × categoria é uma linha em `Lote` (escondida da lista
 * de entradas) criada pelo manejo de nascimento. Único arquivo do motor autorizado, e só a `create` dela.
 */
const ORIGEM_NASCIMENTO = `${LEDGER_DIR}/rebanhoLedgerOrigemNascimento.js`;
for (const rel of ledger) {
  const src = semComentarios(ler(rel));
  if (/\binserirLote\b/.test(src)) falha('P107-LEDGER-SEM-LOTE', `${rel} usa inserirLote`);
  if (rel === ORIGEM_NASCIMENTO) {
    if (/\.(lote|entradaAnimais)\.(createMany|update|updateMany|upsert|delete|deleteMany)\s*\(/.test(src)) falha('P107-LEDGER-SEM-LOTE', `${rel} escreve em Lote além de criar a origem NASCIMENTO`);
    if (/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"(Lote|CADANIMAIS)"/i.test(src)) falha('P107-LEDGER-SEM-LOTE', `${rel} escreve em Lote por SQL`);
    const criacoes = [...src.matchAll(/\.(lote|entradaAnimais)\.create\s*\(/g)].length;
    if (criacoes > 1) falha('P107-LEDGER-SEM-LOTE', `${rel} cria Lote em mais de um ponto (só a origem NASCIMENTO)`);
    if (criacoes && (!/tipo:\s*'NASCIMENTO'/.test(src) || !/\bnascimento_evento_id\b/.test(src))) {
      falha('P107-LEDGER-SEM-LOTE', `${rel} cria Lote sem tipo: 'NASCIMENTO' e nascimento_evento_id`);
    }
  } else if (/\.(lote|entradaAnimais)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(/.test(src)) falha('P107-LEDGER-SEM-LOTE', `${rel} escreve em Lote`);
  if (/posicaoRebanho\.(update|updateMany)\s*\([^)]*quantidade_cabecas/s.test(src)) falha('P107-LEDGER-PROJECAO', `${rel} escreve quantidade_cabecas fora da reprojeção`);
}
for (const rel of arquivosJs('backend/src').filter((r) => !r.startsWith(LEDGER_DIR))) {
  const src = semComentarios(ler(rel));
  if (/\b(partidaRebanho|pesoRebanho)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(|"PartidaRebanho"|"PesoRebanho"/.test(src)) falha('P107-LEDGER-PROJECAO', `${rel} escreve partidas/pesos fora do motor`);
  if (/\bposicaoRebanho\.(create|update|upsert|delete|deleteMany)\s*\(/.test(src)) falha('P107-LEDGER-PROJECAO', `${rel} escreve posição fora do motor`);
}

const MAPA_DIR = 'backend/src/modules/movimentacoesMapa';
const COMANDOS = [
  `${MAPA_DIR}/manejoRebanhoComandoService.js`,
  `${MAPA_DIR}/manejoBaixaComandoService.js`,
];
const CANCELAMENTO = `${MAPA_DIR}/movimentacaoMapaCancelamentoService.js`;
for (const rel of COMANDOS) {
  if (!existsSync(join(ROOT, rel))) {
    falha('P107-LEGADO-DELEGA', `comando ausente: ${rel}`);
    continue;
  }
  const src = semComentarios(ler(rel));
  const guarda = src.search(/await exigirEmpresaNoLedger\(tx, auth\.clienteId, e\.empresaId\)/);
  const delega = src.search(/return \w+NoLedger\(tx, contexto, e\b/);
  if (guarda < 0) falha('P107-LEGADO-DELEGA', `${rel} não exige a empresa no ledger (await exigirEmpresaNoLedger(tx, auth.clienteId, e.empresaId))`);
  else if (delega < 0 || delega < guarda) falha('P107-LEGADO-DELEGA', `${rel} não delega ao ledger (*NoLedger(tx, contexto, e…)) depois do guarda`);
  if (/\bif \(true\)/.test(src)) falha('P107-LEGADO-DELEGA', `${rel} mantém desvio morto (if (true)) para o modelo legado`);
}

const ESCRITA_LOTE = [
  [/\binserirLote\b/, 'inserirLote'],
  [/\batualizarLote\w*/, 'atualizarLote*'],
  [/\b(lote|entradaAnimais)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(/, 'lote/entradaAnimais.create/update/upsert/delete*'],
  [/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"(Lote|CADANIMAIS)"/i, 'SQL de escrita em "Lote"'],
];
const mapa = arquivosJs(MAPA_DIR);
for (const rel of [...COMANDOS, CANCELAMENTO]) if (!mapa.includes(rel)) falha('P174-MAPA-SEM-LOTE', `arquivo esperado ausente: ${rel}`);
for (const rel of mapa) {
  const src = semComentarios(ler(rel));
  for (const [re, nome] of ESCRITA_LOTE) if (re.test(src)) falha('P174-MAPA-SEM-LOTE', `${rel} escreve em Lote (${nome})`);
}

const servicoLote = 'backend/src/modules/lotes/loteService.js';
if (existsSync(join(ROOT, servicoLote))) {
  const src = semComentarios(ler(servicoLote));
  if (!/REBANHO_LEDGER_SALDO_SOMENTE_POR_EVENTO/.test(src) || !/registrarEntrada\(tx,/.test(src)) falha('P107-PATCH-LOTE', `${servicoLote} perdeu a separação cadastro × saldo no ledger`);
}

const MIG = 'backend/prisma/migrations/20261102200000_rebanho_ledger_posicoes/migration.sql';
if (!existsSync(join(ROOT, MIG))) falha('P107-MIGRATION', `migration ausente: ${MIG}`);
else {
  const sql = ler(MIG);
  for (const c of ['PosicaoRebanho_quantidade_nao_negativa', 'PartidaRebanho_delta_nao_zero', 'EventoRebanho_situacao_valida']) {
    if (!sql.includes(c)) falha('P107-MIGRATION', `CHECK ausente: ${c}`);
  }
}

// D-PROD-110 — exclusão definitiva: um único motor, sempre pela reversão certificada.
const EXCLUSAO_MOTOR = `${LEDGER_DIR}/rebanhoLedgerExclusao.js`;
const EXCLUSAO_SERVICO = `${MAPA_DIR}/movimentacaoMapaExclusaoService.js`;
for (const rel of arquivosJs('backend/src')) {
  if (rel === EXCLUSAO_MOTOR) continue;
  const src = semComentarios(ler(rel));
  if (/\beventoRebanho\.(delete|deleteMany)\s*\(|DELETE\s+FROM\s+"EventoRebanho"/i.test(src)) falha('P110-EXCLUSAO-UNICA', `${rel} apaga EventoRebanho fora do motor de exclusão`);
}
if (!existsSync(join(ROOT, EXCLUSAO_MOTOR)) || !existsSync(join(ROOT, EXCLUSAO_SERVICO))) falha('P110-EXCLUSAO-UNICA', 'motor ou serviço de exclusão ausente');
else {
  const motor = semComentarios(ler(EXCLUSAO_MOTOR));
  const reverte = motor.search(/await cancelarMovimentoDoLedger\(tx, contexto, mov,/);
  const apaga = motor.search(/eventoRebanho\.delete\(/);
  if (reverte < 0 || apaga < 0 || apaga < reverte) falha('P110-EXCLUSAO-UNICA', `${EXCLUSAO_MOTOR} não reverte pelo motor certificado antes de apagar`);
  if (/onDelete:\s*Cascade|CASCADE/i.test(motor)) falha('P110-EXCLUSAO-UNICA', `${EXCLUSAO_MOTOR} usa cascata`);
  const servico = semComentarios(ler(EXCLUSAO_SERVICO));
  // D-PROD-266: a exclusão é do administrador real, de quem tem `is_admin` ou da
  // chave do mapa `excluir_movimentacoes_lote` — sempre relida dentro da transação.
  for (const [re, nome] of [[/await exigirExclusaoMovimentacaoLote\(contexto, tx\)/, 'guarda D-PROD-266 (exigirExclusaoMovimentacaoLote)'], [/executarComIdempotencia\(tx,/, 'executarComIdempotencia'], [/FOR UPDATE/, 'trava do movimento'], [/excluirMovimentoDoLedger\(tx, contexto, mov,/, 'motor único']]) {
    if (!re.test(servico)) falha('P110-EXCLUSAO-UNICA', `${EXCLUSAO_SERVICO} perdeu ${nome}`);
  }
}

// D-PROD-410 — etapa 3B-1: um modelo só (pasto × categoria), toda partida com origem.
const ORIGEM = `${LEDGER_DIR}/rebanhoLedgerOrigem.js`;
const SERVICO_LEDGER = `${LEDGER_DIR}/rebanhoLedgerService.js`;
for (const rel of [
  `${LEDGER_DIR}/rebanhoLedgerVolta.js`,
  `${LEDGER_DIR}/rebanhoLedgerModeloNovo.js`,
  `${LEDGER_DIR}/rebanhoLedgerMigracaoCalculo.js`,
  `${LEDGER_DIR}/rebanhoLedgerConferencia.js`,
  `${MAPA_DIR}/manejoJuncaoComandoService.js`,
]) {
  if (existsSync(join(ROOT, rel))) falha('P410-MODELO-UNICO', `${rel} voltou (a volta, a troca de modelo e a junção saíram)`);
}
const PROIBIDOS_408 = [
  [/\behPastoCategoria\b/, 'ehPastoCategoria'],
  [/\bmodeloDaAtivacao\b/, 'modeloDaAtivacao'],
  [/\bMODELO_POR_ORIGEM\b/, 'MODELO_POR_ORIGEM'],
  [/['"`]por_origem['"`]/, "'por_origem'"],
  [/REBANHO_MODELO_NOVO_ATIVACAO/, 'a trava REBANHO_MODELO_NOVO_ATIVACAO'],
  [/\/rebanho\/modelo-novo/, 'rota /rebanho/modelo-novo'],
  [/\/comandos\/juncao-lotes/, 'rota /comandos/juncao-lotes'],
];
for (const rel of arquivosJs('backend/src')) {
  const src = semComentarios(ler(rel));
  for (const [re, nome] of PROIBIDOS_408) if (re.test(src)) falha('P410-MODELO-UNICO', `${rel} cita o modelo antigo ou a troca de modelo (${nome})`);
  if (rel !== ORIGEM && /\bpartidaRebanho\.(create|createMany|upsert)\s*\(|INSERT\s+INTO\s+"PartidaRebanho"/i.test(src)) {
    falha('P410-MODELO-UNICO', `${rel} grava partida fora de inserirPartidasComOrigem (${ORIGEM})`);
  }
  if (rel !== SERVICO_LEDGER && /\brebanhoLedgerAtivacao\.(create|createMany|upsert)\s*\(/.test(src)) {
    falha('P410-MODELO-UNICO', `${rel} cria a ativação do ledger fora de ativarEmpresaNova (${SERVICO_LEDGER})`);
  }
}
if (!existsSync(join(ROOT, ORIGEM))) falha('P410-MODELO-UNICO', `arquivo ausente: ${ORIGEM}`);
else {
  const src = semComentarios(ler(ORIGEM));
  if ([...src.matchAll(/\bpartidaRebanho\.createMany\s*\(/g)].length !== 1 || !/if \(!p\.origem_id\) throw/.test(src) || !/origem_id: p\.origem_id/.test(src)) {
    falha('P410-MODELO-UNICO', `${ORIGEM} deixou de ser a única escrita de partida ou de recusar partida sem origem_id`);
  }
}
if (existsSync(join(ROOT, SERVICO_LEDGER))) {
  const src = semComentarios(ler(SERVICO_LEDGER));
  const cria = src.search(/rebanhoLedgerAtivacao\.create\(/);
  // Só dentro da chamada do create (até o primeiro `})`), não no registro de auditoria logo depois.
  const chamada = cria < 0 ? '' : src.slice(cria, src.indexOf('})', cria) + 2);
  if (cria < 0 || !/modelo: MODELO_PASTO_CATEGORIA/.test(chamada)) {
    falha('P410-MODELO-UNICO', `${SERVICO_LEDGER} não cria a ativação do ledger com modelo: MODELO_PASTO_CATEGORIA`);
  }
}

// D-PROD-413 — etapa 3C: não existe fazenda sem ledger nem saldo/nome no cabeçalho da entrada.
const SCHEMA_PRISMA = 'backend/prisma/schema.prisma';
const lerSchema = () => ler(SCHEMA_PRISMA).replace(/\r\n/g, '\n');
if (existsSync(join(ROOT, SCHEMA_PRISMA))) {
  const schema = lerSchema();
  const corpo = schema.match(/\nmodel EntradaAnimais \{([\s\S]*?)\n\}/)?.[1] ?? '';
  if (!corpo) falha('P413-SEM-FAZENDA-SEM-LEDGER', `${SCHEMA_PRISMA} sem o model EntradaAnimais`);
  const colunas = corpo.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim().split(/\s+/)[0]).filter(Boolean);
  for (const c of ['nome', 'quantidade_cabecas', 'categoria', 'categoria_manejo_id', 'categoria_manejo_nome', 'sexo', 'peso_medio_kg', 'area_atual_id', 'area_atual_nome', 'status']) {
    if (colunas.includes(c)) falha('P413-SEM-FAZENDA-SEM-LEDGER', `EntradaAnimais voltou a ter a coluna ${c} (saldo ou nome no cabeçalho da entrada)`);
  }
  // A tarefa cita só o grupo do pasto: as colunas de lote da tarefa saíram na mesma migration.
  const tarefa = schema.match(/\nmodel LancamentoTarefa \{([\s\S]*?)\n\}/)?.[1] ?? '';
  const colunasTarefa = tarefa.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim().split(/\s+/)[0]).filter(Boolean);
  for (const c of ['lote_id', 'lote_nome', 'lote']) {
    if (colunasTarefa.includes(c)) falha('P413-SEM-FAZENDA-SEM-LEDGER', `LancamentoTarefa voltou a ter ${c} (a tarefa cita só o grupo do pasto, posicao_id)`);
  }
}
// D-PROD-415 — etapa 3D: as colunas da entrada com os nomes do plano; os nomes antigos só vivem na janela de
// compatibilidade da API (`nomesDaEntrada.js`), e a resposta da entrada passa por ela.
if (existsSync(join(ROOT, SCHEMA_PRISMA))) {
  const corpo = lerSchema().match(/\nmodel EntradaAnimais \{([\s\S]*?)\n\}/)?.[1] ?? '';
  const colunas = corpo.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim().split(/\s+/)[0]).filter(Boolean);
  for (const [antiga, nova] of [['numero_lote', 'numero_entrada'], ['motivo_entrada', 'tipo'], ['area_entrada_id', 'area_destino_id'], ['area_entrada_nome', 'area_destino_nome']]) {
    if (colunas.includes(antiga)) falha('P415-NOMES-DA-ENTRADA', `EntradaAnimais voltou a ter a coluna ${antiga} (o nome é ${nova})`);
    if (!colunas.includes(nova)) falha('P415-NOMES-DA-ENTRADA', `EntradaAnimais sem a coluna ${nova}`);
  }
  if (!/@@unique\(\[cliente_id, numero_entrada\]\)/.test(corpo)) falha('P415-NOMES-DA-ENTRADA', 'EntradaAnimais sem a unique [cliente_id, numero_entrada]');
}
const SERVICO_LOTE = 'backend/src/modules/lotes/loteService.js';
if (!existsSync(join(ROOT, SERVICO_LOTE)) || !/export const comoLotePublico = \(registro\) =>\s*comEspelhoDosNomesAntigos\(/.test(semComentarios(ler(SERVICO_LOTE)))) {
  falha('P415-NOMES-DA-ENTRADA', `${SERVICO_LOTE}: a resposta da entrada deixou de levar o espelho dos nomes antigos (janela de compatibilidade do app, comEspelhoDosNomesAntigos)`);
}
for (const rel of ['scripts/ops/cutover-rebanho.mjs', 'scripts/ops/cutoverRebanhoLib.mjs', 'scripts/ops/reset-rebanho-empresa-teste.mjs', 'scripts/ops/resetRebanhoEmpresaTesteLib.mjs']) {
  if (existsSync(join(ROOT, rel))) falha('P413-SEM-FAZENDA-SEM-LEDGER', `${rel} voltou (cutover e reset da fazenda sem ledger saíram)`);
}
const PROIBIDOS_412 = [
  [/\/rebanho\/ativacao/, 'rota /rebanho/ativacao'],
  [/['"`]saldo_abertura['"`]/, "a ativação 'saldo_abertura'"],
  [/\bativarLedger\b/, 'ativarLedger'],
  [/\bativarEmpresaNaTransacao\b/, 'ativarEmpresaNaTransacao'],
  [/REBANHO_CUTOVER_PENDENTE/, 'REBANHO_CUTOVER_PENDENTE'],
  [/\bregistrarEntradaSeAtivo\b/, 'registrarEntradaSeAtivo'],
];
for (const rel of arquivosJs('backend/src')) {
  const src = semComentarios(ler(rel));
  for (const [re, nome] of PROIBIDOS_412) if (re.test(src)) falha('P413-SEM-FAZENDA-SEM-LEDGER', `${rel} cita o caminho da fazenda sem ledger (${nome})`);
}
const SERVICO_EMPRESA = 'backend/src/modules/empresas/empresaService.js';
if (!existsSync(join(ROOT, SERVICO_EMPRESA)) || !/await ativarEmpresaNova\(tx, contexto, registro\.id\)/.test(semComentarios(ler(SERVICO_EMPRESA)))) {
  falha('P413-SEM-FAZENDA-SEM-LEDGER', `${SERVICO_EMPRESA} deixou de ativar o ledger na criação da empresa (ativarEmpresaNova)`);
}
if (existsSync(join(ROOT, SERVICO_LEDGER))) {
  const src = semComentarios(ler(SERVICO_LEDGER));
  const i = src.search(/export const registrarEntrada = /);
  if (i < 0 || !/if \(!ativacao\) throw recusa\('REBANHO_LEDGER_INATIVO'/.test(src.slice(i, i + 600))) {
    falha('P413-SEM-FAZENDA-SEM-LEDGER', `${SERVICO_LEDGER} deixou de recusar a entrada sem a ativação (registrarEntrada)`);
  }
}

// MAIKE-REBANHO-LOTES-01-R1 — Lote operacional independente sobre o mesmo ledger único.
const MOTOR_LOTE_OP = `${LEDGER_DIR}/rebanhoLedgerLoteOperacional.js`;
const GRUPO_LEDGER = `${LEDGER_DIR}/rebanhoLedgerGrupo.js`;
if (existsSync(join(ROOT, SCHEMA_PRISMA))) {
  const schema = lerSchema();
  const loteOp = schema.match(/\nmodel LoteOperacional \{([\s\S]*?)\n\}/)?.[1] ?? '';
  if (!loteOp) {
    falha('REBANHO-LOTE-OPERACIONAL', `${SCHEMA_PRISMA} sem o model LoteOperacional`);
  } else {
    if (!/@@unique\(\[cliente_id, empresa_id, nome_normalizado\]\)/.test(loteOp)) {
      falha('REBANHO-LOTE-OPERACIONAL', 'LoteOperacional sem @@unique([cliente_id, empresa_id, nome_normalizado])');
    }
    const colsLoteOp = loteOp.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim().split(/\s+/)[0]).filter(Boolean);
    for (const c of ['quantidade_cabecas', 'peso_medio_kg', 'saldo_cabecas', 'area_id', 'categoria']) {
      if (colsLoteOp.includes(c)) falha('REBANHO-LOTE-OPERACIONAL', `LoteOperacional não pode carregar saldo/dimensão independente (${c})`);
    }
  }
  const pos = schema.match(/\nmodel PosicaoRebanho \{([\s\S]*?)\n\}/)?.[1] ?? '';
  const colsPos = pos.split('\n').map((l) => l.replace(/\/\/.*$/, '').trim().split(/\s+/)[0]).filter(Boolean);
  if (!colsPos.includes('lote_operacional_id')) {
    falha('REBANHO-LOTE-OPERACIONAL', 'PosicaoRebanho sem a coluna lote_operacional_id');
  }
}
if (!existsSync(join(ROOT, GRUPO_LEDGER))) {
  falha('REBANHO-LOTE-OPERACIONAL', `arquivo ausente: ${GRUPO_LEDGER}`);
} else {
  const src = semComentarios(ler(GRUPO_LEDGER));
  const idxChave = src.search(/export const chaveDoGrupo =/);
  const trechoChave = idxChave < 0 ? '' : src.slice(idxChave, idxChave + 500);
  if (!/lote_operacional_id/.test(trechoChave)) {
    falha('REBANHO-LOTE-OPERACIONAL', `${GRUPO_LEDGER}: chaveDoGrupo deixou de considerar lote_operacional_id`);
  }
  const idxMolde = src.search(/export const moldeDoGrupo =/);
  const trechoMolde = idxMolde < 0 ? '' : src.slice(idxMolde, idxMolde + 500);
  if (!/lote_operacional_id/.test(trechoMolde)) {
    falha('REBANHO-LOTE-OPERACIONAL', `${GRUPO_LEDGER}: moldeDoGrupo deixou de preservar lote_operacional_id`);
  }
}
for (const rel of arquivosJs('backend/src')) {
  const src = semComentarios(ler(rel));
  if (rel !== MOTOR_LOTE_OP) {
    if (/\bloteOperacional\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\s*\(|(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"LoteOperacional"/i.test(src)) {
      falha('REBANHO-LOTE-OPERACIONAL', `${rel} escreve em LoteOperacional fora de ${MOTOR_LOTE_OP}`);
    }
  }
  if (/posicaoRebanho\.(update|updateMany)\s*\([^)]*lote_operacional_id/s.test(src)) {
    falha('REBANHO-LOTE-OPERACIONAL', `${rel} altera PosicaoRebanho.lote_operacional_id in-place sem passar pelo ledger`);
  }
}
if (!existsSync(join(ROOT, MOTOR_LOTE_OP))) {
  falha('REBANHO-LOTE-OPERACIONAL', `motor ausente: ${MOTOR_LOTE_OP}`);
} else {
  const src = semComentarios(ler(MOTOR_LOTE_OP));
  for (const [re, nome] of [
    [/executarComIdempotencia\(tx,/, 'executarComIdempotencia'],
    [/ativacaoTravadaDaEmpresa\(tx,/, 'ativacaoTravadaDaEmpresa'],
    [/inserirPartidasComOrigem\(tx,/, 'inserirPartidasComOrigem'],
    [/sincronizarCochosDasAreas\(tx,/, 'sincronizarCochosDasAreas'],
  ]) {
    if (!re.test(src)) falha('REBANHO-LOTE-OPERACIONAL', `${MOTOR_LOTE_OP} perdeu ${nome}`);
  }
  // Invariante de ordem de travas (D-PROD-440 + MAIKE-REBANHO-LOTES-01-R1):
  // travarAreas → travarCochosDasAreas → travarPosicoes → LoteOperacional (FOR NO KEY UPDATE).
  const idxExec = src.search(/export const executarLoteOperacional =/);
  const corpoExec = idxExec < 0 ? '' : src.slice(idxExec);
  const posAreas = corpoExec.search(/travarAreas\(/);
  const posCochos = corpoExec.search(/travarCochosDasAreas\(/);
  const posPos = corpoExec.search(/travarPosicoes\(/);
  const posLoteLock = corpoExec.search(/FROM "LoteOperacional"[\s\S]*?FOR NO KEY UPDATE/);
  if (posAreas < 0 || posCochos < posAreas || posPos < posCochos || posLoteLock < posPos) {
    falha('REBANHO-LOTE-OPERACIONAL', `${MOTOR_LOTE_OP} violou a ordem canônica de travas (área → cocho → posição → LoteOperacional FOR NO KEY UPDATE)`);
  }
  if (/FROM "LoteOperacional"[\s\S]*?FOR UPDATE\b/.test(corpoExec)) {
    falha('REBANHO-LOTE-OPERACIONAL', `${MOTOR_LOTE_OP} usa FOR UPDATE em LoteOperacional (conflita com FOR KEY SHARE de FKs; usar FOR NO KEY UPDATE)`);
  }
}

if (falhas.length) {
  console.error(`gate:rebanho-ssot — FALHOU (${falhas.length})\n  - ${falhas.join('\n  - ')}\n\nVer docs/engineering/DECISIONS.md (D-PROD-107, D-PROD-410, D-PROD-413, D-PROD-415, MAIKE-REBANHO-LOTES-01-R1).`);
  process.exit(1);
}
console.log(`gate:rebanho-ssot — PASSOU (${ledger.length} arquivo(s) do ledger; ${COMANDOS.length} comandos do mapa só pelo ledger; ${mapa.length} arquivo(s) do mapa sem escrita em Lote; um modelo só, toda partida com origem, toda fazenda no ledger, lote operacional no ledger único)`);
