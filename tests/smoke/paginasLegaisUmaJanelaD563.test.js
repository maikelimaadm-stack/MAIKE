/**
 * D-PROD-563 — Suporte, Política de Privacidade e Termos de Uso não empilham páginas.
 *
 *   U1: no site, cliques repetidos usam a MESMA aba de nome fixo (nada de "_blank"), cortam o opener e trazem a aba
 *       para a frente.
 *   U2: no app, duas chamadas rápidas (toque duplo) abrem o navegador interno uma vez só.
 *   U3: no app, depois que a pessoa fecha o navegador interno (`browserFinished`), abre de novo na hora; se um ainda
 *       está aberto, ele fecha antes de abrir o outro.
 *   U4: os links entre as páginas legais navegam na mesma aba (nada de target=_blank).
 */
// @vitest-environment jsdom
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const cap = vi.hoisted(() => ({ platform: "web" }));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => cap.platform !== "web", getPlatform: () => cap.platform },
}));
vi.mock("@capacitor/browser", () => ({ Browser: { open: vi.fn(async () => {}) } }));

const { abrirPaginaPublica, esquecerAberturasDaPaginaPublica, JANELA_DAS_PAGINAS, INTERVALO_SEM_REPETIR_MS } =
  await import("@/lib/nativo/abrirPaginaPublica");

/** Navegador interno de mentira, com o evento de fechar. */
function navegadorDeTeste({ demora = 0 } = {}) {
  /** @type {Array<() => void>} */
  const aoFechar = [];
  const nav = {
    open: vi.fn(() => new Promise((resolve) => setTimeout(resolve, demora))),
    close: vi.fn(async () => {}),
    addListener: vi.fn(async (/** @type {string} */ evento, /** @type {() => void} */ f) => {
      if (evento === "browserFinished") aoFechar.push(f);
      return { remove: async () => {} };
    }),
    fechar: () => aoFechar.forEach((f) => f()),
  };
  return nav;
}

beforeEach(() => {
  cap.platform = "web";
  esquecerAberturasDaPaginaPublica();
});

describe("D-PROD-563 — uma página por vez", () => {
  it("U1: no site, cliques repetidos reaproveitam a mesma aba", async () => {
    const aba = { opener: /** @type {unknown} */ ({}), focus: vi.fn() };
    const janela = { open: vi.fn(() => aba) };
    for (const pagina of ["suporte", "privacidade", "termos", "suporte", "suporte"]) {
      expect(await abrirPaginaPublica(pagina, { aparelho: false, janela: /** @type {any} */ (janela) })).toBe(true);
    }
    expect(janela.open).toHaveBeenCalledTimes(5);
    const nomes = new Set(janela.open.mock.calls.map((/** @type {any[]} */ c) => c[1]));
    expect([...nomes]).toEqual([JANELA_DAS_PAGINAS]);
    for (const chamada of janela.open.mock.calls) {
      expect(chamada[1]).not.toBe("_blank");
      // sem "noopener": com ele o navegador não acha a aba pelo nome e abre outra a cada clique
      expect(chamada[2]).toBeUndefined();
    }
    expect(aba.opener).toBeNull();
    expect(aba.focus).toHaveBeenCalledTimes(5);
  });

  it("U1b: no site, sem aba devolvida (bloqueio de pop-up), nada quebra", async () => {
    const janela = { open: vi.fn(() => null) };
    expect(await abrirPaginaPublica("termos", { aparelho: false, janela: /** @type {any} */ (janela) })).toBe(true);
    expect(janela.open).toHaveBeenCalledWith(expect.stringMatching(/\/termos$/), JANELA_DAS_PAGINAS);
  });

  it("U2: no app, duas chamadas rápidas abrem uma vez só", async () => {
    const nav = navegadorDeTeste({ demora: 20 });
    const janela = { open: vi.fn() };
    const opcoes = { aparelho: true, navegador: nav, janela: /** @type {any} */ (janela) };
    await Promise.all([abrirPaginaPublica("suporte", opcoes), abrirPaginaPublica("suporte", opcoes)]);
    expect(nav.open).toHaveBeenCalledTimes(1);
    // logo depois de abrir, outro toque também é ignorado
    await abrirPaginaPublica("termos", opcoes);
    expect(nav.open).toHaveBeenCalledTimes(1);
    expect(janela.open).not.toHaveBeenCalled();
  });

  it("U3: fechar o navegador libera a próxima abertura; um aberto fecha antes de abrir outro", async () => {
    vi.useFakeTimers();
    try {
      const nav = navegadorDeTeste();
      const opcoes = { aparelho: true, navegador: nav, janela: null };
      const primeira = abrirPaginaPublica("privacidade", opcoes);
      await vi.runAllTimersAsync();
      await primeira;
      expect(nav.open).toHaveBeenCalledTimes(1);
      expect(nav.addListener).toHaveBeenCalledWith("browserFinished", expect.any(Function));

      nav.fechar();
      const segunda = abrirPaginaPublica("termos", opcoes);
      await vi.runAllTimersAsync();
      await segunda;
      expect(nav.open).toHaveBeenCalledTimes(2);
      expect(nav.close).not.toHaveBeenCalled();

      // sem o aviso de fechar, passado o intervalo: fecha o que está aberto antes de abrir outro
      vi.advanceTimersByTime(INTERVALO_SEM_REPETIR_MS + 10);
      const terceira = abrirPaginaPublica("suporte", opcoes);
      await vi.runAllTimersAsync();
      await terceira;
      expect(nav.close).toHaveBeenCalledTimes(1);
      expect(nav.open).toHaveBeenCalledTimes(3);
      expect(nav.close.mock.invocationCallOrder[0]).toBeLessThan(nav.open.mock.invocationCallOrder[2]);
      // um só ouvinte, mesmo com várias aberturas
      expect(nav.addListener).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("U4: os links das páginas legais navegam na mesma aba", () => {
    const pasta = join(process.cwd(), "src/pages/legais");
    const arquivos = readdirSync(pasta).filter((f) => f.endsWith(".jsx"));
    expect(arquivos.length).toBeGreaterThanOrEqual(5);
    for (const arquivo of arquivos) {
      const texto = readFileSync(join(pasta, arquivo), "utf8");
      expect(texto, arquivo).not.toMatch(/target\s*=\s*\{?\s*["'`]_blank/);
      expect(texto, arquivo).not.toMatch(/window\.open/);
    }
    // a página só abre pela função única
    const fonte = readFileSync(join(process.cwd(), "src/lib/nativo/abrirPaginaPublica.js"), "utf8");
    expect(fonte).toContain('JANELA_DAS_PAGINAS = "mak-paginas-legais"');
  });
});
