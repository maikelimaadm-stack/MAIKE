/**
 * D-PROD-836: o botão do MAK IA nunca fica atrás nem na frente de outro botão. Nas listas do celular e no Mapa Geral
 * o canto de baixo à direita já tem dono, e ele dá o lugar. Além da imagem, cada botão do canto é tocado de verdade
 * (`trial`: o teste falha se outra coisa receber o toque).
 */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comMakIa: true });

const MAK_IA = '[data-testid="assistente-botao"]';

// A esfera gira sozinha; com "reduzir movimento" ela fica parada, e a imagem sai sempre igual.
test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }));

const todosRecebemOToque = async (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ vizinhos) => {
  const doCanto = page.locator(vizinhos).filter({ visible: true });
  const quantos = await doCanto.count();
  expect(quantos, 'o canto tem de ter botões').toBeGreaterThan(0);
  for (let i = 0; i < quantos; i++) await doCanto.nth(i).click({ trial: true, timeout: 5_000 });
  await page.locator(MAK_IA).click({ trial: true, timeout: 5_000 });
};

test('mak ia na lista', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('celular'), 'a pilha do "+" só existe no celular');
  await page.goto('/produtos');
  await esperarTela(page, page.getByText('Diesel S10'));
  await todosRecebemOToque(page, '.mk-dial__base button');
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-ia-lista.png');

  // Com um item marcado, a barra de seleção entra embaixo e os dois sobem.
  await page.getByText('Glifosato').filter({ visible: true }).first().click();
  await expect(page.locator('.mk-selbar')).toBeVisible();
  await todosRecebemOToque(page, '.mk-dial__base button, .mk-selbar button:enabled');
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-ia-selecao.png');
});

test('mak ia no mapa', async ({ page }) => {
  test.skip(test.info().project.name.endsWith('escuro'), 'o lugar é o mesmo nos dois temas');
  await page.goto('/mapageral');
  await esperarTela(page, page.locator('canvas.maplibregl-canvas'));
  await expect(page.locator('.mk-mapa-resumo__num').filter({ visible: true }).filter({ hasText: '81' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await todosRecebemOToque(page, '.mk-mapa-dir button, .mk-mapa-resumo button');
  await semRolagemLateral(page);
  await expect(() => expect(page).toHaveScreenshot('mak-ia-mapa.png', { maxDiffPixelRatio: 0.01 })).toPass({ timeout: 20_000 });
});
