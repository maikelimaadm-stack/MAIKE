/**
 * Links externos no iPhone abrem no navegador interno do sistema (SFSafariViewController), sem sair do app.
 * Só no iOS; no site e no Android o link segue o comportamento normal. mailto:, tel:, âncoras e caminhos relativos
 * ficam com o sistema/roteador (D-PROD-461, R14).
 */
import { Browser } from "@capacitor/browser";
import { ehIos } from "./escolhaNativaIos.js";

/**
 * @param {string|null|undefined} href
 * @param {string} origemApp ex.: "capacitor://localhost"
 * @returns {boolean} true só para http/https cuja origem difere da origem do app
 */
export function ehLinkExterno(href, origemApp) {
  if (typeof href !== "string" || !href.trim()) return false;
  try {
    const url = new URL(href.trim(), origemApp || "capacitor://localhost");
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (url.origin === origemApp) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {Document} [doc]
 * @param {{ open: (o: { url: string }) => Promise<void> }} [navegador]
 * @returns {() => void} desliga
 */
export function ligarLinksExternosIos(doc = document, navegador = Browser) {
  if (!ehIos() || !doc) return () => {};
  const aoClicar = (e) => {
    if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target?.closest?.("a[href]");
    if (!link) return;
    const href = link.getAttribute("href");
    const origem = doc.defaultView?.location?.origin || "capacitor://localhost";
    if (!ehLinkExterno(href, origem)) return;
    const url = new URL(href.trim(), origem).href;
    e.preventDefault();
    const alternativa = () => {
      // Sem o navegador interno: o Capacitor trata window.open de endereço externo abrindo no Safari.
      try {
        doc.defaultView?.open?.(url, "_blank");
      } catch {
        /* nada a fazer */
      }
    };
    try {
      Promise.resolve(navegador.open({ url })).catch(alternativa);
    } catch {
      alternativa();
    }
  };
  doc.addEventListener("click", aoClicar, true);
  return () => doc.removeEventListener("click", aoClicar, true);
}
