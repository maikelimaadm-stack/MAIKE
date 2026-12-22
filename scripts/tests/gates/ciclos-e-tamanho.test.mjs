// D-PROD-704 — gate:ciclos e gate:tamanho-do-app.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { cleanup, makeTempDir, runGate, writeFile } from './helpers.mjs';
import { acharCiclos } from '../../gates/lib/ciclos.mjs';

/** @param {(dir: string) => void} corpo */
const emPasta = (corpo) => {
  const dir = makeTempDir();
  try { corpo(dir); } finally { cleanup(dir); }
};

describe('gate:ciclos (D-PROD-704)', () => {
  const rodar = (dir) => runGate('gate-ciclos.mjs', { cwd: dir, env: { CICLOS_ROOT: dir } });

  test('acha a roda de dois e de três; import() tardio, comentário e pacote não contam', () => emPasta((dir) => {
    writeFile(dir, 'src/a.js', "import { b } from './b';\nexport const a = b;\n");
    writeFile(dir, 'src/b.js', "import { a } from '@/a.js';\nexport const b = () => a;\n");
    writeFile(dir, 'src/c.js', "export { d } from './d';\nimport react from 'react';\n");
    writeFile(dir, 'src/d.js', "import './e/index.js';\nexport const d = 1;\n");
    writeFile(dir, 'src/e/index.js', "import {\n  d,\n} from '../c';\nexport const e = d;\n");
    writeFile(dir, 'src/f.js', "// import './g';\nexport const f = () => import('./g');\n");
    writeFile(dir, 'src/g.js', "import { f } from './f';\nexport const g = f;\n");
    assert.deepEqual(acharCiclos(dir, ['src']).ciclos, [['src/a.js', 'src/b.js'], ['src/c.js', 'src/d.js', 'src/e/index.js']]);
  }));

  test('ciclo novo reprova; o da lista passa; o resolvido tem de sair da lista', () => emPasta((dir) => {
    writeFile(dir, 'src/a.js', "import './b';\n");
    writeFile(dir, 'src/b.js', "import './a';\n");
    writeFile(dir, 'config/ciclos-permitidos.json', { pastas: ['src'], ciclos: [] });
    const novo = rodar(dir);
    assert.equal(novo.status, 1);
    assert.match(novo.stderr, /CICLO-NOVO.*src\/a\.js ↔ src\/b\.js/);
    writeFile(dir, 'config/ciclos-permitidos.json', { pastas: ['src'], ciclos: [['src/a.js', 'src/b.js']] });
    assert.equal(rodar(dir).status, 0);
    writeFile(dir, 'src/b.js', 'export const b = 1;\n');
    const resolvido = rodar(dir);
    assert.equal(resolvido.status, 1);
    assert.match(resolvido.stderr, /CICLO-RESOLVIDO/);
  }));
});

describe('gate:tamanho-do-app (D-PROD-704)', () => {
  const rodar = (dir) => runGate('gate-tamanho-do-app.mjs', { cwd: dir, env: { TAMANHO_ROOT: dir } });
  const limites = (js_inicial) => ({ limites_kb_gzip: { js_inicial, css_inicial: 5, maior_pedaco_js: 50, js_total: 100, css_total: 5 } });

  test('sem build reprova; cabe → passa; pacote inicial maior que o limite → reprova e diz qual', () => emPasta((dir) => {
    writeFile(dir, 'config/tamanho-do-app.json', limites(30));
    assert.match(rodar(dir).stderr, /não há build/);
    writeFile(dir, 'dist/index.html', '<script type="module" src="/assets/index-1.js"></script><link rel="stylesheet" href="/assets/index-1.css">');
    // Texto sorteado não comprime: ~20 KB continuam perto disso no gzip.
    writeFile(dir, 'dist/assets/index-1.js', randomBytes(13_000).toString('base64'));
    writeFile(dir, 'dist/assets/index-1.css', 'a{color:red}');
    writeFile(dir, 'dist/assets/Tela-2.js', randomBytes(26_000).toString('base64'));
    const ok = rodar(dir);
    assert.equal(ok.status, 0, ok.stderr);
    writeFile(dir, 'config/tamanho-do-app.json', limites(5));
    const grande = rodar(dir);
    assert.equal(grande.status, 1);
    assert.match(grande.stderr, /js_inicial passou do limite/);
    assert.match(grande.stderr, /Tela-2\.js/);
  }));
});
