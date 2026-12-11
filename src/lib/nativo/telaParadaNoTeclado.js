/**
 * D-PROD-559 — a tela não se mexe quando o teclado abre numa pesquisa.
 *
 * No iPhone (e em alguns Android), o foco num campo faz o navegador empurrar a página inteira para cima, para o
 * campo aparecer acima do teclado. Na pesquisa do celular a barra já fica sozinha logo acima do teclado, então
 * esse empurrão só tira a tela do lugar: o topo some e a barra fica solta no meio. Enquanto a pesquisa está
 * aberta, a página volta para a posição que tinha quando a pesquisa abriu sempre que o navegador a mover.
 *
 * A rolagem das listas (as caixas que rolam por dentro) não é mexida: só a da página inteira.
 */

/**
 * Prende a página onde está até a função devolvida ser chamada.
 * @returns {() => void}
 */
export function prenderTelaNoTeclado() {
  if (typeof window === "undefined") return () => {};
  const x = window.scrollX || 0;
  const y = window.scrollY || 0;
  const janela = window.visualViewport;
  const voltar = () => {
    const saiu = (window.scrollX || 0) !== x || (window.scrollY || 0) !== y || (janela?.offsetTop ?? 0) > 0;
    if (saiu) window.scrollTo(x, y);
  };
  window.addEventListener("scroll", voltar, { passive: true });
  janela?.addEventListener("resize", voltar);
  janela?.addEventListener("scroll", voltar);
  return () => {
    window.removeEventListener("scroll", voltar);
    janela?.removeEventListener("resize", voltar);
    janela?.removeEventListener("scroll", voltar);
  };
}

/**
 * Dá foco no campo sem deixar o navegador rolar a página até ele.
 * @param {HTMLElement | null | undefined} campo
 */
export function focarSemRolar(campo) {
  if (!campo) return;
  try {
    campo.focus({ preventScroll: true });
  } catch {
    campo.focus();
  }
}
