/**
 * iOS: religa o mapa nativo do Google ao contêiner da página quando o Mapa Geral volta a ser exibido.
 *
 * O Mapa Geral fica montado e escondido (`display: none`, D-PROD-305). No iOS o GMSMapView vive dentro de um
 * WKChildScrollView do `<capacitor-google-map>`; o WebKit pode descartar/recriar esse scroll enquanto escondido e o
 * mapa aparece branco. `onDisplay` do plugin chama o `rebindTargetContainer` nativo (remendo
 * `scripts/app/remendar-google-maps.mjs`, marca "religar mapa iOS ao voltar").
 */
import { Capacitor } from "@capacitor/core";
import { pluginDoMapaGoogle } from "@/lib/mapaNativo/mapaGoogleNativo.js";

/** O WKChildScrollView pode ser recriado depois do layout: repete em alguns atrasos (ms). */
export const ATRASOS_RELIGAR_MS = [0, 150, 400];

/**
 * @param {any} mapa o `GoogleMap` do plugin (precisa de `id`)
 * @param {HTMLElement | null | undefined} elemento o `<capacitor-google-map>`
 * @returns {() => void} cancela os atrasos que ainda não rodaram
 */
export function religarMapaGoogleNoIos(mapa, elemento) {
  if (Capacitor.getPlatform() !== "ios" || !mapa?.id || !elemento) return () => {};
  const timers = ATRASOS_RELIGAR_MS.map((ms) =>
    setTimeout(() => {
      try {
        const r = elemento.getBoundingClientRect();
        if (!(r.width > 0) || !(r.height > 0)) return;
        Promise.resolve(
          pluginDoMapaGoogle().onDisplay({ id: mapa.id, mapBounds: { x: r.x, y: r.y, width: r.width, height: r.height } }),
        ).catch(() => {});
      } catch {
        /* plugin ausente ou elemento removido */
      }
    }, ms),
  );
  return () => timers.forEach((t) => clearTimeout(t));
}

/**
 * O canvas do MapLibre perdeu o contexto WebGL (o iOS faz isso com canvas escondido)?
 * @param {any} map
 * @returns {boolean}
 */
export function contextoWebGLPerdido(map) {
  try {
    const canvas = map?.getCanvas?.();
    if (!canvas) return false;
    const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
    if (gl && typeof gl.isContextLost === "function") return gl.isContextLost() === true;
  } catch {
    /* sem como saber: não recria */
  }
  return false;
}
