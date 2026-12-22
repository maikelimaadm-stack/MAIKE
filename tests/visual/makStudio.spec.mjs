/**
 * O MAK Studio (D-PROD-743): a lista e um módulo aberto na prévia. As respostas saem do serviço real das definições, em
 * memória. O chat fica desligado neste build; criar pela conversa está em makStudioPaginaD743.
 */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: true });

test('mak studio: a lista', async ({ page }) => {
  await page.goto('/makstudio');
  await esperarTela(page, page.getByText('Visitas na fazenda'));
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('mak-studio-lista.png');
});

test('mak studio: um módulo aberto', async ({ page }) => {
  await page.goto('/makstudio');
  await esperarTela(page, page.getByText('Saída de madeira'));
  await page.getByText('Saída de madeira').filter({ visible: true }).first().dblclick();
  await esperarTela(page, page.getByTestId('studio-previa'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-studio-previa.png');
});
