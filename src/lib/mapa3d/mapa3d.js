/**
 * D-PROD-584 — onde o modo 3D do Mapa Geral roda.
 *
 * Site: o mapa 3D do navegador (Maps JavaScript API, biblioteca `maps3d`), com a mesma chave do mapa de hoje.
 * App: o mapa 3D nativo do Google (Maps 3D SDK), aberto por cima do app pelo plugin próprio "Mapa3D"
 * (Android: Mapa3DPlugin.java; iPhone: Mapa3D.swift, tela em SwiftUI). O 3D precisa de internet: sem sinal ele não
 * abre, e se a internet cai com ele aberto, ele fecha e o Mapa Geral de sempre volta.
 *
 * A pergunta pela plataforma aqui é o desenho do mapa nativo (R14, config/paridade-app-site.json): a cena, o toque e o
 * que acontece depois são os mesmos nos três.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";

import { getGoogleMapsApiKey, getGoogleMapsIosKey } from "@/config/runtimeConfig";

export const PLUGIN_MAPA_3D = "Mapa3D";

/** @type {any} */
let plugin = null;
const pluginDo3D = () => {
  if (!plugin) plugin = registerPlugin(PLUGIN_MAPA_3D);
  return plugin;
};

/** O 3D roda no mapa nativo do app (e não no navegador)? */
export function ehMapa3DNativo() {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** O botão 3D aparece? No app: o plugin está no app instalado (build novo). No site: a chave do Google existe. */
export function temMapa3D() {
  try {
    if (Capacitor.isNativePlatform()) return Capacitor.isPluginAvailable(PLUGIN_MAPA_3D);
    return getGoogleMapsApiKey() !== null;
  } catch {
    return false;
  }
}

/** Sem internet o 3D não abre (o Google não deixa guardar o 3D para usar sem sinal). */
export const estaSemInternet = () => typeof navigator !== "undefined" && navigator.onLine === false;

/**
 * Abre o 3D nativo por cima do app. Devolve a função que o fecha (e para de ouvir).
 * @param {import("./cenaDo3D.js").CenaDo3D} cena
 * @param {{ aoTocar: (toque: { areaId?: string, lat?: number, lng?: number }) => void, aoFechar: () => void, aoFalhar: (motivo: string) => void }} ouvintes
 */
export function abrirMapa3DNativo(cena, { aoTocar, aoFechar, aoFalhar }) {
  const p = pluginDo3D();
  /** @type {Array<Promise<{ remove: () => Promise<void> }>>} */
  const escutas = [
    p.addListener("toque", (/** @type {any} */ e) => aoTocar(e || {})),
    p.addListener("fechado", () => aoFechar()),
    p.addListener("falha", (/** @type {any} */ e) => aoFalhar(String(e?.motivo || "falha"))),
  ];
  let aberto = true;
  // Android lê a chave do AndroidManifest (segredo do build do APK); o iPhone recebe a dele aqui.
  Promise.resolve(p.abrir({ cena, chave: getGoogleMapsIosKey() || getGoogleMapsApiKey() || "" })).catch(
    (/** @type {any} */ erro) => {
      if (aberto) aoFalhar(String(erro?.message || "falha"));
    },
  );
  return () => {
    if (!aberto) return;
    aberto = false;
    for (const e of escutas) Promise.resolve(e).then((x) => x?.remove?.()).catch(() => {});
    Promise.resolve(p.fechar()).catch(() => {});
  };
}
