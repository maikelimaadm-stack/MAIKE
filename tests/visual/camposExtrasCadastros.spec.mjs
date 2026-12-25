/** Campos criados no MAK Studio em Máquinas, Parceiros, Setores e Depósitos (D-PROD-774) e na Entrada de animais (D-PROD-881): a tabela e a ficha, com o serviço real em memória. */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';

test.use({ comStudio: 'campos' });
const foto = async (page, nome) => { await semRolagemLateral(page); await esperarMovimento(page); await expect(page).toHaveScreenshot(nome); };
/** `valor`: um texto de campo criado, que diz que a tabela já os tem; `ultima`: a última coluna; `guia`: onde a ficha tem guias. */
const CADASTROS = [
  { id: 'maquinas', endereco: '/benspatrimoniais', valor: /AP-1020/, ultima: /Seguro vence em/, registro: 'TRATOR TP-02', form: 'b1-form', guia: '6. Mais campos' },
  { id: 'parceiros', endereco: '/parceiros', valor: /contato@exemplo\.com/i, ultima: /Parceiro desde/, registro: 'AGROPECUÁRIA CENTRAL', form: 'b1-form', guia: '7. Mais campos' },
  { id: 'setores', endereco: '/cadastrosetores', valor: /M-4410/, ultima: /Última vistoria/, registro: 'SEDE', form: 'b1-form-setor' },
  { id: 'lotes', endereco: '/cadastrolotes', valor: /VIAGEM 118/, ultima: /Protocolo de chegada/, registro: 'Compra · Boa Vista · 10/08/2026', form: 'correcao-entrada-aviso', guia: 'Mais campos' },
  { id: 'depositos', endereco: '/locaisestoque', valor: /JOÃO/, ultima: /Última limpeza/, registro: 'GALPÃO SEDE', form: 'b1-form-local-estoque' },
];

for (const c of CADASTROS) {
  test(`campos em ${c.id}: a tabela`, async ({ page }) => {
    await page.goto(c.endereco);
    await esperarTela(page, page.getByText(c.valor).filter({ visible: true }).first());
    // No computador as colunas novas ficam no fim: rola até elas.
    const ultima = page.getByRole('columnheader', { name: c.ultima });
    if (await ultima.count()) await ultima.scrollIntoViewIfNeeded();
    await foto(page, `campos-${c.id}-tabela.png`);
  });
  test(`campos em ${c.id}: a ficha`, async ({ page }) => {
    await page.goto(c.endereco);
    await esperarTela(page, page.getByText(c.valor).filter({ visible: true }).first());
    await page.getByText(c.registro, { exact: true }).filter({ visible: true }).first().dblclick();
    await esperarTela(page, page.getByTestId(c.form));
    // No celular, Editar está no menu do "+".
    if (test.info().project.name.startsWith('celular')) { await page.locator('.mk-dial__fab').click(); await page.locator('.mk-dial__item', { hasText: 'Editar' }).click(); }
    else await page.getByRole('button', { name: /^Editar/ }).filter({ visible: true }).first().click();
    // No celular e no tablet em pé as guias viram grupos, um embaixo do outro.
    const guia = page.getByRole('tab', { name: c.guia ?? 'sem guia' });
    if (await guia.count()) await guia.click(); else await page.getByTestId('mais-campos').scrollIntoViewIfNeeded();
    await foto(page, `campos-${c.id}-ficha.png`);
  });
}

test('campos em máquinas: no studio', async ({ page }) => {
  await page.goto('/makstudio?cadastro=bem_patrimonial');
  await esperarTela(page, page.getByTestId('studio-campo-c_seguro'));
  await foto(page, 'campos-maquinas-studio.png');
});
