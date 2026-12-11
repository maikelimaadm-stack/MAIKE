import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('CSS repetido (G4)', () => {
  it('exactRepeatedRules do inventário não passa do limite do ratchet', () => {
    const { maxExactRepeatedRules } = JSON.parse(readFileSync('config/css-repetido-g4.json', 'utf8'));
    const dir = mkdtempSync(join(tmpdir(), 'css-rep-'));
    try {
      const saida = join(dir, 'inv.json');
      execFileSync('node', ['scripts/dev/inventario-design-system.mjs', saida], { stdio: 'ignore' });
      const { exactRepeatedRules } = JSON.parse(readFileSync(saida, 'utf8'));
      expect(exactRepeatedRules.length).toBeLessThanOrEqual(maxExactRepeatedRules);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 240000);
});
