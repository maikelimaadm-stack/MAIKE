/** Campos criados no MAK Studio em Máquinas (D-PROD-773): onde se criam, a tabela e a ficha, com o serviço real em memória. */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: 'campos' });
const foto = async (page, nome) => { await semRolagemLateral(page); await esperarMovimento(page); await expect(page).toHaveScreenshot(nome); };

test('campos em máquinas: no studio', async ({ page }) => {
  await page.goto('/makstudio?cadastro=bem_patrimonial');
  await esperarTela(page, page.getByTestId('studio-campo-c_seguro'));
  await foto(page, 'campos-maquinas-studio.png');
});

test('campos em máquinas: a tabela', async ({ page }) => {
  await page.goto('/benspatrimoniais');
  await esperarTela(page, page.getByText(/AP-1020/));
  const ultima = page.getByRole('columnheader', { name: /Seguro vence em/ });
  if (await ultima.count()) await ultima.scrollIntoViewIfNeeded();
  await foto(page, 'campos-maquinas-tabela.png');
});

test('campos em máquinas: a ficha', async ({ page }) => {
  await page.goto('/benspatrimoniais');
  await esperarTela(page, page.getByText(/AP-1020/));
  await page.getByText('TRATOR TP-02', { exact: true }).filter({ visible: true }).first().dblclick();
  await esperarTela(page, page.getByTestId('b1-form'));
  // No celular, Editar está no menu do "+".
  if (test.info().project.name.startsWith('celular')) { await page.locator('.mk-dial__fab').click(); await page.locator('.mk-dial__item', { hasText: 'Editar' }).click(); }
  else await page.getByRole('button', { name: /^Editar/ }).filter({ visible: true }).first().click();
  const guia = page.getByRole('tab', { name: '6. Mais campos' });
  if (await guia.count()) await guia.click(); else await page.getByTestId('mais-campos').scrollIntoViewIfNeeded();
  await foto(page, 'campos-maquinas-ficha.png');
});
