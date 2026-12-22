/**
 * D-PROD-702 — apoio dos testes do diagnóstico de integridade (não é arquivo de teste).
 *
 * `fixtures/diagnostico-integridade/casos.sql` tem, para cada regra, dados certos e violados, os mesmos em dois clientes.
 * Cada caso roda numa transação que é SEMPRE desfeita: nada fica no banco, nem as funções de apoio (`base.sql`).
 */
import { readFileSync } from 'node:fs';

import { getPrismaClient } from '../src/database/prismaClient.js';

const lerSql = (nome) => readFileSync(new URL(`./fixtures/diagnostico-integridade/${nome}`, import.meta.url), 'utf8');
const BASE = lerSql('base.sql');

/** @type {Array<{ codigo: string, espera: string[], sql: string }>} */
export const CASOS = lerSql('casos.sql').split(/^-- caso: /m).slice(1).map((bloco) => {
  const [codigo, espera, ...sql] = bloco.split('\n');
  return { codigo: codigo.trim(), espera: espera.replace('-- espera:', '').trim().split(/\s+/).filter(Boolean), sql: sql.join('\n') };
});

/** Várias instruções de uma vez (o Prisma só aceita uma por chamada). @param {any} tx @param {string} sql */
const executar = (tx, sql) => tx.$executeRawUnsafe(`DO $instrucoes$ BEGIN EXECUTE $texto$${sql}$texto$; END $instrucoes$`);

class Desfazer extends Error {}

/**
 * Monta os dados nos clientes A e B, fecha a transação para escrita e chama `conferir(tx)`; no fim, desfaz tudo.
 * @param {string|null} sql nulo = só a base (nenhum dado da regra) @param {(tx: any) => Promise<void>} conferir
 */
export const comDados = async (sql, conferir) => {
  try {
    await getPrismaClient().$transaction(async (tx) => {
      await executar(tx, `${BASE}\nSELECT fx.base('A'); SELECT fx.base('B');`);
      if (sql !== null) for (const c of ['A', 'B']) await executar(tx, sql.replaceAll('{c}', c));
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      await conferir(tx);
      throw new Desfazer();
    }, { timeout: 60000, maxWait: 10000 });
  } catch (erro) {
    if (!(erro instanceof Desfazer)) throw erro;
  }
};
