/** Fotos das telas do MAK IA com arquivo e WhatsApp, com dados inventados. Branch avulsa: não vai para a main. */
import { esperarMovimento, esperarTela, expect, semRolagemLateral, test } from './telaDeTeste.mjs';
import { WHATSAPP_LIGADO } from './servidorSintetico.mjs';

const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64');
const CARTAO = {
  tipo: 'lancamento', operacao: 'estoque.entrada.confirmar', titulo: 'Entrada no estoque', resumo: 'Nota 4512, com a conta a pagar', perigoso: false, vale: 'vale-inventado-para-a-foto',
  linhas: [['Arquivo', 'nota-4512.jpg'], ['Conta a pagar', 'R$ 500,00'], ['Motivo', 'Compra'], ['Fornecedor', 'AGRO INSUMOS'], ['Data', '16/11/2026'], ['Documento', '4512'], ['Desconto', 'R$ 10'], ['Despesa', 'frete · R$ 30'], ['Parcela 1', '16/12/2026 · R$ 250'], ['Parcela 2', '15/01/2027 · R$ 250'], ['Rateio', '11 INSUMOS · 100%'], ['Item 1', 'SAL MINERAL · 100 kg · no Depósito Central · a R$ 4 · desconto de 5%'], ['Item 2', 'MILHO · 50 kg · no Depósito Central · a R$ 2']].map(([rotulo, valor]) => ({ rotulo, valor })),
};
const RESPOSTA = { resposta: 'Li a nota 4512 da Agro Insumos. Achei os dois produtos e a conta fecha. Confira:', ferramentas: [], recusada: false, acoes: [CARTAO] };

const preparar = async (page, { vinculos = WHATSAPP_LIGADO.vinculos } = {}) => {
  await page.route('**/api/native/conta/whatsapp', (r) => r.fulfill({ json: { ...WHATSAPP_LIGADO, vinculos } }));
  await page.route('**/api/native/conta/whatsapp/codigo', (r) => r.fulfill({ json: { codigo: 'MAK-7K2P-9QXM', expira_em: '2026-11-16T13:10:00.000Z', vale_segundos: 600 } }));
  await page.route('**/api/native/assistente/documentos/estado', (r) => r.fulfill({ json: { disponivel: true, max_arquivos: 8, max_bytes: 3145728 } }));
  await page.route('**/api/native/assistente/documentos', (r) => r.fulfill({ json: { id: 'doc-1', nome: 'nota-4512.jpg', forma: 'imagem', repetido: false } }));
  await page.route('**/api/native/assistente/documentos/ler', (r) => r.fulfill({ json: { tipo: 'nota_fiscal' } }));
  await page.route('**/api/native/assistente/perguntar/stream', (r) => r.fulfill({ status: 200, contentType: 'text/event-stream', body: `event: fim\ndata: ${JSON.stringify(RESPOSTA)}\n\n` }));
};
const foto = async (page, info, nome) => {
  await semRolagemLateral(page);
  await esperarMovimento(page);
  await page.screenshot({ path: `fotos/${info.project.name}-${nome}.png`, animations: 'disabled' });
};
const abrirConta = async (page) => {
  await page.goto('/minhaconta');
  await esperarTela(page, page.getByTestId('funcao-na-conta'));
  await expect(page.getByRole('tab', { name: /WhatsApp/ }).or(page.getByTestId('linha-whatsapp')).or(page.getByTestId('whatsapp-ligar')).first()).toBeVisible();
};
const abrirGuia = async (page) => {
  const guia = page.getByRole('tab', { name: /WhatsApp/ });
  if (await guia.count()) await guia.click();
  else if (await page.getByTestId('linha-whatsapp').count()) await page.getByTestId('linha-whatsapp').click();
  await expect(page.getByTestId('whatsapp-ligar')).toBeVisible();
};

test('whatsapp ligado', async ({ page }, info) => {
  await preparar(page);
  await abrirConta(page);
  await page.getByTestId('linha-whatsapp').scrollIntoViewIfNeeded({ timeout: 1000 }).catch(() => {});
  await foto(page, info, '1-minha-conta');
  await abrirGuia(page);
  await foto(page, info, '2-whatsapp');
  await page.getByTestId('whatsapp-pedir-codigo').click();
  await page.getByTestId('whatsapp-codigo').scrollIntoViewIfNeeded();
  await foto(page, info, '3-codigo');
  await page.getByTestId('whatsapp-desligar').click();
  await page.getByTestId('whatsapp-confirmar-desligar').or(page.getByTestId('whatsapp-desligar-confirmar')).first().scrollIntoViewIfNeeded();
  await foto(page, info, '4-desligar');
});

test('sem número ligado', async ({ page }, info) => {
  await preparar(page, { vinculos: [] });
  await abrirConta(page);
  await abrirGuia(page);
  await foto(page, info, '5-sem-numero');
});

test('conversa com foto', async ({ page }, info) => {
  await preparar(page);
  await page.goto('/minhaconta');
  await esperarTela(page, page.getByTestId('funcao-na-conta'));
  await page.getByTestId('assistente-botao').click();
  await expect(page.getByTestId('assistente-anexar')).toBeVisible();
  await foto(page, info, '6-conversa');
  if (info.project.name.startsWith('celular')) {
    await page.getByTestId('assistente-anexar').click();
    await expect(page.getByText('Tirar foto')).toBeVisible();
    await foto(page, info, '7-de-onde-vem');
    await page.keyboard.press('Escape');
  }
  await page.getByTestId('assistente-anexo-arquivo').setInputFiles({ name: 'nota-4512.jpg', mimeType: 'image/jpeg', buffer: JPEG });
  await expect(page.getByTestId('assistente-anexo')).toHaveAttribute('data-situacao', 'pronto');
  await page.getByTestId('assistente-campo').fill('Lança essa nota');
  await foto(page, info, '8-foto-anexada');
  await page.getByTestId('assistente-enviar').click();
  await expect(page.getByTestId('assistente-lancamento')).toBeVisible();
  await foto(page, info, '9-cartao');
  await page.getByTestId('assistente-falas').evaluate((el) => { el.scrollTop = 0; });
  await foto(page, info, '10-cartao-inicio');
});

test('sem internet', async ({ page }, info) => {
  await preparar(page);
  await page.route('**/api/native/assistente/documentos', (r) => r.abort());
  await page.goto('/minhaconta');
  await esperarTela(page, page.getByTestId('funcao-na-conta'));
  await page.getByTestId('assistente-botao').click();
  await page.getByTestId('assistente-anexo-arquivo').setInputFiles({ name: 'nota-4512.jpg', mimeType: 'image/jpeg', buffer: JPEG });
  await expect(page.getByTestId('assistente-anexo')).toHaveAttribute('data-situacao', 'guardado');
  await foto(page, info, '11-sem-internet');
});

test('desligado, como vai ficar no site', async ({ page }, info) => {
  await preparar(page);
  await page.route('**/api/native/conta/whatsapp', (r) => r.fulfill({ json: { ligado: false, simulado: false, numero_do_canal: null, vinculos: [] } }));
  await page.route('**/api/native/assistente/documentos/estado', (r) => r.fulfill({ json: { disponivel: false, max_arquivos: 8, max_bytes: 3145728 } }));
  await abrirDesligado(page);
  await foto(page, info, '12-desligado-minha-conta');
  const guia = page.getByRole('tab', { name: /WhatsApp/ });
  if (await guia.count()) await guia.click();
  else if (await page.getByTestId('linha-whatsapp').count()) await page.getByTestId('linha-whatsapp').click();
  await expect(page.getByTestId('whatsapp-indisponivel')).toBeVisible();
  await expect(page.getByTestId('whatsapp-pedir-codigo')).toHaveCount(0);
  await foto(page, info, '13-desligado-whatsapp');
  await page.goto('/minhaconta');
  await esperarTela(page, page.getByTestId('funcao-na-conta'));
  await page.getByTestId('assistente-botao').click();
  await expect(page.getByTestId('assistente-campo')).toBeVisible();
  await expect(page.getByTestId('assistente-anexar')).toHaveCount(0);
  await foto(page, info, '14-desligado-conversa');
});
const abrirDesligado = async (page) => {
  await page.goto('/minhaconta');
  await esperarTela(page, page.getByTestId('funcao-na-conta'));
  await expect(page.getByRole('tab', { name: /WhatsApp/ }).or(page.getByTestId('linha-whatsapp')).or(page.getByTestId('whatsapp-indisponivel')).first()).toBeVisible();
};
