/**
 * D-PROD-730 — a cópia da lixeira, em TODOS os tipos que voltam inteiros, contra PostgreSQL real.
 *
 * Para cada tipo, uma linha com TODAS as colunas preenchidas em cada tabela dele é guardada, apagada e devolvida: as
 * linhas voltam idênticas (todas as casas dos números, JSON, datas, listas), menos a hora da última alteração. Tudo roda
 * numa transação desfeita no fim, com as regras de domínio do banco suspensas só nela.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { criarTenant, encerrar, limparBanco } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { TIPOS_DA_LIXEIRA, MODOS } from '../src/modules/lixeira/lixeiraTipos.js';
import { devolverCopia } from '../src/modules/lixeira/lixeiraCopia.js';
import { guardarNaLixeira } from '../src/modules/lixeira/lixeiraService.js';

const DESFAZER = new Error('desfazer');
const COM_TABELAS = Object.entries(TIPOS_DA_LIXEIRA).filter(([, t]) => t.tabelas);

/** @type {{ clienteId: string, usuarioId: string }} */
let conta;
before(async () => {
  await limparBanco();
  const { cliente, usuario } = await criarTenant();
  conta = { clienteId: cliente.id, usuarioId: usuario.id };
});
after(async () => {
  await limparBanco();
  await encerrar();
});

/** Um valor cheio para cada tipo de coluna do PostgreSQL. */
const valorDe = (tipo) => {
  const texto = /^character(?: varying)?\((\d+)\)$/.exec(tipo);
  if (texto) return 'É"ç xyz'.slice(0, Number(texto[1]));
  const numero = /^numeric\((\d+),(\d+)\)$/.exec(tipo);
  if (numero) return Number(numero[2]) ? `1.${'123456789012345678901234567890'.slice(0, Number(numero[2]))}` : '7';
  if (tipo === 'text') return 'texto\nçã "aspas"';
  if (tipo === 'numeric') return '123456789012345678.123456789012345678';
  if (tipo === 'integer' || tipo === 'smallint') return '7';
  if (tipo === 'bigint') return '9007199254740993';
  if (tipo === 'double precision') return '0.30000000000000004';
  if (tipo === 'boolean') return 'true';
  if (tipo.startsWith('timestamp')) return '2026-01-02 03:04:05.678';
  if (tipo === 'date') return '2026-01-02';
  if (tipo === 'jsonb') return '{"a": 1.10, "b": [null, "ç"], "c": {"d": 12345678901234567890.5}}';
  if (tipo === 'text[]' || /^character varying.*\[\]$/.test(tipo)) return '{um,"dois, três"}';
  throw new Error(`tipo sem valor de teste: ${tipo}`);
};

const colunas = (tx, tabela) => tx.$queryRaw`
  SELECT a.attname::text AS nome, format_type(a.atttypid, a.atttypmod) AS tipo FROM pg_attribute a
   WHERE a.attrelid = ${`"${tabela}"`}::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' ORDER BY a.attnum`;

const gravar = async (tx, tabela, fixos) => {
  const cols = await colunas(tx, tabela);
  const nomes = cols.map((c) => `"${c.nome}"`).join(', ');
  const vals = cols.map((c, i) => `$${i + 1}::text::${c.tipo}`).join(', ');
  await tx.$executeRawUnsafe(`INSERT INTO "${tabela}" (${nomes}) VALUES (${vals})`, ...cols.map((c) => (c.nome in fixos ? fixos[c.nome] : valorDe(c.tipo))));
};

const semRegrasDeDominio = async (tx, tabela) => {
  for (const c of await tx.$queryRaw`SELECT conname::text AS nome FROM pg_constraint WHERE contype = 'c' AND conrelid = ${`"${tabela}"`}::regclass`) {
    await tx.$executeRawUnsafe(`ALTER TABLE "${tabela}" DROP CONSTRAINT "${c.nome}"`);
  }
};

const referencias = (tx, tabela) => tx.$queryRaw`
  SELECT a.attname::text AS coluna, m.relname::text AS mae FROM pg_constraint c JOIN pg_class m ON m.oid = c.confrelid
    CROSS JOIN LATERAL unnest(c.conkey, c.confkey) k(f, p)
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.f
    JOIN pg_attribute b ON b.attrelid = c.confrelid AND b.attnum = k.p AND b.attname = 'id'
   WHERE c.contype = 'f' AND c.conrelid = ${`"${tabela}"`}::regclass`;

const SEM_CHAVE = [
  ['empresa_id', 'Empresa'], ['ponto_referencia_id', 'PontoReferencia'], ['ponto_suplementacao_id', 'PontoSuplementacao'],
  ['deposito_origem_id', 'PontoSuplementacao'], ['local_estoque_id', 'LocalEstoque'],
];

/** Todas as linhas da tabela com um id, como o banco as escreve, sem a hora da última alteração. */
const retrato = async (tx, tabela, id) =>
  (await tx.$queryRawUnsafe(`SELECT (to_jsonb(x) - 'updatedAt')::text AS r FROM "${tabela}" x WHERE x."id" = $1`, id)).map((l) => l.r);

const idDe = (tabela) => `lix-${tabela}`.slice(0, 64);
const idDaMae = (tabela) => `mae-${tabela}`.slice(0, 64);

/** Grava o registro inteiro (todas as colunas cheias) e os cadastros que ele cita. */
const montar = async (tx, tabelas) => {
  const maes = new Set();
  for (const t of tabelas) {
    await semRegrasDeDominio(tx, t.tabela);
    const fixos = { id: idDe(t.tabela), cliente_id: conta.clienteId };
    if (t.por) fixos[t.por] = idDe(t.de ?? tabelas[0].tabela);
    const usar = (coluna, mae) => {
      const daPropria = mae !== t.tabela && tabelas.some((x) => x.tabela === mae);
      fixos[coluna] = daPropria ? idDe(mae) : idDaMae(mae);
      if (!daPropria) maes.add(mae);
    };
    for (const r of await referencias(tx, t.tabela)) if (r.coluna !== 'cliente_id' && r.coluna !== t.por) usar(r.coluna, r.mae);
    const nomes = (await colunas(tx, t.tabela)).map((c) => c.nome);
    for (const [coluna, mae] of SEM_CHAVE) if (!(coluna in fixos) && nomes.includes(coluna)) usar(coluna, mae);
    await gravar(tx, t.tabela, fixos);
  }
  for (const mae of maes) {
    await semRegrasDeDominio(tx, mae);
    // Outros números, códigos e nomes, para não bater com o registro nas chaves únicas.
    const outros = {};
    for (const c of await colunas(tx, mae)) {
      if (!/^(numero|codigo|nome|login|sigla|titulo)/.test(c.nome)) continue;
      if (/char|text/.test(c.tipo)) outros[c.nome] = 'mae';
      if (c.tipo === 'integer') outros[c.nome] = '99';
    }
    await gravar(tx, mae, { ...outros, id: idDaMae(mae), cliente_id: conta.clienteId });
  }
};

const apagar = async (tx, tabelas) => {
  for (const { tabela } of [...tabelas].reverse()) await tx.$executeRawUnsafe(`DELETE FROM "${tabela}" WHERE "id" = $1`, idDe(tabela));
};

describe('lixeira — a cópia devolve cada tipo inteiro', () => {
  for (const [entidade, tipo] of COM_TABELAS) {
    test(`${entidade}: ${tipo.tabelas.map((t) => t.tabela).join(', ')}`, async () => {
      const contexto = { requestId: 'teste', auth: conta };
      const { tabelas } = tipo;
      const feito = getPrismaClient().$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica');
        await montar(tx, tabelas);
        const antes = new Map();
        for (const { tabela } of tabelas) antes.set(tabela, await retrato(tx, tabela, idDe(tabela)));
        await guardarNaLixeira(contexto, tx, { entidade, id: idDe(tabelas[0].tabela) });
        await apagar(tx, tabelas);

        const item = await tx.itemLixeira.findFirst({ where: { cliente_id: conta.clienteId, entidade } });
        assert.equal(item.registro_id, idDe(tabelas[0].tabela));
        assert.equal(item.excluido_por_id, conta.usuarioId);
        assert.ok(item.nome.length > 0);
        assert.equal((item.expira_em.getTime() - item.excluido_em.getTime()) / 86400000, 30);

        assert.deepEqual(await devolverCopia(tx, conta.clienteId, item.id, tipo), { avisos: [], linhas: tabelas.length });
        for (const [i, { tabela }] of tabelas.entries()) {
          const veio = await retrato(tx, tabela, idDe(tabela));
          if (i === 0 && tipo.campos) {
            assert.deepEqual(JSON.parse(veio[0]), { ...JSON.parse(antes.get(tabela)[0]), ...tipo.campos }, tabela);
          } else assert.deepEqual(veio, antes.get(tabela), tabela);
        }
        throw DESFAZER;
      }, { timeout: 20000 });
      await assert.rejects(feito, (e) => {
        if (e !== DESFAZER) throw e;
        return true;
      });
    });
  }
});

describe('lixeira — a lista de tipos acompanha o banco', () => {
  test('tudo que sai por cascata junto com o registro está na cópia dele', async () => {
    const cascatas = await getPrismaClient().$queryRaw`
      SELECT m.relname::text AS mae, f.relname::text AS filha FROM pg_constraint c JOIN pg_class m ON m.oid = c.confrelid JOIN pg_class f ON f.oid = c.conrelid
       WHERE c.contype = 'f' AND c.confdeltype = 'c'`;
    assert.ok(cascatas.length > 0);
    for (const [entidade, tipo] of COM_TABELAS) {
      const tabelas = tipo.tabelas.map((t) => t.tabela);
      for (const c of cascatas.filter((x) => tabelas.includes(x.mae))) {
        assert.ok(tabelas.includes(c.filha), `${entidade}: ${c.filha} sai junto com ${c.mae} e não está na cópia`);
      }
    }
  });

  test('cada tipo tem rótulo, modo e permissão; conta inativa não pode nada', () => {
    for (const [entidade, tipo] of Object.entries(TIPOS_DA_LIXEIRA)) {
      assert.ok(tipo.rotulo && typeof tipo.pode === 'function', entidade);
      assert.ok(Object.values(MODOS).includes(tipo.modo), entidade);
      if (tipo.modo === MODOS.COPIA) assert.ok(tipo.tabelas?.length, entidade);
      if (tipo.modo === MODOS.SEM_VOLTA) assert.ok(tipo.porque, entidade);
      assert.equal(Boolean(tipo.pode({ ativo: false, adminReal: false, registro: null })), false, entidade);
    }
  });
});
