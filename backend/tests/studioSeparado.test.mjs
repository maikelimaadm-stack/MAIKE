/**
 * D-PROD-873 — o MAK Studio roda sem o MAIKE. Numa pasta com o código do Studio e mais nada, e num banco só com as tabelas
 * dele, um sistema de mentira com outra porta conta a história da Saída de madeira do começo ao fim (`studioSeparado/historia.mjs`):
 * criar, publicar, lançar com e sem internet, a automação avisar, o relatório somar, e quem não vê valores não ver em lugar nenhum.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { getPrismaClient } from '../src/database/prismaClient.js';
import { encerrar } from './helpers.mjs';
import { DO_MAIKE, montarSistema, rodarHistoria } from './studioSeparado/montagem.mjs';

const BANCO = 'studio_separado';
const url = () => { const u = new URL(String(process.env.DATABASE_URL)); u.pathname = `/${BANCO}`; return u.toString(); };
const apagarBanco = () => getPrismaClient().$executeRawUnsafe(`DROP DATABASE IF EXISTS ${BANCO} WITH (FORCE)`);
let sistema;

before(async () => {
  await apagarBanco();
  await getPrismaClient().$executeRawUnsafe(`CREATE DATABASE ${BANCO}`);
  sistema = montarSistema({ url: url() });
});
after(async () => {
  sistema?.desmontar();
  await apagarBanco();
  await encerrar();
});

describe('D-PROD-873: o MAK Studio separado do MAIKE', () => {
  test('na pasta não há nada do MAIKE, nem a porta dele', () => {
    for (const x of [...DO_MAIKE, 'backend/src/modules', 'backend/src/shared', 'backend/src/database', 'src']) assert.equal(existsSync(join(sistema.pasta, x)), false, x);
  });
  test('a história da Saída de madeira passa inteira', async () => {
    const { codigo, saida } = await rodarHistoria(sistema.pasta, url());
    assert.equal(codigo, 0, saida);
  });
  test('um import do MAIKE dentro do Studio derruba a prova', async () => {
    appendFileSync(join(sistema.pasta, 'backend/src/plataforma/studio/armazem.js'), "\nimport '../../database/prismaClient.js';\n");
    const { codigo, saida } = await rodarHistoria(sistema.pasta, url());
    assert.notEqual(codigo, 0);
    assert.match(saida, /Cannot find module '[^']*database\/prismaClient\.js'/);
  });
});
