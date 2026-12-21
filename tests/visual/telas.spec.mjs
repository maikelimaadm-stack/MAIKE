/**
 * Uma tela de cada tipo (entrada, resumo, lista, formulário, ajustes e mapa), com a fazenda inventada, em cada tamanho
 * e tema (D-PROD-690). São poucas de propósito: quem protege o desenho das peças é `componentes.spec.mjs`, e uma troca
 * de visual não pode obrigar a revisar dezenas de imagens.
 */
import { esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

const TELAS = [
  { nome: 'inicio', rota: '/inicio', texto: 'Rebanho por categoria' },
  { nome: 'produtos', rota: '/produtos', texto: 'Diesel S10' },
  { nome: 'configuracoes', rota: '/configuracoes', texto: 'Aparência' },
];

for (const { nome, rota, texto } of TELAS) {
  test(nome, async ({ page }) => {
    await page.goto(rota);
    await esperarTela(page, page.getByText(texto));
    await semRolagemLateral(page);
    await expect(page).toHaveScreenshot(`${nome}.png`);
  });
}

test('mapa', async ({ page }) => {
  await page.goto('/mapageral');
  await esperarTela(page, page.locator('canvas.maplibregl-canvas'));
  await expect(page.getByText('Carregando mapa salvo...')).toHaveCount(0);
  // O rebanho chega depois dos pastos: sem ele a imagem sairia com "0 animais".
  await expect(page.locator('.mk-mapa-resumo__num').filter({ visible: true }).filter({ hasText: '81' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await semRolagemLateral(page);
  // O mapa é desenhado pela placa de vídeo simulada: aceita uma folga pequena nas bordas dos pastos.
  await expect(page).toHaveScreenshot('mapa.png', { maxDiffPixelRatio: 0.01 });
});

test('formulário de lançamento', async ({ page }) => {
  await page.goto('/lancamentosfinanceiros');
  await esperarTela(page, page.getByText('FRIGORÍFICO CENTRAL'));
  // No celular o "Novo" fica dentro do botão redondo.
  const redondo = page.locator('.mk-dial__fab').filter({ visible: true });
  if (await redondo.count()) await redondo.click();
  await page.getByRole('button', { name: /^Nov/ }).filter({ visible: true }).first().click();
  await expect(page.getByText('Sem produtos').filter({ visible: true }).first()).toBeVisible();
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('financeiro-novo.png');
});

test.describe('sem sessão', () => {
  test.use({ comSessao: false });
  test('entrada', async ({ page }) => {
    await page.goto('/');
    await esperarTela(page, page.getByRole('button', { name: /Entrar/ }));
    await semRolagemLateral(page);
    await expect(page).toHaveScreenshot('entrada.png');
  });
});
