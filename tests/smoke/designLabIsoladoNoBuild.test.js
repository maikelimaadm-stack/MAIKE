import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { designLabNoBuild } from '../../scripts/vite/designLabBuild.mjs';

describe('Design Lab isolado no build', () => {
  it('produção nunca inclui o Lab, nem com MAIKE_DESIGN_LAB=1 ou a branch técnica', () => {
    expect(designLabNoBuild({ VERCEL_ENV: 'production' })).toBe(false);
    expect(designLabNoBuild({ VERCEL_ENV: 'production', MAIKE_DESIGN_LAB: '1' })).toBe(false);
    expect(designLabNoBuild({ VERCEL_ENV: 'production', NODE_ENV: 'production', MAIKE_DESIGN_LAB: '1', VERCEL_GIT_COMMIT_REF: 'codex/maike-ds-g4-01-preview' })).toBe(false);
  });
  it('preview: branch fixa ou variável explícita; outra branch sem variável não', () => {
    expect(designLabNoBuild({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'codex/maike-ds-g4-01-preview' })).toBe(true);
    expect(designLabNoBuild({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'outra', MAIKE_DESIGN_LAB: '1' })).toBe(true);
    expect(designLabNoBuild({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'outra' })).toBe(false);
    expect(designLabNoBuild({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'outra', MAIKE_DESIGN_LAB: '0' })).toBe(false);
  });
  it('local: só com MAIKE_DESIGN_LAB=1 e fora de NODE_ENV=production', () => {
    expect(designLabNoBuild({})).toBe(false);
    expect(designLabNoBuild({ MAIKE_DESIGN_LAB: '1' })).toBe(true);
    expect(designLabNoBuild({ NODE_ENV: 'production', MAIKE_DESIGN_LAB: '1' })).toBe(false);
  });
  it('vite.config usa a função e define a constante do build', () => {
    const cfg = readFileSync('vite.config.js', 'utf8');
    expect(cfg).toContain("designLabNoBuild(process.env)");
    expect(cfg).toContain("'import.meta.env.MAIKE_DESIGN_LAB'");
  });
  it('App.jsx só importa o Lab sob a constante de build e em nenhum outro ponto do src', () => {
    const app = readFileSync('src/App.jsx', 'utf8');
    const imports = app.match(/import\(['"][^'"]*design-lab[^'"]*['"]\)/gi) || [];
    expect(imports).toHaveLength(1);
    expect(app).toMatch(/DESIGN_LAB_BUILD\s*\?\s*lazy\(\(\)\s*=>\s*import\('@\/components\/design-lab\/DesignLab'\)\)\s*:\s*null/);
    expect(app).not.toMatch(/^import .*design-lab/im);
    expect(readFileSync('src/config/runtimeConfig.js', 'utf8')).toContain('import.meta.env.MAIKE_DESIGN_LAB === true');
  });
});
