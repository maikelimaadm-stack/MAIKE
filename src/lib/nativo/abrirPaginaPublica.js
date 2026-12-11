/**
 * Abre uma página pública do site (Política de Privacidade, Termos de Uso, Suporte, Excluir conta) como página web,
 * e não como tela do app (D-PROD-537).
 *
 * - App do aparelho (iOS e Android): o navegador interno do sistema, por cima do app. No iOS é a folha do navegador
 *   do sistema; no Android, a aba personalizada. Fechar volta ao ponto de onde saiu (o menu continua aberto).
 * - Site: a página abre numa aba nova do navegador.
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

/**
 * @param {string} pagina nome em `PAGINAS_PUBLICAS`
 * @param {{ navegador?: { open: (o: { url: string }) => Promise<void> }, janela?: Window | null, aparelho?: boolean }} [opcoes]
 * @returns {Promise<boolean>} true se pediu a abertura
 */
export async function abrirPaginaPublica(pagina, opcoes = {}) {
  const aparelho = opcoes.aparelho ?? noAparelho();
  const url = enderecoDaPaginaPublica(pagina, { aparelho });
  if (!url) return false;
  const janela = opcoes.janela !== undefined ? opcoes.janela : typeof window !== "undefined" ? window : null;
  const naAbaNova = () => {
    try {
      janela?.open?.(url, "_blank", "noopener,noreferrer");
    } catch {
      /* nada a fazer */
    }
  };
  if (!aparelho) {
    naAbaNova();
    return true;
  }
  try {
    await (opcoes.navegador || Browser).open({ url });
  } catch {
    // Pacote antigo sem o navegador interno: o sistema trata o endereço externo abrindo o navegador.
    naAbaNova();
  }
  return true;
}
