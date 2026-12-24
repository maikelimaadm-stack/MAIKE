/**
 * Relatórios e indicadores dentro do MAK Studio (D-PROD-738): a lista, um relatório aberto, montar com a prévia e os
 * indicadores. A conta é a do servidor, sobre linhas inventadas.
 */
import { ID_DO_MODULO } from '../apoio/moduloComoFonte.js';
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
  // No toque, o primeiro mostra o valor e diz que o segundo abre; com o mouse, basta passar.
  const desenho = page.getByTestId('relatorio-grafico').locator('svg').first();
  const onde = { x: 100, y: 90 };
  if (test.info().project.name.startsWith('celular')) await desenho.tap({ position: onde }); else await desenho.hover({ position: onde });
  await esperarTela(page, page.getByRole('status').getByText(/para ver os registros/));
  await expect(page).toHaveScreenshot('mak-relatorios-ponto.png');
});

test('relatórios: gastos por natureza', async ({ page }) => {
  await page.goto('/makstudio?parte=relatorios');
  await esperarTela(page, page.getByText('Gastos por natureza'));
  await page.getByText('Gastos por natureza').filter({ visible: true }).first().dblclick();
  await esperarTela(page, page.getByText('Nutrição animal').first());
  await page.mouse.move(2, 2);
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-natureza.png');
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

test('relatórios: o painel montado pela pessoa', async ({ page }) => {
  await page.goto('/makstudio?parte=relatorios&ver=paineis');
  await esperarTela(page, page.getByRole('region', { name: 'Gastos por natureza' }).getByRole('list'));
  await esperarTela(page, page.getByRole('region', { name: 'Contas a pagar da semana' }).getByRole('table'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-painel-ver.png');
  await page.getByRole('region', { name: 'Contas a pagar da semana' }).scrollIntoViewIfNeeded();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-painel-ver-fim.png');
});

test('relatórios: o painel só de uma máquina', async ({ page }) => {
  await page.goto('/makstudio?parte=relatorios&ver=paineis');
  await esperarTela(page, page.getByRole('region', { name: 'Gastos por natureza' }).getByRole('list'));
  await page.getByTestId('relatorio-ver-so-de').click();
  await page.getByTestId('ver-bem_id').click();
  await page.getByRole('option', { name: /trator tp-02/i }).click();
  await page.getByRole('button', { name: 'Pronto' }).click();
  await esperarTela(page, page.getByRole('region', { name: 'Gastos por natureza · toda a fazenda' }).getByRole('list'));
  await page.mouse.move(2, 2);
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-painel-so-de.png');
});

test('relatórios: o painel no papel', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('computador'), 'o papel é o mesmo em toda tela');
  await page.addInitScript(() => { window.print = () => {}; });
  await page.goto('/makstudio?parte=relatorios&ver=paineis');
  await esperarTela(page, page.getByRole('region', { name: 'Gastos por natureza' }).getByRole('list'));
  await esperarTela(page, page.getByRole('region', { name: /^Contas a pagar da semana/ }).getByRole('table'));
  await page.getByTestId('painel-mais').click();
  await page.getByRole('menuitem', { name: 'Imprimir' }).click();
  await page.getByTestId('cadastro-impressao').waitFor({ state: 'attached' });
  // A folha A4 em pé, sem as margens.
  await page.setViewportSize({ width: 718, height: 1000 });
  await page.emulateMedia({ media: 'print' });
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-painel-papel.png', { fullPage: true });
});

test('relatórios: montar o painel', async ({ page }) => {
  await page.goto('/makstudio?parte=relatorios&ver=paineis');
  await esperarTela(page, page.getByTestId('painel-montar'));
  await page.getByTestId('painel-montar').click();
  await esperarTela(page, page.getByRole('region', { name: 'Gastos por natureza' }).getByRole('list'));
  await semRolagemLateral(page);
  await page.mouse.move(2, 2);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-painel-montar.png');
  await page.getByTestId('painel-incluir').click();
  await esperarTela(page, page.getByTestId('painel-janela-incluir').getByText('Tarefas por responsável'));
  await page.mouse.move(2, 2);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-painel-incluir.png');
});

test('relatórios: o painel de um módulo criado', async ({ page }) => {
  await page.goto(`/makstudio?parte=relatorios&ver=paineis&de=${ID_DO_MODULO}`);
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

test('relatórios: cruzado, uma coluna para cada mês', async ({ page }) => {
  await page.goto('/makstudio?parte=relatorios');
  await esperarTela(page, page.getByText('Combustível por máquina'));
  await page.locator('.mg-act-novo, .mk-dial__fab').filter({ visible: true }).first().click();
  // No celular, o botão abre a roda, e "Novo" é um item dela.
  if (test.info().project.name.startsWith('celular')) await page.locator('.mk-dial.is-open .mk-dial__item', { hasText: 'Novo' }).click();
  await page.getByText('Usar um pronto').filter({ visible: true }).first().click();
  await page.getByText('Combustível mês a mês').click();
  await esperarTela(page, page.getByTestId('relatorio-previa').getByText('PÁ CARREGADEIRA'));
  await page.mouse.move(2, 2);
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-cruzado-montar.png');
  await page.getByRole('tab', { name: 'Ver' }).click();
  await esperarTela(page, page.getByTestId('relatorio-tabela').getByText('PÁ CARREGADEIRA'));
  await page.mouse.move(2, 2);
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-cruzado.png');
  await page.getByRole('button', { name: 'Ver os registros de TRATOR TP-02' }).filter({ visible: true }).first().click();
  await esperarTela(page, page.getByTestId('relatorio-janela-registros').getByText(/registros? form/));
  await page.mouse.move(2, 2);
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-registros.png');
});

test('relatórios: o número com cor', async ({ page }) => {
  await abrir(page);
  await page.getByRole('tab', { name: 'Montar' }).click();
  await esperarTela(page, page.getByTestId('relatorio-previa').getByText('PÁ CARREGADEIRA'));
  const coluna = page.getByTestId('relatorio-coluna').nth(1);
  if (test.info().project.name.startsWith('celular')) await coluna.click();
  else await coluna.getByTitle('Mudar o título').click();
  const janela = page.getByTestId('relatorio-janela-coluna');
  const valor = janela.getByTestId('relatorio-destaque-valor');
  await janela.getByTestId('relatorio-destacar').click();
  await valor.first().fill('5.000');
  await janela.getByTestId('relatorio-destacar').click();
  await valor.nth(1).fill('2.000');
  await janela.getByRole('combobox', { name: 'Cor' }).nth(1).click();
  // No celular, a escolha é o menu do aparelho.
  await page.getByRole(test.info().project.name.startsWith('celular') ? 'menuitemradio' : 'option', { name: 'Amarelo' }).filter({ visible: true }).first().click();
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-destacar.png');
  await janela.getByRole('button', { name: 'Pronto' }).click();
  await page.getByRole('tab', { name: 'Ver', exact: true }).click();
  await esperarTela(page, page.getByTestId('relatorio-tabela').getByText('PÁ CARREGADEIRA'));
  await page.getByTestId('relatorio-tabela').scrollIntoViewIfNeeded();
  await page.mouse.move(2, 2);
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mak-relatorios-destacado.png');
});
