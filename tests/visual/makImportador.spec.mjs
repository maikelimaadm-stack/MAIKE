/**
 * Importar planilha dentro do MAK Studio (D-PROD-739): a lista, qual coluna é qual campo, a conferência e o resultado. A
 * leitura, a conferência e a gravação são as do servidor, sobre um cadastro inventado.
 */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: true });

const abrir = async (/** @type {import('@playwright/test').Page} */ page) => {
  await page.goto('/makstudio?parte=importar');
  await esperarTela(page, page.getByText('produtos-2026.csv'));
  await page.getByText('produtos-2026.csv').filter({ visible: true }).first().dblclick();
  await esperarTela(page, page.getByText('Fabricante'));
  await page.mouse.move(2, 2);
};
const foto = async (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ nome) => {
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot(nome);
};

test('importar: a lista', async ({ page }) => {
  await page.goto('/makstudio?parte=importar');
  await esperarTela(page, page.getByText('produtos-2026.csv'));
  await foto(page, 'mak-importar-lista.png');
});

test('importar: os modelos de planilha', async ({ page }) => {
  await page.goto('/makstudio?parte=importar');
  await esperarTela(page, page.getByText('produtos-2026.csv'));
  await page.getByRole('button', { name: 'Mais opções' }).filter({ visible: true }).first().click();
  await page.getByText('Modelos de planilha').filter({ visible: true }).first().click();
  await esperarTela(page, page.getByTestId('importacao-modelo').getByText('Lista do fornecedor'));
  await page.getByText('Ver as colunas').click();
  await page.mouse.move(2, 2);
  await foto(page, 'mak-importar-modelos.png');
});

test('importar: a janela de enviar', async ({ page }) => {
  await page.goto('/makstudio?parte=importar');
  await esperarTela(page, page.getByText('produtos-2026.csv'));
  await page.locator('.mg-act-novo, .mk-dial__fab').filter({ visible: true }).first().click();
  const noMenu = page.locator('.mk-dial.is-open .mk-dial__item').filter({ hasText: 'Nova importação' });
  if (await noMenu.count()) await noMenu.click();
  await esperarTela(page, page.getByTestId('importacao-escolher'));
  await foto(page, 'mak-importar-nova.png');
});

test('importar: as colunas', async ({ page }) => {
  await abrir(page);
  await foto(page, 'mak-importar-colunas.png');
});

test('importar: conferir e gravar', async ({ page }) => {
  await abrir(page);
  await page.getByTestId('importacao-conferir').click();
  await esperarTela(page, page.getByText('Fio de nylon'));
  await page.mouse.move(2, 2);
  await foto(page, 'mak-importar-conferir.png');
  await page.getByTestId('importacao-gravar').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Gravar' }).click();
  await esperarTela(page, page.getByTestId('importacao-guardar-modelo').or(page.getByTestId('importacao-mais-opcoes')));
  await page.locator('.mg-toast__close').first().click();
  await page.mouse.move(2, 2);
  await foto(page, 'mak-importar-gravada.png');
});

test('importar: desfazer', async ({ page }) => {
  await page.goto('/makstudio?parte=importar');
  await esperarTela(page, page.getByText('ferragens.csv'));
  await page.getByText('ferragens.csv').filter({ visible: true }).first().dblclick();
  if (test.info().project.name.startsWith('celular')) { await page.getByTestId('importacao-mais-opcoes').click(); await page.getByText('Desfazer').last().click(); } else await page.getByTestId('importacao-desfazer').click();
  await esperarTela(page, page.getByRole('alertdialog').getByRole('button', { name: 'Desfazer' }));
  await foto(page, 'mak-importar-desfazer.png');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Desfazer' }).click();
  await esperarTela(page, page.getByTestId('importacao-linhas').getByText('Parafuso 8'));
  await page.locator('.mg-toast__close').first().click();
  await page.mouse.move(2, 2);
  await foto(page, 'mak-importar-desfeita.png');
});

test('importar: o estoque inicial conferido', async ({ page }) => {
  await page.goto('/makstudio?parte=importar');
  await esperarTela(page, page.getByText('saldos-dezembro.csv'));
  await page.getByText('saldos-dezembro.csv').filter({ visible: true }).first().dblclick();
  await page.getByTestId('importacao-conferir').click();
  await esperarTela(page, page.getByText('Vacina'));
  await page.mouse.move(2, 2);
  await foto(page, 'mak-importar-estoque.png');
});
