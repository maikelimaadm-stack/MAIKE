/** Campos criados no MAK Studio em Abastecimentos (D-PROD-875): a tabela, o lançamento e o registro aberto, com o serviço real em memória. */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: 'campos' });
const foto = async (page, nome) => { await semRolagemLateral(page); await esperarMovimento(page); await expect(page).toHaveScreenshot(nome); };
const celular = () => test.info().project.name.startsWith('celular');
/** A lista pronta, já com os campos criados (o turno só existe por causa deles). */
const abrir = async (page) => {
  await page.goto('/abastecimentos');
  await esperarTela(page, page.getByText(/Dia/).filter({ visible: true }).first());
};

test('campos em abastecimentos: a tabela', async ({ page }) => {
  await abrir(page);
  // No computador as colunas novas ficam no fim: rola até elas.
  const ultima = page.getByRole('columnheader', { name: /Nível do tanque da sede/ });
  if (await ultima.count()) await ultima.scrollIntoViewIfNeeded();
  await foto(page, 'campos-abastecimentos-tabela.png');
});

test('campos em abastecimentos: o lançamento', async ({ page }) => {
  await abrir(page);
  // No celular, o novo está no menu do "+".
  if (celular()) { await page.locator('.mk-dial__fab').click(); await page.locator('.mk-dial__item', { hasText: 'Novo' }).click(); }
  else await page.getByRole('button', { name: 'Novo abastecimento' }).filter({ visible: true }).first().click();
  await esperarTela(page, page.getByTestId('lancamento-cartao-mais'));
  await page.getByLabel('Número da bomba').fill('01');
  await page.getByTestId('lancamento-cartao-mais').scrollIntoViewIfNeeded();
  await foto(page, 'campos-abastecimentos-lancamento.png');
});

test('campos em abastecimentos: o registro aberto', async ({ page }) => {
  await abrir(page);
  await page.getByText(/TRATOR TP-02/).filter({ visible: true }).first().dblclick();
  await esperarTela(page, page.getByTestId('abastecimento-consulta'));
  await page.getByTestId('consulta-extra-c_nivel').scrollIntoViewIfNeeded();
  await foto(page, 'campos-abastecimentos-registro.png');
});
