// D-PROD-730 — gate:fronteira-plataforma.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, makeTempDir, runGate, writeFile } from './helpers.mjs';

/** @param {(dir: string) => void} corpo */
const emPasta = (corpo) => {
  const dir = makeTempDir();
  try { corpo(dir); } finally { cleanup(dir); }
};
const rodar = (dir) => runGate('gate-fronteira-plataforma.mjs', { cwd: dir, env: { FRONTEIRA_ROOT: dir } });

describe('gate:fronteira-plataforma (D-PROD-730)', () => {
  test('dentro da fronteira passa; a porta importa o que precisar', () => emPasta((dir) => {
    writeFile(dir, 'compartilhado/plataforma/index.js', "export * from './decimal.js';\n// import x from 'react';\n");
    writeFile(dir, 'compartilhado/plataforma/decimal.js', 'export const a = 1;\n');
    writeFile(dir, 'backend/src/plataforma/rotas.js', "import { a } from '../../../compartilhado/plataforma/index.js';\nimport './ler.js';\nexport const b = a;\n");
    writeFile(dir, 'backend/src/plataforma/ler.js', 'export const c = 1;\n');
    writeFile(dir, 'backend/src/plataforma/porta/index.js', "import { Prisma } from '@prisma/client';\nimport '../../modules/x.js';\nimport '../rotas.js';\nexport const p = Prisma;\n");
    writeFile(dir, 'src/makStudio/Tela.jsx', "import React from 'react';\nimport '../../compartilhado/plataforma/index.js';\nexport default React;\n");
    const r = rodar(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /5 arquivo/);
  }));

  for (const [nome, arquivo, codigo, esperado] of [
    ['compartilhado com pacote', 'compartilhado/a.js', "import x from 'react';\n", /importa o pacote "react"/],
    ['compartilhado com o app', 'compartilhado/a.js', "export { x } from '../src/lib/x.js';\n", /importa src\/lib\/x\.js/],
    ['compartilhado com pasta de nome parecido', 'compartilhado/a.js', "import '../compartilhado2/x.js';\n", /compartilhado2\/x\.js/],
    ['plataforma com módulo do servidor', 'backend/src/plataforma/a.js', "import {\n  x,\n} from '../modules/x.js';\n", /importa backend\/src\/modules\/x\.js/],
    ['plataforma com import tardio', 'backend/src/plataforma/a.js', "export const f = () => import('../modules/x.js');\n", /importa backend\/src\/modules\/x\.js/],
    ['plataforma que importa a porta', 'backend/src/plataforma/a.js', "import './porta/portaMaike.js';\n", /importa a porta/],
    ['caminho montado em execução', 'backend/src/plataforma/a.js', 'export const f = (n) => import(`../modules/${n}.js`);\n', /import montado em execução/],
    ['aplicativo com o resto da tela', 'src/makStudio/a.js', "import '@/components/x.js';\n", /importa src\/components\/x\.js/],
  ]) test(`reprova: ${nome}`, () => emPasta((dir) => {
    writeFile(dir, arquivo, codigo);
    const r = rodar(dir);
    assert.equal(r.status, 1);
    assert.match(r.stderr, esperado);
  }));
});
