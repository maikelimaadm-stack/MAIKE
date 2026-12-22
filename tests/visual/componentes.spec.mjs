/** Os componentes reais do Design Lab, uma imagem por família, no tema e no tamanho de cada projeto (D-PROD-690). */
import { esperarMovimento, esperarTela, expect, test } from './telaDeTeste.mjs';

/** O título de cada quadro do laboratório. Quadro novo no laboratório entra aqui (o teste abaixo confere). */
const QUADROS = {
  botoes: 'Botões e pressão',
  campos: 'Campos, seletores e validação',
  chaves: 'Interruptores e checkboxes',
  menus: 'Menus, popovers e modais',
  listas: 'Listas, tabelas, filtros e navegação',
  estados: 'Animações e estados',
  'datas-e-valores': 'Datas, horas e valores',
  'escolhas-e-selos': 'Escolha segmentada e selos',
  'botoes-e-menus': 'Botões redondos e menus',
  icones: 'Biblioteca de ícones',
};

test.beforeEach(async ({ page }, info) => {
  const tema = info.project.metadata.tema ?? 'claro';
  await page.goto(`/designlab?panel=g4&platform=web&theme=${tema}`);
  await esperarTela(page, page.getByRole('heading', { name: QUADROS.botoes }));
});

test('todo quadro do laboratório tem imagem de referência', async ({ page }) => {
  await expect(page.locator('.lab-specimen section h3')).toHaveText(Object.values(QUADROS));
});

for (const [nome, titulo] of Object.entries(QUADROS)) {
  test(nome, async ({ page }) => {
    const quadro = page.locator('.lab-specimen section').filter({ has: page.getByRole('heading', { name: titulo, exact: true }) });
    await expect(quadro).toHaveScreenshot(`componente-${nome}.png`);
  });
}

test('campo com erro', async ({ page }) => {
  await page.getByRole('button', { name: 'Mostrar erro' }).click();
  await expect(page.getByText('Informe o nome')).toBeVisible();
  const quadro = page.locator('.lab-specimen section').filter({ has: page.getByRole('heading', { name: QUADROS.campos, exact: true }) });
  await expect(quadro).toHaveScreenshot('componente-campos-com-erro.png');
});

test('janela aberta', async ({ page }) => {
  await page.getByRole('button', { name: 'Abrir janela' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('componente-janela.png');
});

test('menu aberto', async ({ page }) => {
  await page.getByRole('button', { name: 'Opções do registro' }).click();
  await expect(page.getByText('Duplicar', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('componente-menu.png');
});

test('menu da conta', async ({ page }) => {
  await page.getByRole('button', { name: 'Abrir menu da conta' }).click();
  await expect(page.getByText('Sair', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('componente-menu-da-conta.png');
});
