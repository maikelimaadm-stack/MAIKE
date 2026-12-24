/**
 * As automações dentro do MAK Studio (D-PROD-737): a lista com os lançamentos esperando, uma automação aberta e simulada, a
 * condição no celular e a janela de publicar. As definições saem do serviço real, em memória; o andamento é inventado.
 */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: true });

const abrir = async (/** @type {import('@playwright/test').Page} */ page) => {
  await page.goto('/makstudio?parte=automacoes&tabela=1');
  await esperarTela(page, page.getByText('Produto no ponto de reposição'));
};
const montar = async (/** @type {import('@playwright/test').Page} */ page) => {
  await abrir(page);
  await page.getByText('Produto no ponto de reposição').filter({ visible: true }).first().dblclick();
  await page.getByTestId('automacao-mudar').click();
  await esperarTela(page, page.getByTestId('automacao-quando'));
};

test('automações: a primeira tela e o que ela faz', async ({ page }) => {
  await page.goto('/makstudio?parte=automacoes');
  await esperarTela(page, page.getByTestId('automacao-esperando'));
  await esperarTela(page, page.getByRole('button', { name: 'Mudar: Produto no ponto de reposição' }));
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('mak-automacoes-inicio.png');
  await page.getByRole('button', { name: 'Mudar: Produto no ponto de reposição' }).click();
  await esperarTela(page, page.getByTestId('automacao-mudar'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-automacoes-resumo.png');
});

test('automações: a lista', async ({ page }) => {
  await abrir(page);
  await esperarTela(page, page.getByTestId('automacao-esperando'));
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('mak-automacoes-lista.png');
});

test('automações: uma aberta e simulada', async ({ page }) => {
  await montar(page);
  await page.getByTestId('automacao-simular').click();
  await esperarTela(page, page.getByText('O aviso chega assim'));
  // No celular a tela desce até a simulação: espera parar antes de voltar ao alto.
  const corpo = page.locator('.mk-studio__corpo');
  let antes = -1;
  await expect.poll(async () => { const agora = await corpo.evaluate((el) => el.scrollTop); const parou = agora === antes; antes = agora; return parou; }, { intervals: [250] }).toBe(true);
  await corpo.evaluate((el) => { el.scrollTop = 0; });
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-automacoes-aberta.png');
  await page.getByTestId('automacao-simulacao').scrollIntoViewIfNeeded();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-automacoes-simulada.png');
});

test('automações: atualizar a que está em uso', async ({ page }) => {
  await montar(page);
  // Já em uso e igual, não há o que atualizar: o botão só aparece com uma mudança.
  await page.getByTestId('automacao-nome').fill('Produto para repor');
  await page.getByTestId('automacao-publicar').click();
  await esperarTela(page, page.getByTestId('automacao-janela-publicar'));
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-automacoes-publicar.png');
});

test('automações: lançamentos prontos', async ({ page }) => {
  await abrir(page);
  await page.getByTestId('automacao-esperando').getByRole('button').click();
  await esperarTela(page, page.getByTestId('automacao-proposta').first());
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-automacoes-prontos.png');
  await page.getByRole('button', { name: /^Corrigir:/ }).first().click();
  await esperarMovimento(page);
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('mak-automacoes-corrigir.png');
  await page.getByTestId('propostas-vistas').getByText('Lançados', { exact: true }).click();
  await esperarTela(page, page.getByTestId('automacao-decidida').first());
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-automacoes-lancados.png');
});

test('automações: deixar pronto um registro em outro módulo', async ({ page }) => {
  await abrir(page);
  await page.getByText('Conferência das saídas grandes').filter({ visible: true }).first().dblclick();
  await page.getByTestId('automacao-mudar').click();
  await esperarTela(page, page.getByTestId('automacao-entao'));
  await page.getByTestId('automacao-entao').scrollIntoViewIfNeeded();
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-automacoes-registro-pronto.png');
});

test('automações: os avisos e o que me avisa', async ({ page }) => {
  await abrir(page);
  await page.getByTestId('automacao-avisos-novos').getByRole('button').click();
  await esperarTela(page, page.getByTestId('automacao-aviso').first());
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-automacoes-avisos.png');
  await page.getByRole('button', { name: 'O que me avisa' }).click();
  await esperarTela(page, page.getByTestId('automacao-janela-preferencias').getByRole('switch').first());
  await page.getByRole('switch', { name: 'Horário de silêncio' }).click();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-automacoes-preferencias.png');
});
