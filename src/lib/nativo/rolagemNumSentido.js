/**
 * D-PROD-559 — a tabela não sobe nem desce num arrasto para o lado no celular.
 *
 * Num arrasto para o lado, o dedo nunca anda reto: a grade (que rola nos dois sentidos) também subia ou descia um
 * pouco, e a tabela "dava uma movida". Aqui o primeiro movimento do dedo escolhe o sentido. Vale no app (iPhone e
 * Android) e no site do celular (R14); no computador não há toque e nada muda.
 *
 * D-PROD-562 — a descida voltou a ser lisa. Mexer na posição da grade pelo código durante a rolagem freia o embalo
 * do iPhone e do Android: a tabela parava aos trancos ao descer. Agora a trava só age:
 * - num arrasto para o lado (subir e descer ficam 100% nativos, sem nenhuma correção);
 * - enquanto o dedo está na tela (depois que o dedo sai, o embalo corre sozinho, sem correção).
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

  const comecar = (/** @type {TouchEvent} */ e) => {
    const t = e.touches && e.touches[0];
    if (!t) return;
    inicio = { x: t.clientX, y: t.clientY };
    eixo = null;
    topo = el.scrollTop;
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
    eixo = null;
  };
  const rolar = () => {
    if (inicio && eixo === "x" && el.scrollTop !== topo) el.scrollTop = topo;
  };

  el.addEventListener("touchstart", comecar, { passive: true });
  el.addEventListener("touchmove", mover, { passive: true });
  el.addEventListener("touchend", soltar, { passive: true });
  el.addEventListener("touchcancel", soltar, { passive: true });
  el.addEventListener("scroll", rolar, { passive: true });
  return () => {
    el.removeEventListener("touchstart", comecar);
    el.removeEventListener("touchmove", mover);
    el.removeEventListener("touchend", soltar);
    el.removeEventListener("touchcancel", soltar);
    el.removeEventListener("scroll", rolar);
  };
}
