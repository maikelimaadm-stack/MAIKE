#!/usr/bin/env node
/**
 * Gate: ratchet de CSS repetido (G4). Repetição real = mesmo contexto (at-rules/keyframes) + seletor + corpo.
 * Falha se exactRepeatedRules passar do limite de config/css-repetido-g4.json. O limite só desce.
 */
import { readFileSync } from 'node:fs';
import { contarRepeticaoReal } from '../dev/css-repetido-lib.mjs';

const { maxExactRepeatedRules } = JSON.parse(readFileSync('config/css-repetido-g4.json', 'utf8'));
const { exactRepeatedRules: atual, exactRepeatedRulesSemContexto } = contarRepeticaoReal();
if (atual > maxExactRepeatedRules) {
  console.error(`CSS-REPETIDO: ${atual} regras repetidas (limite ${maxExactRepeatedRules}). Rode node scripts/dev/resolver-css-repetido.mjs e veja docs/engineering/MAIKE-G4-CSS-REPETIDO.md.`);
  process.exit(1);
}
console.log(`gate:css-repetido OK — ${atual} (limite ${maxExactRepeatedRules}; sem contexto, só informativo: ${exactRepeatedRulesSemContexto})${atual < maxExactRepeatedRules ? '; baixe o limite em config/css-repetido-g4.json' : ''}`);
