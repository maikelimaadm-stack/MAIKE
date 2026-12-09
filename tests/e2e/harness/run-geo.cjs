/**
 * R1 POLÍGONOS — prova VISUAL com WebGL real (Chromium + SwiftShader).
 * Dados sintéticos do harness (não é app autenticado). As cenas do desenho antigo
 * do cadastro saíram com ele; fica a do Mapa Geral (GEO-07).
 *
 * Para cada cena: queryRenderedFeatures nas camadas de preenchimento/contorno
 * + amostragem de pixels do screenshot dentro da área versus o mapa-base.
 *
 * Uso: npx vite --config tests/e2e/harness/vite.e2e.config.mjs
 *      node tests/e2e/harness/run-geo.cjs
 */
// D-PROD-354: os nomes dos pastos são desenhados pelo mapa — lidos da fonte `mg-nomes` (window.__E2E_MAPS__, só no harness).
const { chromium } = require('playwright');
const zlib = require('node:zlib');
const fs = require('node:fs');
const path = require('node:path');

const OUT = process.env.E2E_OUT || path.resolve(__dirname, '../../../docs/engineering/evidencias/maplibre-areas');
const URL = process.env.E2E_URL || 'http://localhost:5199/';

/** Decodificador PNG mínimo (RGB/RGBA 8 bits) — sem dependência nova. */
function decodePng(buf) {
  let p = 8;
  let w = 0, h = 0, ct = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y += 1) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x += 1) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[y * stride + x] = v & 255;
    }
  }
  return { w, h, at: (x, y) => { const i = Math.round(y) * stride + Math.round(x) * bpp; return [px[i], px[i + 1], px[i + 2]]; } };
}

/**
 * Prova A/B: screenshot com as camadas do desenho e outra com elas ocultas
 * (só no harness). Se o pixel interno muda, o preenchimento ESTÁ pintado ali —
 * independe da cor do mapa-base ou de áreas vizinhas por baixo.
 */
async function amostrar(p, nome, pt, camadas = ['m1-desenho-fill', 'm1-desenho-line']) {
  const file = path.join(OUT, nome);
  const com = decodePng(await p.screenshot({ path: file }));
  await p.evaluate((ids) => { const m = window.__E2E_MAPS__.at(-1); ids.forEach((id) => m.setLayoutProperty(id, 'visibility', 'none')); }, camadas);
  await idle(p);
  const sem = decodePng(await p.screenshot());
  await p.evaluate((ids) => { const m = window.__E2E_MAPS__.at(-1); ids.forEach((id) => m.setLayoutProperty(id, 'visibility', 'visible')); }, camadas);
  await idle(p);
  const dpr = com.w / p.viewportSize().width;
  const c1 = com.at(pt.x * dpr, pt.y * dpr);
  const c0 = sem.at(pt.x * dpr, pt.y * dpr);
  const delta = Math.abs(c1[0] - c0[0]) + Math.abs(c1[1] - c0[1]) + Math.abs(c1[2] - c0[2]);
  return { arquivo: nome, comCamada: c1, semCamada: c0, delta, pintado: delta >= 30 };
}

async function idle(p) {
  await p.evaluate(() => new Promise((res) => {
    const m = window.__E2E_MAPS__.at(-1);
    if (m.loaded() && !m.isMoving()) return setTimeout(res, 150);
    m.once('idle', () => setTimeout(res, 150));
  }));
}

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const R = {};

  // ── GEO-07 Mapa Geral — polígonos coloridos, ids e clique
  {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    await p.goto(URL + '?cena=geral');
    await p.waitForFunction(() => ((m) => (m?.getStyle?.() && m.getSource('mg-nomes')?.serialize?.().data?.features) || [])((window.__E2E_MAPS__ || []).at(-1)).length >= 3, null, { timeout: 30000 });
    await idle(p);
    const info = await p.evaluate(() => {
      const m = window.__E2E_MAPS__.at(-1);
      const fs = m.queryRenderedFeatures({ layers: ['mg-areas-fill'] });
      const r = m.getCanvas().getBoundingClientRect();
      const ids = [...new Set(fs.map((f) => f.properties.id))].sort();
      const pontos = {};
      for (const id of ids) {
        const f = m.getSource('mg-areas').serialize().data.features.find((x) => x.properties.id === id);
        const ring = f.geometry.coordinates[0];
        const pt = m.project([ring[0][0] + (ring[2][0] - ring[0][0]) * 0.2, ring[0][1] + (ring[2][1] - ring[0][1]) * 0.2]);
        pontos[id] = { x: r.left + pt.x, y: r.top + pt.y, fill: f.properties.fill };
      }
      return { ids, pontos, linha: m.queryRenderedFeatures({ layers: ['mg-areas-line'] }).length };
    });
    R.GEO07_ids = info.ids;
    R.GEO07_divisas = info.linha;
    R.GEO07_pixels = {};
    for (const [id, pt] of Object.entries(info.pontos)) {
      const r = await amostrar(p, 'r1-geo07-mapa-geral.png', pt, ['mg-areas-fill']);
      R.GEO07_pixels[id] = { fill: pt.fill, comCamada: r.comCamada, semCamada: r.semCamada, pintado: r.pintado };
    }
    // clique no interior de a1 → hitArea/handler aponta o ID correto (sem painel: só curral abre)
    const pt3 = info.pontos.a3;
    await p.mouse.click(pt3.x, pt3.y);
    await p.waitForTimeout(800);
    R.GEO07_clique_curral_abre_detalhe = await p.isVisible('[role=dialog]');
    await p.close();
  }

  fs.writeFileSync(path.join(OUT, 'r1-geo-resultado.json'), JSON.stringify(R, null, 1));
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})().catch((e) => { console.error('FALHA', e); process.exit(1); });
