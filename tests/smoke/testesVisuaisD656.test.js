/** D-PROD-656 — o contêiner, a versão e os quadros dos testes visuais andam juntos; os dados sintéticos continuam no contrato. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CONTRATOS_DS } from '@/lib/designSystem/contratos';
import { criarServidorSintetico } from '../visual/servidorSintetico.mjs';

const ler = (/** @type {string} */ c) => readFileSync(c, 'utf8');
const pedir = (/** @type {any} */ s, /** @type {string} */ path, method = 'GET') => s({ method, path, query: new URLSearchParams('empresa_id=emp-1'), body: null });

describe('testes visuais', () => {
  it('o contêiner da CI tem a mesma versão do pacote, fixa', () => {
    const versao = JSON.parse(ler('package.json')).devDependencies['@playwright/test'];
    expect(versao).toMatch(/^\d+\.\d+\.\d+$/);
    expect(ler('.github/workflows/visual.yml')).toContain(`mcr.microsoft.com/playwright:v${versao}-noble`);
  });

  it('a pasta das imagens não entra no site e a CI não aprova sozinha', () => {
    const config = ler('playwright.config.mjs');
    expect(config).toContain("process.env.CI ? 'none' : 'missing'");
    expect(ler('.github/workflows/visual.yml')).toContain('contents: read');
  });

  it('todo quadro do laboratório tem um teste com o mesmo título', () => {
    const lab = ler('src/components/design-lab/DesignLab.jsx') + ler('src/components/design-lab/AmostrasExtras.jsx');
    const titulos = [...lab.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1]);
    const spec = ler('tests/visual/componentes.spec.mjs');
    expect(titulos.length).toBeGreaterThanOrEqual(10);
    for (const t of titulos) expect(spec, t).toContain(`'${t}'`);
  });

  it('o servidor sintético responde o que as telas leem, recusa gravação e não divide estado', async () => {
    const s = criarServidorSintetico();
    expect((await pedir(s, '/auth/contexto')).body).toMatchObject({ papel_tenant: 'admin' });
    expect((await pedir(s, '/produtos/page')).body.items).toHaveLength(5);
    expect((await pedir(s, '/estoque/saldo')).body.items).toHaveLength(4);
    expect((await pedir(s, '/operacoes-financeiras')).status).toBe(200);
    expect((await pedir(s, '/rota-qualquer')).body).toEqual([]);
    expect((await pedir(s, '/produtos', 'POST')).status).toBe(503);
    expect(criarServidorSintetico()).not.toBe(s);
  });

  it('toda família do design system tem algo a conferir', () => {
    for (const c of CONTRATOS_DS) expect(Object.keys(c.atributos).length + c.estrutura.length, c.id).toBeGreaterThan(0);
  });
});
