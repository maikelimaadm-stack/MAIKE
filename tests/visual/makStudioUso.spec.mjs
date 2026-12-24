/** Usar um módulo criado no MAK Studio (D-PROD-744): a lista e um lançamento novo, com o serviço real dos registros em memória. */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: 'em-uso' });
const lista = async (page) => { await page.goto('/modulocriado?m=mod_1'); await esperarTela(page, page.getByText(/Madeireira Sul/)); };

test('módulo criado: a lista', async ({ page }) => {
  await lista(page);
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('modulo-criado-lista.png');
  // Na segunda vez as larguras vêm guardadas do aparelho, e a tabela é a mesma.
  await lista(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('modulo-criado-lista.png');
});

test('módulo criado: um lançamento novo', async ({ page }) => {
  await lista(page);
  const novo = page.getByRole('button', { name: /^Nova saída/ }).filter({ visible: true }).first();
  // No celular, quem cria é o botão redondo.
  if (test.info().project.name.startsWith('celular')) await page.locator('.mk-dial__fab').click();
  else await novo.click();
  if (!(await page.getByTestId('uso-formulario').count())) await novo.click({ timeout: 4000 }).catch(() => undefined);
  await esperarTela(page, page.getByTestId('uso-formulario'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('modulo-criado-novo.png');
});
