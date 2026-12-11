import { useEffect } from "react";

/** Quanto o dedo anda antes de decidir o eixo do arrasto. */
const DECIDE = 6;
/** Depois de soltar, quanto tempo sem rolar conta como fim do embalo. */
const FIM_DO_EMBALO = 160;

/**
 * D-PROD-524 — a tabela do celular rola nos dois eixos no mesmo lugar. Um arrasto para baixo um pouco torto também a
 * levava para o lado, e ela "saía da tela". Aqui o primeiro movimento decide o eixo, como no iPhone: arrasto na
 * vertical prende o lado onde estava (até o embalo acabar); arrasto na horizontal prende a altura.
 *
 * @param {{ current: HTMLElement | null }} ref o elemento que rola
 * @param {boolean} [ativo]
 */
export default function useTravaDeEixo(ref, ativo = true) {
  useEffect(() => {
    const el = ref.current;
    if (!ativo || !el || typeof window === "undefined") return undefined;
    /** @type {null | { x0: number, y0: number, esq: number, topo: number, eixo: '' | 'x' | 'y', solto: boolean }} */
    let g = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let fimDoEmbalo = null;

    const soltar = () => {
      g = null;
      if (fimDoEmbalo) clearTimeout(fimDoEmbalo);
      fimDoEmbalo = null;
    };
    const inicio = (/** @type {TouchEvent} */ e) => {
      const t = e.touches[0];
      if (!t || e.touches.length > 1) return soltar();
      if (fimDoEmbalo) clearTimeout(fimDoEmbalo);
      g = { x0: t.clientX, y0: t.clientY, esq: el.scrollLeft, topo: el.scrollTop, eixo: "", solto: false };
    };
    const mover = (/** @type {TouchEvent} */ e) => {
      const t = e.touches[0];
      if (!g || !t || g.eixo) return;
      const dx = Math.abs(t.clientX - g.x0);
      const dy = Math.abs(t.clientY - g.y0);
      if (dx < DECIDE && dy < DECIDE) return;
      g.eixo = dy >= dx ? "y" : "x";
      g.esq = el.scrollLeft;
      g.topo = el.scrollTop;
    };
    const fim = () => {
      if (!g) return;
      if (!g.eixo) return soltar();
      g.solto = true;
      fimDoEmbalo = setTimeout(soltar, FIM_DO_EMBALO);
    };
    const rolou = () => {
      if (!g || !g.eixo) return;
      if (g.eixo === "y" && el.scrollLeft !== g.esq) el.scrollLeft = g.esq;
      if (g.eixo === "x" && el.scrollTop !== g.topo) el.scrollTop = g.topo;
      if (g.solto) {
        if (fimDoEmbalo) clearTimeout(fimDoEmbalo);
        fimDoEmbalo = setTimeout(soltar, FIM_DO_EMBALO);
      }
    };

    el.addEventListener("touchstart", inicio, { passive: true });
    el.addEventListener("touchmove", mover, { passive: true });
    el.addEventListener("touchend", fim, { passive: true });
    el.addEventListener("touchcancel", fim, { passive: true });
    el.addEventListener("scroll", rolou, { passive: true });
    return () => {
      soltar();
      el.removeEventListener("touchstart", inicio);
      el.removeEventListener("touchmove", mover);
      el.removeEventListener("touchend", fim);
      el.removeEventListener("touchcancel", fim);
      el.removeEventListener("scroll", rolou);
    };
  }, [ref, ativo]);
}
