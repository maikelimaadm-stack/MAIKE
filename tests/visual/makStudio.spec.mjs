/**
 * O MAK Studio (D-PROD-743): a lista e a criação pela conversa, com a prévia ao lado. As respostas saem do serviço real das
 * definições, em memória. A conversa é a simulada: nenhuma chamada paga.
 */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: true });

test('mak studio: a lista', async ({ page }) => {
  await page.goto('/makstudio');
  await esperarTela(page, page.getByText('Visitas na fazenda'));
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('mak-studio-lista.png');
});

test('mak studio: criar pela conversa', async ({ page }) => {
  await page.goto('/makstudio');
  await esperarTela(page, page.getByText('Visitas na fazenda'));
  const redondo = page.locator('.mk-dial__fab').filter({ visible: true });
  if (await redondo.count()) await redondo.click();
  await page.getByRole('button', { name: /^Nov/ }).filter({ visible: true }).first().click();
  await page.getByRole('menuitem', { name: 'Criar pela conversa' }).click();
  const campo = page.getByTestId('assistente-campo');
  await campo.fill('Crie um aplicativo offline de saída de madeira com comprador e aprovação acima de 10 mil reais');
  await campo.press('Enter');
  await expect(page.getByText('Fica como rascunho até você tocar em Publicar.')).toBeVisible();
  await expect(page.getByTestId('studio-detalhe')).toContainText('Comprador');
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-studio-conversa.png');
});
