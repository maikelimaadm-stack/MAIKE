/**
 * Relatórios e indicadores dentro do MAK Studio (D-PROD-738): a lista, um relatório aberto, montar com a prévia e os
 * indicadores. A conta é a do servidor, sobre linhas inventadas.
 */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: true });

const abrir = async (/** @type {import('@playwright/test').Page} */ page) => {
  await page.goto('/makstudio?parte=relatorios');
  await esperarTela(page, page.getByText('Combustível por máquina'));
  await page.getByText('Combustível por máquina').filter({ visible: true }).first().dblclick();
  await esperarTela(page, page.getByText('PÁ CARREGADEIRA'));
  await page.mouse.move(2, 2);
};

test('relatórios: a lista', async ({ page }) => {
  await page.goto('/makstudio?parte=relatorios');
  await esperarTela(page, page.getByText('Combustível por máquina'));
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('mak-relatorios-lista.png');
});

test('relatórios: um aberto', async ({ page }) => {
  await abrir(page);
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-aberto.png');
});

test('relatórios: montar', async ({ page }) => {
  await abrir(page);
  await page.getByRole('tab', { name: 'Montar' }).click();
  await esperarTela(page, page.getByTestId('relatorio-previa').getByText('PÁ CARREGADEIRA'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-montar.png');
  await page.getByTestId('relatorio-previa').scrollIntoViewIfNeeded();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-previa.png');
});

test('relatórios: escolher o gráfico', async ({ page }) => {
  await abrir(page);
  await page.getByRole('tab', { name: 'Montar' }).click();
  await esperarTela(page, page.getByTestId('relatorio-previa').getByText('PÁ CARREGADEIRA'));
  await page.getByTestId('relatorio-ordem').scrollIntoViewIfNeeded();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-grafico.png');
});

test('relatórios: a conta própria', async ({ page }) => {
  await abrir(page);
  await page.getByRole('tab', { name: 'Montar' }).click();
  await esperarTela(page, page.getByTestId('relatorio-previa').getByText('PÁ CARREGADEIRA'));
  await page.getByTestId('relatorio-mais-coluna').click();
  await page.getByText('Conta própria…').click();
  await esperarTela(page, page.getByTestId('relatorio-conta-pronta'));
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-conta.png');
});

test('relatórios: o painel de um módulo criado', async ({ page }) => {
  await page.goto('/makstudio?parte=relatorios&ver=paineis');
  await esperarTela(page, page.getByRole('region', { name: 'Valor total por motorista' }).getByRole('list'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-painel.png');
  await page.getByRole('region', { name: 'Valor total por motorista' }).scrollIntoViewIfNeeded();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-painel-fim.png');
});

test('relatórios: os indicadores', async ({ page }) => {
  await page.goto('/makstudio?parte=relatorios&ver=indicadores');
  await esperarTela(page, page.getByText('Custo de combustível'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-indicadores.png');
  await page.getByText('Custo de combustível').filter({ visible: true }).first().dblclick();
  await esperarTela(page, page.getByTestId('indicador-janela'));
  await page.mouse.move(2, 2);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-indicador.png');
});

test('relatórios: o indicador que a pessoa criou, com meta', async ({ page }) => {
  await page.goto('/makstudio?parte=relatorios&ver=indicadores');
  await esperarTela(page, page.getByText('Custo de combustível'));
  await page.getByText('Gasto com diesel no mês').filter({ visible: true }).first().dblclick();
  await esperarTela(page, page.getByTestId('indicador-janela'));
  await page.mouse.move(2, 2);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-indicador-meta.png');
  await page.getByTestId('indicador-relatorio').click();
  await page.getByRole('tab', { name: 'Montar' }).click();
  await esperarTela(page, page.getByTestId('relatorio-ordem'));
  await page.getByText('Valor da meta').first().scrollIntoViewIfNeeded();
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-indicador-montar.png');
});
