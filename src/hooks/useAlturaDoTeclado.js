import { useEffect, useState } from "react";

/**
 * D-PROD-521 — quanto o teclado do aparelho cobre embaixo da tela, em px (0 sem teclado).
 *
 * A barra de pesquisa do celular fica embaixo, acima do teclado: com o teclado aberto ela sobe junto. Lê a parte
 * visível da página (`visualViewport`); onde ela não existe, devolve 0.
 * D-PROD-522: enquanto a barra está à vista, a página não é empurrada para cima quando o teclado abre (o aparelho
 * rola a página para mostrar o campo; aqui ela volta para onde estava).
 *
 * @param {boolean} ligado só escuta enquanto a barra está à vista
 * @returns {number}
 */
export function useAlturaDoTeclado(ligado) {
  const [altura, setAltura] = useState(0);
  useEffect(() => {
    if (!ligado || typeof window === "undefined" || !window.visualViewport) {
      setAltura(0);
      return undefined;
    }
    const vv = window.visualViewport;
    const rolagemAntes = window.scrollY;
    const medir = () => {
      if (window.scrollY !== rolagemAntes) window.scrollTo(window.scrollX, rolagemAntes);
      const coberto = Math.round(window.innerHeight - vv.height - vv.offsetTop);
      // Menos de 80px é barra do navegador, não teclado.
      setAltura(coberto > 80 ? coberto : 0);
    };
    medir();
    vv.addEventListener("resize", medir);
    vv.addEventListener("scroll", medir);
    return () => {
      vv.removeEventListener("resize", medir);
      vv.removeEventListener("scroll", medir);
    };
  }, [ligado]);
  return altura;
}
