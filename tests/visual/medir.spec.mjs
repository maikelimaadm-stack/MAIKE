/** Medida avulsa (não vai para a main): quanto o navegador trabalha para mostrar 2.000 registros. */
import { expect, test } from './telaDeTeste.mjs';
import { criarServidorSintetico } from './servidorSintetico.mjs';

test.use({ comStudio: 'em-uso' });
test.setTimeout(240_000);
const TOTAL = 2000;
const especies = ['o_eucalipto', 'o_pinus', 'o_teca'];
const muitos = async () => {
  const s = criarServidorSintetico({ comStudio: 'em-uso' });
  await new Promise((r) => setTimeout(r, 300));
  const r = await s({ method: 'GET', path: '/studio/registros', query: new URLSearchParams({ modulo_id: 'mod_1', empresa_id: 'emp-1', ambiente: 'real', limite: '50' }), body: null });
  const base = r.body.registros;
  if (!base?.length) throw new Error(JSON.stringify(r).slice(0, 400));
  return Array.from({ length: TOTAL }, (_, i) => {
    const b = base[i % base.length]; const dia = `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`;
    return { ...b, id: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`, numero: 100_000 - i, titulo: `${b.titulo} ${i}`, valores: { ...b.valores, c_data: dia, c_especie: especies[i % 3] } };
  });
};
for (const [aparelho, freio] of [['computador', 1], ['celular', 4], ['celular simples', 6]]) {
  test(`medir ${aparelho}`, async ({ page }, info) => {
    test.skip(!(aparelho === 'computador' ? ['computador-claro'] : ['celular-claro']).includes(info.project.name));
    const todos = await muitos();
    await page.route(/\/api\/native\/studio\/aparelho\//, (rota) => rota.fulfill({ status: 503, body: '{}' }));
    await page.route(/\/api\/native\/studio\/registros\?/, (rota) => {
      const q = new URL(rota.request().url()).searchParams; const de = Number(q.get('cursor') ?? 0); const n = Number(q.get('limite') ?? 50);
      return rota.fulfill({ json: { registros: todos.slice(de, de + n), proximo: de + n < 100_000 ? String(de + n) : null, versao_definicao: 1, indice_atrasado: false, ...(q.get('com_totais') ? { quantidade: 100_000, somas: {} } : {}) } });
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: freio });
    const metricas = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const medir = async (nome, agir, pronto) => {
      const antes = await metricas(); const t = Date.now();
      await agir(); await pronto();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const ms = Date.now() - t; await page.waitForTimeout(400); const depois = await metricas();
      return { nome, ms, ocupado: Math.round((depois.TaskDuration - antes.TaskDuration) * 1000), memoria: Math.round(depois.JSHeapUsedSize / 1048576), nos: depois.Nodes };
    };
    const abas = page.getByTestId('uso-visoes');
    const linhas = {};
    const guardar = (m) => { (linhas[m.nome] ??= []).push(m); };
    for (let v = 0; v < 4; v += 1) {
      guardar(await medir('abrir com 2.000 (lista)', () => page.goto('/modulocriado?m=mod_1'), async () => { await expect(abas).toBeVisible({ timeout: 90_000 }); await expect(page.getByText(/2\.000/).first()).toBeVisible({ timeout: 90_000 }); }));
      guardar(await medir('ir para o quadro', () => abas.getByRole('tab', { name: 'Quadro' }).click(), () => expect(page.getByTestId('quadro-cartao').first()).toBeVisible({ timeout: 60_000 })));
      const mais = page.getByRole('button', { name: /mostrar mais/i }).first();
      if (await mais.count()) guardar(await medir('quadro: mostrar mais 50', () => mais.click(), async () => {}));
      guardar(await medir('ir para o calendário', () => abas.getByRole('tab', { name: 'Calendário' }).click(), () => expect(page.getByTestId('uso-calendario')).toBeVisible({ timeout: 60_000 })));
      guardar(await medir('abrir um dia do calendário (71)', () => page.getByTestId('uso-calendario').getByRole('button', { name: /10/ }).first().click(), async () => { await page.waitForTimeout(50); }));
      guardar(await medir('voltar para a lista', () => abas.getByRole('tab', { name: 'Lista' }).click(), async () => { await page.waitForTimeout(50); }));
      if (v === 0) await page.screenshot({ path: `tests/visual/.resultados/medida-${aparelho.replace(/ /g, '-')}.png` });
    }
    for (const [nome, ms] of Object.entries(linhas)) {
      const o = ms.map((m) => m.ms).sort((a, b) => a - b); const c = ms.map((m) => m.ocupado).sort((a, b) => a - b);
      console.log(`MEDIDA | ${aparelho} | ${nome} | típico ${o[Math.floor(o.length / 2)]} ms | pior ${o.at(-1)} ms | navegador ocupado ${c[Math.floor(c.length / 2)]} ms | memória ${ms.at(-1).memoria} MB | nós ${ms.at(-1).nos}`);
    }
  });
}
