/**
 * Abre a impressão do navegador só com a folha (`.er-print-root`) à vista, e desfaz tudo no fim (D-PROD-388, D-PROD-860).
 * O papel é claro: quem usa o tema escuro recebia a folha com fundo preto.
 */
const NA_HORA_MS = 80;

/** @param {() => void} aoFim a impressão terminou ou foi cancelada @param {Promise<unknown>} [antes] o que esperar, como as fotos da folha @returns {() => void} desfaz */
export function imprimirFolha(aoFim, antes = Promise.resolve()) {
  const raiz = document.documentElement;
  const alvos = [raiz, document.body];
  const tema = raiz.getAttribute("data-tema");
  let vale = true;
  let espera = 0;
  for (const el of alvos) el.classList.add("er-imprimindo");
  if (tema) raiz.setAttribute("data-tema", "claro");
  window.addEventListener("afterprint", aoFim);
  void antes.then(() => { if (vale) espera = window.setTimeout(() => window.print(), NA_HORA_MS); });
  return () => {
    vale = false;
    window.clearTimeout(espera);
    window.removeEventListener("afterprint", aoFim);
    for (const el of alvos) el.classList.remove("er-imprimindo");
    if (tema) raiz.setAttribute("data-tema", tema);
  };
}
