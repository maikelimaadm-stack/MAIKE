/**
 * Uma tela de cada tipo (entrada, resumo, lista, formulário, ajustes e mapa), com a fazenda inventada, em cada tamanho
 * e tema (D-PROD-690). São poucas de propósito: quem protege o desenho das peças é `componentes.spec.mjs`, e uma troca
 * de visual não pode obrigar a revisar dezenas de imagens.
 */
import { PONTOS, WHATSAPP_LIGADO } from './servidorSintetico.mjs';
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

const TELAS = [
  { nome: 'inicio', rota: '/inicio', texto: 'Rebanho por categoria' },
  { nome: 'produtos', rota: '/produtos', texto: 'Diesel S10' },
  { nome: 'configuracoes', rota: '/configuracoes', texto: 'Aparência' },
  { nome: 'lixeira', rota: '/lixeira', texto: 'Sal mineral 30 kg' }, // D-PROD-735
];

for (const { nome, rota, texto } of TELAS) {
  test(nome, async ({ page }) => {
    await page.goto(rota);
    await esperarTela(page, page.getByText(texto));
    await semRolagemLateral(page);
    await expect(page).toHaveScreenshot(`${nome}.png`);
  });
}

// D-PROD-771: a ação Vínculos do produto marcado (na barra do computador; no celular, em Mais opções) e a janela dela.
test('vínculos do produto', async ({ page }) => {
  await page.goto('/produtos');
  await esperarTela(page, page.getByText('Glifosato'));
  const celular = test.info().project.name.startsWith('celular');
  let acao = page.getByRole('button', { name: 'Vínculos', exact: true });
  if (celular) {
    // No celular um toque na linha marca, e as ações do marcado ficam no "Mais opções".
    await page.getByText('Glifosato').filter({ visible: true }).first().click();
    await page.getByRole('button', { name: 'Mais opções' }).filter({ visible: true }).first().click();
    acao = page.getByRole('menuitem', { name: 'Vínculos', exact: true });
  } else await page.getByRole('row').filter({ hasText: 'Glifosato' }).first().getByLabel('Selecionar linha').click();
  acao = acao.filter({ visible: true }).first();
  await expect(acao).toBeEnabled();
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('vinculos-acao.png');
  await acao.click();
  await expect(page.getByTestId('vinculos-resumo')).toContainText('12 registros usam este produto');
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('vinculos-janela.png');
});

// D-PROD-728: no monitor largo o Início muda para quatro colunas e ocupa a tela toda.
test('início no monitor', async ({ page }) => {
  test.skip(!test.info().project.name.startsWith('computador'), 'só no computador');
  await page.setViewportSize({ width: 1920, height: 950 });
  await page.goto('/inicio');
  await esperarTela(page, page.getByText('Rebanho por categoria'));
  await semRolagemLateral(page);
  await expect(page).toHaveScreenshot('inicio-monitor.png');
});

test('mapa', async ({ page }) => {
  await page.goto('/mapageral');
  await esperarTela(page, page.locator('canvas.maplibregl-canvas'));
  await expect(page.getByText('Carregando mapa salvo...')).toHaveCount(0);
  // O rebanho chega depois dos pastos: sem ele a imagem sairia com "0 animais".
  await expect(page.locator('.mk-mapa-resumo__num').filter({ visible: true }).filter({ hasText: '81' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await semRolagemLateral(page);
  // O mapa é desenhado pela placa de vídeo simulada: aceita uma folga pequena nas bordas dos pastos.
  // A figura do ponto entra um instante depois dos pastos (como em "mapa: ponto comum"): a foto espera por ela.
  await expect(() => expect(page).toHaveScreenshot('mapa.png', { maxDiffPixelRatio: 0.01 })).toPass({ timeout: 20_000 });
});

// D-PROD-726: o detalhe do ponto comum. O mapa abre com a porteira no meio: é ali que o toque cai.
test('mapa: ponto comum', async ({ page }) => {
  await page.addInitScript((lugar) => localStorage.setItem('mapa_geral_view_emp-1', JSON.stringify({ center: lugar, zoom: 16 })), PONTOS[0].coordenadas);
  await page.goto('/mapageral');
  const mapa = page.locator('canvas.maplibregl-canvas');
  await esperarTela(page, mapa);
  await expect(page.locator('.mk-mapa-resumo__num').filter({ visible: true }).filter({ hasText: '81' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  const janela = page.getByRole('dialog').filter({ hasText: 'PORTEIRA GRANDE' });
  // A figura do ponto entra no mapa um instante depois dos pastos: antes dela, o toque abre o pasto. Fecha e toca de novo.
  await expect(async () => {
    const fechar = page.getByRole('dialog').getByRole('button', { name: 'Fechar', exact: true });
    if (await fechar.count()) await fechar.first().click({ timeout: 1500 });
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 1500 });
    await mapa.click();
    await expect(janela).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  await expect(janela.getByText('PASTO SEDE')).toBeVisible();
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mapa-ponto.png', { maxDiffPixelRatio: 0.01 });
});

// D-PROD-726: a aba Tarefas (3 tarefas, 2 hoje, 1 atrasada) com o painel de filtros aberto.
test('mapa: filtros das tarefas', async ({ page }) => {
  await page.goto('/mapageral');
  await esperarTela(page, page.locator('canvas.maplibregl-canvas'));
  await page.getByRole('toolbar', { name: 'Mapa' }).getByRole('button', { name: 'Tarefas' }).click();
  await expect(page.getByRole('button', { name: 'Resumo das tarefas' })).toHaveText(/3\s*tarefas\s*2\s*hoje\s*1\s*atrasada/);
  await page.getByRole('button', { name: 'Filtros', exact: true }).filter({ visible: true }).first().click();
  await expect(page.getByText('Filtros de tarefas').filter({ visible: true }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('mapa-filtros-tarefas.png', { maxDiffPixelRatio: 0.01 });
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

/** O botão de criar: na barra do computador; no celular, dentro do botão redondo. */
const abrirNovo = async (/** @type {import('@playwright/test').Page} */ page, /** @type {RegExp} */ nome) => {
  const redondo = page.locator('.mk-dial__fab').filter({ visible: true });
  if (await redondo.count()) await redondo.click();
  await page.getByRole('button', { name: nome }).filter({ visible: true }).first().click();
};
/** Os formulários de compra são compridos: a tela alta mostra os cartões inteiros numa imagem só, sem rolar. */
const telaAlta = async (/** @type {import('@playwright/test').Page} */ page) => {
  const width = page.viewportSize()?.width ?? 1366;
  await page.setViewportSize({ width, height: width < 1024 ? 3600 : 2000 });
};
/** Preencher rola a tela até cada campo, e a parada varia uns pixels: a foto sai sempre do começo. */
const voltarAoComeco = async (/** @type {import('@playwright/test').Page} */ page) =>
  page.evaluate(() => {
    for (const el of document.querySelectorAll('*')) if (el.scrollTop || el.scrollLeft) el.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  });

test('entrada do estoque com desconto e frete', async ({ page }) => {
  await telaAlta(page);
  await page.goto('/estoque');
  await esperarTela(page, page.getByTestId('estoque-aba-movimentos'));
  await page.getByTestId('estoque-aba-movimentos').click();
  await abrirNovo(page, /Novo movimento/);
  await page.getByTestId('entrada-linha-0-quantidade').fill('100');
  await page.getByTestId('entrada-linha-0-custo').fill('10');
  await page.getByTestId('entrada-linha-0-detalhe-abrir').click();
  await page.getByTestId('entrada-linha-0-desconto').fill('100');
  await page.getByTestId('entrada-adicionar-despesa').click();
  await page.getByTestId('entrada-despesa-0-valor').fill('150');
  await page.getByTestId('entrada-desconto-geral').fill('50');
  await page.getByTestId('entrada-desconto-geral').blur();
  await expect(page.getByTestId('entrada-resumo-custo-total')).toContainText('1.000,00');
  await semRolagemLateral(page);
  await voltarAoComeco(page);
  await expect(page).toHaveScreenshot('estoque-entrada.png');
});

test('compra com produtos no financeiro', async ({ page }) => {
  await telaAlta(page);
  await page.goto('/lancamentosfinanceiros');
  await esperarTela(page, page.getByText('FRIGORÍFICO CENTRAL'));
  await abrirNovo(page, /^Nov/);
  await expect(page.getByText('Sem produtos').filter({ visible: true }).first()).toBeVisible();
  const comProdutos = page.getByRole('radio', { name: 'Com produtos' });
  if (await comProdutos.count()) await comProdutos.click();
  else {
    await page.getByRole('combobox', { name: 'Conteúdo' }).click();
    await page.getByRole('menuitemradio', { name: 'Com produtos' }).click();
  }
  // No celular a guia só passa de "Valores" a "Itens" depois da escolha: espera ela (ou o campo, no computador) aparecer.
  const aba = page.getByRole('tab', { name: /Itens/ });
  await expect(aba.or(page.getByTestId('item-0-quantidade')).first()).toBeVisible();
  if (await aba.count()) await aba.click();
  await page.getByTestId('item-0-quantidade').fill('100');
  await page.getByTestId('item-0-subtotal').fill('1100');
  await page.getByTestId('item-0-detalhe-abrir').click();
  await page.getByTestId('item-0-desconto').fill('100');
  await page.getByTestId('lancamento-adicionar-despesa').click();
  await page.getByTestId('lancamento-despesa-0-valor').fill('60');
  await page.getByTestId('valor-desconto').fill('50');
  await page.getByTestId('valor-desconto').blur();
  await expect(page.getByTestId('total-lancamento')).toContainText('1.010,00');
  await semRolagemLateral(page);
  await voltarAoComeco(page);
  await expect(page).toHaveScreenshot('financeiro-compra.png');
});

/** Escolhe num seletor de lista (no celular, a lista abre numa folha). */
const escolher = async (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ campo, /** @type {RegExp} */ nome) => {
  await page.getByTestId(campo).click();
  await page.getByRole('option', { name: nome }).filter({ visible: true }).first().click();
};
/** Abre o registro da lista: dois cliques na linha do computador; no celular, o cartão. */
const abrirRegistro = async (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ texto) => {
  const cartao = page.getByTestId('b1-card').filter({ visible: true }).filter({ hasText: texto });
  if (await cartao.count()) await cartao.first().dblclick();
  else await page.getByRole('row').filter({ hasText: texto }).first().dblclick();
};

// D-PROD-724: a ligação entre o Estoque e o Financeiro.
test('saída do estoque que gera a conta a receber', async ({ page }) => {
  await telaAlta(page);
  await page.goto('/estoque');
  await esperarTela(page, page.getByTestId('estoque-aba-movimentos'));
  await page.getByTestId('estoque-aba-movimentos').click();
  await abrirNovo(page, /Novo movimento/);
  const saida = page.getByRole('radio', { name: 'Saída' });
  if (await saida.count()) await saida.click();
  else {
    await page.getByRole('combobox', { name: 'Tipo de movimento' }).click();
    await page.getByRole('menuitemradio', { name: 'Saída' }).click();
  }
  await escolher(page, 'saida-linha-0-produto', /Milho/);
  await page.getByTestId('saida-linha-0-quantidade').fill('100');
  await page.getByTestId('movimento-gerar-conta').click();
  await escolher(page, 'conta-cliente', /Cooperativa Mista/i);
  await page.getByTestId('conta-item-0-total').fill('250');
  await page.getByTestId('conta-item-0-total').blur();
  await expect(page.getByTestId('conta-item-0-unitario')).toHaveValue('2,5');
  await expect(page.getByTestId('conta-total')).toContainText('250,00');
  await semRolagemLateral(page);
  await voltarAoComeco(page);
  await expect(page).toHaveScreenshot('estoque-saida-conta.png');
});

// D-PROD-820: a sobra de um produto com lote diz em qual lote entra; lote novo pede a validade e o custo.
test('contagem do estoque com sobra de produto com lote', async ({ page }) => {
  await telaAlta(page);
  await page.goto('/estoque');
  await esperarTela(page, page.getByTestId('estoque-aba-movimentos'));
  await page.getByTestId('estoque-aba-movimentos').click();
  await abrirNovo(page, /Novo movimento/);
  const ajuste = page.getByRole('radio', { name: 'Ajuste' });
  if (await ajuste.count()) await ajuste.click();
  else {
    await page.getByRole('combobox', { name: 'Tipo de movimento' }).click();
    await page.getByRole('menuitemradio', { name: 'Ajuste' }).click();
  }
  await escolher(page, 'ajuste-linha-0-produto', /Vacina/);
  await escolher(page, 'ajuste-linha-0-deposito', /Galpão/);
  await page.getByTestId('ajuste-linha-0-contado').fill('45');
  await page.getByTestId('ajuste-linha-0').or(page.getByTestId('ajuste-tabela')).getByLabel(/^Lote/).first().fill('VA-2026');
  await expect(page.getByTestId('ajuste-linha-0-custo')).toBeVisible();
  await page.getByTestId('ajuste-linha-0-custo').fill('9,50');
  await page.getByTestId('ajuste-linha-0-custo').blur();
  await semRolagemLateral(page);
  await voltarAoComeco(page);
  await expect(page).toHaveScreenshot('estoque-contagem-sobra-lote.png');
});

// D-PROD-820: as tarefas podem ser liberadas para uma pessoa comum.
test('permissões de uma pessoa com as tarefas liberadas', async ({ page }) => {
  await telaAlta(page);
  await page.goto('/permissoes');
  await esperarTela(page, page.getByText('JOÃO DO CAMPO').filter({ visible: true }).first());
  await abrirRegistro(page, 'JOÃO DO CAMPO');
  await expect(page.getByText('Gestão de tarefas').filter({ visible: true }).first()).toBeVisible();
  await semRolagemLateral(page);
  await voltarAoComeco(page);
  await expect(page).toHaveScreenshot('permissoes-tarefas.png');
});

test('compra confirmada ligada à entrada do estoque', async ({ page }) => {
  await page.goto('/lancamentosfinanceiros');
  await esperarTela(page, page.getByText('COOPERATIVA MISTA'));
  await abrirRegistro(page, '260,00');
  await expect(page.getByTestId('b1-form')).toBeVisible();
  const confirmacao = page.getByRole('tab', { name: /confirmação/ });
  if (await confirmacao.count()) await confirmacao.click();
  await page.getByTestId('botao-confirmar-lancamento').filter({ visible: true }).first().click();
  const dialogo = page.getByTestId('dialogo-confirmacao');
  await expect(dialogo).toBeVisible();
  const jaEntrou = dialogo.getByRole('radio', { name: 'Já entrou' });
  if (await jaEntrou.count()) await jaEntrou.click();
  else {
    await dialogo.getByRole('combobox', { name: 'Estoque' }).click();
    await page.getByRole('menuitemradio', { name: 'Já entrou' }).click();
  }
  await escolher(page, 'confirmacao-documento-estoque', /Entrada nº 7/);
  await expect(page.getByTestId('confirmacao-documento-estoque-aviso')).toBeVisible();
  await expect(page.getByTestId('botao-confirmar-definitivo')).toBeEnabled();
  // No tablet o formulário aparece atrás da janela, e o toque no Confirmar nem sempre o deixa na mesma altura: vai ao fim.
  await page.getByTestId('botao-confirmar-lancamento').filter({ visible: true }).first().evaluate((botao) => {
    for (let el = botao.parentElement; el; el = el.parentElement) if (el.scrollHeight > el.clientHeight) el.scrollTo({ top: el.scrollHeight, behavior: 'instant' });
  });
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('financeiro-ligar-estoque.png');
});

test('venda com o resultado', async ({ page }) => {
  await telaAlta(page);
  await page.goto('/lancamentosfinanceiros');
  await esperarTela(page, page.getByText('COOPERATIVA MISTA'));
  await abrirRegistro(page, 'COOPERATIVA MISTA');
  await expect(page.getByTestId('consulta-resultado-venda-valor')).toContainText('70,00');
  await semRolagemLateral(page);
  await voltarAoComeco(page);
  await expect(page).toHaveScreenshot('financeiro-venda.png');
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

// D-PROD-729: o módulo Administração em grupos e, no tablet e no computador, o menu do nome aberto por cima.
test('menu do administrador', async ({ page }) => {
  await page.goto('/usuarios');
  await esperarTela(page, page.getByText('JOÃO DO CAMPO'));
  const conta = page.getByTestId('menu-do-usuario').filter({ visible: true });
  if (await conta.count()) {
    await conta.click();
    await expect(page.getByTestId('menu-do-usuario-conteudo')).toBeVisible();
  } else {
    await page.getByRole('button', { name: /^Voltar/ }).filter({ visible: true }).first().click();
    await expect(page.getByText('Mapa e ícones').filter({ visible: true }).first()).toBeVisible();
  }
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('menu-administrador.png');
});

// D-PROD-729: a Minha conta nas guias dos cadastros (computador); no tablet, seções; no celular, a lista de sempre.
test('minha conta', async ({ page }) => {
  await page.goto('/minhaconta');
  await esperarTela(page, page.getByTestId('funcao-na-conta'));
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('minha-conta.png');
  const organizacao = page.getByRole('tab', { name: /Organização/ });
  if (!(await organizacao.count())) return;
  await organizacao.click();
  await expect(page.getByTestId('confirmar-excluir-organizacao')).toBeVisible();
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('minha-conta-organizacao.png');
  await page.getByRole('tab', { name: /Excluir minha conta/ }).click();
  await expect(page.getByTestId('confirmar-excluir-conta')).toBeVisible();
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('minha-conta-excluir.png');
});

// D-PROD-759: a guia WhatsApp com o número ligado; no celular ela é uma linha que abre a tela.
test('minha conta: whatsapp', async ({ page }) => {
  await page.route('**/api/native/conta/whatsapp', (rota) => rota.fulfill({ json: WHATSAPP_LIGADO }));
  await page.goto('/minhaconta');
  await esperarTela(page, page.getByTestId('funcao-na-conta'));
  const guia = page.getByRole('tab', { name: /WhatsApp/ });
  const linha = page.getByTestId('linha-whatsapp');
  await expect(guia.or(linha).or(page.getByTestId('whatsapp-ligar')).first()).toBeVisible();
  if (await guia.count()) await guia.click();
  else if (await linha.count()) await linha.click();
  await page.getByTestId('whatsapp-pedir-codigo').scrollIntoViewIfNeeded();
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await expect(page).toHaveScreenshot('minha-conta-whatsapp.png');
});
