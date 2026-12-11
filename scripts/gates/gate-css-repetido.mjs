#!/usr/bin/env node
/**
 * Gate: ratchet de CSS repetido (G4). Roda o inventário do design system e falha se
 * exactRepeatedRules passar do limite de config/css-repetido-g4.json. O limite só desce.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { maxExactRepeatedRules } = JSON.parse(readFileSync('config/css-repetido-g4.json', 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'css-rep-'));
try {
  const saida = join(dir, 'inventario.json');
  execFileSync('node', ['scripts/dev/inventario-design-system.mjs', saida], { stdio: 'ignore' });
  const atual = JSON.parse(readFileSync(saida, 'utf8')).exactRepeatedRules.length;
  if (atual > maxExactRepeatedRules) {
    console.error(`CSS-REPETIDO: ${atual} regras repetidas (limite ${maxExactRepeatedRules}). Rode node scripts/dev/resolver-css-repetido.mjs e veja docs/engineering/MAIKE-G4-CSS-REPETIDO.md.`);
    process.exit(1);
  }
  console.log(`gate:css-repetido OK — ${atual} (limite ${maxExactRepeatedRules})${atual < maxExactRepeatedRules ? '; baixe o limite em config/css-repetido-g4.json' : ''}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
