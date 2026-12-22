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
  { nome: 'lixeira', rota: '/lixeira', texto: 'Sal mineral 30 kg' },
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

// D-PROD-712: inglês e espanhol têm textos mais longos. As mesmas telas, no aparelho menor, no tablet e no monitor.
for (const { idioma, textos } of [
  { idioma: 'en-US', textos: { inicio: 'Herd by category', configuracoes: 'Appearance' } },
  { idioma: 'es-419', textos: { inicio: 'Rodeo por categoría', configuracoes: 'Apariencia' } },
]) {
  for (const { nome, rota, texto } of TELAS) {
    test(`${nome} cabe em ${idioma}`, async ({ page }) => {
      await page.addInitScript((id) => {
        localStorage.setItem('mk-regional', JSON.stringify({ v: 1, ultima: 'cli-1:u1', pessoas: { 'cli-1:u1': { idioma: id } } }));
      }, idioma);
      await page.goto(rota);
      await esperarTela(page, page.getByText(textos[nome] ?? texto));
      await expect(page.locator('html')).toHaveAttribute('lang', idioma);
      await conferirTamanhos(page, [[320, 568], [390, 844], [820, 1180], [1024, 768], [1366, 768]]);
    });
  }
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

/**
 * D-PROD-725 — os botões pequenos das barras, do rodapé e da tabela de produtos: o toque pega 44px em volta de cada um
 * (o centro mais 20px para cada lado ainda cai nele), mesmo com o desenho de 24 a 30px.
 */
const toqueCurto = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ onde) =>
  page.evaluate((seletor) => {
    const botoes = [...document.querySelectorAll(seletor)].filter(
      (b) => !b.closest('[inert], [aria-hidden="true"]') && b.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && getComputedStyle(b).pointerEvents !== 'none' && b.getBoundingClientRect().width >= 20,
    );
    if (!botoes.length) return ['nenhum botão à vista'];
    return botoes.flatMap((b) => {
      const r = b.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const dx = Math.max(20, r.width / 2 - 2);
      const lados = { esquerda: [x - dx, y], direita: [x + dx, y], acima: [x, y - 20], abaixo: [x, y + 20] };
      return Object.entries(lados)
        .filter(([, [px, py]]) => document.elementFromPoint(px, py)?.closest('button') !== b)
        .map(([lado]) => `${b.getAttribute('aria-label') || b.textContent?.trim()}: ${lado}`);
    });
  }, onde);

const BARRA = '.b1-tabela-barra :is(.tb-btn, .b1-mais__btn, .view-seg button)';

for (const { nome, rota, texto } of TELAS.filter(({ nome }) => nome === 'produtos' || nome === 'lancamentos')) {
  test(`${nome} no tablet: os botões da lista têm área de toque de 44px`, async ({ page }) => {
    for (const [width, height] of [[820, 1180], [1180, 820]]) {
      await page.setViewportSize({ width, height });
      await page.goto(rota);
      await esperarTela(page, page.getByText(texto));
      await expect.poll(() => toqueCurto(page, BARRA), { message: `barra em ${width}×${height}`, timeout: 5000 }).toEqual([]);
    }
  });
}

for (const [aparelho, width, height] of /** @type {[string, number, number][]} */ ([['celular', 390, 844], ['tablet', 820, 1180]])) {
  test(`caixa de marcar no ${aparelho}: o toque nela e em volta marca a linha`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/produtos');
    await esperarTela(page, page.getByText('Diesel S10'));
    const erros = await page.evaluate(() => {
      const caixas = [...document.querySelectorAll('.mg-check')].filter((c) => c.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && c.getBoundingClientRect().width > 0);
      return caixas.flatMap((c) => {
        const r = c.getBoundingClientRect();
        const x = r.left + r.width / 2;
        const y = r.top + r.height / 2;
        const pontos = { centro: [x, y], direita: [x + 15, y], acima: [x, y - 15], abaixo: [x, y + 15] };
        return Object.entries(pontos).filter(([, [px, py]]) => document.elementFromPoint(px, py) !== c.querySelector('.mg-check__input')).map(([lado]) => lado);
      });
    });
    expect(erros).toEqual([]);
    if (aparelho === 'tablet') {
      const linha = page.getByRole('row').filter({ hasText: 'Diesel S10' }).first();
      await linha.locator('.mg-check').tap();
      await expect(linha.locator('.mg-check__input')).toBeChecked();
    }
  });
}

// D-PROD-726: o cartão corta o que não cabe; nem o número das atrasadas nem a seta que abre a lista podem sumir.
test('mapa: o cartão das tarefas cabe inteiro em qualquer aparelho', async ({ page }) => {
  await page.goto('/mapageral');
  await esperarTela(page, page.locator('canvas.maplibregl-canvas'));
  await page.getByRole('toolbar', { name: 'Mapa' }).getByRole('button', { name: 'Tarefas' }).click();
  const cartao = page.locator('[data-mk-resumo-tarefas]');
  await expect(cartao).toContainText('atrasada');
  for (const [width, height] of [[320, 568], [360, 780], [390, 844], [820, 1180], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => cartao.evaluate((el) => {
      const fim = el.getBoundingClientRect().right;
      return [...el.children].filter((f) => f.checkVisibility() && f.getBoundingClientRect().right > fim + 1).map((f) => f.textContent || 'seta');
    }), { message: `cortado em ${width}×${height}`, timeout: 5000 }).toEqual([]);
    await expect(cartao.getByText('atrasada')).toBeVisible();
  }
});

test('registro aberto no tablet: os botões de passar de um registro a outro têm área de toque de 44px', async ({ page }) => {
  await page.goto('/lancamentosfinanceiros');
  await esperarTela(page, page.getByText('FRIGORÍFICO CENTRAL'));
  await page.getByRole('row').filter({ hasText: 'FRIGORÍFICO CENTRAL' }).first().dblclick();
  await expect(page.getByTestId('cadastro-record-nav').filter({ visible: true }).first()).toBeVisible();
  for (const [width, height] of [[820, 1180], [1180, 820]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => toqueCurto(page, '.mg-summary .b1-reg-nav .tb-btn'), { message: `rodapé em ${width}×${height}`, timeout: 5000 }).toEqual([]);
  }
});

test('novo movimento no tablet: os botões da tabela de produtos têm área de toque de 44px', async ({ page }) => {
  await page.goto('/estoque');
  await esperarTela(page, page.getByTestId('estoque-aba-movimentos'));
  await page.getByTestId('estoque-aba-movimentos').click();
  await page.getByRole('button', { name: /Novo movimento/ }).filter({ visible: true }).first().click();
  await page.locator('.b1-grade__barra').scrollIntoViewIfNeeded();
  await expect.poll(() => toqueCurto(page, '.b1-grade__btn'), { timeout: 5000 }).toEqual([]);
});

test.describe('no monitor', () => {
  test.use({ hasTouch: false, isMobile: false });
  for (const { nome, rota, texto } of TELAS) {
    test(`${nome} cabe na janela`, async ({ page }) => {
      await page.goto(rota);
      await esperarTela(page, page.getByText(texto));
      await conferirTamanhos(page, MONITORES);
    });
  }

  // D-PROD-728: o Início usa a largura que o menu lateral deixa, com 12px de respiro de cada lado, e nenhum texto corta.
  test('o Início ocupa a largura toda', async ({ page }) => {
    await page.goto('/inicio');
    await esperarTela(page, page.getByText('Rebanho por categoria'));
    for (const [width, height] of [[1180, 820], [1339, 768], [1340, 768], [1366, 768], [1499, 850], [1500, 850], [1536, 730], [1920, 950], [2560, 1300]]) {
      await page.setViewportSize({ width, height });
      await expect.poll(() => page.evaluate(() => {
        const lados = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
        const main = lados('main');
        const grade = lados('.mk-inicio__grade');
        const cortados = [...document.querySelectorAll('.mk-inicio__cartao, .mk-inicio__barras li, .mk-inicio__lista li, .mk-inicio__pesos li')].filter((el) => el.scrollWidth > el.clientWidth + 1).length;
        return { esquerda: Math.round(grade.left - main.left), direita: Math.round(main.right - grade.right), main: Math.round(window.innerWidth - main.right), cortados };
      }), { message: `sobra em ${width}×${height}`, timeout: 5000 }).toEqual({ esquerda: 12, direita: 12, main: 0, cortados: 0 });
    }
  });
});
