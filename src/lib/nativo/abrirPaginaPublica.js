/**
 * Abre uma página pública do site (Política de Privacidade, Termos de Uso, Suporte, Excluir conta) como página web,
 * e não como tela do app (D-PROD-537).
 *
 * - App do aparelho (iOS e Android): o navegador interno do sistema, por cima do app. No iOS é a folha do navegador
 *   do sistema; no Android, a aba personalizada. Fechar volta ao ponto de onde saiu (o menu continua aberto).
 * - Site: a página abre numa aba própria do navegador, sempre a MESMA (D-PROD-563): o primeiro clique abre a aba
 *   "mak-paginas-legais"; os seguintes reaproveitam e trazem para a frente essa aba, sem empilhar abas novas.
 * - Um clique nunca abre duas vezes (D-PROD-563): no app, enquanto um navegador interno está abrindo, ou logo depois
 *   de abrir, uma segunda chamada é ignorada; se o navegador interno ainda está aberto, ele fecha antes de abrir o
 *   outro (o evento `browserFinished` avisa quando a pessoa fecha).
 *
 * No app a origem é a do próprio pacote (capacitor://localhost ou https://localhost), então o endereço é montado com o
 * site oficial (`SITE_OFICIAL`). No site, vale a origem em que a pessoa está (produção ou prévia).
 */
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { SITE_OFICIAL } from "@/lib/legal/infoLegal";

/** As páginas públicas que os menus abrem, pelo nome. */
export const PAGINAS_PUBLICAS = Object.freeze({
  privacidade: "/privacidade",
  termos: "/termos",
  suporte: "/suporte",
  "excluir-conta": "/excluir-conta",
});

/** @returns {boolean} */
function noAparelho() {
  try {
    const plataforma = Capacitor.getPlatform();
    return plataforma === "ios" || plataforma === "android";
  } catch {
    return false;
  }
}

/**
 * @param {string} pagina nome em `PAGINAS_PUBLICAS` (ex.: "termos")
 * @param {{ aparelho?: boolean, origem?: string }} [opcoes]
 * @returns {string|null} endereço absoluto, ou null se a página não existe
 */
export function enderecoDaPaginaPublica(pagina, opcoes = {}) {
  const caminho = PAGINAS_PUBLICAS[/** @type {keyof typeof PAGINAS_PUBLICAS} */ (pagina)];
  if (!caminho) return null;
  const aparelho = opcoes.aparelho ?? noAparelho();
  const origemDoSite = typeof window !== "undefined" ? window.location?.origin : "";
  const origem = aparelho ? SITE_OFICIAL : opcoes.origem || (/^https?:/.test(origemDoSite || "") ? origemDoSite : SITE_OFICIAL);
  return new URL(caminho, origem).href;
}

/** Nome fixo da aba das páginas públicas no site (D-PROD-563): toda abertura reaproveita esta aba. */
export const JANELA_DAS_PAGINAS = "mak-paginas-legais";

/** Depois de abrir o navegador interno, outra chamada nesse intervalo é a mesma intenção (toque duplo) e é ignorada. */
export const INTERVALO_SEM_REPETIR_MS = 1500;

/**
 * @typedef {{
 *   open: (o: { url: string }) => Promise<void>,
 *   close?: () => Promise<void>,
 *   addListener?: (evento: "browserFinished", aoFechar: () => void) => unknown,
 * }} NavegadorInterno
 */

/** Estado do navegador interno do app (um só por vez). */
const estado = {
  /** @type {Promise<void> | null} */
  abrindo: null,
  abertoEm: 0,
  aberto: false,
  /** @type {WeakSet<object>} */
  ouvidos: new WeakSet(),
};

/** Só para os testes: esquece as aberturas anteriores. */
export function esquecerAberturasDaPaginaPublica() {
  estado.abrindo = null;
  estado.abertoEm = 0;
  estado.aberto = false;
  estado.ouvidos = new WeakSet();
}

/** @param {NavegadorInterno} navegador */
function ouvirFechamento(navegador) {
  if (estado.ouvidos.has(navegador) || typeof navegador.addListener !== "function") return;
  estado.ouvidos.add(navegador);
  const aoFechar = () => {
    estado.aberto = false;
    estado.abertoEm = 0;
  };
  try {
    Promise.resolve(navegador.addListener("browserFinished", aoFechar)).catch(() => estado.ouvidos.delete(navegador));
  } catch {
    estado.ouvidos.delete(navegador);
  }
}

/**
 * Site: abre (ou reaproveita) a aba de nome fixo. Sem `noopener` no `window.open`, porque com ele o navegador não
 * devolve a aba e não a acha pelo nome, e cada clique viraria uma aba nova; o `opener` é cortado logo depois.
 * @param {Window | null} janela
 * @param {string} url
 */
function abrirNaAbaUnica(janela, url) {
  /** @type {Window | null} */
  let aba = null;
  try {
    aba = janela?.open?.(url, JANELA_DAS_PAGINAS) ?? null;
  } catch {
    return;
  }
  if (!aba) return;
  try {
    aba.opener = null;
  } catch {
    /* nada a fazer */
  }
  try {
    aba.focus?.();
  } catch {
    /* nada a fazer */
  }
}

/**
 * @param {string} pagina nome em `PAGINAS_PUBLICAS`
 * @param {{ navegador?: NavegadorInterno, janela?: Window | null, aparelho?: boolean }} [opcoes]
 * @returns {Promise<boolean>} true se pediu a abertura (ou se ela já estava em andamento)
 */
export async function abrirPaginaPublica(pagina, opcoes = {}) {
  const aparelho = opcoes.aparelho ?? noAparelho();
  const url = enderecoDaPaginaPublica(pagina, { aparelho });
  if (!url) return false;
  const janela = opcoes.janela !== undefined ? opcoes.janela : typeof window !== "undefined" ? window : null;
  if (!aparelho) {
    abrirNaAbaUnica(janela, url);
    return true;
  }
  // App: um navegador interno por vez. Toque duplo (ou dois eventos do mesmo toque) não empilha navegadores.
  if (estado.abrindo) return true;
  if (estado.abertoEm && Date.now() - estado.abertoEm < INTERVALO_SEM_REPETIR_MS) return true;
  const navegador = opcoes.navegador || /** @type {NavegadorInterno} */ (Browser);
  const naAbaNova = () => {
    // Pacote antigo sem o navegador interno: o sistema trata o endereço externo abrindo o navegador.
    try {
      janela?.open?.(url, "_blank", "noopener,noreferrer");
    } catch {
      /* nada a fazer */
    }
  };
  const abrir = async () => {
    ouvirFechamento(navegador);
    if (estado.aberto && typeof navegador.close === "function") {
      try {
        await navegador.close();
      } catch {
        /* já estava fechado */
      }
      estado.aberto = false;
    }
    try {
      await navegador.open({ url });
      estado.aberto = true;
    } catch {
      naAbaNova();
    }
    estado.abertoEm = Date.now();
  };
  const tarefa = abrir();
  estado.abrindo = tarefa;
  try {
    await tarefa;
  } finally {
    if (estado.abrindo === tarefa) estado.abrindo = null;
  }
  return true;
}
