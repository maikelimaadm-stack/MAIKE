/**
 * D-PROD-703 — rastreabilidade e índices (PostgreSQL real).
 *
 *  RI1. catálogo: as 5 definições exatas, válidas, não únicas e com `cliente_id` primeiro (R10); as 6 colunas anuláveis e
 *       sem valor padrão;
 *  RI2. cada índice SERVE a leitura dele por um papel sujeito a RLS com a política de produção (`USING (true)`): sem
 *       os outros índices e com seqscan, bitmap e ordenação desligados, o plano usa o índice com a condição certa no `Index Cond`;
 *  RI3. a volta do runbook e a reaplicação, com linhas gravadas: nenhuma linha some nem é reescrita. Tudo é desfeito no fim;
 *  RI4. a trilha só de acréscimo, com o bloco EXATO da migration num papel como o de produção (não é dono, com RLS e com
 *       todos os grants antes): gravar, ler, excluir a conta (que tira o nome da trilha) seguem funcionando; apagar, esvaziar
 *       e trocar autor, ação ou data são recusados nas 4 tabelas; reaplicar não muda nada; o dono não é afetado;
 *  RI5. sem o papel no banco, o bloco não faz nada.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { autenticarNoApp, criarApp, criarTenant, limparBanco, encerrar } from './helpers.mjs';
import { comPapelNaoDono } from './papelNaoDono.mjs';
import { prisma } from './gestaoP3Cenario.mjs';

const NOME = '20270107100000_rastreabilidade_e_indices';
const ESPERADOS = Object.freeze({
  MovimentacaoEstoque_estornos_idx: 'CREATE INDEX "MovimentacaoEstoque_estornos_idx" ON public."MovimentacaoEstoque" USING btree (cliente_id, empresa_id, movimento_pai_id) WHERE (movimento_pai_id IS NOT NULL)',
  SuplementacaoEvento_ponto_idx: `CREATE INDEX "SuplementacaoEvento_ponto_idx" ON public."SuplementacaoEvento" USING btree (cliente_id, ((dados ->> 'ponto_suplementacao_id'::text)))`,
  SuplementacaoLote_evento_idx: `CREATE INDEX "SuplementacaoLote_evento_idx" ON public."SuplementacaoLote" USING btree (cliente_id, ((dados ->> 'suplementacao_evento_id'::text)))`,
  MovimentacaoMapa_cliente_id_createdAt_id_idx: 'CREATE INDEX "MovimentacaoMapa_cliente_id_createdAt_id_idx" ON public."MovimentacaoMapa" USING btree (cliente_id, "createdAt", id)',
  OperacaoFinanceira_operacionais_idx: 'CREATE INDEX "OperacaoFinanceira_operacionais_idx" ON public."OperacaoFinanceira" USING btree (cliente_id, empresa_id, "createdAt", id) WHERE ((excluido_em IS NULL) AND (retificado_em IS NULL))',
});
const LEITURAS = Object.freeze({
  MovimentacaoEstoque_estornos_idx: `SELECT id FROM "MovimentacaoEstoque" WHERE cliente_id = 'c' AND empresa_id = 'e' AND movimento_pai_id IS NOT NULL`,
  SuplementacaoEvento_ponto_idx: `SELECT id FROM "SuplementacaoEvento" WHERE cliente_id = 'c' AND dados->>'ponto_suplementacao_id' = ANY(ARRAY['p'])`,
  SuplementacaoLote_evento_idx: `SELECT id FROM "SuplementacaoLote" WHERE cliente_id = 'c' AND dados->>'suplementacao_evento_id' = 'v'`,
  MovimentacaoMapa_cliente_id_createdAt_id_idx: `SELECT * FROM "MovimentacaoMapa" WHERE cliente_id = 'c' ORDER BY "createdAt" DESC, id DESC LIMIT 500`,
  OperacaoFinanceira_operacionais_idx: `SELECT count(*) FROM "OperacaoFinanceira" WHERE cliente_id = 'c' AND empresa_id = 'e' AND excluido_em IS NULL AND retificado_em IS NULL`,
});
const COLUNAS = Object.freeze({
  'AuditLog.aparelho_id': 'character varying(64)',
  'AuditLog.empresa_id': 'character varying(64)',
  'AuditLog.operacao_id': 'character varying(128)',
  'AuditLog.origem': 'character varying(16)',
  'PlanoManutencaoBem.base_data': 'date',
  'PlanoManutencaoBem.base_leitura': 'numeric(14,4)',
});
const TRILHAS = ['AuditLog', 'registro_global', 'EventoSegurancaAdminMaike', 'AuditoriaCatalogoGlobal'];
const SQL = readFileSync(`backend/prisma/migrations/${NOME}/migration.sql`, 'utf8').replace(/^--.*$/gm, '');
/** O bloco das permissões, letra por letra, e o resto instrução por instrução. */
const BLOCO = /** @type {RegExpMatchArray} */ (SQL.match(/DO \$\$[\s\S]*?\$\$;/))[0];
const INSTRUCOES = SQL.replace(BLOCO, '').split(';').map((x) => x.trim()).filter(Boolean);
/** A volta dos índices e das colunas (runbook §5). A das permissões é provada no ensaio do runbook. */
const VOLTA = [
  'DROP INDEX "OperacaoFinanceira_operacionais_idx"',
  'DROP INDEX "MovimentacaoMapa_cliente_id_createdAt_id_idx"',
  'DROP INDEX "SuplementacaoLote_evento_idx"',
  'DROP INDEX "SuplementacaoEvento_ponto_idx"',
  'DROP INDEX "MovimentacaoEstoque_estornos_idx"',
  'ALTER TABLE "PlanoManutencaoBem" DROP COLUMN "base_leitura", DROP COLUMN "base_data"',
  'ALTER TABLE "AuditLog" DROP COLUMN "empresa_id", DROP COLUMN "origem", DROP COLUMN "operacao_id", DROP COLUMN "aparelho_id"',
];
const TABELAS = ['MovimentacaoEstoque', 'SuplementacaoEvento', 'SuplementacaoLote', 'MovimentacaoMapa', 'OperacaoFinanceira'];
const PAPEL = 'maike_ri_teste';

/** @param {any} db */
const definicoes = async (db) =>
  Object.fromEntries((/** @type {any[]} */ (await db.$queryRaw`
    SELECT c.relname::text AS nome, pg_get_indexdef(i.indexrelid) AS definicao, i.indisvalid AS valido, i.indisunique AS unico
      FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
     WHERE c.relnamespace = 'public'::regnamespace AND c.relname = ANY(${Object.keys(ESPERADOS)}::text[])`))
    .map((l) => { assert.equal(l.valido, true, l.nome); assert.equal(l.unico, false, l.nome); return [l.nome, l.definicao]; }));

/** As colunas novas: tipo, anuláveis e sem valor padrão. @param {any} db */
const colunas = async (db) =>
  Object.fromEntries((/** @type {any[]} */ (await db.$queryRaw`
    SELECT c.relname || '.' || a.attname AS nome, format_type(a.atttypid, a.atttypmod) AS tipo, a.attnotnull AS obrigatoria, a.atthasdef AS padrao
      FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
     WHERE c.relnamespace = 'public'::regnamespace AND NOT a.attisdropped AND c.relname || '.' || a.attname = ANY(${Object.keys(COLUNAS)}::text[]) ORDER BY 1`))
    .map((l) => { assert.equal(l.obrigatoria, false, l.nome); assert.equal(l.padrao, false, l.nome); return [l.nome, l.tipo]; }));

class Desfazer extends Error {}
/** Roda `fn` numa transação que SEMPRE é desfeita. @param {(tx: any) => Promise<void>} fn */
const semDeixarRastro = (fn) => assert.rejects(prisma().$transaction(async (tx) => { await fn(tx); throw new Desfazer(); }, { timeout: 30_000 }), Desfazer);

/** @param {any} no @returns {any[]} */
const nos = (no) => [no, ...(no.Plans ?? []).flatMap(nos)];

describe('D-PROD-703 — rastreabilidade e índices (PostgreSQL real)', () => {
  before(limparBanco);
  after(encerrar);

  test('RI1 catálogo: as 5 definições exatas, válidas e não únicas; as 6 colunas anuláveis e sem valor padrão', async () => {
    assert.deepEqual(await definicoes(prisma()), ESPERADOS);
    assert.deepEqual(await colunas(prisma()), COLUNAS);
  });

  test('RI2 cada leitura usa o índice dela sob RLS com a política USING (true)', async () => {
    await semDeixarRastro(async (tx) => {
      await tx.$executeRawUnsafe(`CREATE ROLE ${PAPEL} NOLOGIN`);
      await tx.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO ${PAPEL}`);
      for (const t of TABELAS) {
        await tx.$executeRawUnsafe(`GRANT SELECT ON "${t}" TO ${PAPEL}`);
        await tx.$executeRawUnsafe(`ALTER TABLE "${t}" ENABLE ROW LEVEL SECURITY`);
        await tx.$executeRawUnsafe(`CREATE POLICY ri_teste ON "${t}" FOR SELECT TO ${PAPEL} USING (true)`);
      }
      // Com poucas linhas os índices empatam no custo, e o planejador pega qualquer um: os outros saem (tudo volta atrás).
      const outros = await tx.$queryRawUnsafe(`SELECT c.relname::text AS indice, i.indrelid::regclass::text AS tabela, k.conname::text AS constraint
        FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid LEFT JOIN pg_constraint k ON k.conindid = i.indexrelid AND k.conrelid = i.indrelid AND k.contype IN ('p', 'u')
        WHERE i.indrelid IN (${TABELAS.map((t) => `'"${t}"'::regclass`).join(',')}) AND c.relname NOT IN (${Object.keys(ESPERADOS).map((n) => `'${n}'`).join(',')})`);
      for (const o of outros) await tx.$executeRawUnsafe(o.constraint ? `ALTER TABLE ${o.tabela} DROP CONSTRAINT "${o.constraint}" CASCADE` : `DROP INDEX "${o.indice}" CASCADE`);
      await tx.$executeRawUnsafe('SET LOCAL enable_seqscan = off');
      await tx.$executeRawUnsafe('SET LOCAL enable_bitmapscan = off');
      await tx.$executeRawUnsafe('SET LOCAL enable_sort = off');
      await tx.$executeRawUnsafe(`SET LOCAL ROLE ${PAPEL}`);
      const [{ ativa }] = await tx.$queryRawUnsafe(`SELECT row_security_active('"MovimentacaoEstoque"') AS ativa`);
      assert.equal(ativa, true, 'o papel do teste está sujeito a RLS');
      for (const [indice, sql] of Object.entries(LEITURAS)) {
        const [linha] = await tx.$queryRawUnsafe(`EXPLAIN (FORMAT JSON) ${sql}`);
        const plano = nos(linha['QUERY PLAN'][0].Plan);
        const no = plano.find((n) => n['Index Name'] === indice);
        assert.ok(no, `${indice}: ${JSON.stringify(plano)}`);
        assert.match(no['Index Cond'], /cliente_id/, indice);
        if (sql.includes('->>')) assert.match(no['Index Cond'], /dados ->>/, indice);
        assert.equal(plano.some((n) => n['Node Type'] === 'Sort'), false, `${indice}: sem ordenar`);
      }
    });
  });

  test('RI3 a volta do runbook e a reaplicação: nenhuma linha some, muda ou é reescrita', async () => {
    await limparBanco();
    const x = await criarTenant({ papelTenant: 'administrador' });
    await prisma().auditLog.create({
      data: { cliente_id: x.cliente.id, usuario_id: x.usuario.id, acao: 'create', entidade: 'Teste', dados_novos: { a: 1 }, request_id: 'r', origem: 'app', empresa_id: 'e' },
    });
    const foto = async (/** @type {any} */ tx) => tx.$queryRawUnsafe(`SELECT pg_relation_filenode('"AuditLog"')::text AS arquivo, a.ctid::text, a.xmin::text, to_jsonb(a) - ARRAY['empresa_id','origem','operacao_id','aparelho_id'] AS linha FROM "AuditLog" a`);
    await semDeixarRastro(async (tx) => {
      const antes = await foto(tx);
      assert.equal(antes.length, 1);
      for (const sql of VOLTA) await tx.$executeRawUnsafe(sql);
      assert.deepEqual(await definicoes(tx), {});
      assert.deepEqual(await colunas(tx), {});
      for (const sql of INSTRUCOES) await tx.$executeRawUnsafe(sql);
      assert.deepEqual(await definicoes(tx), ESPERADOS);
      assert.deepEqual(await colunas(tx), COLUNAS);
      assert.deepEqual(await foto(tx), antes, 'mesmo arquivo, mesmo lugar e mesma versão da linha: nada foi reescrito');
      const [l] = await tx.$queryRawUnsafe('SELECT empresa_id, origem, operacao_id, aparelho_id FROM "AuditLog"');
      assert.deepEqual(l, { empresa_id: null, origem: null, operacao_id: null, aparelho_id: null }, 'linha antiga fica nula');
    });
    const bruto = readFileSync('docs/engineering/MAIKE-RASTREABILIDADE-E-INDICES-RUNBOOK-RELEASE.md', 'utf8');
    assert.ok(bruto.includes(readFileSync(`backend/prisma/migrations/${NOME}/migration.sql`, 'utf8')), 'o runbook traz a migration letra por letra');
    const runbook = bruto.replace(/\s+/g, ' ');
    for (const sql of VOLTA) assert.ok(runbook.includes(sql), `o runbook traz a volta testada: ${sql}`);
  });

  test('RI4 trilha só de acréscimo: o app grava, lê e exclui a conta; apagar e trocar autor são recusados', async () => {
    await limparBanco();
    const app = await criarApp();
    try {
      await app.ready();
      await comPapelNaoDono(async (papel) => {
        const p = prisma();
        const bloco = BLOCO.replaceAll('maike_vercel', papel);
        const comoServidor = (/** @type {string} */ sql) => p.$transaction((tx) => tx.$executeRawUnsafe(sql));
        const pode = async (/** @type {string} */ tabela) => (/** @type {any[]} */ (await p.$queryRawUnsafe(
          `SELECT ${['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE'].map((d) => `has_table_privilege('${papel}', 'public."${tabela}"', '${d}') AS "${d}"`).join(', ')}`)))[0];
        assert.equal((await pode('AuditLog')).DELETE, true, 'antes do bloco, o papel podia apagar');
        // Duas vezes: reaplicar não perde a permissão dos dois retratos.
        await p.$executeRawUnsafe(bloco);
        await p.$executeRawUnsafe(bloco);
        for (const t of TRILHAS) assert.deepEqual(await pode(t), { SELECT: true, INSERT: true, UPDATE: false, DELETE: false, TRUNCATE: false }, t);
        assert.deepEqual(await pode('Usuario'), { SELECT: true, INSERT: true, UPDATE: true, DELETE: true, TRUNCATE: false }, 'as outras tabelas não mudam');
        const alteraveis = /** @type {any[]} */ (await p.$queryRawUnsafe(`SELECT table_name::text AS t, column_name::text AS c FROM information_schema.column_privileges
          WHERE grantee = '${papel}' AND privilege_type = 'UPDATE' AND table_name IN (${TRILHAS.map((t) => `'${t}'`).join(',')}) ORDER BY 1, 2`));
        assert.deepEqual(alteraveis.map((l) => `${l.t}.${l.c}`), ['AuditLog.dados_anteriores', 'AuditLog.dados_novos']);

        // Pelo app, com as transações dele no papel do servidor: gravar e numerar, ler e excluir a conta.
        const adm = await criarTenant({ papelTenant: 'administrador' });
        const token = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
        const req = (/** @type {any} */ method, /** @type {string} */ url, /** @type {string} */ tok, /** @type {any} */ payload) =>
          app.inject({ method, url, headers: { authorization: `Bearer ${tok}` }, payload });
        const cred = { login: `peao-${adm.cliente.codigo}`, senha: 'senha-do-peao-1' };
        const criado = await req('POST', '/usuarios', token, { nome: 'Peão da Silva', ...cred });
        assert.equal(criado.statusCode, 201, criado.body);
        const tokPeao = (await autenticarNoApp(app, cred)).corpo.token;
        const excluida = await req('POST', '/conta/excluir', tokPeao, { confirmar: 'EXCLUIR' });
        assert.equal(excluida.statusCode, 200, excluida.body);
        const linhas = await p.auditLog.findMany({ where: { cliente_id: adm.cliente.id } });
        assert.ok(linhas.length >= 2);
        assert.doesNotMatch(JSON.stringify(linhas), /Peão da Silva|peao-/, 'o nome e o login saíram da trilha');

        // Gravar nas outras três, direto, no papel do servidor.
        await comoServidor(`INSERT INTO "registro_global" (id, cliente_id, id_global, entidade, registro_id, request_id, "updatedAt") VALUES ('rg1', '${adm.cliente.id}', 999, 'Teste', 'r1', 'r', now())`);
        await comoServidor(`INSERT INTO "EventoSegurancaAdminMaike" (id, acao, sucesso, request_id, "updatedAt") VALUES ('ev1', 'teste', true, 'r', now())`);
        await comoServidor(`INSERT INTO "AuditoriaCatalogoGlobal" (id, acao, entidade, request_id, "updatedAt") VALUES ('ac1', 'teste', 'Teste', 'r', now())`);
        const negado = (/** @type {string} */ sql) => assert.rejects(comoServidor(sql), /permission denied|42501/, sql);
        for (const t of TRILHAS) {
          await negado(`DELETE FROM "${t}"`);
          await negado(`TRUNCATE "${t}"`);
          await negado(`UPDATE "${t}" SET "acao" = 'outra'`.replace('"acao"', t === 'registro_global' ? '"entidade"' : '"acao"'));
          await negado(`UPDATE "${t}" SET "createdAt" = now()`);
        }
        await negado('UPDATE "AuditLog" SET "usuario_id" = NULL');
        await negado(`UPDATE "AuditLog" SET "origem" = 'app'`);
        assert.equal(await p.auditLog.count({ where: { cliente_id: adm.cliente.id } }), linhas.length, 'nada sumiu');
        assert.equal(await p.registroGlobal.count({ where: { id: 'rg1' } }), 1);
      }, { exigirRls: TRILHAS });
      // O dono das tabelas (migrations, limpeza dos testes, operação) continua podendo tudo.
      await limparBanco();
      assert.equal(await prisma().auditLog.count(), 0);
    } finally {
      await app.close();
    }
  });

  test('RI5 sem o papel no banco, ou se ele for o dono da tabela, o bloco não muda nada', async () => {
    const acl = async (/** @type {any} */ tx) => tx.$queryRawUnsafe(`SELECT relname::text, relacl::text FROM pg_class WHERE relname IN (${TRILHAS.map((t) => `'${t}'`).join(',')}) ORDER BY 1`);
    await semDeixarRastro(async (tx) => {
      const antes = await acl(tx);
      await tx.$executeRawUnsafe(BLOCO.replaceAll('maike_vercel', 'papel_que_nao_existe'));
      assert.deepEqual(await acl(tx), antes);
      const [{ dono }] = await tx.$queryRawUnsafe(`SELECT pg_get_userbyid(relowner)::text AS dono FROM pg_class WHERE oid = '"AuditLog"'::regclass`);
      await tx.$executeRawUnsafe(BLOCO.replaceAll('maike_vercel', dono));
      assert.deepEqual(await acl(tx), antes);
    });
  });
});
