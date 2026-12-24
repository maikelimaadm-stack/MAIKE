/**
 * A página dos testes visuais (D-PROD-690): mesma hora, mesmos dados, mesmo aparelho e nenhuma chamada para fora.
 */
import { expect, test as base } from '@playwright/test';
import { AGORA, criarServidorSintetico } from './servidorSintetico.mjs';

/** O fundo do mapa: um estilo vazio e fixo no lugar do serviço de mapas. */
const MAPA_VAZIO = { version: 8, name: 'visual', sources: {}, layers: [{ id: 'fundo', type: 'background', paint: { 'background-color': '#dfe7d3' } }] };

const lerCorpo = (/** @type {import('@playwright/test').Request} */ pedido) => {
  try {
    return pedido.postDataJSON();
  } catch {
    return null;
  }
};

export const test = base.extend({
  /** `false` = abre sem sessão (tela de entrada). */
  comSessao: [true, { option: true }],
  /** `true` = a conta tem o MAK Studio ligado (D-PROD-743); `em-uso` = com um módulo publicado e já lançado (D-PROD-744); `campos` = com campos criados em Produtos (D-PROD-749); `efeito` = com a saída de estoque pronta (D-PROD-775). */
  comStudio: [/** @type {boolean | 'em-uso' | 'campos' | 'efeito'} */ (false), { option: true }],
  /** `true` = mostra o botão redondo do MAK IA (D-PROD-836); sem isto ele fica escondido e nenhuma outra imagem muda por ele. */
  comMakIa: [false, { option: true }],

  page: async ({ page, comSessao, comStudio, comMakIa, baseURL }, usar, info) => {
    const servidor = criarServidorSintetico({ comStudio });
    const erros = [];
    page.on('pageerror', (erro) => erros.push(String(erro)));

    await page.clock.install({ time: new Date(AGORA) });
    await page.addInitScript(
      ({ sessao, tema, makIa }) => {
        // O vidro das barras depende da força do aparelho: aqui o aparelho é sempre o mesmo.
        Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 });
        Object.defineProperty(navigator, 'deviceMemory', { get: () => 8 });
        localStorage.setItem('mk-tema', tema);
        if (!makIa) {
          document.addEventListener('DOMContentLoaded', () => {
            const estilo = document.createElement('style');
            estilo.textContent = '[data-testid="assistente-botao"] { display: none !important; }';
            document.head.append(estilo);
          });
        }
        if (!sessao) return;
        sessionStorage.setItem('maike_native_access_token', 'jwt.falso.visual');
        localStorage.setItem('empresa_selecionada_id', 'emp-1');
        localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
      },
      { sessao: comSessao, makIa: comMakIa, tema: info.project.metadata.tema ?? 'claro' },
    );

    // Primeiro a regra geral (nada sai para a internet); as de baixo vencem por serem registradas depois.
    await page.route((url) => url.origin !== baseURL, (rota) => rota.abort());
    await page.route('https://tiles.openfreemap.org/**', (rota) => rota.fulfill({ json: MAPA_VAZIO }));
    await page.route('**/app-versao.json*', (rota) => rota.fulfill({ status: 404, body: '' }));
    await page.route('**/api/native/**', async (rota) => {
      const pedido = rota.request();
      const url = new URL(pedido.url());
      const resposta = await servidor({ method: pedido.method(), path: url.pathname.replace(/^\/api\/native/, ''), query: url.searchParams, body: lerCorpo(pedido) });
      await rota.fulfill({ status: resposta.status, json: resposta.body });
    });

    await usar(page);
    expect(erros, 'erro de JavaScript na página').toEqual([]);
  },
});

/** Espera a tela ficar parada: conteúdo na tela, abertura fechada e letras carregadas. */
export const esperarTela = async (/** @type {import('@playwright/test').Page} */ page, /** @type {import('@playwright/test').Locator} */ conteudo) => {
  await expect(conteudo.filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  // A abertura não sai da página: fica transparente por cima dela (SplashScreen.jsx).
  await page.waitForFunction(() => {
    const abertura = [...document.querySelectorAll('span')].find((el) => ['Carregando...', 'Loading...', 'Cargando...'].includes(el.textContent ?? ''))?.closest('.fixed');
    return !abertura || getComputedStyle(abertura).opacity === '0';
  }, undefined, { timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
};

/** Espera acabar o que está abrindo (menu, janela): a imagem é da tela parada, nunca do meio do movimento. */
export const esperarMovimento = (/** @type {import('@playwright/test').Page} */ page) =>
  page.evaluate(async () => {
    const abrindo = document.getAnimations().filter((a) => a.playState !== 'finished' && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)));
    await Promise.all(abrindo.map((a) => a.finished.catch(() => undefined)));
  });

/** A tela não pode passar da largura do aparelho. */
export const semRolagemLateral = async (/** @type {import('@playwright/test').Page} */ page) => {
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra, 'a tela passa da largura do aparelho').toBeLessThanOrEqual(0);
};

export { expect };
