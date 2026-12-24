/**
 * Provas do runner de migrations de deploy (DEPLOY-MIGRATION-01, D-PROD-28).
 *
 * O runner é a única coisa entre "código novo" e "schema que ele espera". Um
 * defeito aqui não aparece em teste de domínio nenhum: aparece num deploy, com
 * a tabela faltando.
 *
 * Nenhum caso toca banco. O executor do subprocesso é injetado, então dá para
 * provar propagação de exit code e sigilo sem subir PostgreSQL — e sem que uma
 * falha de rede transforme prova em flake.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  validarUrlDeMigration,
  executarMigrationsDeDeploy,
  exigirAlvoConferido,
  exigirContractAutorizado,
  CODIGOS_DEPLOY_MIGRATION,
  VARIAVEL_DE_MIGRATION,
} from '../../deploy/run-migrations.mjs';

/**
 * Credencial FALSA, deliberadamente reconhecível.
 *
 * Não é segredo: é fixture. Existe para que DM-T09 possa afirmar que ela NÃO
 * aparece na saída — uma asserção que só tem valor se o valor procurado for
 * inconfundível.
 */
const SENHA_FIXTURE = 'SENHA_NAO_PODE_APARECER_123';
const URL_VALIDA = `postgresql://usuario:${SENHA_FIXTURE}@db.exemplo.invalido:5432/postgres`;

/** Coletor de saída, para provar o que o runner imprime e o que não imprime. */
const criarSaida = () => {
  const linhas = [];
  return {
    linhas,
    log: (m) => linhas.push(String(m)),
    erro: (m) => linhas.push(String(m)),
    texto: () => linhas.join('\n'),
  };
};

describe('DM-T01–DM-T06 — validação da conexão', () => {
  test('DM-T01 variável ausente reprova com código estável', () => {
    const r = validarUrlDeMigration(undefined);
    assert.equal(r.ok, false);
    assert.equal(r.codigo, CODIGOS_DEPLOY_MIGRATION.URL_REQUERIDA);
    assert.equal(r.codigo, 'DEPLOY-MIGRATION-URL-REQUIRED');
  });

  test('DM-T02 variável vazia (e só espaço) reprova igual', () => {
    for (const valor of ['', '   ', '\t\n']) {
      const r = validarUrlDeMigration(valor);
      assert.equal(r.ok, false, `deveria reprovar: ${JSON.stringify(valor)}`);
      assert.equal(r.codigo, CODIGOS_DEPLOY_MIGRATION.URL_REQUERIDA);
    }
  });

  test('DM-T03 URL sintaticamente inválida reprova', () => {
    const r = validarUrlDeMigration('isto não é uma url');
    assert.equal(r.ok, false);
    assert.equal(r.codigo, CODIGOS_DEPLOY_MIGRATION.URL_INVALIDA);
  });

  test('DM-T04 esquema que não é postgres reprova', () => {
    for (const url of [
      'http://db.exemplo.invalido:5432/postgres',
      'https://db.exemplo.invalido:5432/postgres',
      'mysql://db.exemplo.invalido:3306/app',
      'file:///tmp/banco',
    ]) {
      const r = validarUrlDeMigration(url);
      assert.equal(r.ok, false, `deveria reprovar: ${url}`);
      assert.equal(r.codigo, CODIGOS_DEPLOY_MIGRATION.URL_INVALIDA);
    }
  });

  test('DM-T05 pooler de transação do Supabase (:6543) reprova', () => {
    // O caso que já quebrou este projeto: `migrate deploy` apontado para a
    // 6543 ficou pendurado até o deploy ser cancelado à mão.
    for (const host of [
      'aws-0-sa-east-1.pooler.supabase.com',
      'db.abcdefghijklmnop.supabase.co',
    ]) {
      const r = validarUrlDeMigration(`postgresql://postgres.ref:${SENHA_FIXTURE}@${host}:6543/postgres`);
      assert.equal(r.ok, false, `deveria reprovar: ${host}:6543`);
      assert.equal(r.codigo, CODIGOS_DEPLOY_MIGRATION.POOLER_INSEGURO);
    }
  });

  test('DM-T06 conexão de sessão/direta na 5432 é aceita', () => {
    for (const url of [
      URL_VALIDA,
      `postgres://usuario:${SENHA_FIXTURE}@aws-0-sa-east-1.pooler.supabase.com:5432/postgres`,
      'postgresql://maike@127.0.0.1:55432/maike_test',
    ]) {
      assert.equal(validarUrlDeMigration(url).ok, true, `deveria aceitar: ${url}`);
    }
  });

  test('DM-T06b CONTROLE POSITIVO: 6543 fora do Supabase não é recusada', () => {
    // A regra é sobre o pooler do Supabase, não sobre o número 6543. Recusar a
    // porta em qualquer host transformaria a regra num palpite sobre a
    // infraestrutura alheia.
    const r = validarUrlDeMigration('postgresql://usuario@db.outraempresa.invalido:6543/app');
    assert.equal(r.ok, true);
  });
});

describe('DM-T07–DM-T10 — execução e sigilo', () => {
  test('DM-T07 subprocesso com exit 1 faz o runner falhar', () => {
    const saida = criarSaida();
    const status = executarMigrationsDeDeploy({
      env: { [VARIAVEL_DE_MIGRATION]: URL_VALIDA },
      executar: () => 1,
      log: saida.log,
      erro: saida.erro,
    });
    // O deploy precisa parar: o pre-deploy do Railway só bloqueia com exit != 0.
    assert.notEqual(status, 0);
  });

  test('DM-T08 subprocesso com exit 0 faz o runner devolver 0', () => {
    const saida = criarSaida();
    const status = executarMigrationsDeDeploy({
      env: { [VARIAVEL_DE_MIGRATION]: URL_VALIDA },
      executar: () => 0,
      log: saida.log,
      erro: saida.erro,
    });
    assert.equal(status, 0);
  });

  test('DM-T08b a conexão de migration substitui DATABASE_URL só no subprocesso', () => {
    let recebido = null;
    const env = {
      [VARIAVEL_DE_MIGRATION]: URL_VALIDA,
      DATABASE_URL: 'postgresql://runtime@pooler.exemplo.invalido:6543/app',
    };

    executarMigrationsDeDeploy({
      env,
      executar: (ambiente) => {
        recebido = ambiente;
        return 0;
      },
      log: () => {},
      erro: () => {},
    });

    assert.equal(recebido.DATABASE_URL, URL_VALIDA);
    // O ambiente do próprio runner não é mutado: a substituição é de fronteira.
    assert.equal(env.DATABASE_URL, 'postgresql://runtime@pooler.exemplo.invalido:6543/app');
  });

  test('DM-T08c variável ausente falha ANTES de executar qualquer coisa', () => {
    let chamou = false;
    const status = executarMigrationsDeDeploy({
      env: {},
      executar: () => {
        chamou = true;
        return 0;
      },
      log: () => {},
      erro: () => {},
    });

    assert.notEqual(status, 0);
    assert.equal(chamou, false, 'o runner não pode tentar migrar sem conexão declarada');
  });

  test('DM-T09 a saída NUNCA contém a credencial recebida', () => {
    // Vale para o caminho de sucesso, o de falha do subprocesso e os três de
    // validação: nenhum deles pode ecoar o valor.
    const cenarios = [
      { env: { [VARIAVEL_DE_MIGRATION]: URL_VALIDA }, executar: () => 0 },
      { env: { [VARIAVEL_DE_MIGRATION]: URL_VALIDA }, executar: () => 1 },
      { env: { [VARIAVEL_DE_MIGRATION]: `http://x:${SENHA_FIXTURE}@h:5432/d` }, executar: () => 0 },
      {
        env: {
          [VARIAVEL_DE_MIGRATION]: `postgresql://p:${SENHA_FIXTURE}@aws-0.pooler.supabase.com:6543/postgres`,
        },
        executar: () => 0,
      },
    ];

    for (const cenario of cenarios) {
      const saida = criarSaida();
      executarMigrationsDeDeploy({ ...cenario, log: saida.log, erro: saida.erro });
      const texto = saida.texto();
      assert.ok(!texto.includes(SENHA_FIXTURE), `credencial vazou na saída:\n${texto}`);
      assert.ok(!texto.includes('@'), `a saída expôs userinfo/host:\n${texto}`);
    }
  });

  test('DM-T10 o runner executa o primitive versionado, não migrate dev / db push', () => {
    const fonte = readFonte();
    const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/.*$/gm, '$1');

    assert.ok(codigo.includes('prisma:deploy'), 'o runner deve chamar o script prisma:deploy');
    for (const proibido of ['migrate dev', 'db push', 'migrate reset', 'db seed']) {
      assert.ok(!codigo.includes(proibido), `o runner não pode citar "${proibido}"`);
    }
  });
});

/** Lê a fonte do runner, para as asserções estruturais. */
function readFonte() {
  const aqui = dirname(fileURLToPath(import.meta.url));
  return readFileSync(join(aqui, '../../deploy/run-migrations.mjs'), 'utf8');
}

/*
 * Barreira do CONTRACT contra a pasta REAL `backend/prisma/migrations`, que tem
 * QUINZE migrations CONTRACT: a D-PROD-162, a D-PROD-183, a D-PROD-187, a
 * D-PROD-194, a D-PROD-195, a D-PROD-197, a D-PROD-200, a D-PROD-208, a D-PROD-209, a D-PROD-210, a D-PROD-211, a
 * D-PROD-216, a D-PROD-217, a D-PROD-249 e a D-PROD-259. Como `MIGRATION_CONTRACT_AUTORIZADO` tem um só valor, cada caso
 * simula no histórico as OUTRAS CONTRACT já concluídas quando quer provar o
 * comportamento de uma só — senão uma outra, pendente, recusaria por conta
 * própria e o caso passaria (ou quebraria) pelo motivo errado.
 */
const CONTRACT_162 = '20261110300000_patrimonio_simplifica';
const CONTRACT_183 = '20261113200000_tipo_tarefa_drop_colunas';
const CONTRACT_187 = '20261113500000_categoria_manejo_cadcategoria';
const CONTRACT_194 = '20261114100000_cadcurvaganho_mensal';
const CONTRACT_195 = '20261114200000_cadcategoria_curva_ganho';
const CONTRACT_196 = '20261114300000_tipo_atividade_defaults';
const CONTRACT_198 = '20261114500000_atividade_cabecalho';
const CONTRACT_208 = '20261116000000_mao_obra_parceiro';
const CONTRACT_209 = '20261116100000_funcionario_tipo_terceirizado';
/**
 * D-PROD-210 — a décima CONTRACT (base do consumo na Formulação). Os cenários das CONTRACT anteriores (B11…B21) são
 * de antes dela (e o B23, da D-PROD-211, de depois): `rodarBarreiraContract` a acrescenta como CONCLUÍDA a esses
 * históricos (como as POSTERIORES de cada um), salvo quando o histórico já a cita ou o cenário pede `sem210` (o B22,
 * que a testa, e os cenários do B23 em que ela pende junto).
 */
const CONTRACT_210 = '20261116200000_formulacao_base_consumo';
/** O histórico com a D-PROD-210 concluída (se ele ainda não a cita). */
const com210Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_210) ? h : [...h, concluida(CONTRACT_210)]);
/**
 * D-PROD-211 — a décima primeira CONTRACT (o abastecimento ligado à atividade), posterior à D-PROD-210. Os cenários
 * das CONTRACT anteriores a citam como CONCLUÍDA (posterior), como as POSTERIORES de cada um.
 */
const CONTRACT_211 = '20261116300000_abastecimento_atividade';
/**
 * D-PROD-216 — a décima segunda CONTRACT (aditiva: a Área ligada à Cultura), posterior a todas. Os cenários de antes
 * dela (B11…B23) a têm como CONCLUÍDA: `rodarBarreiraContract` a acrescenta ao histórico, salvo quando ele já a cita ou
 * o cenário pede `sem216` (o B24, que a testa).
 */
const CONTRACT_216 = '20261117000000_area_cultura';
/** O histórico com a D-PROD-216 concluída (se ele ainda não a cita). */
const com216Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_216) ? h : [...h, concluida(CONTRACT_216)]);
/**
 * D-PROD-217 — a décima terceira CONTRACT (o reforço: o apontamento do abastecimento é da atividade dele), posterior à
 * D-PROD-216 (a ordem de produção). Os cenários das CONTRACT anteriores (B11…B24) são de antes dela:
 * `rodarBarreiraContract` a acrescenta como CONCLUÍDA a esses históricos (como as POSTERIORES de cada um), salvo quando
 * o histórico já a cita ou o cenário pede `sem217` (o B25, que a testa, e os cenários em que ela pende junto).
 */
const CONTRACT_217 = '20261117100000_abastecimento_fk_apontamento_atividade';
/** O histórico com a D-PROD-217 concluída (se ele ainda não a cita). */
const com217Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_217) ? h : [...h, concluida(CONTRACT_217)]);
/**
 * D-PROD-249 — a décima quarta CONTRACT (as áreas da atividade), posterior à D-PROD-217. Os cenários das CONTRACT
 * anteriores (B11…B25) são de antes dela: `rodarBarreiraContract` a acrescenta como CONCLUÍDA, salvo quando o histórico
 * já a cita ou o cenário pede `sem249` (o B26, que a testa, e os cenários em que ela pende junto).
 */
const CONTRACT_249 = '20261118100000_atividade_areas';
/** O histórico com a D-PROD-249 concluída (se ele ainda não a cita). */
const com249Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_249) ? h : [...h, concluida(CONTRACT_249)]);
/**
 * D-PROD-259 — a décima quinta CONTRACT (os motivos das Entradas do Estoque), posterior à D-PROD-249. Os cenários das
 * CONTRACT anteriores (B11…B26) são de antes dela: `rodarBarreiraContract` a acrescenta como CONCLUÍDA, salvo quando o
 * histórico já a cita ou o cenário pede `sem259` (o B27, que a testa, e os cenários em que ela pende junto).
 */
const CONTRACT_259 = '20261119200000_estoque_entradas_motivos';
/** O histórico com a D-PROD-259 concluída (se ele ainda não a cita). */
const com259Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_259) ? h : [...h, concluida(CONTRACT_259)]);
/**
 * D-PROD-265 — a décima sexta CONTRACT (aditiva: a data de término do apontamento), posterior à D-PROD-259. Os cenários
 * das CONTRACT anteriores (B11…B27) são de antes dela: `rodarBarreiraContract` a acrescenta como CONCLUÍDA, salvo quando o
 * histórico já a cita ou o cenário pede `sem265` (o B28, que a testa, e os cenários em que ela pende junto).
 */
const CONTRACT_265 = '20261120200000_apontamento_data_termino';
/** O histórico com a D-PROD-265 concluída (se ele ainda não a cita). */
const com265Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_265) ? h : [...h, concluida(CONTRACT_265)]);
/**
 * D-PROD-282 — a décima sétima CONTRACT (aditiva: o controle de lote), posterior à D-PROD-265. Os cenários anteriores
 * (B11…B28) são de antes dela: `rodarBarreiraContract` a acrescenta como CONCLUÍDA, salvo com `sem279` (o B29).
 */
const CONTRACT_279 = '20261124200000_estoque_controle_lote';
/** O histórico com a D-PROD-282 concluída (se ele ainda não a cita). */
const com279Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_279) ? h : [...h, concluida(CONTRACT_279)]);
/**
 * D-PROD-288 — a décima oitava CONTRACT (as unidades de conversão do produto), posterior à D-PROD-282. Os cenários
 * anteriores (B11…B29) são de antes dela: `rodarBarreiraContract` a acrescenta como CONCLUÍDA, salvo com `sem284` (o B30).
 */
const CONTRACT_284 = '20261125200000_produto_unidades_conversao';
/** O histórico com a D-PROD-288 concluída (se ele ainda não a cita). */
const com284Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_284) ? h : [...h, concluida(CONTRACT_284)]);
/**
 * D-PROD-371 — a décima nona CONTRACT (o estoque na unidade do cadastro do produto: os 6 CHECKs de unidade mais largos),
 * posterior à D-PROD-288. Os cenários anteriores (B11…B30) são de antes dela: `rodarBarreiraContract` a acrescenta como
 * CONCLUÍDA, salvo com `sem371` (o B31).
 */
const CONTRACT_369 = '20261127200000_estoque_unidade_cadastro';
/** O histórico com a D-PROD-371 concluída (se ele ainda não a cita). */
const com369Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_369) ? h : [...h, concluida(CONTRACT_369)]);
/**
 * D-PROD-383 — a vigésima CONTRACT (o domínio das atividades sai: os 16 DROP TABLE e o vínculo em AbastecimentoBem),
 * posterior à D-PROD-371. Os cenários anteriores (B11…B31) são de antes dela: `rodarBarreiraContract` a acrescenta como
 * CONCLUÍDA, salvo com `sem383` (o B32).
 */
const CONTRACT_383 = '20261128100000_remover_atividades';
/** O histórico com a D-PROD-383 concluída (se ele ainda não a cita). */
const com383Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_383) ? h : [...h, concluida(CONTRACT_383)]);
/**
 * D-PROD-411 — a vigésima primeira CONTRACT (rebanho por pasto × categoria, etapa 3B-2: CADANIMAIS e limpeza do banco),
 * posterior à D-PROD-383. Os cenários anteriores (B11…B32) são de antes dela: `rodarBarreiraContract` a acrescenta como
 * CONCLUÍDA, salvo com `sem411` (o B33).
 */
const CONTRACT_411 = '20261203100000_rebanho_cadanimais_contract';
/** O histórico com a D-PROD-411 concluída (se ele ainda não a cita). */
const com411Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_411) ? h : [...h, concluida(CONTRACT_411)]);
/**
 * D-PROD-413 — a vigésima segunda CONTRACT (rebanho por pasto × categoria, etapa 3C: sai a fazenda sem ledger e o saldo e
 * o nome do cabeçalho da entrada), posterior à D-PROD-411. Os cenários anteriores (B11…B33) são de antes dela:
 * `rodarBarreiraContract` a acrescenta como CONCLUÍDA, salvo com `sem412` (o B34).
 */
const CONTRACT_412 = '20261204100000_rebanho_cadanimais_cabecalho_contract';
/** O histórico com a D-PROD-413 concluída (se ele ainda não a cita). */
const com412Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_412) ? h : [...h, concluida(CONTRACT_412)]);
/**
 * D-PROD-415 — a vigésima terceira CONTRACT (rebanho, etapa 3D: os nomes do plano nas colunas da entrada de animais),
 * posterior à D-PROD-413. Os cenários anteriores (B11…B34) são de antes dela: `rodarBarreiraContract` a acrescenta como
 * CONCLUÍDA, salvo com `sem415` (o B35).
 */
const CONTRACT_415 = '20261205100000_rebanho_cadanimais_renomes_contract';
/** O histórico com a D-PROD-415 concluída (se ele ainda não a cita). */
const com415Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_415) ? h : [...h, concluida(CONTRACT_415)]);
/**
 * D-PROD-442 — a vigésima quarta CONTRACT (cocho, fatia 5b: sai a coluna "acesso" da leitura de cocho), posterior à
 * D-PROD-415. Os cenários anteriores (B11…B35) são de antes dela: `rodarBarreiraContract` a acrescenta como CONCLUÍDA,
 * salvo com `sem442` (o B36).
 */
const CONTRACT_442 = '20261209100000_leitura_cocho_acesso_contract';
/** O histórico com a D-PROD-442 concluída (se ele ainda não a cita). */
const com442Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_442) ? h : [...h, concluida(CONTRACT_442)]);
/**
 * D-PROD-531 — a vigésima quinta CONTRACT (o lançamento avulso de atividade: etapa e quantidade anuláveis, pasto e tipo,
 * FKs e o CHECK), posterior à D-PROD-442. Os cenários anteriores (B11…B36) são de antes dela: `rodarBarreiraContract` a
 * acrescenta como CONCLUÍDA, salvo com `sem531` (o B37).
 */
const CONTRACT_531 = '20261219100000_atividades_avulsa';
/** O histórico com a D-PROD-531 concluída (se ele ainda não a cita). */
const com531Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_531) ? h : [...h, concluida(CONTRACT_531)]);
/**
 * D-PROD-552 — a vigésima sexta CONTRACT (o custo unitário do estoque com 8 casas: só alarga DECIMAL(14,4) para
 * DECIMAL(18,8)), posterior à D-PROD-531. Os cenários anteriores (B11…B37) são de antes dela: `rodarBarreiraContract` a
 * acrescenta como CONCLUÍDA, salvo com `sem552` (o B38).
 */
const CONTRACT_552 = '20261220100000_estoque_custo_oito_casas';
/** O histórico com a D-PROD-552 concluída (se ele ainda não a cita). */
const com552Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_552) ? h : [...h, concluida(CONTRACT_552)]);
/**
 * D-PROD-560 — a vigésima sétima CONTRACT (o lançamento "Sem áreas" num centro de custo e a máquina sem horas: aditiva),
 * posterior à D-PROD-552. Os cenários anteriores (B11…B38) são de antes dela: `rodarBarreiraContract` a acrescenta como
 * CONCLUÍDA, salvo com `sem560` (o B39).
 */
const CONTRACT_560 = '20261221100000_atividades_sem_areas';
/** O histórico com a D-PROD-560 concluída (se ele ainda não a cita). */
const com560Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_560) ? h : [...h, concluida(CONTRACT_560)]);
/**
 * D-PROD-574 — a vigésima oitava CONTRACT (o mesmo produto no mesmo depósito em várias linhas: saem os 2 índices únicos
 * do par da entrada e da saída, só afrouxa), posterior à D-PROD-560. Os cenários anteriores (B11…B39) são de antes dela:
 * `rodarBarreiraContract` a acrescenta como CONCLUÍDA, salvo com `sem574` (o B40).
 */
const CONTRACT_574 = '20261223100000_estoque_linhas_repetidas';
/** O histórico com a D-PROD-574 concluída (se ele ainda não a cita). */
const com574Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_574) ? h : [...h, concluida(CONTRACT_574)]);
/**
 * D-PROD-608 — a vigésima nona CONTRACT (as máquinas do serviço: 7 colunas anuláveis, 3 FKs e 1 CHECK no apontamento e
 * na máquina, aditiva; as 4 tabelas novas no resto), posterior à D-PROD-574. Os cenários anteriores (B11…B40) são de
 * antes dela: `rodarBarreiraContract` a acrescenta como CONCLUÍDA, salvo com `sem608` (o B41).
 */
const CONTRACT_608 = '20261229100000_maquinas_do_servico';
/** O histórico com a D-PROD-608 concluída (se ele ainda não a cita). */
const com608Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_608) ? h : [...h, concluida(CONTRACT_608)]);
/**
 * D-PROD-679 — a trigésima CONTRACT (os custos de máquina com 4 casas: só alarga DECIMAL(14,2) para DECIMAL(16,4) em
 * "DiarioMaquina".custo e em "ManutencaoBem".valor_mao_de_obra e valor_terceiro), posterior à D-PROD-608. Os cenários
 * anteriores (B11…B41) são de antes dela: `rodarBarreiraContract` a acrescenta como CONCLUÍDA, salvo com `sem679` (o B42).
 */
const CONTRACT_679 = '20270107100000_custos_maquina_quatro_casas';
/** O histórico com a D-PROD-679 concluída (se ele ainda não a cita). */
const com679Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_679) ? h : [...h, concluida(CONTRACT_679)]);
/**
 * D-PROD-703 — a trigésima primeira CONTRACT (a trilha só de acréscimo: o bloco pinado das permissões; as colunas e os índices vão
 * no resto), posterior à D-PROD-679. Os cenários anteriores (B11…B42) são de antes dela: `rodarBarreiraContract` a
 * acrescenta como CONCLUÍDA, salvo com `sem703` (o B43).
 */
const CONTRACT_703 = '20270107110000_rastreabilidade_e_indices';
/** O histórico com a D-PROD-703 concluída (se ele ainda não a cita). */
const com703Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_703) ? h : [...h, concluida(CONTRACT_703)]);
/** D-PROD-760 — a trigésima segunda CONTRACT (o abastecimento único): concluída nos blocos anteriores, salvo com `sem760` (o B44). */
const CONTRACT_760 = '20270109100000_abastecimento_unico';
/** O histórico com a D-PROD-760 concluída (se ele ainda não a cita). */
const com760Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_760) ? h : [...h, concluida(CONTRACT_760)]);
/**
 * D-PROD-731 — a trigésima terceira CONTRACT (as automações com condição: 14 colunas e 3 CHECKs em 2 tabelas antigas; as 6 tabelas
 * novas vão no resto), posterior à D-PROD-760. Os cenários anteriores (B11…B44) são de antes dela: `rodarBarreiraContract` a
 * acrescenta como CONCLUÍDA, salvo com `sem731` (o B45).
 */
const CONTRACT_731 = '20270125100000_automacoes_com_condicao';
/** O histórico com a D-PROD-731 concluída (se ele ainda não a cita). */
const com731Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_731) ? h : [...h, concluida(CONTRACT_731)]);
/** D-PROD-818 — a trigésima quarta CONTRACT (PDF e planilha num campo do MAK Studio): concluída nos blocos anteriores, salvo com `sem818` (o B46). */
const CONTRACT_818 = '20270204120000_studio_documentos';
/** O histórico com a D-PROD-818 concluída (se ele ainda não a cita). */
const com818Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_818) ? h : [...h, concluida(CONTRACT_818)]);
/** D-PROD-869 — a trigésima quinta CONTRACT (o efeito de verdade marcado no MAK Studio): concluída nos blocos anteriores, salvo com `sem869` (o B47). */
const CONTRACT_869 = '20270204130000_studio_efeito_real';
/** O histórico com a D-PROD-869 concluída (se ele ainda não a cita). */
const com869Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_869) ? h : [...h, concluida(CONTRACT_869)]);
/** D-PROD-870 — a trigésima sexta CONTRACT (o usuário responsável pela manutenção): concluída nos blocos anteriores, salvo com `sem870` (o B48). */
const CONTRACT_870 = '20270204140000_manutencao_responsavel';
/** O histórico com a D-PROD-870 concluída (se ele ainda não a cita). */
const com870Concluida = (h) => (h.some((l) => l.migration_name === CONTRACT_870) ? h : [...h, concluida(CONTRACT_870)]);
const ALVO_REMOTO = `postgresql://ops:${SENHA_FIXTURE}@db.exemplo.invalido:5432/postgres`;
const ALVO_LOCAL = 'postgresql://postgres@localhost:5432/maike_ci';
const concluida = (n, extra = {}) => ({ migration_name: n, checksum: 'x', finished_at: new Date(), rolled_back_at: null, ...extra });
const rodarBarreiraContract = async (env, lerHistorico, { sem210 = false, sem216 = false, sem217 = false, sem249 = false, sem259 = false, sem265 = false, sem279 = false, sem284 = false, sem371 = false, sem383 = false, sem411 = false, sem412 = false, sem415 = false, sem442 = false, sem531 = false, sem552 = false, sem560 = false, sem574 = false, sem608 = false, sem679 = false, sem703 = false, sem760 = false, sem731 = false, sem818 = false, sem869 = false, sem870 = false } = {}) => {
  const saida = criarSaida();
  let leu = 0;
  const pode = await exigirContractAutorizado({
    env,
    urlMigracao: env[VARIAVEL_DE_MIGRATION],
    lerHistorico: async (url) => {
      leu++;
      assert.equal(url, env[VARIAVEL_DE_MIGRATION]);
      const hBase870 = await lerHistorico();
      const hBase869 = sem870 ? hBase870 : com870Concluida(hBase870);
      const hBase818 = sem869 ? hBase869 : com869Concluida(hBase869);
      const hBaseH = sem818 ? hBase818 : com818Concluida(hBase818);
      const hBaseI = sem731 ? hBaseH : com731Concluida(hBaseH);
      const hBaseJ = sem760 ? hBaseI : com760Concluida(hBaseI);
      const hBaseK = sem703 ? hBaseJ : com703Concluida(hBaseJ);
      const hBaseL = sem679 ? hBaseK : com679Concluida(hBaseK);
      const hBaseM = sem608 ? hBaseL : com608Concluida(hBaseL);
      const hBaseN = sem574 ? hBaseM : com574Concluida(hBaseM);
      const hBaseO = sem560 ? hBaseN : com560Concluida(hBaseN);
      const hBaseP = sem552 ? hBaseO : com552Concluida(hBaseO);
      const hBaseQ = sem531 ? hBaseP : com531Concluida(hBaseP);
      const hBaseR = sem442 ? hBaseQ : com442Concluida(hBaseQ);
      const hBase0 = sem415 ? hBaseR : com415Concluida(hBaseR);
      const hBase = sem412 ? hBase0 : com412Concluida(hBase0);
      const hBruto = sem411 ? hBase : com411Concluida(hBase);
      const hW = sem383 ? hBruto : com383Concluida(hBruto);
      const hX = sem371 ? hW : com369Concluida(hW);
      const hY = sem284 ? hX : com284Concluida(hX);
      const hZ = sem279 ? hY : com279Concluida(hY);
      const hA = sem265 ? hZ : com265Concluida(hZ);
      const h0 = sem259 ? hA : com259Concluida(hA);
      const hh = sem249 ? h0 : com249Concluida(h0);
      const h1 = sem217 ? hh : com217Concluida(hh);
      const h = sem216 ? h1 : com216Concluida(h1);
      return sem210 ? h : com210Concluida(h);
    },
    erro: saida.erro,
    log: saida.log,
  });
  return { pode, leu, texto: saida.texto() };
};

describe('B11 (D-PROD-162) — o runner oficial não aplica um CONTRACT pendente sem autorização', () => {
  const NOME_C = CONTRACT_162;
  const REMOTO = ALVO_REMOTO;
  const LOCAL = ALVO_LOCAL;
  const rodar = rodarBarreiraContract;
  // A D-PROD-183, a D-PROD-187, a D-PROD-194, a D-PROD-195, a D-PROD-197 e a D-PROD-200 concluídas isolam a D-PROD-162 como a única CONTRACT pendente.
  const OUTRAS_CONCLUIDAS = () => [concluida(CONTRACT_183), concluida(CONTRACT_187), concluida(CONTRACT_194), concluida(CONTRACT_195), concluida(CONTRACT_196), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)];

  test('B11-1 alvo remoto com o CONTRACT pendente e SEM a variável → recusa com código estável, sem URL', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-999', 'd-prod-162']) {
      const env = { [VARIAVEL_DE_MIGRATION]: REMOTO, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const r = await rodar(env, () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos'), ...OUTRAS_CONCLUIDAS()]);
      assert.equal(r.pode, false, String(autorizado));
      assert.equal(r.leu, 1);
      assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/);
      assert.match(r.texto, new RegExp(NOME_C));
      assert.match(r.texto, /Nenhuma migration foi executada/);
      for (const outra of [CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_211]) {
        assert.ok(!r.texto.includes(outra), `a recusa é pela D-PROD-162, não pela ${outra}:\n${r.texto}`);
      }
      assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
    }
    assert.equal(CODIGOS_DEPLOY_MIGRATION.CONTRACT_NAO_AUTORIZADO, 'DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED');
  });

  test('B11-2 falha aberta ou revertida no histórico continua pendente; histórico ilegível → falha fechada', async () => {
    const env = { [VARIAVEL_DE_MIGRATION]: REMOTO };
    const aberta = await rodar(env, () => [concluida(NOME_C, { finished_at: null }), ...OUTRAS_CONCLUIDAS()]);
    assert.equal(aberta.pode, false);
    assert.match(aberta.texto, new RegExp(`${NOME_C} \\(D-PROD-162\\)`));
    const revertida = await rodar(env, () => [concluida(NOME_C, { rolled_back_at: new Date() }), ...OUTRAS_CONCLUIDAS()]);
    assert.equal(revertida.pode, false);
    assert.match(revertida.texto, new RegExp(`${NOME_C} \\(D-PROD-162\\)`));
    const ilegivel = await rodar(env, () => {
      throw Object.assign(new Error(`Can't reach database server at db.exemplo.invalido user ops:${SENHA_FIXTURE}`), { code: 'P1001' });
    });
    assert.equal(ilegivel.pode, false);
    assert.match(ilegivel.texto, /DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED/);
    assert.match(ilegivel.texto, /P1001/);
    assert.ok(!ilegivel.texto.includes(SENHA_FIXTURE) && !ilegivel.texto.includes('exemplo.invalido'), ilegivel.texto);
  });

  test('B11-3 com MIGRATION_CONTRACT_AUTORIZADO = decisão exata → segue', async () => {
    const r = await rodar({ [VARIAVEL_DE_MIGRATION]: REMOTO, MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-162' }, () => [...OUTRAS_CONCLUIDAS()]);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.match(r.texto, new RegExp(`CONTRACT autorizado: ${NOME_C} \\(D-PROD-162\\)`));
  });

  test('B11-4 CONTRACT já concluído no alvo → segue sem a variável (as releases seguintes não mudam)', async () => {
    const r = await rodar({ [VARIAVEL_DE_MIGRATION]: REMOTO }, () => [concluida(NOME_C, { rolled_back_at: new Date() }), concluida(NOME_C), ...OUTRAS_CONCLUIDAS()]);
    assert.equal(r.pode, true);
  });

  test('B11-5 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico (CI e dev livres); com a conferência exigida → recusa', async () => {
    const livre = await rodar({ [VARIAVEL_DE_MIGRATION]: LOCAL }, () => []);
    assert.equal(livre.pode, true);
    assert.equal(livre.leu, 0);
    const exigida = await rodar({ [VARIAVEL_DE_MIGRATION]: LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, () => [...OUTRAS_CONCLUIDAS()]);
    assert.equal(exigida.pode, false);
    assert.equal(exigida.leu, 1);
    assert.match(exigida.texto, new RegExp(`${NOME_C} \\(D-PROD-162\\)`));
  });

  test('B11-6 exigirAlvoConferido chama a barreira do CONTRACT DEPOIS do alvo conferido (alvo reprovado nem lê o histórico)', async () => {
    const SID = '7692130048193495360';
    const env = { [VARIAVEL_DE_MIGRATION]: REMOTO, MIGRATION_EXPECTED_SYSTEM_IDENTIFIER: SID };
    let leu = 0;
    const lerHistorico = async () => (leu++, com870Concluida(com869Concluida(com818Concluida(com731Concluida(com760Concluida(com703Concluida(com679Concluida(com608Concluida(com574Concluida(com560Concluida(com552Concluida(com531Concluida(com442Concluida(com415Concluida(com412Concluida(com411Concluida(com383Concluida(com369Concluida(com284Concluida(com279Concluida(com265Concluida(com259Concluida(com249Concluida(com217Concluida(com216Concluida(com210Concluida([...OUTRAS_CONCLUIDAS()])))))))))))))))))))))))))));
    const silencio = { log: () => {}, erro: () => {}, resolverRuntime: async () => REMOTO, lerHistorico };
    assert.equal(await exigirAlvoConferido({ env, conferir: async () => ({ ok: false, falhas: ['x'], resumo: '' }), ...silencio }), false);
    assert.equal(leu, 0);
    assert.equal(await exigirAlvoConferido({ env, conferir: async () => ({ ok: true, falhas: [], resumo: '' }), ...silencio }), false);
    assert.equal(leu, 1);
    assert.equal(await exigirAlvoConferido({ env: { ...env, MIGRATION_CONTRACT_AUTORIZADO: 'D-PROD-162' }, conferir: async () => ({ ok: true, falhas: [], resumo: '' }), ...silencio }), true);
  });

  test('B11-7 a única fonte de MIGRATION_CONTRACT_AUTORIZADO no repositório é o premerge (o release-migrate.yml não a define)', () => {
    const wf = readFileSync('.github/workflows/release-migrate.yml', 'utf8');
    assert.ok(!wf.includes('MIGRATION_CONTRACT_AUTORIZADO'));
  });
});

describe('B14 (D-PROD-183) — o DROP COLUMN de TipoTarefa só passa pelo runner com a própria decisão, e nunca junto da D-PROD-162', () => {
  const D183 = `${CONTRACT_183} (D-PROD-183)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  // A D-PROD-187, a D-PROD-194, a D-PROD-195, a D-PROD-197 e a D-PROD-200 (posteriores) concluídas nos históricos simulados: aqui só a 162 e a 183 estão em jogo.
  const POSTERIORES_CONCLUIDAS = () => [concluida(CONTRACT_187), concluida(CONTRACT_194), concluida(CONTRACT_195), concluida(CONTRACT_196), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)];
  const POSTERIORES = [CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_211];
  // Como em produção antes da D-PROD-183: a D-PROD-162 já está concluída; a D-PROD-183 é a única CONTRACT pendente.
  const D162_CONCLUIDA = () => concluida(CONTRACT_162);
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B14-1 D-PROD-162 concluída e D-PROD-183 pendente no alvo remoto, sem a decisão exata → recusa citando a D-PROD-183', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-162', 'd-prod-183']) {
      const r = await rodarBarreiraContract(remoto(autorizado), () => [D162_CONCLUIDA(), ...POSTERIORES_CONCLUIDAS()]);
      assertRecusa(r, D183, String(autorizado));
      assert.ok(!r.texto.includes(CONTRACT_162), `a D-PROD-162 já concluída não pode ser citada:\n${r.texto}`);
      assert.ok(POSTERIORES.every((n) => !r.texto.includes(n)), `as posteriores já concluídas não podem ser citadas:\n${r.texto}`);
    }
  });

  test('B14-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-183 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-183'), () => [D162_CONCLUIDA(), ...POSTERIORES_CONCLUIDAS()]);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D183}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU') && !r.texto.includes(CONTRACT_162), r.texto);
    assert.ok(POSTERIORES.every((n) => !r.texto.includes(n)), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B14-3 as DUAS CONTRACT pendentes → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    // Só as posteriores (D-PROD-187, D-PROD-194, D-PROD-195, D-PROD-197 e D-PROD-200) concluídas: a D-PROD-162 e a D-PROD-183 ficam pendentes juntas.
    const nenhumaContractConcluida = () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos'), ...POSTERIORES_CONCLUIDAS()];
    const com162 = await rodarBarreiraContract(remoto('D-PROD-162'), nenhumaContractConcluida);
    assertRecusa(com162, D183, 'D-PROD-162');
    assert.ok(!com162.texto.includes(D162), `a D-PROD-162 autorizada não é a que falta:\n${com162.texto}`);
    const com183 = await rodarBarreiraContract(remoto('D-PROD-183'), nenhumaContractConcluida);
    assertRecusa(com183, D162, 'D-PROD-183');
    assert.ok(!com183.texto.includes(D183), `a D-PROD-183 autorizada não é a que falta:\n${com183.texto}`);
    // Sem a variável, as duas aparecem.
    const sem = await rodarBarreiraContract(remoto(undefined), nenhumaContractConcluida);
    assertRecusa(sem, D162, 'sem variável');
    assert.ok(sem.texto.includes(D183), sem.texto);
    // Valor composto (a tentativa mais provável de autorizar as duas de uma vez) não autoriza nenhuma.
    for (const composto of ['D-PROD-162,D-PROD-183', 'D-PROD-162 D-PROD-183', ' D-PROD-183 ']) {
      const r = await rodarBarreiraContract(remoto(composto), nenhumaContractConcluida);
      assertRecusa(r, D162, composto);
      assert.ok(r.texto.includes(D183), `${composto}: a D-PROD-183 também fica sem autorização\n${r.texto}`);
    }
  });

  test('B14-4 D-PROD-183 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_183, { finished_at: null })],
      ['revertida', concluida(CONTRACT_183, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [D162_CONCLUIDA(), ...POSTERIORES_CONCLUIDAS(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D183, rotulo);
      // Pendente, e não concluída: com a decisão exata, a barreira anuncia a autorização.
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-183'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D183}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B14-5 as duas CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    for (const historico of [
      () => [D162_CONCLUIDA(), concluida(CONTRACT_183), ...POSTERIORES_CONCLUIDAS()],
      () => [D162_CONCLUIDA(), concluida(CONTRACT_183, { rolled_back_at: new Date() }), concluida(CONTRACT_183), ...POSTERIORES_CONCLUIDAS()],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B14-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-183 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-162']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => []);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract(
      { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' },
      () => [D162_CONCLUIDA(), ...POSTERIORES_CONCLUIDAS()]
    );
    assertRecusa(exigida, D183, 'conferência exigida');
  });
});

describe('B16 (D-PROD-187) — CategoriaManejo → CADCATEGORIA só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D187 = `${CONTRACT_187} (D-PROD-187)`;
  const D183 = `${CONTRACT_183} (D-PROD-183)`;
  // Como em produção antes da D-PROD-187: a D-PROD-162 e a D-PROD-183 já estão concluídas; a D-PROD-194, a D-PROD-195, a
  // D-PROD-197 e a D-PROD-200 (posteriores) concluídas nos históricos simulados isolam a D-PROD-187 como a única CONTRACT pendente.
  const PRODUCAO = () => [concluida(CONTRACT_162), concluida(CONTRACT_183), concluida(CONTRACT_194), concluida(CONTRACT_195), concluida(CONTRACT_196), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)];
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B16-1 D-PROD-162 e D-PROD-183 concluídas e D-PROD-187 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-187', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-183', 'D-PROD-162', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200', 'd-prod-187', ' D-PROD-187 ']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO);
      assertRecusa(r, D187, String(autorizado));
      assert.ok(
        !r.texto.includes(CONTRACT_162) && !r.texto.includes(CONTRACT_183) && !r.texto.includes(CONTRACT_194) && !r.texto.includes(CONTRACT_195) && !r.texto.includes(CONTRACT_196) && !r.texto.includes(CONTRACT_198),
        `as concluídas não podem ser citadas:\n${r.texto}`
      );
    }
  });

  test('B16-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-187 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-187'), PRODUCAO);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D187}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU'), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B16-3 D-PROD-183 e D-PROD-187 pendentes → recusa com qualquer decisão (nunca duas CONTRACT de uma vez)', async () => {
    // A D-PROD-194, a D-PROD-195, a D-PROD-197 e a D-PROD-200 (posteriores) concluídas: só a 183 e a 187 ficam pendentes juntas.
    const so162 = () => [concluida(CONTRACT_162), concluida(CONTRACT_194), concluida(CONTRACT_195), concluida(CONTRACT_196), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)];
    const com183 = await rodarBarreiraContract(remoto('D-PROD-183'), so162);
    assertRecusa(com183, D187, 'D-PROD-183');
    assert.ok(!com183.texto.includes(D183), `a D-PROD-183 autorizada não é a que falta:\n${com183.texto}`);
    const com187 = await rodarBarreiraContract(remoto('D-PROD-187'), so162);
    assertRecusa(com187, D183, 'D-PROD-187');
    assert.ok(!com187.texto.includes(D187), `a D-PROD-187 autorizada não é a que falta:\n${com187.texto}`);
    for (const composto of ['D-PROD-183,D-PROD-187', 'D-PROD-183 D-PROD-187']) {
      const r = await rodarBarreiraContract(remoto(composto), so162);
      assertRecusa(r, D183, composto);
      assert.ok(r.texto.includes(D187), `${composto}: a D-PROD-187 também fica sem autorização\n${r.texto}`);
    }
  });

  test('B16-4 D-PROD-187 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_187, { finished_at: null })],
      ['revertida', concluida(CONTRACT_187, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...PRODUCAO(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D187, rotulo);
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-187'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D187}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B16-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_187)]);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
  });

  test('B16-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-187 pendente', async () => {
    const livre = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL }, () => []);
    assert.equal(livre.pode, true);
    assert.equal(livre.leu, 0);
    const exigida = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, PRODUCAO);
    assertRecusa(exigida, D187, 'conferência exigida');
  });
});

describe('B15 (D-PROD-194) — o DROP TABLE da CADCURVAGANHO por estação só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D194 = `${CONTRACT_194} (D-PROD-194)`;
  const D187 = `${CONTRACT_187} (D-PROD-187)`;
  const D183 = `${CONTRACT_183} (D-PROD-183)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  // Como em produção antes da D-PROD-194: a D-PROD-162, a D-PROD-183 e a D-PROD-187 já estão concluídas; a D-PROD-195, a
  // D-PROD-197 e a D-PROD-200 (posteriores) concluídas nos históricos simulados isolam a D-PROD-194 como a única CONTRACT pendente.
  const POSTERIORES_CONCLUIDAS = () => [concluida(CONTRACT_195), concluida(CONTRACT_196), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)];
  const ANTIGAS_CONCLUIDAS = () => [concluida(CONTRACT_162), concluida(CONTRACT_183), concluida(CONTRACT_187), ...POSTERIORES_CONCLUIDAS()];
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B15-1 D-PROD-162, D-PROD-183 e D-PROD-187 concluídas e D-PROD-194 pendente no alvo remoto, sem a decisão exata → recusa citando a D-PROD-194', async () => {
    // 'D-PROD-190' e 'D-PROD-191' são os números antigos desta decisão (hoje da PR #269, Apontamento de Atividade, e da
    // PR #271, ícones de lote): não autorizam a curva mensal.
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-190', 'D-PROD-191', 'd-prod-194', ' D-PROD-194 ', 'D-PROD-19']) {
      const r = await rodarBarreiraContract(remoto(autorizado), ANTIGAS_CONCLUIDAS);
      assertRecusa(r, D194, String(autorizado));
      assert.ok(
        !r.texto.includes(CONTRACT_162) && !r.texto.includes(CONTRACT_183) && !r.texto.includes(CONTRACT_187) && !r.texto.includes(CONTRACT_195) && !r.texto.includes(CONTRACT_196) && !r.texto.includes(CONTRACT_198),
        `as CONTRACT já concluídas não podem ser citadas:\n${r.texto}`
      );
    }
  });

  test('B15-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-194 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-194'), ANTIGAS_CONCLUIDAS);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D194}`), r.texto);
    assert.ok(
      !r.texto.includes('FALHOU') && !r.texto.includes(CONTRACT_162) && !r.texto.includes(CONTRACT_183) && !r.texto.includes(CONTRACT_187) && !r.texto.includes(CONTRACT_195) && !r.texto.includes(CONTRACT_196) && !r.texto.includes(CONTRACT_198),
      r.texto
    );
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B15-3 D-PROD-194 pendente junto de outra CONTRACT → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    const cenarios = [
      // [rótulo, histórico, a outra pendente] — a D-PROD-195, a D-PROD-197 e a D-PROD-200 (posteriores) concluídas, salvo em "as dez pendentes".
      ['D-PROD-187 também pendente', () => [concluida(CONTRACT_162), concluida(CONTRACT_183), ...POSTERIORES_CONCLUIDAS()], D187],
      ['D-PROD-183 também pendente', () => [concluida(CONTRACT_162), concluida(CONTRACT_187), ...POSTERIORES_CONCLUIDAS()], D183],
      ['D-PROD-162 também pendente', () => [concluida(CONTRACT_183), concluida(CONTRACT_187), ...POSTERIORES_CONCLUIDAS()], D162],
      ['as dez pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D162],
    ];
    for (const [rotulo, historico, outra] of cenarios) {
      const com194 = await rodarBarreiraContract(remoto('D-PROD-194'), historico);
      assertRecusa(com194, outra, `${rotulo} / D-PROD-194`);
      assert.ok(!com194.texto.includes(D194), `${rotulo}: a D-PROD-194 autorizada não é a que falta:\n${com194.texto}`);
      for (const decisao of ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-190', 'D-PROD-191']) {
        const r = await rodarBarreiraContract(remoto(decisao), historico);
        assertRecusa(r, D194, `${rotulo} / ${decisao}`);
      }
      // Sem a variável, a D-PROD-194 e a outra aparecem.
      const sem = await rodarBarreiraContract(remoto(undefined), historico);
      assertRecusa(sem, D194, `${rotulo} / sem variável`);
      assert.ok(sem.texto.includes(outra), `${rotulo}: ${sem.texto}`);
      // Valor composto não autoriza nenhuma.
      for (const composto of [
        'D-PROD-162,D-PROD-183,D-PROD-187,D-PROD-194',
        'D-PROD-162,D-PROD-183,D-PROD-194',
        'D-PROD-187,D-PROD-194',
        'D-PROD-183,D-PROD-194',
        'D-PROD-162 D-PROD-194',
      ]) {
        const r = await rodarBarreiraContract(remoto(composto), historico);
        assertRecusa(r, D194, `${rotulo} / ${composto}`);
        assert.ok(r.texto.includes(outra), `${rotulo} / ${composto}: a outra também fica sem autorização\n${r.texto}`);
      }
    }
  });

  test('B15-4 D-PROD-194 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_194, { finished_at: null })],
      ['revertida', concluida(CONTRACT_194, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...ANTIGAS_CONCLUIDAS(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D194, rotulo);
      // Pendente, e não concluída: com a decisão exata, a barreira anuncia a autorização.
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-194'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D194}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B15-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    for (const historico of [
      () => [...ANTIGAS_CONCLUIDAS(), concluida(CONTRACT_194)],
      () => [...ANTIGAS_CONCLUIDAS(), concluida(CONTRACT_194, { rolled_back_at: new Date() }), concluida(CONTRACT_194)],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B15-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-194 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-183', 'D-PROD-187']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => []);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract(
      { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' },
      ANTIGAS_CONCLUIDAS
    );
    assertRecusa(exigida, D194, 'conferência exigida');
  });
});

describe('B17 (D-PROD-195) — a curva de ganho obrigatória na Categoria de Manejo só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D195 = `${CONTRACT_195} (D-PROD-195)`;
  const D194 = `${CONTRACT_194} (D-PROD-194)`;
  const D187 = `${CONTRACT_187} (D-PROD-187)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  const D196 = `${CONTRACT_196} (D-PROD-197)`;
  // Como em produção antes da D-PROD-195: as quatro CONTRACT anteriores (D-PROD-162, D-PROD-183, D-PROD-187 e D-PROD-194)
  // já estão concluídas; a D-PROD-197 e a D-PROD-200 (posteriores) concluídas nos históricos simulados isolam a D-PROD-195
  // como a única CONTRACT pendente.
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194];
  const CONCLUIDAS = [...ANTERIORES, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_211];
  const PRODUCAO = () => CONCLUIDAS.map((n) => concluida(n));
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B17-1 as quatro anteriores concluídas e D-PROD-195 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-195', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-197', 'D-PROD-200', 'd-prod-195', ' D-PROD-195 ', 'D-PROD-19', 'D-PROD-1950']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO);
      assertRecusa(r, D195, String(autorizado));
      assert.ok(CONCLUIDAS.every((n) => !r.texto.includes(n)), `as CONTRACT já concluídas não podem ser citadas:\n${r.texto}`);
    }
  });

  test('B17-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-195 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-195'), PRODUCAO);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D195}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU') && CONCLUIDAS.every((n) => !r.texto.includes(n)), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B17-3 D-PROD-195 pendente junto de outra CONTRACT → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    const cenarios = [
      // [rótulo, histórico, a outra pendente] — a D-PROD-197 e a D-PROD-200 (posteriores) concluídas, salvo quando uma
      // delas é a outra pendente e em "as dez pendentes".
      ['D-PROD-197 também pendente', () => [...ANTERIORES, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_211].map((n) => concluida(n)), D196],
      ['D-PROD-200 também pendente', () => [...ANTERIORES, CONTRACT_196, CONTRACT_208, CONTRACT_209, CONTRACT_211].map((n) => concluida(n)), `${CONTRACT_198} (D-PROD-200)`],
      ['D-PROD-194 também pendente', () => [concluida(CONTRACT_162), concluida(CONTRACT_183), concluida(CONTRACT_187), concluida(CONTRACT_196), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)], D194],
      ['D-PROD-187 também pendente', () => [concluida(CONTRACT_162), concluida(CONTRACT_183), concluida(CONTRACT_194), concluida(CONTRACT_196), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)], D187],
      ['as dez pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D162],
    ];
    for (const [rotulo, historico, outra] of cenarios) {
      const com195 = await rodarBarreiraContract(remoto('D-PROD-195'), historico);
      assertRecusa(com195, outra, `${rotulo} / D-PROD-195`);
      assert.ok(!com195.texto.includes(D195), `${rotulo}: a D-PROD-195 autorizada não é a que falta:\n${com195.texto}`);
      for (const decisao of ['D-PROD-162', 'D-PROD-187', 'D-PROD-194', 'D-PROD-197']) {
        assertRecusa(await rodarBarreiraContract(remoto(decisao), historico), D195, `${rotulo} / ${decisao}`);
      }
      const sem = await rodarBarreiraContract(remoto(undefined), historico);
      assertRecusa(sem, D195, `${rotulo} / sem variável`);
      assert.ok(sem.texto.includes(outra), `${rotulo}: ${sem.texto}`);
      // Valor composto não autoriza nenhuma.
      for (const composto of ['D-PROD-194,D-PROD-195', 'D-PROD-187 D-PROD-195', 'D-PROD-195,D-PROD-197', 'D-PROD-162,D-PROD-183,D-PROD-187,D-PROD-194,D-PROD-195', 'D-PROD-162,D-PROD-183,D-PROD-187,D-PROD-194,D-PROD-195,D-PROD-197']) {
        const r = await rodarBarreiraContract(remoto(composto), historico);
        assertRecusa(r, D195, `${rotulo} / ${composto}`);
        assert.ok(r.texto.includes(outra), `${rotulo} / ${composto}: a outra também fica sem autorização\n${r.texto}`);
      }
    }
  });

  test('B17-4 D-PROD-195 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_195, { finished_at: null })],
      ['revertida', concluida(CONTRACT_195, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...PRODUCAO(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D195, rotulo);
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-195'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D195}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B17-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização (as releases seguintes não mudam)', async () => {
    for (const historico of [
      () => [...PRODUCAO(), concluida(CONTRACT_195)],
      () => [...PRODUCAO(), concluida(CONTRACT_195, { rolled_back_at: new Date() }), concluida(CONTRACT_195)],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B17-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-195 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-194']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => []);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, PRODUCAO);
    assertRecusa(exigida, D195, 'conferência exigida');
  });
});

describe('B18 (D-PROD-197) — os padrões e as flags do TipoAtividade só passam pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D196 = `${CONTRACT_196} (D-PROD-197)`;
  const D195 = `${CONTRACT_195} (D-PROD-195)`;
  const D194 = `${CONTRACT_194} (D-PROD-194)`;
  const D187 = `${CONTRACT_187} (D-PROD-187)`;
  // Como em produção antes da D-PROD-197: as cinco CONTRACT anteriores já estão concluídas (a D-PROD-195 por último, às
  // 14:51:56 UTC de 2026-11-14); a D-PROD-200 (posterior) concluída nos históricos simulados isola a D-PROD-197 como a
  // única CONTRACT pendente.
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195];
  const POSTERIORES = [CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_211];
  const PRODUCAO = () => [...ANTERIORES, ...POSTERIORES].map((n) => concluida(n));
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B18-1 as cinco CONTRACT anteriores concluídas e a D-PROD-197 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-197', async () => {
    // 'D-PROD-182' é a decisão que criou a tabela, 'D-PROD-195' a CONTRACT anterior e 'D-PROD-200' a seguinte: nenhuma autoriza os padrões e as flags.
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-182', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-200', 'd-prod-195', 'd-prod-197', 'D-PROD-196', ' D-PROD-197 ', 'D-PROD-19', 'D-PROD-1970']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO);
      assertRecusa(r, D196, String(autorizado));
      for (const outra of [...ANTERIORES, ...POSTERIORES]) assert.ok(!r.texto.includes(outra), `${outra} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B18-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-197 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-197'), PRODUCAO);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D196}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU'), r.texto);
    for (const outra of [...ANTERIORES, ...POSTERIORES]) assert.ok(!r.texto.includes(outra), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B18-3 D-PROD-197 pendente junto de outra CONTRACT → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    const cenarios = [
      // [rótulo, histórico, a outra pendente] — a D-PROD-200 (posterior) concluída, salvo quando é ela a outra pendente e
      // em "as dez pendentes".
      ['D-PROD-200 também pendente', () => [...ANTERIORES, CONTRACT_208, CONTRACT_209, CONTRACT_211].map((n) => concluida(n)), `${CONTRACT_198} (D-PROD-200)`],
      ['D-PROD-195 também pendente', () => [concluida(CONTRACT_162), concluida(CONTRACT_183), concluida(CONTRACT_187), concluida(CONTRACT_194), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)], D195],
      ['D-PROD-194 também pendente', () => [concluida(CONTRACT_162), concluida(CONTRACT_183), concluida(CONTRACT_187), concluida(CONTRACT_195), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)], D194],
      ['D-PROD-187 também pendente', () => [concluida(CONTRACT_162), concluida(CONTRACT_183), concluida(CONTRACT_194), concluida(CONTRACT_195), concluida(CONTRACT_198), concluida(CONTRACT_208), concluida(CONTRACT_209), concluida(CONTRACT_211)], D187],
      ['as dez pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D194],
    ];
    for (const [rotulo, historico, outra] of cenarios) {
      const com196 = await rodarBarreiraContract(remoto('D-PROD-197'), historico);
      assertRecusa(com196, outra, `${rotulo} / D-PROD-197`);
      assert.ok(!com196.texto.includes(D196), `${rotulo}: a D-PROD-197 autorizada não é a que falta:\n${com196.texto}`);
      for (const decisao of ['D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-200']) {
        assertRecusa(await rodarBarreiraContract(remoto(decisao), historico), D196, `${rotulo} / ${decisao}`);
      }
      // Sem a variável, a D-PROD-197 e a outra aparecem.
      const sem = await rodarBarreiraContract(remoto(undefined), historico);
      assertRecusa(sem, D196, `${rotulo} / sem variável`);
      assert.ok(sem.texto.includes(outra), `${rotulo}: ${sem.texto}`);
      // Valor composto não autoriza nenhuma.
      for (const composto of [
        'D-PROD-194,D-PROD-197',
        'D-PROD-187 D-PROD-197',
        'D-PROD-195,D-PROD-197',
        'D-PROD-162,D-PROD-183,D-PROD-187,D-PROD-194,D-PROD-197',
        'D-PROD-162,D-PROD-183,D-PROD-187,D-PROD-194,D-PROD-195,D-PROD-197',
      ]) {
        const r = await rodarBarreiraContract(remoto(composto), historico);
        assertRecusa(r, D196, `${rotulo} / ${composto}`);
        assert.ok(r.texto.includes(outra), `${rotulo} / ${composto}: a outra também fica sem autorização\n${r.texto}`);
      }
    }
  });

  test('B18-4 D-PROD-197 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_196, { finished_at: null })],
      ['revertida', concluida(CONTRACT_196, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...PRODUCAO(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D196, rotulo);
      // Pendente, e não concluída: com a decisão exata, a barreira anuncia a autorização.
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-197'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D196}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B18-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    for (const historico of [
      () => [...PRODUCAO(), concluida(CONTRACT_196)],
      () => [...PRODUCAO(), concluida(CONTRACT_196, { rolled_back_at: new Date() }), concluida(CONTRACT_196)],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B18-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-197 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-194', 'D-PROD-195']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => []);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, PRODUCAO);
    assertRecusa(exigida, D196, 'conferência exigida');
  });
});

describe('B19 (D-PROD-200) — a Atividade cabeçalho (conversão e DROP das 3 tabelas antigas) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D198 = `${CONTRACT_198} (D-PROD-200)`;
  const D196 = `${CONTRACT_196} (D-PROD-197)`;
  const D195 = `${CONTRACT_195} (D-PROD-195)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  // Como em produção no dia da D-PROD-200: as seis CONTRACT anteriores já estão concluídas (a D-PROD-197 por último, às
  // 17:05:05 UTC de 2026-11-14); a D-PROD-208 (posterior) concluída nos históricos simulados isola a D-PROD-200 como a
  // única CONTRACT pendente.
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196];
  const POSTERIORES = [CONTRACT_208, CONTRACT_209, CONTRACT_211];
  const PRODUCAO = () => [...ANTERIORES, ...POSTERIORES].map((n) => concluida(n));
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B19-1 as seis CONTRACT anteriores concluídas e a D-PROD-200 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-200', async () => {
    // 'D-PROD-190' e 'D-PROD-193' criaram as tabelas que ela apaga e 'D-PROD-197' é a CONTRACT anterior: nenhuma autoriza
    // esta; nem a decisão em minúsculas, com espaço, cortada ou com um dígito a mais (comparação exata).
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-190', 'D-PROD-193', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'd-prod-200', ' D-PROD-200 ', ' D-PROD-200', 'D-PROD-200 ', 'D-PROD-19', 'D-PROD-1980']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO);
      assertRecusa(r, D198, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B19-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-200 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-200'), PRODUCAO);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D198}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU'), r.texto);
    for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B19-3 D-PROD-200 pendente junto de outra CONTRACT → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    const sem = (n) => () => [...ANTERIORES, ...POSTERIORES].filter((x) => x !== n).map((x) => concluida(x));
    const cenarios = [
      // [rótulo, histórico, a outra pendente]
      ['D-PROD-197 também pendente', sem(CONTRACT_196), D196],
      ['D-PROD-195 também pendente', sem(CONTRACT_195), D195],
      ['as dez pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D162],
    ];
    for (const [rotulo, historico, outra] of cenarios) {
      const com198 = await rodarBarreiraContract(remoto('D-PROD-200'), historico);
      assertRecusa(com198, outra, `${rotulo} / D-PROD-200`);
      assert.ok(!com198.texto.includes(D198), `${rotulo}: a D-PROD-200 autorizada não é a que falta:\n${com198.texto}`);
      for (const decisao of ['D-PROD-162', 'D-PROD-195', 'D-PROD-197']) {
        assertRecusa(await rodarBarreiraContract(remoto(decisao), historico), D198, `${rotulo} / ${decisao}`);
      }
      // Sem a variável, a D-PROD-200 e a outra aparecem.
      const semVariavel = await rodarBarreiraContract(remoto(undefined), historico);
      assertRecusa(semVariavel, D198, `${rotulo} / sem variável`);
      assert.ok(semVariavel.texto.includes(outra), `${rotulo}: ${semVariavel.texto}`);
      // Valor composto não autoriza nenhuma.
      for (const composto of ['D-PROD-197,D-PROD-200', 'D-PROD-195 D-PROD-200', 'D-PROD-162,D-PROD-183,D-PROD-187,D-PROD-194,D-PROD-195,D-PROD-197,D-PROD-200']) {
        const r = await rodarBarreiraContract(remoto(composto), historico);
        assertRecusa(r, D198, `${rotulo} / ${composto}`);
        assert.ok(r.texto.includes(outra), `${rotulo} / ${composto}: a outra também fica sem autorização\n${r.texto}`);
      }
    }
  });

  test('B19-4 D-PROD-200 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_198, { finished_at: null })],
      ['revertida', concluida(CONTRACT_198, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...PRODUCAO(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D198, rotulo);
      // Pendente, e não concluída: com a decisão exata, a barreira anuncia a autorização.
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-200'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D198}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B19-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    for (const historico of [
      () => [...PRODUCAO(), concluida(CONTRACT_198)],
      () => [...PRODUCAO(), concluida(CONTRACT_198, { rolled_back_at: new Date() }), concluida(CONTRACT_198)],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B19-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-200 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-197']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => []);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, PRODUCAO);
    assertRecusa(exigida, D198, 'conferência exigida');
  });
});

describe('B20 (D-PROD-208) — o funcionário como papel do parceiro (DROP da coluna e da tabela Funcionario, vazias) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D208 = `${CONTRACT_208} (D-PROD-208)`;
  const D198 = `${CONTRACT_198} (D-PROD-200)`;
  const D196 = `${CONTRACT_196} (D-PROD-197)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  // Como em produção no dia da D-PROD-208: as sete CONTRACT anteriores já estão concluídas (a D-PROD-200 por último); a
  // D-PROD-209 (posterior) concluída nos históricos simulados isola a D-PROD-208 como a única CONTRACT pendente.
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198];
  const POSTERIORES = [CONTRACT_209, CONTRACT_211];
  const PRODUCAO = () => [...ANTERIORES, ...POSTERIORES].map((n) => concluida(n));
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B20-1 as sete CONTRACT anteriores concluídas e a D-PROD-208 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-208', async () => {
    // 'D-PROD-207' criou a tabela que ela apaga e 'D-PROD-200' é a CONTRACT anterior: nenhuma autoriza esta; nem a
    // decisão em minúsculas, com espaço, cortada ou com um dígito a mais (comparação exata).
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-183', 'D-PROD-187', 'D-PROD-194', 'D-PROD-195', 'D-PROD-197', 'D-PROD-200', 'D-PROD-207', 'd-prod-208', ' D-PROD-208 ', ' D-PROD-208', 'D-PROD-208 ', 'D-PROD-20', 'D-PROD-2080']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO);
      assertRecusa(r, D208, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B20-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-208 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-208'), PRODUCAO);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D208}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU'), r.texto);
    for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B20-3 D-PROD-208 pendente junto de outra CONTRACT → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    const sem = (n) => () => [...ANTERIORES, ...POSTERIORES].filter((x) => x !== n).map((x) => concluida(x));
    const cenarios = [
      // [rótulo, histórico, a outra pendente]
      ['D-PROD-209 também pendente', sem(CONTRACT_209), `${CONTRACT_209} (D-PROD-209)`],
      ['D-PROD-200 também pendente', sem(CONTRACT_198), D198],
      ['D-PROD-197 também pendente', sem(CONTRACT_196), D196],
      ['as dez pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D162],
    ];
    for (const [rotulo, historico, outra] of cenarios) {
      const com208 = await rodarBarreiraContract(remoto('D-PROD-208'), historico);
      assertRecusa(com208, outra, `${rotulo} / D-PROD-208`);
      assert.ok(!com208.texto.includes(D208), `${rotulo}: a D-PROD-208 autorizada não é a que falta:\n${com208.texto}`);
      for (const decisao of ['D-PROD-162', 'D-PROD-197', 'D-PROD-200']) {
        assertRecusa(await rodarBarreiraContract(remoto(decisao), historico), D208, `${rotulo} / ${decisao}`);
      }
      const semVariavel = await rodarBarreiraContract(remoto(undefined), historico);
      assertRecusa(semVariavel, D208, `${rotulo} / sem variável`);
      assert.ok(semVariavel.texto.includes(outra), `${rotulo}: ${semVariavel.texto}`);
      for (const composto of ['D-PROD-200,D-PROD-208', 'D-PROD-197 D-PROD-208', 'D-PROD-162,D-PROD-183,D-PROD-187,D-PROD-194,D-PROD-195,D-PROD-197,D-PROD-200,D-PROD-208']) {
        const r = await rodarBarreiraContract(remoto(composto), historico);
        assertRecusa(r, D208, `${rotulo} / ${composto}`);
        assert.ok(r.texto.includes(outra), `${rotulo} / ${composto}: a outra também fica sem autorização\n${r.texto}`);
      }
    }
  });

  test('B20-4 D-PROD-208 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_208, { finished_at: null })],
      ['revertida', concluida(CONTRACT_208, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...PRODUCAO(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D208, rotulo);
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-208'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D208}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B20-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    for (const historico of [
      () => [...PRODUCAO(), concluida(CONTRACT_208)],
      () => [...PRODUCAO(), concluida(CONTRACT_208, { rolled_back_at: new Date() }), concluida(CONTRACT_208)],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B20-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-208 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-200']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => []);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, PRODUCAO);
    assertRecusa(exigida, D208, 'conferência exigida');
  });
});

describe('B21 (D-PROD-209) — o tipo do funcionário com TERCEIRIZADO no lugar de TAREFEIRO (troca do CHECK de Fornecedor) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D209 = `${CONTRACT_209} (D-PROD-209)`;
  const D208 = `${CONTRACT_208} (D-PROD-208)`;
  const D198 = `${CONTRACT_198} (D-PROD-200)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  // Como em produção no dia da D-PROD-209: as oito CONTRACT anteriores já estão concluídas (a D-PROD-208 por último); a
  // D-PROD-211 (posterior) concluída nos históricos simulados — e a D-PROD-210, por `rodarBarreiraContract` — isola a
  // D-PROD-209 como a única CONTRACT pendente.
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208];
  const POSTERIORES = [CONTRACT_211];
  const PRODUCAO = () => [...ANTERIORES, ...POSTERIORES].map((n) => concluida(n));
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B21-1 as oito CONTRACT anteriores concluídas e a D-PROD-209 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-209', async () => {
    // 'D-PROD-208' criou o CHECK que ela troca: não autoriza esta; nem a decisão em minúsculas, com espaço, cortada ou
    // com um dígito a mais (comparação exata).
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-197', 'D-PROD-200', 'D-PROD-208', 'd-prod-209', ' D-PROD-209 ', ' D-PROD-209', 'D-PROD-209 ', 'D-PROD-20', 'D-PROD-2090']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO);
      assertRecusa(r, D209, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B21-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-209 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-209'), PRODUCAO);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D209}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU'), r.texto);
    for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B21-3 D-PROD-209 pendente junto de outra CONTRACT → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    const sem = (n) => () => [...ANTERIORES, ...POSTERIORES].filter((x) => x !== n).map((x) => concluida(x));
    const cenarios = [
      // [rótulo, histórico, a outra pendente]
      ['D-PROD-211 também pendente', sem(CONTRACT_211), `${CONTRACT_211} (D-PROD-211)`],
      ['D-PROD-208 também pendente', sem(CONTRACT_208), D208],
      ['D-PROD-200 também pendente', sem(CONTRACT_198), D198],
      ['as dez pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D162],
    ];
    for (const [rotulo, historico, outra] of cenarios) {
      const com209 = await rodarBarreiraContract(remoto('D-PROD-209'), historico);
      assertRecusa(com209, outra, `${rotulo} / D-PROD-209`);
      assert.ok(!com209.texto.includes(D209), `${rotulo}: a D-PROD-209 autorizada não é a que falta:\n${com209.texto}`);
      for (const decisao of ['D-PROD-162', 'D-PROD-200', 'D-PROD-208']) {
        assertRecusa(await rodarBarreiraContract(remoto(decisao), historico), D209, `${rotulo} / ${decisao}`);
      }
      const semVariavel = await rodarBarreiraContract(remoto(undefined), historico);
      assertRecusa(semVariavel, D209, `${rotulo} / sem variável`);
      assert.ok(semVariavel.texto.includes(outra), `${rotulo}: ${semVariavel.texto}`);
      for (const composto of ['D-PROD-208,D-PROD-209', 'D-PROD-208 D-PROD-209']) {
        const r = await rodarBarreiraContract(remoto(composto), historico);
        assertRecusa(r, D209, `${rotulo} / ${composto}`);
        assert.ok(r.texto.includes(outra), `${rotulo} / ${composto}: a outra também fica sem autorização\n${r.texto}`);
      }
    }
  });

  test('B21-4 D-PROD-209 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_209, { finished_at: null })],
      ['revertida', concluida(CONTRACT_209, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...PRODUCAO(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D209, rotulo);
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-209'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D209}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B21-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    for (const historico of [
      () => [...PRODUCAO(), concluida(CONTRACT_209)],
      () => [...PRODUCAO(), concluida(CONTRACT_209, { rolled_back_at: new Date() }), concluida(CONTRACT_209)],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B21-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-209 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-208']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => []);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, PRODUCAO);
    assertRecusa(exigida, D209, 'conferência exigida');
  });
});

describe('B22 (D-PROD-210) — a base do consumo na Formulação só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D210 = `${CONTRACT_210} (D-PROD-210)`;
  // Como em produção no dia da D-PROD-210: as nove CONTRACT anteriores concluídas (a D-PROD-209 por último); a D-PROD-211
  // (posterior) concluída nos históricos simulados isola a D-PROD-210 como a única CONTRACT pendente.
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209];
  const POSTERIORES = [CONTRACT_211];
  const PRODUCAO = () => [...ANTERIORES, ...POSTERIORES].map((n) => concluida(n));
  const remoto = (autorizado) => ({ [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) });

  test('B22-1 sem a decisão exata → recusa citando só a D-PROD-210, sem URL', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-200', 'D-PROD-203', 'D-PROD-206', 'D-PROD-207', 'D-PROD-208', 'D-PROD-209', 'd-prod-210', ' D-PROD-210', 'D-PROD-2100']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, { sem210: true });
      assert.equal(r.pode, false, String(autorizado));
      assert.equal(r.leu, 1);
      assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/);
      assert.ok(r.texto.includes(D210), r.texto);
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída:\n${r.texto}`);
      assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
    }
  });

  test('B22-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-210 → segue; já concluída → segue sem a variável', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-210'), PRODUCAO, { sem210: true });
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D210}`), r.texto);
    const depois = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_210)], { sem210: true });
    assert.equal(depois.pode, true);
  });

  test('B22-3 pendente junto de outra CONTRACT → recusa com qualquer decisão; aberta ou revertida continua pendente', async () => {
    const semDuzentos = () => [...ANTERIORES, ...POSTERIORES].filter((n) => n !== CONTRACT_198).map((n) => concluida(n));
    for (const decisao of ['D-PROD-210', 'D-PROD-200', undefined]) {
      const r = await rodarBarreiraContract(remoto(decisao), semDuzentos, { sem210: true });
      assert.equal(r.pode, false, String(decisao));
    }
    for (const linha of [concluida(CONTRACT_210, { finished_at: null }), concluida(CONTRACT_210, { rolled_back_at: new Date() })]) {
      const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], { sem210: true });
      assert.equal(r.pode, false);
      assert.ok(r.texto.includes(D210), r.texto);
    }
  });
});

describe('B23 (D-PROD-211) — o abastecimento ligado à atividade (colunas, backfill, CHECKs e FKs em AbastecimentoBem) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D211 = `${CONTRACT_211} (D-PROD-211)`;
  const D209 = `${CONTRACT_209} (D-PROD-209)`;
  const D208 = `${CONTRACT_208} (D-PROD-208)`;
  const D198 = `${CONTRACT_198} (D-PROD-200)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  const D210 = `${CONTRACT_210} (D-PROD-210)`;
  // Produção hoje: as dez CONTRACT anteriores já estão concluídas (a D-PROD-210 por último); a D-PROD-211 é a única
  // CONTRACT pendente.
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B23-1 as dez CONTRACT anteriores concluídas e a D-PROD-211 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-211', async () => {
    // 'D-PROD-210' é a CONTRACT anterior e 'D-PROD-200' criou a atividade que ela referencia: nenhuma autoriza esta; nem a
    // decisão em minúsculas, com espaço, cortada ou com um dígito a mais (comparação exata).
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-200', 'D-PROD-208', 'D-PROD-209', 'D-PROD-210', 'd-prod-211', ' D-PROD-211 ', ' D-PROD-211', 'D-PROD-211 ', 'D-PROD-21', 'D-PROD-2110']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO);
      assertRecusa(r, D211, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B23-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-211 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-211'), PRODUCAO);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D211}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU'), r.texto);
    for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B23-3 D-PROD-211 pendente junto de outra CONTRACT → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    const sem = (n) => () => ANTERIORES.filter((x) => x !== n).map((x) => concluida(x));
    const cenarios = [
      // [rótulo, histórico, a outra pendente, opções] — `sem210` deixa a D-PROD-210 fora do histórico (pendente).
      ['D-PROD-210 também pendente', sem(CONTRACT_210), D210, { sem210: true }],
      ['D-PROD-209 também pendente', sem(CONTRACT_209), D209],
      ['D-PROD-208 também pendente', sem(CONTRACT_208), D208],
      ['D-PROD-200 também pendente', sem(CONTRACT_198), D198],
      ['as treze pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D162, { sem210: true, sem216: true, sem217: true, sem249: true }],
    ];
    for (const [rotulo, historico, outra, opcoes = {}] of cenarios) {
      const com211 = await rodarBarreiraContract(remoto('D-PROD-211'), historico, opcoes);
      assertRecusa(com211, outra, `${rotulo} / D-PROD-211`);
      assert.ok(!com211.texto.includes(D211), `${rotulo}: a D-PROD-211 autorizada não é a que falta:\n${com211.texto}`);
      for (const decisao of ['D-PROD-162', 'D-PROD-200', 'D-PROD-209', 'D-PROD-210']) {
        assertRecusa(await rodarBarreiraContract(remoto(decisao), historico, opcoes), D211, `${rotulo} / ${decisao}`);
      }
      const semVariavel = await rodarBarreiraContract(remoto(undefined), historico, opcoes);
      assertRecusa(semVariavel, D211, `${rotulo} / sem variável`);
      assert.ok(semVariavel.texto.includes(outra), `${rotulo}: ${semVariavel.texto}`);
      for (const composto of ['D-PROD-210,D-PROD-211', 'D-PROD-210 D-PROD-211']) {
        const r = await rodarBarreiraContract(remoto(composto), historico, opcoes);
        assertRecusa(r, D211, `${rotulo} / ${composto}`);
        assert.ok(r.texto.includes(outra), `${rotulo} / ${composto}: a outra também fica sem autorização\n${r.texto}`);
      }
    }
  });

  test('B23-4 D-PROD-211 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_211, { finished_at: null })],
      ['revertida', concluida(CONTRACT_211, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...PRODUCAO(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D211, rotulo);
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-211'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D211}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B23-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    for (const historico of [
      () => [...PRODUCAO(), concluida(CONTRACT_211)],
      () => [...PRODUCAO(), concluida(CONTRACT_211, { rolled_back_at: new Date() }), concluida(CONTRACT_211)],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B23-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-211 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-210']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => []);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, PRODUCAO);
    assertRecusa(exigida, D211, 'conferência exigida');
  });
});

describe('B24 (D-PROD-216) — a Área ligada à Cultura (coluna, UNIQUE em CADCULTURAS e FK composta) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D216 = `${CONTRACT_216} (D-PROD-216)`;
  const D211 = `${CONTRACT_211} (D-PROD-211)`;
  const D210 = `${CONTRACT_210} (D-PROD-210)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  // A partida da aplicação da D-PROD-216 em produção: as onze CONTRACT anteriores concluídas (a D-PROD-211 por último); a
  // D-PROD-216 era a única CONTRACT pendente. Todos os cenários pedem `sem216` (a D-PROD-216 fica fora do histórico
  // simulado: pendente); a D-PROD-217, posterior, entra concluída por `rodarBarreiraContract` (salvo `sem217`).
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM216 = { sem216: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B24-1 as onze CONTRACT anteriores concluídas e a D-PROD-216 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-216', async () => {
    // 'D-PROD-215' criou a CADCULTURAS que ela referencia e 'D-PROD-211' é a CONTRACT anterior: nenhuma autoriza esta;
    // nem a decisão em minúsculas, com espaço, cortada ou com um dígito a mais (comparação exata).
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-211', 'D-PROD-215', 'd-prod-216', ' D-PROD-216 ', ' D-PROD-216', 'D-PROD-216 ', 'D-PROD-21', 'D-PROD-2160']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM216);
      assertRecusa(r, D216, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B24-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-216 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-216'), PRODUCAO, SEM216);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D216}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU'), r.texto);
    for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B24-3 D-PROD-216 pendente junto de outra CONTRACT → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    const sem = (n) => () => ANTERIORES.filter((x) => x !== n).map((x) => concluida(x));
    const cenarios = [
      // [rótulo, histórico, a outra pendente, opções] — `sem210` deixa a D-PROD-210 fora do histórico (pendente).
      ['D-PROD-211 também pendente', sem(CONTRACT_211), D211, SEM216],
      ['D-PROD-210 também pendente', sem(CONTRACT_210), D210, { ...SEM216, sem210: true }],
      ['as treze pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D162, { ...SEM216, sem210: true, sem217: true, sem249: true }],
    ];
    for (const [rotulo, historico, outra, opcoes] of cenarios) {
      const com216 = await rodarBarreiraContract(remoto('D-PROD-216'), historico, opcoes);
      assertRecusa(com216, outra, `${rotulo} / D-PROD-216`);
      assert.ok(!com216.texto.includes(D216), `${rotulo}: a D-PROD-216 autorizada não é a que falta:\n${com216.texto}`);
      for (const decisao of ['D-PROD-162', 'D-PROD-210', 'D-PROD-211']) {
        assertRecusa(await rodarBarreiraContract(remoto(decisao), historico, opcoes), D216, `${rotulo} / ${decisao}`);
      }
      const semVariavel = await rodarBarreiraContract(remoto(undefined), historico, opcoes);
      assertRecusa(semVariavel, D216, `${rotulo} / sem variável`);
      assert.ok(semVariavel.texto.includes(outra), `${rotulo}: ${semVariavel.texto}`);
      for (const composto of ['D-PROD-211,D-PROD-216', 'D-PROD-211 D-PROD-216']) {
        const r = await rodarBarreiraContract(remoto(composto), historico, opcoes);
        assertRecusa(r, D216, `${rotulo} / ${composto}`);
        assert.ok(r.texto.includes(outra), `${rotulo} / ${composto}: a outra também fica sem autorização\n${r.texto}`);
      }
    }
  });

  test('B24-4 D-PROD-216 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_216, { finished_at: null })],
      ['revertida', concluida(CONTRACT_216, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...PRODUCAO(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico), D216, rotulo);
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-216'), historico);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D216}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B24-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    for (const historico of [
      () => [...PRODUCAO(), concluida(CONTRACT_216)],
      () => [...PRODUCAO(), concluida(CONTRACT_216, { rolled_back_at: new Date() }), concluida(CONTRACT_216)],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B24-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-216 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-211']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => [], SEM216);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, PRODUCAO, SEM216);
    assertRecusa(exigida, D216, 'conferência exigida');
  });
});

describe('B25 (D-PROD-217) — o reforço do abastecimento (UNIQUE em AtividadeApontamento e a FK do apontamento com a atividade) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D217 = `${CONTRACT_217} (D-PROD-217)`;
  const D211 = `${CONTRACT_211} (D-PROD-211)`;
  const D216 = `${CONTRACT_216} (D-PROD-216)`;
  const D210 = `${CONTRACT_210} (D-PROD-210)`;
  const D198 = `${CONTRACT_198} (D-PROD-200)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  // A partida da aplicação em produção: as doze CONTRACT anteriores concluídas (a D-PROD-216 por último); a D-PROD-217
  // era a única CONTRACT pendente. Todo cenário passa `sem217` (a D-PROD-217 só entra no histórico quando o cenário a põe).
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM217 = { sem217: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B25-1 as doze CONTRACT anteriores concluídas e a D-PROD-217 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-217', async () => {
    // 'D-PROD-211' é a CONTRACT que o reforço completa, 'D-PROD-216' a CONTRACT anterior e 'D-PROD-212' não é CONTRACT:
    // nenhuma autoriza esta; nem a decisão em minúsculas, com espaço, cortada ou com um dígito a mais (comparação exata).
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-200', 'D-PROD-210', 'D-PROD-211', 'D-PROD-212', 'D-PROD-216', 'd-prod-217', ' D-PROD-217 ', ' D-PROD-217', 'D-PROD-217 ', 'D-PROD-21', 'D-PROD-2170']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM217);
      assertRecusa(r, D217, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B25-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-217 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-217'), PRODUCAO, SEM217);
    assert.equal(r.pode, true);
    assert.equal(r.leu, 1);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D217}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU'), r.texto);
    for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), r.texto);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), r.texto);
  });

  test('B25-3 D-PROD-217 pendente junto de outra CONTRACT → recusa com qualquer decisão (o runner nunca aplica duas CONTRACT de uma vez)', async () => {
    const sem = (n) => () => ANTERIORES.filter((x) => x !== n).map((x) => concluida(x));
    const cenarios = [
      // [rótulo, histórico, a outra pendente, opções] — `sem210`/`sem216` deixam também a D-PROD-210/D-PROD-216 fora do histórico (pendentes).
      ['D-PROD-216 também pendente', sem(CONTRACT_216), D216, { sem216: true, sem217: true }],
      ['D-PROD-211 também pendente', sem(CONTRACT_211), D211, SEM217],
      ['D-PROD-210 também pendente', sem(CONTRACT_210), D210, { sem210: true, sem217: true }],
      ['D-PROD-200 também pendente', sem(CONTRACT_198), D198, SEM217],
      ['as treze pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D162, { sem210: true, sem216: true, sem217: true, sem249: true }],
    ];
    for (const [rotulo, historico, outra, opcoes] of cenarios) {
      const com217 = await rodarBarreiraContract(remoto('D-PROD-217'), historico, opcoes);
      assertRecusa(com217, outra, `${rotulo} / D-PROD-217`);
      assert.ok(!com217.texto.includes(D217), `${rotulo}: a D-PROD-217 autorizada não é a que falta:\n${com217.texto}`);
      for (const decisao of ['D-PROD-162', 'D-PROD-200', 'D-PROD-210', 'D-PROD-211', 'D-PROD-216']) {
        assertRecusa(await rodarBarreiraContract(remoto(decisao), historico, opcoes), D217, `${rotulo} / ${decisao}`);
      }
      const semVariavel = await rodarBarreiraContract(remoto(undefined), historico, opcoes);
      assertRecusa(semVariavel, D217, `${rotulo} / sem variável`);
      assert.ok(semVariavel.texto.includes(outra), `${rotulo}: ${semVariavel.texto}`);
      for (const composto of ['D-PROD-211,D-PROD-217', 'D-PROD-211 D-PROD-217']) {
        const r = await rodarBarreiraContract(remoto(composto), historico, opcoes);
        assertRecusa(r, D217, `${rotulo} / ${composto}`);
        assert.ok(r.texto.includes(outra), `${rotulo} / ${composto}: a outra também fica sem autorização\n${r.texto}`);
      }
    }
  });

  test('B25-4 D-PROD-217 com linha aberta (finished_at null) ou revertida continua pendente', async () => {
    for (const [rotulo, linha] of [
      ['aberta', concluida(CONTRACT_217, { finished_at: null })],
      ['revertida', concluida(CONTRACT_217, { rolled_back_at: new Date() })],
    ]) {
      const historico = () => [...PRODUCAO(), linha];
      assertRecusa(await rodarBarreiraContract(remoto(undefined), historico, SEM217), D217, rotulo);
      const autorizada = await rodarBarreiraContract(remoto('D-PROD-217'), historico, SEM217);
      assert.equal(autorizada.pode, true, rotulo);
      assert.ok(autorizada.texto.includes(`CONTRACT autorizado: ${D217}`), `${rotulo}:\n${autorizada.texto}`);
    }
  });

  test('B25-5 as treze CONTRACT concluídas no alvo → segue sem a variável e sem anunciar autorização', async () => {
    for (const historico of [
      () => [...PRODUCAO(), concluida(CONTRACT_217)],
      () => [...PRODUCAO(), concluida(CONTRACT_217, { rolled_back_at: new Date() }), concluida(CONTRACT_217)],
    ]) {
      const r = await rodarBarreiraContract(remoto(undefined), historico, SEM217);
      assert.equal(r.pode, true);
      assert.equal(r.leu, 1);
      assert.equal(r.texto, '', `nada a autorizar, nada a dizer:\n${r.texto}`);
    }
  });

  test('B25-6 URL local sem MIGRATION_EXIGIR_CONFERENCIA → segue sem ler o histórico; com a conferência exigida → recusa a D-PROD-217 pendente', async () => {
    for (const autorizado of [undefined, 'D-PROD-211']) {
      const env = { [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }) };
      const livre = await rodarBarreiraContract(env, () => [], SEM217);
      assert.equal(livre.pode, true, String(autorizado));
      assert.equal(livre.leu, 0, String(autorizado));
    }
    const exigida = await rodarBarreiraContract({ [VARIAVEL_DE_MIGRATION]: ALVO_LOCAL, MIGRATION_EXIGIR_CONFERENCIA: 'sim' }, PRODUCAO, SEM217);
    assertRecusa(exigida, D217, 'conferência exigida');
  });
});

describe('B26 (D-PROD-249) — as áreas da atividade (tabela nova, a área do lançamento, o backfill e a FK de 4 colunas) só passam pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D249 = `${CONTRACT_249} (D-PROD-249)`;
  const D217 = `${CONTRACT_217} (D-PROD-217)`;
  const D162 = `${CONTRACT_162} (D-PROD-162)`;
  // A partida da aplicação em produção: as treze CONTRACT anteriores concluídas (a D-PROD-217 por último); a D-PROD-249 é
  // a única CONTRACT pendente. Todo cenário passa `sem249` (ela só entra no histórico quando o cenário a põe).
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM249 = { sem249: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B26-1 as treze CONTRACT anteriores concluídas e a D-PROD-249 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-249', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-162', 'D-PROD-217', 'd-prod-249', ' D-PROD-249 ', 'D-PROD-23', 'D-PROD-2490']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM249);
      assertRecusa(r, D249, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B26-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-249 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-249'), PRODUCAO, SEM249);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D249}`), r.texto);
    assert.ok(!r.texto.includes('FALHOU'), r.texto);
  });

  test('B26-3 D-PROD-249 pendente junto de outra CONTRACT → recusa com qualquer decisão', async () => {
    const sem = (n) => () => ANTERIORES.filter((x) => x !== n).map((x) => concluida(x));
    const cenarios = [
      ['D-PROD-217 também pendente', sem(CONTRACT_217), D217, { sem217: true, sem249: true }],
      ['as quatorze pendentes', () => [concluida('20261110200000_patrimonio_p1_02_abastecimentos')], D162, { sem210: true, sem216: true, sem217: true, sem249: true }],
    ];
    for (const [rotulo, historico, outra, opcoes] of cenarios) {
      const com249 = await rodarBarreiraContract(remoto('D-PROD-249'), historico, opcoes);
      assertRecusa(com249, outra, `${rotulo} / D-PROD-249`);
      assertRecusa(await rodarBarreiraContract(remoto('D-PROD-217'), historico, opcoes), D249, `${rotulo} / D-PROD-217`);
    }
  });

  test('B26-4 D-PROD-249 com linha aberta ou revertida continua pendente; as quatorze concluídas → segue sem a variável e sem anunciar nada', async () => {
    for (const linha of [concluida(CONTRACT_249, { finished_at: null }), concluida(CONTRACT_249, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM249), D249, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_249)], SEM249);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B27 (D-PROD-259) — os motivos das Entradas do Estoque (CHECK do motivo, colunas, FKs e a tabela nova) só passam pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D259 = `${CONTRACT_259} (D-PROD-259)`;
  const D249 = `${CONTRACT_249} (D-PROD-249)`;
  // A partida da aplicação em produção: as quatorze CONTRACT anteriores concluídas (a D-PROD-249 por último); a D-PROD-259
  // é a única CONTRACT pendente. Todo cenário passa `sem259`.
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM259 = { sem259: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B27-1 as quatorze CONTRACT anteriores concluídas e a D-PROD-259 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-259', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-249', 'D-PROD-257', 'd-prod-259', ' D-PROD-259 ', 'D-PROD-2590']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM259);
      assertRecusa(r, D259, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B27-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-259 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-259'), PRODUCAO, SEM259);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D259}`), r.texto);
  });

  test('B27-3 D-PROD-259 pendente junto da D-PROD-249 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_249).map((x) => concluida(x));
    const opcoes = { sem249: true, sem259: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-259'), historico, opcoes), D249, 'D-PROD-259');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-249'), historico, opcoes), D259, 'D-PROD-249');
  });

  test('B27-4 D-PROD-259 com linha aberta ou revertida continua pendente; as quinze concluídas → segue sem a variável e sem anunciar nada', async () => {
    for (const linha of [concluida(CONTRACT_259, { finished_at: null }), concluida(CONTRACT_259, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM259), D259, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_259)], SEM259);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});
describe('B28 (D-PROD-265) — a data de término do apontamento (a coluna e o CHECK em AtividadeApontamento) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D265 = `${CONTRACT_265} (D-PROD-265)`;
  const D259 = `${CONTRACT_259} (D-PROD-259)`;
  // A partida da aplicação em produção: as quinze CONTRACT anteriores concluídas (a D-PROD-259 por último); a D-PROD-265
  // é a única CONTRACT pendente. Todo cenário passa `sem265`.
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM265 = { sem265: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B28-1 as quinze CONTRACT anteriores concluídas e a D-PROD-265 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-265', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-259', 'D-PROD-264', 'd-prod-265', ' D-PROD-265 ', 'D-PROD-2650']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM265);
      assertRecusa(r, D265, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B28-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-265 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-265'), PRODUCAO, SEM265);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D265}`), r.texto);
  });

  test('B28-3 D-PROD-265 pendente junto da D-PROD-259 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_259).map((x) => concluida(x));
    const opcoes = { sem259: true, sem265: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-265'), historico, opcoes), D259, 'D-PROD-265');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-259'), historico, opcoes), D265, 'D-PROD-259');
  });

  test('B28-4 D-PROD-265 com linha aberta ou revertida continua pendente; as dezesseis concluídas → segue sem a variável e sem anunciar nada', async () => {
    for (const linha of [concluida(CONTRACT_265, { finished_at: null }), concluida(CONTRACT_265, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM265), D265, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_265)], SEM265);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B29 (D-PROD-282) — o controle de lote (colunas, CHECK e índice em Produto e EstoqueLoteNota) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D279 = `${CONTRACT_279} (D-PROD-282)`;
  const D265 = `${CONTRACT_265} (D-PROD-265)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM279 = { sem279: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes('CONTRACT autorizado'), `${rotulo}: recusa não pode anunciar autorização:\n${r.texto}`);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B29-1 as dezesseis CONTRACT anteriores concluídas e a D-PROD-282 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-282', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-265', 'D-PROD-278', 'd-prod-279', ' D-PROD-282 ', 'D-PROD-2820']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM279);
      assertRecusa(r, D279, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B29-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-282 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-282'), PRODUCAO, SEM279);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D279}`), r.texto);
  });

  test('B29-3 D-PROD-282 pendente junto da D-PROD-265 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_265).map((x) => concluida(x));
    const opcoes = { sem265: true, sem279: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-282'), historico, opcoes), D265, 'D-PROD-282');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-265'), historico, opcoes), D279, 'D-PROD-265');
  });

  test('B29-4 D-PROD-282 com linha aberta ou revertida continua pendente; as dezessete concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_279, { finished_at: null }), concluida(CONTRACT_279, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM279), D279, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_279)], SEM279);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B30 (D-PROD-288) — as unidades de conversão (tabela nova, CHECKs de unidade alargados e a cópia do peso por saco) só passam pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D284 = `${CONTRACT_284} (D-PROD-288)`;
  const D279 = `${CONTRACT_279} (D-PROD-282)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM284 = { sem284: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B30-1 as dezessete CONTRACT anteriores concluídas e a D-PROD-288 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-288', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-282', 'D-PROD-283', 'd-prod-286', ' D-PROD-288 ', 'D-PROD-2880']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM284);
      assertRecusa(r, D284, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B30-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-288 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-288'), PRODUCAO, SEM284);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D284}`), r.texto);
  });

  test('B30-3 D-PROD-288 pendente junto da D-PROD-282 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_279).map((x) => concluida(x));
    const opcoes = { sem279: true, sem284: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-288'), historico, opcoes), D279, 'D-PROD-288');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-282'), historico, opcoes), D284, 'D-PROD-282');
  });

  test('B30-4 D-PROD-288 com linha aberta ou revertida continua pendente; as dezoito concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_284, { finished_at: null }), concluida(CONTRACT_284, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM284), D284, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_284)], SEM284);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B31 (D-PROD-371) — o estoque na unidade do cadastro (os 6 CHECKs de unidade alargados) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D369 = `${CONTRACT_369} (D-PROD-371)`;
  const D284 = `${CONTRACT_284} (D-PROD-288)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM369 = { sem371: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B31-1 as dezoito CONTRACT anteriores concluídas e a D-PROD-371 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-371', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-288', 'D-PROD-368', 'd-prod-369', ' D-PROD-371 ', 'D-PROD-3710']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM369);
      assertRecusa(r, D369, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B31-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-371 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-371'), PRODUCAO, SEM369);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D369}`), r.texto);
  });

  test('B31-3 D-PROD-371 pendente junto da D-PROD-288 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_284).map((x) => concluida(x));
    const opcoes = { sem284: true, sem371: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-371'), historico, opcoes), D284, 'D-PROD-371');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-288'), historico, opcoes), D369, 'D-PROD-288');
  });

  test('B31-4 D-PROD-371 com linha aberta ou revertida continua pendente; as dezenove concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_369, { finished_at: null }), concluida(CONTRACT_369, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM369), D369, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_369)], SEM369);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B32 (D-PROD-383) — o domínio das atividades sai (os 16 DROP TABLE e o vínculo em AbastecimentoBem) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D383 = `${CONTRACT_383} (D-PROD-383)`;
  const D369 = `${CONTRACT_369} (D-PROD-371)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM383 = { sem383: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B32-1 as dezenove CONTRACT anteriores concluídas e a D-PROD-383 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-383', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-371', 'D-PROD-208', 'd-prod-383', ' D-PROD-383 ', 'D-PROD-3830']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM383);
      assertRecusa(r, D383, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B32-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-383 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-383'), PRODUCAO, SEM383);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D383}`), r.texto);
  });

  test('B32-3 D-PROD-383 pendente junto da D-PROD-371 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_369).map((x) => concluida(x));
    const opcoes = { sem371: true, sem383: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-383'), historico, opcoes), D369, 'D-PROD-383');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-371'), historico, opcoes), D383, 'D-PROD-371');
  });

  test('B32-4 D-PROD-383 com linha aberta ou revertida continua pendente; as vinte concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_383, { finished_at: null }), concluida(CONTRACT_383, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM383), D383, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_383)], SEM383);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B33 (D-PROD-411) — o CONTRACT da etapa 3B-2 do rebanho (CADANIMAIS e limpeza do banco) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D411 = `${CONTRACT_411} (D-PROD-411)`;
  const D383 = `${CONTRACT_383} (D-PROD-383)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM411 = { sem411: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B33-1 as vinte CONTRACT anteriores concluídas e a D-PROD-411 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-411', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-410', 'D-PROD-400', 'd-prod-411', ' D-PROD-411 ', 'D-PROD-4110']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM411);
      assertRecusa(r, D411, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B33-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-411 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-411'), PRODUCAO, SEM411);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D411}`), r.texto);
  });

  test('B33-3 D-PROD-411 pendente junto da D-PROD-383 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_383).map((x) => concluida(x));
    const opcoes = { sem383: true, sem411: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-411'), historico, opcoes), D383, 'D-PROD-411');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-383'), historico, opcoes), D411, 'D-PROD-383');
  });

  test('B33-4 D-PROD-411 com linha aberta ou revertida continua pendente; as vinte e uma concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_411, { finished_at: null }), concluida(CONTRACT_411, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM411), D411, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_411)], SEM411);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B34 (D-PROD-413) — o CONTRACT da etapa 3C do rebanho (o saldo e o nome saem do cabeçalho da entrada) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D412 = `${CONTRACT_412} (D-PROD-413)`;
  const D411 = `${CONTRACT_411} (D-PROD-411)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM412 = { sem412: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B34-1 as vinte e uma CONTRACT anteriores concluídas e a D-PROD-413 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-413', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-411', 'D-PROD-400', 'd-prod-412', ' D-PROD-413 ', 'D-PROD-4130']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM412);
      assertRecusa(r, D412, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B34-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-413 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-413'), PRODUCAO, SEM412);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D412}`), r.texto);
  });

  test('B34-3 D-PROD-413 pendente junto da D-PROD-411 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_411).map((x) => concluida(x));
    const opcoes = { sem411: true, sem412: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-413'), historico, opcoes), D411, 'D-PROD-413');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-411'), historico, opcoes), D412, 'D-PROD-411');
  });

  test('B34-4 D-PROD-413 com linha aberta ou revertida continua pendente; as vinte e duas concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_412, { finished_at: null }), concluida(CONTRACT_412, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM412), D412, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_412)], SEM412);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B35 (D-PROD-415) — o CONTRACT da etapa 3D do rebanho (os nomes do plano nas colunas da entrada) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D415 = `${CONTRACT_415} (D-PROD-415)`;
  const D412 = `${CONTRACT_412} (D-PROD-413)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM415 = { sem415: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B35-1 as vinte e duas CONTRACT anteriores concluídas e a D-PROD-415 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-415', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-413', 'D-PROD-411', 'd-prod-415', ' D-PROD-415 ', 'D-PROD-4150']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM415);
      assertRecusa(r, D415, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B35-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-415 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-415'), PRODUCAO, SEM415);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D415}`), r.texto);
  });

  test('B35-3 D-PROD-415 pendente junto da D-PROD-413 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_412).map((x) => concluida(x));
    const opcoes = { sem412: true, sem415: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-415'), historico, opcoes), D412, 'D-PROD-415');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-413'), historico, opcoes), D415, 'D-PROD-413');
  });

  test('B35-4 D-PROD-415 com linha aberta ou revertida continua pendente; as vinte e três concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_415, { finished_at: null }), concluida(CONTRACT_415, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM415), D415, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_415)], SEM415);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B36 (D-PROD-442) — o CONTRACT da coluna "acesso" da leitura de cocho (fatia 5b) só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D442 = `${CONTRACT_442} (D-PROD-442)`;
  const D415 = `${CONTRACT_415} (D-PROD-415)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM442 = { sem442: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B36-1 as vinte e três CONTRACT anteriores concluídas e a D-PROD-442 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-442', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-441', 'D-PROD-415', 'd-prod-442', ' D-PROD-442 ', 'D-PROD-4420']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM442);
      assertRecusa(r, D442, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B36-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-442 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-442'), PRODUCAO, SEM442);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D442}`), r.texto);
  });

  test('B36-3 D-PROD-442 pendente junto da D-PROD-415 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_415).map((x) => concluida(x));
    const opcoes = { sem415: true, sem442: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-442'), historico, opcoes), D415, 'D-PROD-442');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-415'), historico, opcoes), D442, 'D-PROD-415');
  });

  test('B36-4 D-PROD-442 com linha aberta ou revertida continua pendente; as vinte e quatro concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_442, { finished_at: null }), concluida(CONTRACT_442, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM442), D442, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_442)], SEM442);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B37 (D-PROD-531) — o CONTRACT do lançamento avulso de atividade só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D531 = `${CONTRACT_531} (D-PROD-531)`;
  const D442 = `${CONTRACT_442} (D-PROD-442)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM531 = { sem531: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B37-1 as vinte e quatro CONTRACT anteriores concluídas e a D-PROD-531 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-531', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-530', 'D-PROD-442', 'd-prod-531', ' D-PROD-531 ', 'D-PROD-5310']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM531);
      assertRecusa(r, D531, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B37-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-531 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-531'), PRODUCAO, SEM531);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D531}`), r.texto);
  });

  test('B37-3 D-PROD-531 pendente junto da D-PROD-442 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_442).map((x) => concluida(x));
    const opcoes = { sem442: true, sem531: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-531'), historico, opcoes), D442, 'D-PROD-531');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-442'), historico, opcoes), D531, 'D-PROD-442');
  });

  test('B37-4 D-PROD-531 com linha aberta ou revertida continua pendente; as vinte e cinco concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_531, { finished_at: null }), concluida(CONTRACT_531, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM531), D531, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_531)], SEM531);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B38 (D-PROD-552) — o CONTRACT do custo com 8 casas só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D552 = `${CONTRACT_552} (D-PROD-552)`;
  const D531 = `${CONTRACT_531} (D-PROD-531)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM552 = { sem552: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B38-1 as vinte e cinco CONTRACT anteriores concluídas e a D-PROD-552 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-552', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-539', 'D-PROD-531', 'd-prod-552', ' D-PROD-552 ', 'D-PROD-5520']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM552);
      assertRecusa(r, D552, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B38-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-552 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-552'), PRODUCAO, SEM552);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D552}`), r.texto);
  });

  test('B38-3 D-PROD-552 pendente junto da D-PROD-531 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_531).map((x) => concluida(x));
    const opcoes = { sem531: true, sem552: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-552'), historico, opcoes), D531, 'D-PROD-552');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-531'), historico, opcoes), D552, 'D-PROD-531');
  });

  test('B38-4 D-PROD-552 com linha aberta ou revertida continua pendente; as vinte e seis concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_552, { finished_at: null }), concluida(CONTRACT_552, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM552), D552, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_552)], SEM552);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B39 (D-PROD-560) — o CONTRACT do lançamento sem áreas só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D560 = `${CONTRACT_560} (D-PROD-560)`;
  const D552 = `${CONTRACT_552} (D-PROD-552)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM560 = { sem560: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B39-1 as vinte e seis CONTRACT anteriores concluídas e a D-PROD-560 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-560', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-558', 'D-PROD-552', 'd-prod-560', ' D-PROD-560 ', 'D-PROD-5600']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM560);
      assertRecusa(r, D560, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B39-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-560 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-560'), PRODUCAO, SEM560);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D560}`), r.texto);
  });

  test('B39-3 D-PROD-560 pendente junto da D-PROD-552 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_552).map((x) => concluida(x));
    const opcoes = { sem552: true, sem560: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-560'), historico, opcoes), D552, 'D-PROD-560');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-552'), historico, opcoes), D560, 'D-PROD-552');
  });

  test('B39-4 D-PROD-560 com linha aberta ou revertida continua pendente; as vinte e sete concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_560, { finished_at: null }), concluida(CONTRACT_560, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM560), D560, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_560)], SEM560);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B40 (D-PROD-574) — o CONTRACT do produto repetido no estoque só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D574 = `${CONTRACT_574} (D-PROD-574)`;
  const D560 = `${CONTRACT_560} (D-PROD-560)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552, CONTRACT_560];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM574 = { sem574: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B40-1 as vinte e sete CONTRACT anteriores concluídas e a D-PROD-574 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-574', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-572', 'D-PROD-560', 'd-prod-574', ' D-PROD-574 ', 'D-PROD-5740']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM574);
      assertRecusa(r, D574, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B40-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-574 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-574'), PRODUCAO, SEM574);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D574}`), r.texto);
  });

  test('B40-3 D-PROD-574 pendente junto da D-PROD-560 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_560).map((x) => concluida(x));
    const opcoes = { sem560: true, sem574: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-574'), historico, opcoes), D560, 'D-PROD-574');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-560'), historico, opcoes), D574, 'D-PROD-560');
  });

  test('B40-4 D-PROD-574 com linha aberta ou revertida continua pendente; as vinte e oito concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_574, { finished_at: null }), concluida(CONTRACT_574, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM574), D574, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_574)], SEM574);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B41 (D-PROD-608) — o CONTRACT das máquinas do serviço só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D608 = `${CONTRACT_608} (D-PROD-608)`;
  const D574 = `${CONTRACT_574} (D-PROD-574)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552, CONTRACT_560, CONTRACT_574];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM608 = { sem608: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B41-1 as vinte e oito CONTRACT anteriores concluídas e a D-PROD-608 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-608', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-592', 'D-PROD-574', 'd-prod-608', ' D-PROD-608 ', 'D-PROD-6080']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM608);
      assertRecusa(r, D608, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B41-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-608 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-608'), PRODUCAO, SEM608);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D608}`), r.texto);
  });

  test('B41-3 D-PROD-608 pendente junto da D-PROD-574 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_574).map((x) => concluida(x));
    const opcoes = { sem574: true, sem608: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-608'), historico, opcoes), D574, 'D-PROD-608');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-574'), historico, opcoes), D608, 'D-PROD-574');
  });

  test('B41-4 D-PROD-608 com linha aberta ou revertida continua pendente; as vinte e nove concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_608, { finished_at: null }), concluida(CONTRACT_608, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM608), D608, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_608)], SEM608);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B42 (D-PROD-679) — o CONTRACT dos custos de máquina com 4 casas só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D679 = `${CONTRACT_679} (D-PROD-679)`;
  const D608 = `${CONTRACT_608} (D-PROD-608)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552, CONTRACT_560, CONTRACT_574, CONTRACT_608];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM679 = { sem679: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B42-1 as vinte e nove CONTRACT anteriores concluídas e a D-PROD-679 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-679', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-673', 'D-PROD-608', 'd-prod-679', ' D-PROD-679 ', 'D-PROD-6790']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM679);
      assertRecusa(r, D679, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B42-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-679 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-679'), PRODUCAO, SEM679);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D679}`), r.texto);
  });

  test('B42-3 D-PROD-679 pendente junto da D-PROD-608 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_608).map((x) => concluida(x));
    const opcoes = { sem608: true, sem679: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-679'), historico, opcoes), D608, 'D-PROD-679');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-608'), historico, opcoes), D679, 'D-PROD-608');
  });

  test('B42-4 D-PROD-679 com linha aberta ou revertida continua pendente; as trinta concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_679, { finished_at: null }), concluida(CONTRACT_679, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM679), D679, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_679)], SEM679);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B43 (D-PROD-703) — o CONTRACT da trilha só de acréscimo só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D703 = `${CONTRACT_703} (D-PROD-703)`;
  const D608 = `${CONTRACT_608} (D-PROD-608)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552, CONTRACT_560, CONTRACT_574, CONTRACT_608, CONTRACT_679];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM703 = { sem703: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B43-1 as trinta CONTRACT anteriores concluídas e a D-PROD-703 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-703', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-679', 'D-PROD-608', 'd-prod-703', ' D-PROD-703 ', 'D-PROD-7030']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM703);
      assertRecusa(r, D703, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B43-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-703 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-703'), PRODUCAO, SEM703);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D703}`), r.texto);
  });

  test('B43-3 D-PROD-703 pendente junto da D-PROD-608 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_608).map((x) => concluida(x));
    const opcoes = { sem608: true, sem703: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-703'), historico, opcoes), D608, 'D-PROD-703');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-608'), historico, opcoes), D703, 'D-PROD-608');
  });

  test('B43-4 D-PROD-703 com linha aberta ou revertida continua pendente; as trinta e uma concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_703, { finished_at: null }), concluida(CONTRACT_703, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM703), D703, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_703)], SEM703);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B44 (D-PROD-760) — o CONTRACT do abastecimento único só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D760 = `${CONTRACT_760} (D-PROD-760)`;
  const D608 = `${CONTRACT_608} (D-PROD-608)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552, CONTRACT_560, CONTRACT_574, CONTRACT_608, CONTRACT_679, CONTRACT_703];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM760 = { sem760: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B44-1 as trinta e uma CONTRACT anteriores concluídas e a D-PROD-760 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-760', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-703', 'D-PROD-608', 'd-prod-760', ' D-PROD-760 ', 'D-PROD-7600']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM760);
      assertRecusa(r, D760, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B44-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-760 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-760'), PRODUCAO, SEM760);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D760}`), r.texto);
  });

  test('B44-3 D-PROD-760 pendente junto da D-PROD-608 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_608).map((x) => concluida(x));
    const opcoes = { sem608: true, sem760: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-760'), historico, opcoes), D608, 'D-PROD-760');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-608'), historico, opcoes), D760, 'D-PROD-608');
  });

  test('B44-4 D-PROD-760 com linha aberta ou revertida continua pendente; as trinta e duas concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_760, { finished_at: null }), concluida(CONTRACT_760, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM760), D760, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_760)], SEM760);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B45 (D-PROD-731) — o CONTRACT das automações com condição só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D731 = `${CONTRACT_731} (D-PROD-731)`;
  const D608 = `${CONTRACT_608} (D-PROD-608)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552, CONTRACT_560, CONTRACT_574, CONTRACT_608, CONTRACT_679, CONTRACT_703, CONTRACT_760];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM731 = { sem731: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B45-1 as trinta e duas CONTRACT anteriores concluídas e a D-PROD-731 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-731', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-760', 'D-PROD-608', 'd-prod-731', ' D-PROD-731 ', 'D-PROD-7310']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM731);
      assertRecusa(r, D731, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B45-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-731 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-731'), PRODUCAO, SEM731);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D731}`), r.texto);
  });

  test('B45-3 D-PROD-731 pendente junto da D-PROD-608 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_608).map((x) => concluida(x));
    const opcoes = { sem608: true, sem731: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-731'), historico, opcoes), D608, 'D-PROD-731');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-608'), historico, opcoes), D731, 'D-PROD-608');
  });

  test('B45-4 D-PROD-731 com linha aberta ou revertida continua pendente; as trinta e três concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_731, { finished_at: null }), concluida(CONTRACT_731, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM731), D731, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_731)], SEM731);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B46 (D-PROD-818) — PDF e planilha num campo do MAK Studio só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D818 = `${CONTRACT_818} (D-PROD-818)`;
  const D608 = `${CONTRACT_608} (D-PROD-608)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552, CONTRACT_560, CONTRACT_574, CONTRACT_608, CONTRACT_679, CONTRACT_703, CONTRACT_760, CONTRACT_731];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM818 = { sem818: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B46-1 as trinta e três CONTRACT anteriores concluídas e a D-PROD-818 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-818', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-760', 'D-PROD-608', 'd-prod-818', ' D-PROD-818 ', 'D-PROD-8180']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM818);
      assertRecusa(r, D818, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B46-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-818 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-818'), PRODUCAO, SEM818);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D818}`), r.texto);
  });

  test('B46-3 D-PROD-818 pendente junto da D-PROD-608 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_608).map((x) => concluida(x));
    const opcoes = { sem608: true, sem818: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-818'), historico, opcoes), D608, 'D-PROD-818');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-608'), historico, opcoes), D818, 'D-PROD-608');
  });

  test('B46-4 D-PROD-818 com linha aberta ou revertida continua pendente; as trinta e quatro concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_818, { finished_at: null }), concluida(CONTRACT_818, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM818), D818, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_818)], SEM818);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B47 (D-PROD-869) — o efeito de verdade marcado no MAK Studio só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D869 = `${CONTRACT_869} (D-PROD-869)`;
  const D608 = `${CONTRACT_608} (D-PROD-608)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552, CONTRACT_560, CONTRACT_574, CONTRACT_608, CONTRACT_679, CONTRACT_703, CONTRACT_760, CONTRACT_731, CONTRACT_818];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM869 = { sem869: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B47-1 as trinta e quatro CONTRACT anteriores concluídas e a D-PROD-869 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-869', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-760', 'D-PROD-608', 'd-prod-869', ' D-PROD-869 ', 'D-PROD-8690']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM869);
      assertRecusa(r, D869, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B47-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-869 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-869'), PRODUCAO, SEM869);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D869}`), r.texto);
  });

  test('B47-3 D-PROD-869 pendente junto da D-PROD-608 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_608).map((x) => concluida(x));
    const opcoes = { sem608: true, sem869: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-869'), historico, opcoes), D608, 'D-PROD-869');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-608'), historico, opcoes), D869, 'D-PROD-608');
  });

  test('B47-4 D-PROD-869 com linha aberta ou revertida continua pendente; as trinta e cinco concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_869, { finished_at: null }), concluida(CONTRACT_869, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM869), D869, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_869)], SEM869);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});

describe('B48 (D-PROD-870) — o usuário responsável pela manutenção só passa pelo runner com a própria decisão, e nunca junto de outra CONTRACT', () => {
  const D870 = `${CONTRACT_870} (D-PROD-870)`;
  const D608 = `${CONTRACT_608} (D-PROD-608)`;
  const ANTERIORES = [CONTRACT_162, CONTRACT_183, CONTRACT_187, CONTRACT_194, CONTRACT_195, CONTRACT_196, CONTRACT_198, CONTRACT_208, CONTRACT_209, CONTRACT_210, CONTRACT_211, CONTRACT_216, CONTRACT_217, CONTRACT_249, CONTRACT_259, CONTRACT_265, CONTRACT_279, CONTRACT_284, CONTRACT_369, CONTRACT_383, CONTRACT_411, CONTRACT_412, CONTRACT_415, CONTRACT_442, CONTRACT_531, CONTRACT_552, CONTRACT_560, CONTRACT_574, CONTRACT_608, CONTRACT_679, CONTRACT_703, CONTRACT_760, CONTRACT_731, CONTRACT_818, CONTRACT_869];
  const PRODUCAO = () => ANTERIORES.map((n) => concluida(n));
  const SEM870 = { sem870: true };
  const remoto = (autorizado) => ({
    [VARIAVEL_DE_MIGRATION]: ALVO_REMOTO,
    ...(autorizado === undefined ? {} : { MIGRATION_CONTRACT_AUTORIZADO: autorizado }),
  });
  const assertRecusa = (r, citada, rotulo) => {
    assert.equal(r.pode, false, rotulo);
    assert.equal(r.leu, 1, rotulo);
    assert.match(r.texto, /FALHOU \[DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED\]/, rotulo);
    assert.ok(r.texto.includes(citada), `${rotulo}: deveria citar ${citada}:\n${r.texto}`);
    assert.match(r.texto, /Nenhuma migration foi executada/, rotulo);
    assert.ok(!r.texto.includes(SENHA_FIXTURE) && !r.texto.includes('@'), `${rotulo}: a saída expôs a URL:\n${r.texto}`);
  };

  test('B48-1 as trinta e cinco CONTRACT anteriores concluídas e a D-PROD-870 pendente no alvo remoto, sem a decisão exata → recusa citando só a D-PROD-870', async () => {
    for (const autorizado of [undefined, '', 'D-PROD-760', 'D-PROD-608', 'd-prod-870', ' D-PROD-870 ', 'D-PROD-8700']) {
      const r = await rodarBarreiraContract(remoto(autorizado), PRODUCAO, SEM870);
      assertRecusa(r, D870, String(autorizado));
      for (const anterior of ANTERIORES) assert.ok(!r.texto.includes(anterior), `${anterior} já está concluída e não pode ser citada:\n${r.texto}`);
    }
  });

  test('B48-2 com MIGRATION_CONTRACT_AUTORIZADO = D-PROD-870 → segue e registra a autorização', async () => {
    const r = await rodarBarreiraContract(remoto('D-PROD-870'), PRODUCAO, SEM870);
    assert.equal(r.pode, true);
    assert.ok(r.texto.includes(`CONTRACT autorizado: ${D870}`), r.texto);
  });

  test('B48-3 D-PROD-870 pendente junto da D-PROD-608 → recusa com qualquer das duas decisões', async () => {
    const historico = () => ANTERIORES.filter((x) => x !== CONTRACT_608).map((x) => concluida(x));
    const opcoes = { sem608: true, sem870: true };
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-870'), historico, opcoes), D608, 'D-PROD-870');
    assertRecusa(await rodarBarreiraContract(remoto('D-PROD-608'), historico, opcoes), D870, 'D-PROD-608');
  });

  test('B48-4 D-PROD-870 com linha aberta ou revertida continua pendente; as trinta e seis concluídas → segue sem a variável', async () => {
    for (const linha of [concluida(CONTRACT_870, { finished_at: null }), concluida(CONTRACT_870, { rolled_back_at: new Date() })]) {
      assertRecusa(await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), linha], SEM870), D870, 'pendente');
    }
    const r = await rodarBarreiraContract(remoto(undefined), () => [...PRODUCAO(), concluida(CONTRACT_870)], SEM870);
    assert.equal(r.pode, true);
    assert.equal(r.texto, '');
  });
});
