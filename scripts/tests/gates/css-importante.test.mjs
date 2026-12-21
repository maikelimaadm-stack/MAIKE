/** Catraca de `!important` (D-PROD-656). */
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO_ROOT, makeTempDir, cleanup } from './helpers.mjs';

const GATE = join(REPO_ROOT, 'scripts/gates/gate-css-importante.mjs');
const pastas = [];
after(() => pastas.forEach((p) => cleanup(p)));

const rodar = (css, limite) => {
  const raiz = makeTempDir('css-importante-');
  pastas.push(raiz);
  mkdirSync(join(raiz, 'src'));
  mkdirSync(join(raiz, 'config'));
  writeFileSync(join(raiz, 'src/a.css'), css);
  writeFileSync(join(raiz, 'config/css-importante.json'), JSON.stringify({ maxImportante: limite }));
  spawnSync('git', ['init', '-q'], { cwd: raiz });
  return spawnSync(process.execPath, [GATE], { cwd: raiz, encoding: 'utf8', env: { ...process.env, CSS_IMPORTANTE_ROOT: raiz } });
};

describe('gate:css-importante', () => {
  test('CI-01 no limite passa; comentário e texto não contam', () => {
    const r = rodar('/* !important */ .a { color: red !important; content: "!important"; }', 1);
    assert.equal(r.status, 0, r.stderr);
  });
  test('CI-02 um a mais reprova e diz o arquivo', () => {
    const r = rodar('.a { color: red !important; } .b { @apply p-2 !important; }', 1);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /CSS-IMPORTANTE: 2/);
    assert.match(r.stderr, /src\/a\.css/);
  });
  test('CI-03 o repositório está no limite, sem folga escondida', () => {
    const r = spawnSync(process.execPath, [GATE], { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });
});
