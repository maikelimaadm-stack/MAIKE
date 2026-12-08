/**
 * iOS: área segura (status bar, notch/Dynamic Island, barra de início).
 *
 * O WKWebView do Capacitor ocupa a tela inteira (`ios.contentInset` padrão "never"). Sem `viewport-fit=cover` no
 * meta viewport, o WebKit devolve 0 em `env(safe-area-inset-*)`, então o `padding-top: env(safe-area-inset-top)`
 * do shell (`.safe-area-top` em Layout.jsx) e os `env(safe-area-inset-bottom)` das barras de baixo valem 0 e o
 * cabeçalho fica por baixo da hora/Wi-Fi/bateria. Aqui, só no iOS, o meta ganha `viewport-fit=cover` (o CSS que já
 * usa `env()` passa a funcionar) e o <html> ganha a classe `plataforma-ios` (estilos iOS em `src/styles/ios-nativo.css`).
 * Web e Android não mudam (o index.html fica igual).
 */
export const CLASSE_IOS = "plataforma-ios";

/** @param {string} conteudo */
export function comViewportFitCover(conteudo) {
  const partes = String(conteudo || "")
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p && !/^viewport-fit\s*=/.test(p));
  partes.push("viewport-fit=cover");
  return partes.join(", ");
}

/**
 * @param {Document} [doc]
 * @returns {() => void} desfaz
 */
export function ligarAreaSeguraIos(doc = document) {
  if (!doc?.documentElement) return () => {};
  let meta = doc.querySelector('meta[name="viewport"]');
  const criado = !meta;
  if (!meta) {
    meta = doc.createElement("meta");
    meta.setAttribute("name", "viewport");
    meta.setAttribute("content", "width=device-width, initial-scale=1.0");
    doc.head?.appendChild(meta);
  }
  const antes = meta.getAttribute("content") || "";
  meta.setAttribute("content", comViewportFitCover(antes));
  doc.documentElement.classList.add(CLASSE_IOS);
  return () => {
    doc.documentElement.classList.remove(CLASSE_IOS);
    if (criado) meta?.remove();
    else meta?.setAttribute("content", antes);
  };
}
