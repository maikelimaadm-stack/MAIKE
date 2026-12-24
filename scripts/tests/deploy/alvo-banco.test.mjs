/**
 * Barreira de alvo em duas conexões (PR145-G4-R1). Sem banco: o executor SQL
 * e a conferência são injetados. A prova contra PostgreSQL real está em
 * backend/tests/alvoMigrationDuplaConexao.test.mjs.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { compararAlvos, lerIdentidade, assinaturaHistorico } from '../../deploy/alvoBancoLib.mjs';
import { exigirAlvoConferido, CODIGOS_DEPLOY_MIGRATION } from '../../deploy/run-migrations.mjs';

const SID = '7692130048193495360';
const HIST = assinaturaHistorico([{ migration_name: 'm1', checksum: 'c1', finished_at: '2026-10-28T00:00:00Z', rolled_back_at: null }]);
const id = (extra = {}) => ({ ok: true, sid: SID, banco: 'postgres', banco_oid: '5', tem_historico: true, historico: HIST, migrations: 1, ...extra });
const SENHA = 'SENHA_FIXTURE_NAO_PODE_APARECER';
const REMOTO = `postgresql://ops:${SENHA}@db.exemplo.invalid:5432/postgres`;

test('AB-01 mesmo banco nas duas conexões, cluster esperado → aceita', () => {
  assert.deepEqual(compararAlvos({ esperadoSid: SID, runtime: id(), migracao: id() }).falhas, []);
});

test('AB-02 clusters diferentes, outro banco lógico, histórico diferente ou cluster inesperado → recusa', () => {
  const casos = [
    [{ sid: '111111111' }, /clusters diferentes/],
    [{ banco: 'outro', banco_oid: '9' }, /current_database difere/],
    [{ banco_oid: '9' }, /OID do banco difere/],
    [{ historico: 'x' }, /histórico de migrations difere/],
    [{ tem_historico: false, historico: null }, /_prisma_migrations ausente/],
  ];
  for (const [mig, re] of casos) {
    const v = compararAlvos({ esperadoSid: SID, runtime: id(), migracao: id(mig) });
    assert.equal(v.ok, false);
    assert.match(v.falhas.join('\n'), re);
  }
  assert.match(compararAlvos({ esperadoSid: '999999999', runtime: id(), migracao: id() }).falhas.join('\n'), /difere do esperado/);
  assert.match(compararAlvos({ esperadoSid: '', runtime: id(), migracao: id() }).falhas.join('\n'), /esperado ausente/);
});

test('AB-03 conexão ausente ou sem permissão → recusa, e o erro do driver nunca vaza', async () => {
  const falha = async () => {
    throw Object.assign(new Error(`Can't reach database server at db.exemplo.invalid user ops:${SENHA}`), { code: 'P1001' });
  };
  const r = await lerIdentidade(REMOTO, falha);
  assert.deepEqual(r, { ok: false, erro: 'sem acesso (P1001)' });
  const ausente = await lerIdentidade(undefined, falha);
  assert.equal(ausente.ok, false);
  const v = compararAlvos({ esperadoSid: SID, runtime: ausente, migracao: r });
  assert.equal(v.ok, false);
  assert.equal(JSON.stringify(v).includes(SENHA) || JSON.stringify(v).includes('exemplo.invalid'), false);
});

test('AB-04 runner: alvo remoto sem identificador esperado → NÃO migra', async () => {
  const saida = [];
  let conferiu = false;
  const pode = await exigirAlvoConferido({
    env: { MIGRATION_DATABASE_URL: REMOTO },
    conferir: async () => ((conferiu = true), { ok: true, falhas: [], resumo: '' }),
    resolverRuntime: async () => REMOTO,
    log: (m) => saida.push(m),
    erro: (m) => saida.push(m),
  });
  assert.equal(pode, false);
  assert.equal(conferiu, false);
  assert.match(saida.join('\n'), new RegExp(CODIGOS_DEPLOY_MIGRATION.ALVO_NAO_CONFERIDO));
  assert.match(saida.join('\n'), /Nenhuma migration foi executada/);
  assert.equal(saida.join('\n').includes(SENHA), false);
});

test('AB-05 runner: conferência reprovada → NÃO migra; aprovada → migra; recebe o runtime resolvido', async () => {
  const saida = [];
  let recebido;
  const reprova = await exigirAlvoConferido({
    env: { MIGRATION_DATABASE_URL: REMOTO, MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: SID },
    conferir: async (a) => ((recebido = a), { ok: false, falhas: ['runtime e migration: OID do banco difere (outro banco lógico)'], resumo: '' }),
    resolverRuntime: async () => 'postgresql://runtime@db.outro.invalid:5432/postgres',
    log: (m) => saida.push(m),
    erro: (m) => saida.push(m),
  });
  assert.equal(reprova, false);
  assert.equal(recebido.esperadoSid, SID);
  assert.equal(recebido.urlRuntime, 'postgresql://runtime@db.outro.invalid:5432/postgres');
  assert.equal(recebido.urlMigracao, REMOTO);
  assert.match(saida.join('\n'), /outro banco lógico/);
  const aprova = await exigirAlvoConferido({
    env: { MIGRATION_DATABASE_URL: REMOTO, MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: SID },
    conferir: async () => ({ ok: true, falhas: [], resumo: 'banco=postgres' }),
    resolverRuntime: async () => REMOTO,
    // D-PROD-162, D-PROD-183, D-PROD-187, D-PROD-194, D-PROD-195, D-PROD-197, D-PROD-200, D-PROD-208, D-PROD-209, D-PROD-210,
    // D-PROD-211, D-PROD-216, D-PROD-217, D-PROD-249 e D-PROD-259: alvo já com as quinze CONTRACT concluídas (a barreira delas tem prova própria em migrations.test.mjs, B11, B14, B16, B15, B17, B18, B19, B20, B21, B22, B23, B24 e B25; a D-PROD-249 em backend/tests/atividadeAreasMigration.test.mjs). Sem alguma
    // das linhas, a CONTRACT pendente recusaria por conta própria.
    lerHistorico: async () => [
      { migration_name: '20261110300000_patrimonio_simplifica', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      { migration_name: '20261113200000_tipo_tarefa_drop_colunas', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      { migration_name: '20261113500000_categoria_manejo_cadcategoria', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      { migration_name: '20261114100000_cadcurvaganho_mensal', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      { migration_name: '20261114200000_cadcategoria_curva_ganho', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      { migration_name: '20261114300000_tipo_atividade_defaults', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      { migration_name: '20261114500000_atividade_cabecalho', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      { migration_name: '20261116000000_mao_obra_parceiro', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      { migration_name: '20261116100000_funcionario_tipo_terceirizado', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-210: a décima CONTRACT (base do consumo na Formulação), B22 em migrations.test.mjs.
      { migration_name: '20261116200000_formulacao_base_consumo', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-211: a décima primeira CONTRACT (o abastecimento ligado à atividade), B23 em migrations.test.mjs.
      { migration_name: '20261116300000_abastecimento_atividade', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-216: a décima segunda CONTRACT (aditiva: a Área ligada à Cultura), B24 em migrations.test.mjs.
      { migration_name: '20261117000000_area_cultura', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-217: a décima terceira CONTRACT (o reforço da FK do apontamento do abastecimento), B25 em migrations.test.mjs.
      { migration_name: '20261117100000_abastecimento_fk_apontamento_atividade', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-249: a décima quarta CONTRACT (as áreas da atividade).
      { migration_name: '20261118100000_atividade_areas', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      { migration_name: '20261119200000_estoque_entradas_motivos', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-265: a décima sexta CONTRACT (aditiva: a data de término do apontamento), B28 em migrations.test.mjs.
      { migration_name: '20261120200000_apontamento_data_termino', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-282: a décima sétima CONTRACT (aditiva: o controle de lote), B29 em migrations.test.mjs.
      { migration_name: '20261124200000_estoque_controle_lote', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-288: a décima oitava CONTRACT (as unidades de conversão do produto), B30 em migrations.test.mjs.
      { migration_name: '20261125200000_produto_unidades_conversao', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-371: a décima nona CONTRACT (o estoque na unidade do cadastro do produto), B31 em migrations.test.mjs.
      { migration_name: '20261127200000_estoque_unidade_cadastro', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-383: a vigésima CONTRACT (o domínio das atividades sai), B32 em migrations.test.mjs.
      { migration_name: '20261128100000_remover_atividades', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-411: a vigésima primeira CONTRACT (rebanho, etapa 3B-2: CADANIMAIS e limpeza do banco), B33 em migrations.test.mjs.
      { migration_name: '20261203100000_rebanho_cadanimais_contract', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-413: a vigésima segunda CONTRACT (rebanho, etapa 3C: o saldo e o nome saem do cabeçalho da entrada), B34 em migrations.test.mjs.
      { migration_name: '20261204100000_rebanho_cadanimais_cabecalho_contract', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-415: a vigésima terceira CONTRACT (rebanho, etapa 3D: os nomes do plano nas colunas da entrada), B35 em migrations.test.mjs.
      { migration_name: '20261205100000_rebanho_cadanimais_renomes_contract', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-442: a vigésima quarta CONTRACT (cocho, fatia 5b: sai a coluna "acesso" da leitura de cocho), B36 em migrations.test.mjs.
      { migration_name: '20261209100000_leitura_cocho_acesso_contract', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-531: a vigésima quinta CONTRACT (o lançamento avulso de atividade, aditiva), B37 em migrations.test.mjs.
      { migration_name: '20261219100000_atividades_avulsa', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-552: a vigésima sexta CONTRACT (o custo unitário do estoque com 8 casas, só alarga), B38 em migrations.test.mjs.
      { migration_name: '20261220100000_estoque_custo_oito_casas', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-560: a vigésima sétima CONTRACT (o lançamento sem áreas e a máquina sem horas, aditiva), B39 em migrations.test.mjs.
      { migration_name: '20261221100000_atividades_sem_areas', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-574: a vigésima oitava CONTRACT (o mesmo produto no mesmo depósito em várias linhas, só afrouxa), B40 em migrations.test.mjs.
      { migration_name: '20261223100000_estoque_linhas_repetidas', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-608: a vigésima nona CONTRACT (as máquinas do serviço, aditiva), B41 em migrations.test.mjs.
      { migration_name: '20261229100000_maquinas_do_servico', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-679: a trigésima CONTRACT (os custos de máquina com 4 casas, só alarga), B42 em migrations.test.mjs.
      { migration_name: '20270107100000_custos_maquina_quatro_casas', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-703: a trigésima primeira CONTRACT (permissões da trilha, colunas e índices, aditiva), B43 em migrations.test.mjs.
      { migration_name: '20270107110000_rastreabilidade_e_indices', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-760: a trigésima segunda CONTRACT (o abastecimento único, aditiva), B44 em migrations.test.mjs.
      { migration_name: '20270109100000_abastecimento_unico', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-731: a trigésima terceira CONTRACT (as automações com condição, aditiva), B45 em migrations.test.mjs.
      { migration_name: '20270125100000_automacoes_com_condicao', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-818: a trigésima quarta CONTRACT (PDF e planilha num campo do MAK Studio), B46 em migrations.test.mjs.
      { migration_name: '20270204120000_studio_documentos', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-869: a trigésima quinta CONTRACT (o efeito de verdade marcado no MAK Studio), B47 em migrations.test.mjs.
      { migration_name: '20270204130000_studio_efeito_real', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
      // D-PROD-870: a trigésima sexta CONTRACT (o usuário responsável pela manutenção), B48 em migrations.test.mjs.
      { migration_name: '20270204140000_manutencao_responsavel', checksum: 'x', finished_at: new Date(), rolled_back_at: null },
    ],
    log: () => {},
    erro: () => {},
  });
  assert.equal(aprova, true);
  assert.equal(saida.join('\n').includes(SENHA), false);
});

test('AB-06 runner: alvo local segue como antes (CI e dev), salvo se a conferência for exigida', async () => {
  let conferiu = 0;
  const conferir = async () => (conferiu++, { ok: false, falhas: ['x'], resumo: '' });
  const local = { MIGRATION_DATABASE_URL: 'postgresql://postgres@localhost:5432/maike_ci' };
  assert.equal(await exigirAlvoConferido({ env: local, conferir, resolverRuntime: async () => null, log: () => {}, erro: () => {} }), true);
  assert.equal(conferiu, 0);
  const forcado = { ...local, MIGRATION_EXIGIR_CONFERENCIA: 'sim', MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: SID };
  assert.equal(await exigirAlvoConferido({ env: forcado, conferir, resolverRuntime: async () => null, log: () => {}, erro: () => {} }), false);
  assert.equal(conferiu, 1);
});
