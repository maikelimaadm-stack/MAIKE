/**
 * D-PROD-693 — as telas em cada largura, do celular pequeno ao monitor, num navegador de verdade. Sem imagem de
 * referência: confere que nada passa da largura, que nenhum botão ou campo fica fora do alcance e que girar o aparelho
 * no meio de um lançamento não perde o digitado nem esconde o Salvar.
 */
import { esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

/** Largura × altura: os cortes do sistema (639/640, 767/768, 1023/1024) dos dois lados, aparelhos comuns e celular deitado. */
const TAMANHOS = [
  [320, 568], [360, 780], [390, 844], [430, 932], [639, 900], [640, 900], [767, 1024], [768, 1024], [820, 1180], [1023, 768], [1024, 768], [1180, 820],
  [667, 375], [844, 390],
];
const MONITORES = [[1280, 720], [1366, 768], [1920, 1080]];

const TELAS = [
  { nome: 'inicio', rota: '/inicio', texto: 'Rebanho por categoria' },
  { nome: 'produtos', rota: '/produtos', texto: 'Diesel S10' },
  { nome: 'configuracoes', rota: '/configuracoes', texto: 'Aparência' },
  { nome: 'lancamentos', rota: '/lancamentosfinanceiros', texto: 'FRIGORÍFICO CENTRAL' },
];

/** Controles à vista que passam da borda da tela e que ninguém alcança rolando de lado. */
const foraDoAlcance = (/** @type {import('@playwright/test').Page} */ page, /** @type {number} */ largura) =>
  page.evaluate((limite) => {
    const achados = [];
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="tab"]')) {
      if (el.closest('[inert], [aria-hidden="true"]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || (r.left >= -1 && r.right <= limite + 1)) continue;
      let rola = false;
      for (let pai = el.parentElement; pai && pai !== document.body; pai = pai.parentElement) {
        if (/auto|scroll/.test(getComputedStyle(pai).overflowX) && pai.scrollWidth > pai.clientWidth) rola = true;
      }
      if (!rola) achados.push(`${el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 40) || el.tagName} (${Math.round(r.left)} a ${Math.round(r.right)})`);
    }
    return [...new Set(achados)];
  }, largura);

const conferirTamanhos = async (/** @type {import('@playwright/test').Page} */ page, /** @type {number[][]} */ tamanhos) => {
  for (const [width, height] of tamanhos) {
    await test.step(`${width}×${height}`, async () => {
      await page.setViewportSize({ width, height });
      // A tela troca de desenho pela largura: espera ela parar.
      await expect.poll(() => foraDoAlcance(page, width), { message: `controles fora da tela em ${width}×${height}`, timeout: 3000 }).toEqual([]);
      await semRolagemLateral(page);
    });
  }
};

for (const { nome, rota, texto } of TELAS) {
  test(`${nome} cabe no celular e no tablet`, async ({ page }) => {
    await page.goto(rota);
    await esperarTela(page, page.getByText(texto));
    await conferirTamanhos(page, TAMANHOS);
  });
}

/** Abre o lançamento financeiro novo. */
const novoLancamento = async (/** @type {import('@playwright/test').Page} */ page) => {
  await page.goto('/lancamentosfinanceiros');
  await esperarTela(page, page.getByText('FRIGORÍFICO CENTRAL'));
  const redondo = page.locator('.mk-dial__fab').filter({ visible: true });
  if (await redondo.count()) await redondo.click();
  await page.getByRole('button', { name: /^Nov/ }).filter({ visible: true }).first().click();
  await expect(page.getByText('Sem produtos').filter({ visible: true }).first()).toBeVisible();
};

for (const { nome, empe, deitado } of [
  { nome: 'celular', empe: [390, 844], deitado: [844, 390] },
  { nome: 'tablet', empe: [820, 1180], deitado: [1180, 820] },
]) {
  test(`girar o ${nome} no meio de um lançamento não perde o digitado nem esconde o Salvar`, async ({ page }) => {
    await page.setViewportSize({ width: empe[0], height: empe[1] });
    await novoLancamento(page);
    const campo = () => page.getByLabel('Nº do documento').filter({ visible: true }).first();
    await campo().fill('NF 4321');
    for (const [width, height] of [deitado, empe, deitado]) {
      await page.setViewportSize({ width, height });
      await expect(campo(), `${width}×${height}`).toHaveValue('NF 4321');
      await expect(page.getByRole('button', { name: 'Salvar' }).filter({ visible: true }).first(), `Salvar em ${width}×${height}`).toBeInViewport();
      await expect.poll(() => foraDoAlcance(page, width), { message: `controles fora da tela em ${width}×${height}`, timeout: 3000 }).toEqual([]);
    }
  });
}

test.describe('no monitor', () => {
  test.use({ hasTouch: false, isMobile: false });
  for (const { nome, rota, texto } of TELAS) {
    test(`${nome} cabe na janela`, async ({ page }) => {
      await page.goto(rota);
      await esperarTela(page, page.getByText(texto));
      await conferirTamanhos(page, MONITORES);
    });
  }
});
