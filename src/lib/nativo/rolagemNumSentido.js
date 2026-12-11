/**
 * D-PROD-559 — a tabela rola num sentido só por vez no celular.
 *
 * Num arrasto para o lado, o dedo nunca anda reto: a grade (que rola nos dois sentidos) também subia ou descia um
 * pouco, e a tabela "dava uma movida". Aqui o primeiro movimento do dedo escolhe o sentido (para o lado ou para
 * cima/baixo) e o outro fica parado até o próximo toque. Vale no app (iPhone e Android) e no site do celular (R14);
 * no computador não há toque e nada muda.
 *
 * @param {HTMLElement|null} el a caixa que rola (a `.mg-grid-wrap`)
 * @returns {() => void} tira os ouvintes
 */
export function travarRolagemNumSentido(el) {
  if (!el || typeof el.addEventListener !== "function") return () => {};
  /** @type {{ x: number, y: number } | null} */
  let inicio = null;
  /** @type {"x" | "y" | null} */
  let eixo = null;
  let topo = 0;
  let esquerda = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let parado;

  const comecar = (/** @type {TouchEvent} */ e) => {
    const t = e.touches && e.touches[0];
    if (!t) return;
    inicio = { x: t.clientX, y: t.clientY };
    eixo = null;
    topo = el.scrollTop;
    esquerda = el.scrollLeft;
  };
  const mover = (/** @type {TouchEvent} */ e) => {
    const t = e.touches && e.touches[0];
    if (!inicio || eixo || !t) return;
    const dx = Math.abs(t.clientX - inicio.x);
    const dy = Math.abs(t.clientY - inicio.y);
    if (dx < 6 && dy < 6) return;
    eixo = dx > dy ? "x" : "y";
  };
  const soltar = () => {
    inicio = null;
  };
  const rolar = () => {
    if (eixo === "x" && el.scrollTop !== topo) el.scrollTop = topo;
    else if (eixo === "y" && el.scrollLeft !== esquerda) el.scrollLeft = esquerda;
    // Depois que o embalo acaba, a trava sai (a tela pode rolar a grade sozinha, como ao voltar ao topo).
    clearTimeout(parado);
    if (!inicio) parado = setTimeout(() => { eixo = null; }, 300);
  };

  el.addEventListener("touchstart", comecar, { passive: true });
  el.addEventListener("touchmove", mover, { passive: true });
  el.addEventListener("touchend", soltar, { passive: true });
  el.addEventListener("touchcancel", soltar, { passive: true });
  el.addEventListener("scroll", rolar, { passive: true });
  return () => {
    clearTimeout(parado);
    el.removeEventListener("touchstart", comecar);
    el.removeEventListener("touchmove", mover);
    el.removeEventListener("touchend", soltar);
    el.removeEventListener("touchcancel", soltar);
    el.removeEventListener("scroll", rolar);
  };
}
