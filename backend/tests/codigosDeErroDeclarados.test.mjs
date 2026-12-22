/**
 * D-PROD-704 — todo código de erro que o servidor lança está no catálogo (`errorCodes.js`). Fora dele, a recusa vira
 * 500 "erro interno": a pessoa não sabe o motivo e a fila do aparelho repete o pedido sem fim. Já aconteceu três vezes
 * (D-PROD-99, D-PROD-137 e a varredura de rotas); aqui o código novo reprova antes de ir ao ar.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ehCodigoConhecido } from '../src/shared/errors/errorCodes.js';

const RAIZ = fileURLToPath(new URL('../src', import.meta.url));
/** @param {string} pasta @returns {string[]} */
const arquivos = (pasta) =>
  readdirSync(pasta, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arquivos(join(pasta, e.name)) : e.name.endsWith('.js') ? [join(pasta, e.name)] : []));

test('todo `new AppError(CÓDIGO)` usa um código declarado', () => {
  let lancados = 0;
  const fora = [];
  for (const arquivo of arquivos(RAIZ)) {
    for (const [, codigo] of readFileSync(arquivo, 'utf8').matchAll(/new AppError\(\s*['"]([A-Z0-9_]+)['"]/g)) {
      lancados += 1;
      if (!ehCodigoConhecido(codigo)) fora.push(`${codigo} em ${relative(RAIZ, arquivo)}`);
    }
  }
  assert.ok(lancados > 500, `só ${lancados} lançamentos encontrados: a busca deixou de enxergar o código`);
  assert.deepEqual(fora, []);
});
