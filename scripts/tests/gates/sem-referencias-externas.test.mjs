import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { makeTempDir, cleanup, writeFile, initGitRepo } from './helpers.mjs';
import {
  candidatosDaLinha,
  linhaTemNome,
  scan,
  NOMES_PROIBIDOS_SHA256,
  TAMANHOS_DOS_NOMES,
} from '../../gates/gate-sem-referencias-externas.mjs';

// Nomes inventados para o teste (nenhum nome real entra no repositório).
const sha = (t) => createHash('sha256').update(t).digest('hex');
const HASHES = new Set([sha('zorbafarm'), sha('pastoplus')]);
const TAMANHOS = [9];

describe('gate:sem-referencias-externas (R13)', () => {
  test('acha o nome em qualquer grafia: maiúscula, acento, camelCase, domínio e nome composto', () => {
    for (const linha of [
      'como no ZorbaFarm',
      'COMO NO ZORBAFARM',
      'como no Zorba Farm',
      'comoZorbaFarm()',
      'https://help.zorbafarm.com/x',
      'o Pasto Plus faz assim',
      'o Pastó Plüs faz assim',
    ]) {
      assert.equal(linhaTemNome(linha, HASHES, TAMANHOS), true, linha);
    }
  });

  test('não acusa texto sem o nome', () => {
    for (const linha of ['como no app de referência', 'zorba e farm separados por outra palavra zorba x farm', 'pasto']) {
      assert.equal(linhaTemNome(linha, HASHES, TAMANHOS), false, linha);
    }
  });

  test('só confere candidatos do tamanho dos nomes', () => {
    assert.deepEqual(candidatosDaLinha('ab cd', [4]), ['abcd']);
  });

  test('a lista guarda só sha256 e os tamanhos batem com a quantidade de nomes', () => {
    assert.ok(NOMES_PROIBIDOS_SHA256.length > 0);
    for (const h of NOMES_PROIBIDOS_SHA256) assert.match(h, /^[0-9a-f]{64}$/);
    assert.equal(new Set(NOMES_PROIBIDOS_SHA256).size, NOMES_PROIBIDOS_SHA256.length);
    assert.ok(TAMANHOS_DOS_NOMES.every((n) => Number.isInteger(n) && n > 0));
  });

  test('varre o repositório: conteúdo e nome do arquivo, ignorando binário e package-lock', () => {
    const d = makeTempDir('maike-sem-ref-');
    writeFile(d, 'README.md', '# projeto\n');
    writeFile(d, 'src/a.js', 'const x = 1;\n// como o ZorbaFarm\n');
    writeFile(d, 'docs/RELATORIO-ZORBAFARM.md', 'limpo\n');
    writeFile(d, 'package-lock.json', '{"zorbafarm": 1}\n');
    initGitRepo(d);
    const achados = scan(d, HASHES, TAMANHOS);
    assert.deepEqual(achados, [
      { file: 'docs/RELATORIO-ZORBAFARM.md', line: 0 },
      { file: 'src/a.js', line: 2 },
    ]);
    cleanup(d);
  });
});
