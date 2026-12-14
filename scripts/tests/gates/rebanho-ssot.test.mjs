/**
 * Provas do gate:rebanho-ssot (R2E-P1 / D-PROD-107 → PR174-R5 → D-PROD-410).
 *
 * Cada caso copia as entradas reais do gate para um diretório temporário
 * (REBANHO_SSOT_ROOT), aplica UMA mutação e confere que o gate falha com o
 * código certo. Nada toca o repositório de trabalho.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { REPO_ROOT, cleanup, makeTempDir, runGate } from './helpers.mjs';

const GATE = 'gate-rebanho-ssot.mjs';
const MAPA = 'backend/src/modules/movimentacoesMapa';
const ENTRADAS = [
  'backend/src/modules/rebanhoLedger',
  MAPA,
  'backend/src/modules/lotes/loteService.js',
  'backend/src/modules/empresas/empresaService.js',
  'backend/src/config/env.js',
  'backend/prisma/schema.prisma',
  'backend/prisma/migrations/20261102200000_rebanho_ledger_posicoes/migration.sql',
];

const comCopia = (mutar) => {
  const dir = makeTempDir('maike-rebanho-ssot-');
  try {
    for (const rel of ENTRADAS) cpSync(join(REPO_ROOT, rel), join(dir, rel), { recursive: true });
    if (mutar) mutar(dir);
    return runGate(GATE, { env: { REBANHO_SSOT_ROOT: dir } });
  } finally {
    cleanup(dir);
  }
};
const editar = (dir, rel, fn) => writeFileSync(join(dir, rel), fn(readFileSync(join(dir, rel), 'utf8')));

test('rebanho-ssot passa no repositório real', () => {
  const r = runGate(GATE);
  assert.equal(r.status, 0, r.output);
});

test('rebanho-ssot passa na cópia sem mutação', () => {
  const r = comCopia();
  assert.equal(r.status, 0, r.output);
});

for (const comando of ['manejoRebanhoComandoService', 'manejoBaixaComandoService']) {
  test(`P107-LEGADO-DELEGA: ${comando} sem o guarda exigirEmpresaNoLedger falha`, () => {
    const r = comCopia((dir) =>
      editar(dir, `${MAPA}/${comando}.js`, (s) => s.replace('await exigirEmpresaNoLedger(tx, auth.clienteId, e.empresaId);', 'await Promise.resolve();'))
    );
    assert.notEqual(r.status, 0);
    assert.match(r.output, /P107-LEGADO-DELEGA: .*exigirEmpresaNoLedger/);
  });
}

test('P107-LEGADO-DELEGA: desvio morto `if (true)` de volta ao legado falha', () => {
  const r = comCopia((dir) =>
    editar(dir, `${MAPA}/manejoRebanhoComandoService.js`, (s) => s.replace('return rebanhoNoLedger(tx, contexto, e', 'if (true) return rebanhoNoLedger(tx, contexto, e'))
  );
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P107-LEGADO-DELEGA: .*if \(true\)/);
});

const ESCRITAS = [
  ['inserirLote', 'await inserirLote(tx, {});'],
  ['atualizarLote*', 'await atualizarLoteAuditado(tx, {});'],
  ['tx.entradaAnimais.update', 'await tx.entradaAnimais.update({ where: {}, data: {} });'],
  ['tx.entradaAnimais.create', 'await tx.entradaAnimais.create({ data: {} });'],
  ['lote.updateMany', 'await prisma.entradaAnimais.updateMany({ where: {}, data: {} });'],
  ['SQL UPDATE "Lote"', 'await tx.$executeRaw`UPDATE "Lote" SET quantidade_cabecas = 0`;'],
];
for (const arquivo of ['manejoMapaComandoService', 'manejoBaixaComandoService', 'movimentacaoMapaCancelamentoService']) {
  for (const [nome, linha] of ESCRITAS) {
    test(`P174-MAPA-SEM-LOTE: ${arquivo} com ${nome} falha`, () => {
      const r = comCopia((dir) => editar(dir, `${MAPA}/${arquivo}.js`, (s) => `${s}\nexport const legado = async (tx, prisma) => {\n  ${linha}\n};\n`));
      assert.notEqual(r.status, 0);
      assert.match(r.output, new RegExp(`P174-MAPA-SEM-LOTE: ${MAPA}/${arquivo}\\.js escreve em Lote`));
    });
  }
}

test('P174-MAPA-SEM-LOTE: comentário que cita tx.entradaAnimais.update não conta', () => {
  const r = comCopia((dir) => editar(dir, `${MAPA}/manejoMapaComandoService.js`, (s) => `${s}\n// antes: tx.entradaAnimais.update e inserirLote (removidos)\n`));
  assert.equal(r.status, 0, r.output);
});

test('P174-MAPA-SEM-LOTE: serviço de cancelamento ausente falha', () => {
  const r = comCopia((dir) => cleanup(join(dir, `${MAPA}/movimentacaoMapaCancelamentoService.js`)));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P174-MAPA-SEM-LOTE: arquivo esperado ausente/);
});

// D-PROD-400 — exceção FECHADA: só a origem NASCIMENTO, só no arquivo dela, só a create com o motivo e o evento.
const LEDGER = 'backend/src/modules/rebanhoLedger';
const ORIGEM_NASCIMENTO = `${LEDGER}/rebanhoLedgerOrigemNascimento.js`;
const CRIA_ORIGEM = "\nexport const criar = (tx, e) => tx.entradaAnimais.create({ data: { tipo: 'NASCIMENTO', nascimento_evento_id: e.id } });\n";

test('P107-LEDGER-SEM-LOTE (D-PROD-400): a origem NASCIMENTO criada no arquivo dela, com o motivo e o evento, passa', () => {
  // O arquivo real já tem a única create (com o motivo e o evento): passa como está.
  const r = comCopia(() => {});
  assert.equal(r.status, 0, r.output);
});

test('P107-LEDGER-SEM-LOTE (D-PROD-400): uma segunda create no arquivo da origem NASCIMENTO falha', () => {
  const r = comCopia((dir) => editar(dir, ORIGEM_NASCIMENTO, (s) => `${s}${CRIA_ORIGEM}`));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P107-LEDGER-SEM-LOTE: .*rebanhoLedgerOrigemNascimento\.js cria Lote em mais de um ponto/);
});

test('P107-LEDGER-SEM-LOTE (D-PROD-400): a mesma create em outro arquivo do motor falha', () => {
  const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerManejos.js`, (s) => `${s}${CRIA_ORIGEM}`));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P107-LEDGER-SEM-LOTE: .*rebanhoLedgerManejos\.js escreve em Lote/);
});

for (const [nome, linha] of [
  ['sem o motivo NASCIMENTO', "\nexport const criar = (tx, e) => tx.entradaAnimais.create({ data: { tipo: 'COMPRA', nascimento_evento_id: e.id } });\n"],
  ['sem o evento do nascimento', "\nexport const criar = (tx) => tx.entradaAnimais.create({ data: { tipo: 'NASCIMENTO' } });\n"],
  ['com tx.entradaAnimais.update', `${CRIA_ORIGEM}export const mudar = (tx) => tx.entradaAnimais.update({ where: {}, data: {} });\n`],
  ['com tx.entradaAnimais.delete', `${CRIA_ORIGEM}export const apagar = (tx) => tx.entradaAnimais.delete({ where: {} });\n`],
  ['com tx.entradaAnimais.createMany', `${CRIA_ORIGEM}export const varias = (tx) => tx.entradaAnimais.createMany({ data: [] });\n`],
  ['com duas creates', `${CRIA_ORIGEM}export const outra = (tx, e) => tx.entradaAnimais.create({ data: { tipo: 'NASCIMENTO', nascimento_evento_id: e.id } });\n`],
  ['com SQL UPDATE "Lote"', `${CRIA_ORIGEM}export const sql = (tx) => tx.$executeRaw\`UPDATE "Lote" SET status = 'Inativo'\`;\n`],
  ['com inserirLote', `${CRIA_ORIGEM}export const legado = (tx) => inserirLote(tx, {});\n`],
]) {
  test(`P107-LEDGER-SEM-LOTE (D-PROD-400): a origem NASCIMENTO ${nome} falha`, () => {
    const r = comCopia((dir) => editar(dir, ORIGEM_NASCIMENTO, (s) => `${s}${linha}`));
    assert.notEqual(r.status, 0);
    assert.match(r.output, /P107-LEDGER-SEM-LOTE: .*rebanhoLedgerOrigemNascimento\.js/);
  });
}

// D-PROD-410 — etapa 3B-1: um modelo só (pasto × categoria), toda partida com origem.
for (const [nome, arquivo, linha] of [
  ['ehPastoCategoria', `${LEDGER}/rebanhoLedgerManejos.js`, '\nexport const desvio = (a) => ehPastoCategoria(a);\n'],
  ['modeloDaAtivacao', `${LEDGER}/rebanhoLedgerService.js`, '\nexport const qual = (a) => modeloDaAtivacao(a);\n'],
  ['MODELO_POR_ORIGEM', `${LEDGER}/rebanhoLedgerGrupo.js`, "\nexport const MODELO_POR_ORIGEM = 'x';\n"],
  ["'por_origem'", `${LEDGER}/rebanhoLedgerNucleo.js`, "\nexport const antigo = (a) => a.modelo === 'por_origem';\n"],
  ['a trava REBANHO_MODELO_NOVO_ATIVACAO', 'backend/src/config/env.js', "\nexport const trava = () => process.env.REBANHO_MODELO_NOVO_ATIVACAO === 'on';\n"],
  ['rota /rebanho/modelo-novo', `${LEDGER}/rebanhoLedgerRoutes.js`, "\nexport const rota = '/rebanho/modelo-novo/volta';\n"],
  ['rota /comandos/juncao-lotes', `${MAPA}/movimentacaoMapaRoutes.js`, "\nexport const rota = '/movimentacoes-mapa/comandos/juncao-lotes';\n"],
]) {
  test(`P410-MODELO-UNICO: citar ${nome} falha`, () => {
    const r = comCopia((dir) => editar(dir, arquivo, (s) => `${s}${linha}`));
    assert.notEqual(r.status, 0);
    assert.match(r.output, /P410-MODELO-UNICO: .*cita o modelo antigo ou a troca de modelo/);
  });
}

test('P410-MODELO-UNICO: comentário que cita ehPastoCategoria não conta', () => {
  const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerManejos.js`, (s) => `${s}\n// antes: if (ehPastoCategoria(ativacao)) — saiu na 3B-1\n`));
  assert.equal(r.status, 0, r.output);
});

for (const arquivo of [`${LEDGER}/rebanhoLedgerVolta.js`, `${LEDGER}/rebanhoLedgerModeloNovo.js`, `${MAPA}/manejoJuncaoComandoService.js`]) {
  test(`P410-MODELO-UNICO: ${arquivo.split('/').pop()} de volta falha`, () => {
    const r = comCopia((dir) => writeFileSync(join(dir, arquivo), 'export const x = 1;\n'));
    assert.notEqual(r.status, 0);
    assert.match(r.output, /P410-MODELO-UNICO: .* voltou/);
  });
}

for (const [nome, linha] of [
  ['partidaRebanho.createMany', '\nexport const gravar = (tx) => tx.partidaRebanho.createMany({ data: [] });\n'],
  ['partidaRebanho.create', '\nexport const gravar = (tx) => tx.partidaRebanho.create({ data: {} });\n'],
  ['SQL INSERT INTO "PartidaRebanho"', '\nexport const gravar = (tx) => tx.$executeRaw`INSERT INTO "PartidaRebanho" (id) VALUES (1)`;\n'],
]) {
  test(`P410-MODELO-UNICO: ${nome} fora de inserirPartidasComOrigem falha`, () => {
    const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerNucleo.js`, (s) => `${s}${linha}`));
    assert.notEqual(r.status, 0);
    assert.match(r.output, /P410-MODELO-UNICO: .*rebanhoLedgerNucleo\.js grava partida fora de inserirPartidasComOrigem/);
  });
}

test('P410-MODELO-UNICO: inserirPartidasComOrigem sem a recusa da partida sem origem falha', () => {
  const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerOrigem.js`, (s) => s.replace('if (!p.origem_id) throw', 'if (false) throw')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P410-MODELO-UNICO: .*recusar partida sem origem_id/);
});

test('P410-MODELO-UNICO: a ativação do ledger sem modelo pasto × categoria falha', () => {
  const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerService.js`, (s) => s.replace('modelo: MODELO_PASTO_CATEGORIA, modelo_ativado_em', 'modelo_ativado_em')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P410-MODELO-UNICO: .*não cria a ativação do ledger com modelo: MODELO_PASTO_CATEGORIA/);
});

test('P410-MODELO-UNICO: ativação do ledger criada fora do serviço falha', () => {
  const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerManejos.js`, (s) => `${s}\nexport const ativar = (tx) => tx.rebanhoLedgerAtivacao.create({ data: {} });\n`));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P410-MODELO-UNICO: .*rebanhoLedgerManejos\.js cria a ativação do ledger fora/);
});

test('P413-SEM-FAZENDA-SEM-LEDGER: a criação da empresa sem ativar o ledger falha', () => {
  const r = comCopia((dir) => editar(dir, 'backend/src/modules/empresas/empresaService.js', (s) => s.replace('await ativarEmpresaNova(tx, contexto, registro.id)', 'void 0')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P413-SEM-FAZENDA-SEM-LEDGER: .*deixou de ativar o ledger na criação da empresa/);
});

test('P413-SEM-FAZENDA-SEM-LEDGER: saldo de volta no cabeçalho da entrada falha', () => {
  const r = comCopia((dir) => editar(dir, 'backend/prisma/schema.prisma', (s) => s.replace(/(\r?\nmodel EntradaAnimais \{\r?\n)/, '$1  quantidade_cabecas Int @default(0)\n')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P413-SEM-FAZENDA-SEM-LEDGER: EntradaAnimais voltou a ter a coluna quantidade_cabecas/);
});

test('P415-NOMES-DA-ENTRADA: o nome antigo de volta no model da entrada falha', () => {
  const r = comCopia((dir) => editar(dir, 'backend/prisma/schema.prisma', (s) => s.replace(/  tipo {26}String {4}@db\.VarChar\(32\)/, '  motivo_entrada                String    @db.VarChar(32)')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P415-NOMES-DA-ENTRADA: EntradaAnimais voltou a ter a coluna motivo_entrada/);
  assert.match(r.output, /P415-NOMES-DA-ENTRADA: EntradaAnimais sem a coluna tipo/);
});

test('P415-NOMES-DA-ENTRADA: a resposta da entrada sem o espelho dos nomes antigos falha (janela do app)', () => {
  const r = comCopia((dir) => editar(dir, 'backend/src/modules/lotes/loteService.js', (s) => s.replace('comEspelhoDosNomesAntigos(comoLotePublicoDe(', '((comoLotePublicoDe(')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P415-NOMES-DA-ENTRADA: .*espelho dos nomes antigos/);
});

test('P413-SEM-FAZENDA-SEM-LEDGER: lote_id de volta na tarefa falha', () => {
  const r = comCopia((dir) => editar(dir, 'backend/prisma/schema.prisma', (s) => s.replace(/(\r?\nmodel LancamentoTarefa \{\r?\n)/, '$1  lote_id String? @db.VarChar(64)\n')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /P413-SEM-FAZENDA-SEM-LEDGER: LancamentoTarefa voltou a ter lote_id/);
});

// D-PROD-508 — Lote operacional independente sobre o mesmo ledger único.
test('P508-LOTE-OPERACIONAL: LoteOperacional com saldo independente falha', () => {
  const r = comCopia((dir) => editar(dir, 'backend/prisma/schema.prisma', (s) => s.replace(/(\r?\nmodel LoteOperacional \{\r?\n)/, '$1  quantidade_cabecas Int @default(0)\n')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /REBANHO-LOTE-OPERACIONAL: LoteOperacional não pode carregar saldo\/dimensão independente/);
});

test('REBANHO-LOTE-OPERACIONAL: LoteOperacional sem unique por tenant + fazenda + nome_normalizado falha', () => {
  const r = comCopia((dir) => editar(dir, 'backend/prisma/schema.prisma', (s) => s.replace('@@unique([cliente_id, empresa_id, nome_normalizado])', '@@index([cliente_id, empresa_id, nome_normalizado])')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /REBANHO-LOTE-OPERACIONAL: LoteOperacional sem @@unique/);
});

test('REBANHO-LOTE-OPERACIONAL: chaveDoGrupo sem lote_operacional_id falha', () => {
  const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerGrupo.js`, (s) => s.replace('const loteId = aparado(molde?.lote_operacional_id) || null;', 'const loteId = null;')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /REBANHO-LOTE-OPERACIONAL: .*chaveDoGrupo deixou de considerar lote_operacional_id/);
});

test('REBANHO-LOTE-OPERACIONAL: escrita em LoteOperacional fora do motor falha', () => {
  const r = comCopia((dir) => editar(dir, 'backend/src/modules/lotes/loteService.js', (s) => `${s}\nexport const vaza = (tx) => tx.loteOperacional.create({ data: {} });\n`));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /REBANHO-LOTE-OPERACIONAL: .*escreve em LoteOperacional fora de/);
});

test('REBANHO-LOTE-OPERACIONAL: editar PosicaoRebanho.lote_operacional_id in-place falha', () => {
  const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerLoteOperacional.js`, (s) => `${s}\nexport const atalho = (tx) => tx.posicaoRebanho.update({ where: { id: 'x' }, data: { lote_operacional_id: 'y' } });\n`));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /REBANHO-LOTE-OPERACIONAL: .*altera PosicaoRebanho\.lote_operacional_id in-place/);
});

test('REBANHO-LOTE-OPERACIONAL: motor de lote operacional sem inserirPartidasComOrigem falha', () => {
  const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerLoteOperacional.js`, (s) => s.replaceAll('inserirPartidasComOrigem(tx,', 'void (')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /REBANHO-LOTE-OPERACIONAL: .*perdeu inserirPartidasComOrigem/);
});

test('REBANHO-LOTE-OPERACIONAL: usar FOR UPDATE em LoteOperacional (deadlock com FOR KEY SHARE) falha', () => {
  const r = comCopia((dir) => editar(dir, `${LEDGER}/rebanhoLedgerLoteOperacional.js`, (s) => s.replace('ORDER BY id FOR NO KEY UPDATE', 'ORDER BY id FOR UPDATE')));
  assert.notEqual(r.status, 0);
  assert.match(r.output, /REBANHO-LOTE-OPERACIONAL: .*FOR UPDATE em LoteOperacional/);
});
