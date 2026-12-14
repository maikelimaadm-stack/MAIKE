import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { contarRepeticaoReal } from '../../scripts/dev/css-repetido-lib.mjs';

describe('CSS repetido (G4)', () => {
  it('repetição real (mesmo contexto) não passa do limite do ratchet', () => {
    const { maxExactRepeatedRules } = JSON.parse(readFileSync('config/css-repetido-g4.json', 'utf8'));
    expect(contarRepeticaoReal().exactRepeatedRules).toBeLessThanOrEqual(maxExactRepeatedRules);
  }, 60000);
  it('o contexto separa passos de @keyframes e @media diferentes', () => {
    const { exactRepeatedRules, exactRepeatedRulesSemContexto } = contarRepeticaoReal();
    expect(exactRepeatedRules).toBeLessThanOrEqual(exactRepeatedRulesSemContexto);
  }, 60000);
});
