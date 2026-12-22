/**
 * D-PROD-701 — o Mapa Geral saiu do pacote inicial, mas chega sempre antes de alguém precisar dele.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const estado = vi.hoisted(() => ({ carregar: /** @type {any} */ (null), janelas: 0 }));
vi.mock('@/pages.config', () => ({ pagesConfig: { mainPage: 'MapaGeral', Pages: { MapaGeral: { carregar: () => estado.carregar() } } } }));
vi.mock('@/components/mapa/JanelasDasAtividades', () => {
  estado.janelas += 1;
  return { default: () => null };
});

const comInternet = (/** @type {boolean} */ v) => Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: v });
const passar = (/** @type {number} */ ms) => vi.advanceTimersByTimeAsync(ms);
const novo = async () => {
  vi.resetModules();
  return import('@/lib/app/precargaDoMapa');
};

beforeEach(() => {
  vi.useFakeTimers();
  comInternet(true);
  estado.carregar = vi.fn(async () => ({}));
  estado.janelas = 0;
});
afterEach(() => {
  vi.useRealTimers();
  comInternet(true);
});

describe('pré-carga do Mapa Geral', () => {
  it('PM-01 uma vez só, e em seguida as janelas da aba Atividades', async () => {
    const { precarregarMapaGeral } = await novo();
    const a = precarregarMapaGeral();
    expect(precarregarMapaGeral()).toBe(a);
    await a;
    expect(estado.carregar).toHaveBeenCalledTimes(1);
    expect(estado.janelas).toBe(1);
  });

  it('PM-02 depois da pintura: não disputa com a primeira tela, e sai mesmo com o navegador ocupado', async () => {
    const { precarregarMapaDepoisDaPintura } = await novo();
    precarregarMapaDepoisDaPintura();
    expect(estado.carregar).not.toHaveBeenCalled();
    await passar(2_100);
    expect(estado.carregar).toHaveBeenCalledTimes(1);
  });

  it('PM-03 o sinal caiu no meio: tenta de novo sozinho e, sem internet, espera a volta dela', async () => {
    const { precarregarMapaGeral } = await novo();
    estado.carregar.mockRejectedValueOnce(new Error('rede')).mockRejectedValueOnce(new Error('rede'));
    const pronto = precarregarMapaGeral();
    await passar(0);
    expect(estado.carregar).toHaveBeenCalledTimes(1);
    await passar(3_000);
    expect(estado.carregar).toHaveBeenCalledTimes(2);
    comInternet(false);
    await passar(60_000);
    expect(estado.carregar, 'sem internet nem tenta').toHaveBeenCalledTimes(2);
    comInternet(true);
    window.dispatchEvent(new Event('online'));
    await pronto;
    expect(estado.carregar).toHaveBeenCalledTimes(3);
  });

  it('PM-04 abriu sem internet: nada é pedido até ela voltar', async () => {
    comInternet(false);
    const { precarregarMapaGeral } = await novo();
    const pronto = precarregarMapaGeral();
    await passar(120_000);
    expect(estado.carregar).not.toHaveBeenCalled();
    comInternet(true);
    window.dispatchEvent(new Event('online'));
    await pronto;
    expect(estado.carregar).toHaveBeenCalledTimes(1);
  });

  it('PM-05 o endereço do mapa, com ou sem a barra no fim', async () => {
    const { enderecoEhDoMapa } = await novo();
    const { createPageUrl } = await import('@/utils');
    expect(enderecoEhDoMapa(createPageUrl('MapaGeral'))).toBe(true);
    expect(enderecoEhDoMapa(`${createPageUrl('MapaGeral')}/`)).toBe(true);
    expect(enderecoEhDoMapa(createPageUrl('Inicio'))).toBe(false);
  });
});

describe('o que vem no pacote inicial', () => {
  const RAIZ = process.cwd();
  /** Os arquivos que o navegador baixa antes de desenhar: os `import` fixos a partir de `src/main.jsx`, na ordem. */
  const fecho = () => {
    /** @type {string[]} */
    const vistos = [];
    const achar = (/** @type {string} */ de, /** @type {string} */ alvo) => {
      const base = alvo.startsWith('@/') ? path.join(RAIZ, 'src', alvo.slice(2)) : alvo.startsWith('.') ? path.resolve(path.dirname(de), alvo) : null;
      return base && ['', '.js', '.jsx', '/index.js', '/index.jsx'].map((f) => base + f).find((p) => existsSync(p) && statSync(p).isFile());
    };
    const andar = (/** @type {string} */ arquivo) => {
      if (vistos.includes(arquivo)) return;
      vistos.push(arquivo);
      if (arquivo.endsWith('.css')) return;
      const fonte = readFileSync(arquivo, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      for (const m of fonte.matchAll(/(?:^|\n|;)\s*(?:import|export)\s*(?:[^'"();]*?from\s*)?["']([^"']+)["']/g)) {
        const proximo = achar(arquivo, m[1]);
        if (proximo) andar(proximo);
      }
    };
    andar(path.join(RAIZ, 'src/main.jsx'));
    return vistos.map((p) => path.relative(RAIZ, p).split(path.sep).join('/'));
  };

  it('PI-01 fora: o mapa, as janelas de atividade e os desenhos do gado que o menu não usa', () => {
    const arquivos = fecho();
    expect(arquivos.length, 'o fecho foi lido').toBeGreaterThan(200);
    expect(arquivos).toContain('src/assets/icones/lotes/boi.js');
    for (const fora of ['src/pages/MapaGeral.jsx', 'src/components/mapa/AtividadesNoMapa.jsx', 'src/components/mapa/JanelasDasAtividades.jsx', 'src/components/lancar-atividade/NovaAtividade.jsx', 'src/assets/icones/lotes/animais.js']) {
      expect(arquivos, fora).not.toContain(fora);
    }
  });

  it('PI-02 os estilos continuam os mesmos, na mesma ordem (a ordem decide os empates)', () => {
    expect(fecho().filter((p) => p.endsWith('.css'))).toEqual([
      'src/styles/maike-notify.css',
      'src/styles/atividades-sem-areas.css',
      'src/styles/mk-detalhes-pasto.css',
      'src/styles/mk-dp-casca-v13.css',
      'src/styles/lancar-atividade.css',
      'src/styles/acoes-lote-modulos.css',
      'src/styles/mapa-controles-v13.css',
      'src/styles/editor-no-mapa.css',
      'src/styles/mk-chave.css',
      'src/styles/mk-sincronia.css',
      'src/index.css',
      'src/styles/ios-nativo.css',
    ]);
  });

  it('PI-03 a janela aberta pelo mapa não puxa as telas de lançar para o código do mapa', () => {
    const fonte = readFileSync('src/components/mapa/AtividadesNoMapa.jsx', 'utf8');
    expect(fonte).not.toMatch(/from "@\/components\/lancar-atividade\/(?!chavesDasAtividades)/);
  });
});
