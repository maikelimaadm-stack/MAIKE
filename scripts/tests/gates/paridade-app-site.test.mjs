import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { makeTempDir, cleanup, writeFile, runGate, REPO_ROOT } from './helpers.mjs';
import { perguntaPelaPlataforma, scan, LISTA } from '../../gates/gate-paridade-app-site.mjs';

const lista = (permitidos) => ({ permitidos });

describe('gate:paridade-app-site (R14, D-PROD-445)', () => {
  test('reconhece as formas de perguntar pela plataforma; comentário não conta', () => {
    for (const linha of [
      'if (Capacitor.isNativePlatform()) x()',
      'Capacitor.getPlatform() === "android"',
      'if (isAppNativo()) return',
      'const n = ehMapaGoogleNativo();',
      'Capacitor.isPluginAvailable("X")',
      'if (!ehIos()) return false;',
      'if (ehAppNativo()) return confirmarNativo(p);',
    ]) {
      assert.equal(perguntaPelaPlataforma(linha), true, linha);
    }
    assert.equal(perguntaPelaPlataforma('// no app, isAppNativo() decide'), false);
    assert.equal(perguntaPelaPlataforma(' * isNativePlatform no comentário'), false);
    assert.equal(perguntaPelaPlataforma('const largura = useMediaQuery("(min-width: 1024px)")'), false);
  });

  test('arquivo fora da lista que pergunta pela plataforma falha (R14-SO-NO-APP)', () => {
    const dir = makeTempDir();
    try {
      writeFile(dir, LISTA, lista([{ arquivo: 'src/ok.js', motivo: 'aparelho' }]));
      writeFile(dir, 'src/ok.js', 'export const a = () => isAppNativo();\n');
      writeFile(dir, 'src/tela.jsx', 'export const b = () => (isAppNativo() ? 1 : 2);\n');
      const falhas = scan(dir);
      assert.deepEqual(falhas.map((f) => f.codigo), ['R14-SO-NO-APP']);
      assert.match(falhas[0].msg, /src\/tela\.jsx/);
      const r = runGate('gate-paridade-app-site.mjs', { cwd: dir, env: { PARIDADE_ROOT: dir } });
      assert.equal(r.status, 1);
      assert.match(r.stderr, /R14-SO-NO-APP/);
    } finally {
      cleanup(dir);
    }
  });

  test('a lista é exata: item que não pergunta mais e item sem motivo falham', () => {
    const dir = makeTempDir();
    try {
      writeFile(dir, LISTA, lista([{ arquivo: 'src/velho.js', motivo: 'aparelho' }, { arquivo: 'src/ok.js', motivo: '' }]));
      writeFile(dir, 'src/velho.js', 'export const a = 1;\n');
      writeFile(dir, 'src/ok.js', 'export const a = () => isAppNativo();\n');
      const codigos = scan(dir).map((f) => f.codigo).sort();
      assert.deepEqual(codigos, ['R14-LISTA-SOBRANDO', 'R14-SEM-MOTIVO']);
    } finally {
      cleanup(dir);
    }
  });

  test('o repositório passa', () => {
    assert.deepEqual(scan(REPO_ROOT), []);
  });
});
