// Provisório: a foto de como estava antes (sai no segundo push desta PR).
import { esperarMovimento, esperarTela, expect, test } from './telaDeTeste.mjs';
test.use({ comMakIa: true });
test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));
const comoEra = (page) => page.evaluate(() => document.documentElement.removeAttribute('data-mk-canto'));
test('antes na lista', async ({ page }) => {
  test.skip(test.info().project.name !== 'celular-claro');
  await page.goto('/produtos');
  await esperarTela(page, page.getByText('Diesel S10'));
  await comoEra(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('antes-lista.png');
});
test('antes no mapa', async ({ page }) => {
  test.skip(test.info().project.name.endsWith('escuro'));
  await page.goto('/mapageral');
  await esperarTela(page, page.locator('canvas.maplibregl-canvas'));
  await expect(page.locator('.mk-mapa-resumo__num').filter({ visible: true }).filter({ hasText: '81' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await comoEra(page);
  await expect(page).toHaveScreenshot('antes-mapa.png', { maxDiffPixelRatio: 0.01 });
});
