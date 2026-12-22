/** Campos criados no MAK Studio num cadastro que já existe (D-PROD-749): onde se criam e como ficam em Produtos, com o serviço real em memória. */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: 'campos' });
const noCelular = () => test.info().project.name.startsWith('celular');
const foto = async (page, nome) => { await semRolagemLateral(page); await esperarMovimento(page); await expect(page).toHaveScreenshot(nome); };

test('campos em produtos: criar no studio', async ({ page }) => {
  await page.goto('/makstudio?cadastro=produto');
  await esperarTela(page, page.getByTestId('studio-campo-c_classe'));
  await foto(page, 'campos-produtos-studio.png');
  await page.getByRole('button', { name: 'Novo campo' }).click();
  await page.getByTestId('studio-janela-campo').getByLabel(/^Nome/).fill('Dose por hectare');
  await foto(page, 'campos-produtos-novo.png');
});

test('campos em produtos: a tabela', async ({ page }) => {
  await page.goto('/produtos');
  await esperarTela(page, page.getByText(/GLIFOSATO 480 G\/L/));
  await foto(page, 'campos-produtos-tabela.png');
});

test('campos em produtos: a ficha', async ({ page }) => {
  await page.goto('/produtos');
  await esperarTela(page, page.getByText(/GLIFOSATO 480 G\/L/));
  const produto = page.getByText('Glifosato', { exact: true }).filter({ visible: true }).first();
  if (noCelular()) await produto.click(); else await produto.dblclick();
  await esperarTela(page, page.getByTestId('b1-form-produto'));
  await page.getByRole('button', { name: /^Editar/ }).filter({ visible: true }).first().click();
  if (noCelular()) await page.getByTestId('mais-campos').scrollIntoViewIfNeeded();
  else await page.getByRole('tab', { name: '4. Mais campos' }).click().catch(() => page.getByTestId('mais-campos').scrollIntoViewIfNeeded());
  await foto(page, 'campos-produtos-ficha.png');
});
