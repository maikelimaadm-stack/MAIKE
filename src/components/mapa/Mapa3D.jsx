/**
 * D-PROD-584 — o modo 3D do Mapa Geral: só para ver (editar e mover lote ficam no mapa de cima).
 *
 * Abre por cima de tudo, com o voltar (só o ícone) no alto à esquerda. No app, quem desenha é o mapa 3D nativo do
 * Google (este componente só o abre e escuta); no site, o mapa 3D do navegador fica aqui dentro. O toque num pasto
 * fecha o 3D e abre o detalhe do pasto, como no mapa de cima. Sem internet, ou se o Google não abrir, o 3D fecha e
 * quem chamou avisa.
 */
import { useEffect, useRef } from "react";

import { loadGoogleMaps } from "@/lib/googleMaps";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { abrirMapa3DNativo, ehMapa3DNativo } from "@/lib/mapa3d/mapa3d";
import { criarMapa3DWeb } from "@/lib/mapa3d/mapa3dWeb";

const Voltar = ICONE_DA_ACAO.voltar.web;

/**
 * @param {{
 *   cena: import("@/lib/mapa3d/cenaDo3D.js").CenaDo3D,
 *   onTocar: (toque: { areaId?: string, lat?: number, lng?: number }) => void,
 *   onFechar: () => void,
 *   onFalha: (motivo: string) => void,
 * }} props
 */
export default function Mapa3D({ cena, onTocar, onFechar, onFalha }) {
  const nativo = ehMapa3DNativo();
  const caixaRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const ouvintes = useRef({ onTocar, onFechar, onFalha });
  ouvintes.current = { onTocar, onFechar, onFalha };

  // A internet caiu com o 3D aberto: fecha e o mapa de sempre volta.
  useEffect(() => {
    const semInternet = () => ouvintes.current.onFalha("sem-internet");
    window.addEventListener("offline", semInternet);
    return () => window.removeEventListener("offline", semInternet);
  }, []);

  // App: o mapa 3D nativo, por cima do app.
  useEffect(() => {
    if (!nativo) return undefined;
    return abrirMapa3DNativo(cena, {
      aoTocar: (t) => ouvintes.current.onTocar(t),
      aoFechar: () => ouvintes.current.onFechar(),
      aoFalhar: (m) => ouvintes.current.onFalha(m),
    });
  }, [nativo, cena]);

  // Site: o mapa 3D do navegador aqui dentro.
  useEffect(() => {
    if (nativo) return undefined;
    let cancelado = false;
    /** @type {HTMLElement | null} */
    let mapa = null;
    (async () => {
      try {
        await loadGoogleMaps();
        const google = /** @type {any} */ (globalThis).google;
        const biblioteca = await google.maps.importLibrary("maps3d");
        if (cancelado || !caixaRef.current) return;
        mapa = criarMapa3DWeb(biblioteca, cena, (t) => ouvintes.current.onTocar(t));
        caixaRef.current.appendChild(mapa);
      } catch {
        if (!cancelado) ouvintes.current.onFalha("falha");
      }
    })();
    return () => {
      cancelado = true;
      mapa?.remove();
    };
  }, [nativo, cena]);

  // Site: Esc fecha, como as outras telas por cima.
  useEffect(() => {
    if (nativo) return undefined;
    const tecla = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === "Escape") ouvintes.current.onFechar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [nativo]);

  if (nativo) return null;
  return (
    <div className="mk-mapa-3d" data-testid="mapa-3d" role="dialog" aria-modal="true" aria-label="Mapa em 3D">
      <div ref={caixaRef} className="mk-mapa-3d__mapa" />
      <button type="button" className="mk-mapa-regua mk-mapa-3d__voltar" aria-label="Voltar ao mapa" title="Voltar ao mapa"
        data-testid="mapa-3d-voltar" onClick={() => ouvintes.current.onFechar()}>
        <Voltar size={22} aria-hidden />
      </button>
    </div>
  );
}
