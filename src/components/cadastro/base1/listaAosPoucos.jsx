import React, { useEffect, useRef, useState } from "react";

/** Linhas que a lista já abre desenhadas, e quantas entram a cada vez que se chega perto do fim. */
const COMECO = 60;
const PASSO = 100;
/** Antes de a pessoa ver o fim: a linha de baixo já está pronta quando ela chega. */
const ANTES = 1200;
/** Sem o observador (teste, navegador muito antigo), a lista vai inteira, como era. */
const temObservador = () => typeof IntersectionObserver === "function";

/**
 * A lista comprida aparece aos poucos (D-PROD-868): no celular, desenhar 2.000 registros de uma vez levava segundos, e a
 * pessoa vê uns dez. A contagem, a busca, o filtro e o "marcar todos" continuam sobre a lista inteira.
 * @template T @param {T[]} linhas @param {number} mostrar posição que precisa estar na tela (o registro marcado de fora), ou -1
 * @returns {{ aVista: T[], fim: React.ReactNode }} `fim`: vai logo depois da última linha, dentro da lista
 */
export function useListaAosPoucos(linhas, mostrar) {
  const [limite, setLimite] = useState(() => (temObservador() ? COMECO : Infinity));
  const quantas = Math.max(limite, mostrar >= 0 ? mostrar + PASSO : 0);
  const falta = linhas.length > quantas;
  const ref = useRef(/** @type {HTMLSpanElement|null} */ (null));
  // Refeito a cada passo: numa tela alta, o fim pode continuar à vista.
  useEffect(() => {
    if (!falta || !ref.current) return undefined;
    const olho = new IntersectionObserver((itens) => { if (itens.some((i) => i.isIntersecting)) setLimite(quantas + PASSO); });
    olho.observe(ref.current);
    return () => olho.disconnect();
  }, [falta, quantas]);
  return {
    aVista: falta ? linhas.slice(0, quantas) : linhas,
    fim: falta ? (
      <div className="col-span-full" aria-hidden style={{ position: "relative" }} data-testid="b1-lista-continua">
        <span ref={ref} style={{ position: "absolute", bottom: 0, left: 0, width: 1, height: ANTES, pointerEvents: "none" }} />
      </div>
    ) : null,
  };
}
