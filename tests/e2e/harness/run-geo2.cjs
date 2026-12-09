/**
 * R1 POLÍGONOS — GEO-09 (troca de empresa A→B→A) com WebGL real. O GEO-08
 * (gravar e reabrir no desenho antigo do cadastro) saiu com ele.
 * NÃO é backend nem app autenticado.
 *
 * Uso: npx vite --config tests/e2e/harness/vite.e2e.config.mjs ; node tests/e2e/harness/run-geo2.cjs
 */
// D-PROD-354: os nomes dos pastos são desenhados pelo mapa — lidos da fonte `mg-nomes` (window.__E2E_MAPS__, só no harness).
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const OUT = process.env.E2E_OUT || path.resolve(__dirname, '../../../docs/engineering/evidencias/maplibre-areas');
const URL = process.env.E2E_URL || 'http://localhost:5199/';

const idle = (p) => p.evaluate(() => new Promise((res) => {
  const m = window.__E2E_MAPS__.at(-1);
  if (m.loaded() && !m.isMoving()) return setTimeout(res, 150);
  m.once('idle', () => setTimeout(res, 150));
}));

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const R = {};

  // ───────────── GEO-09
  {
    const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
    await p.goto(URL + '?cena=geral');
    await p.waitForFunction(() => ((m) => (m?.getStyle?.() && m.getSource('mg-nomes')?.serialize?.().data?.features) || [])((window.__E2E_MAPS__ || []).at(-1)).length >= 3, null, { timeout: 30000 });
    await idle(p);
    const snap = () => p.evaluate(() => {
      const m = window.__E2E_MAPS__.at(-1);
      return {
        labels: ((m) => (m?.getStyle?.() && m.getSource('mg-nomes')?.serialize?.().data?.features) || [])((window.__E2E_MAPS__ || []).at(-1)).map((f) => f.properties.nome),
        lotes: [...document.querySelectorAll('.mg-lote-count')].map((e) => e.textContent),
        fonteAreas: m.getSource('mg-areas').serialize().data.features.map((f) => f.properties.id),
        pintadas: [...new Set(m.queryRenderedFeatures({ layers: ['mg-areas-fill'] }).map((f) => f.properties.id))].sort(),
      };
    });
    R.GEO09_A = await snap();
    await p.evaluate(() => { window.__E2E_ATRASO__ = 1500; window.__E2E_EMPRESA__ = 'emp-b'; window.dispatchEvent(new Event('e2e-empresa')); });
    await p.waitForTimeout(400);
    R.GEO09_B_pendente = await snap();
    await p.waitForFunction(() => ((m) => (m?.getStyle?.() && m.getSource('mg-nomes')?.serialize?.().data?.features) || [])((window.__E2E_MAPS__ || []).at(-1)).some((f) => f.properties.nome.includes('RETIRO B1')), null, { timeout: 15000 });
    await p.waitForTimeout(1500);
    await idle(p);
    R.GEO09_B = await snap();
    await p.screenshot({ path: path.join(OUT, 'r1-geo09-empresa-b.png') });
    await p.evaluate(() => { window.__E2E_EMPRESA__ = 'emp-e2e'; window.dispatchEvent(new Event('e2e-empresa')); });
    await p.waitForTimeout(400);
    R.GEO09_A2_pendente = await snap();
    await p.waitForFunction(() => ((m) => (m?.getStyle?.() && m.getSource('mg-nomes')?.serialize?.().data?.features) || [])((window.__E2E_MAPS__ || []).at(-1)).length >= 3, null, { timeout: 15000 });
    await p.waitForTimeout(1200);
    await idle(p);
    R.GEO09_A2 = await snap();
    R.GEO09_visao_por_empresa = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('mapa_geral_view_')).sort());
    await p.close();
  }

  fs.writeFileSync(path.join(OUT, 'r1-geo2-resultado.json'), JSON.stringify(R, null, 1));
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})().catch((e) => { console.error('FALHA', e); process.exit(1); });
