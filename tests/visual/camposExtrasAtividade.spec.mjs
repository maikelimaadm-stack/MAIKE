/** Campos criados no MAK Studio em Atividades (D-PROD-880): a lista das lançadas, o lançamento e o registro aberto, com o serviço real em memória. */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: 'campos' });
const foto = async (page, nome) => { await semRolagemLateral(page); await esperarMovimento(page); await expect(page).toHaveScreenshot(nome); };
/** A lista pronta, já com os campos criados. */
const abrir = async (page) => {
  await page.goto('/lancaratividade');
  await esperarTela(page, page.getByTestId('atividade-lancada-criado').first());
};
const abrirRegistro = async (page) => {
  await abrir(page);
  await page.getByTestId('atividade-lancada').first().click();
  await esperarTela(page, page.getByTestId('atividade-tela-lancada'));
};

test('campos em atividades: a lista', async ({ page }) => {
  await abrir(page);
  await foto(page, 'campos-atividades-lista.png');
});

test('campos em atividades: o registro aberto', async ({ page }) => {
  await abrirRegistro(page);
  await foto(page, 'campos-atividades-registro.png');
});

test('campos em atividades: o lançamento', async ({ page }) => {
  await abrirRegistro(page);
  await page.getByRole('button', { name: 'Editar' }).filter({ visible: true }).first().click();
  await esperarTela(page, page.getByTestId('atividade-mais-campos'));
  await page.getByTestId('atividade-mais-campos').scrollIntoViewIfNeeded();
  await foto(page, 'campos-atividades-lancamento.png');
});
