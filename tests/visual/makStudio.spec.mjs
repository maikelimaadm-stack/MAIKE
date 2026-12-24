/**
 * O MAK Studio (D-PROD-743, D-PROD-872): a primeira tela, a tabela e um módulo aberto no formulário. As respostas saem do serviço
 * real das definições, em memória. O chat fica desligado neste build; criar pela conversa está em makStudioPaginaD743.
 */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: true });

test('mak studio: a primeira tela', async ({ page }) => {
  await page.goto('/makstudio');
  await esperarTela(page, page.getByText('Visitas na fazenda'));
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('mak-studio-inicio.png');
  await page.getByTestId('studio-meus').scrollIntoViewIfNeeded();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-studio-meus.png');
});

test('mak studio: a tabela', async ({ page }) => {
  await page.goto('/makstudio?tabela=1');
  await esperarTela(page, page.getByText('Visitas na fazenda'));
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('mak-studio-lista.png');
});

test('mak studio: um módulo aberto', async ({ page }) => {
  await page.goto('/makstudio');
  await page.getByRole('button', { name: 'Continuar: Saída de madeira' }).click();
  await esperarTela(page, page.getByTestId('studio-montar'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-studio-montar.png');
  await page.getByTestId('studio-ajuste-previa').click();
  await esperarTela(page, page.getByTestId('studio-previa'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-studio-previa.png');
});
