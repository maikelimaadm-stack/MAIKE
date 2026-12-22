/**
 * D-PROD-693 — em que aparelho o sistema está rodando, num lugar só: app instalado, iPhone/iPad ou Android. Se o Capacitor
 * não responder, é o site.
 *
 * É outra pergunta que a largura da tela (`src/lib/tela/faixas.js`): use aqui só para o que depende do aparelho (um
 * plugin, uma peça do sistema), nunca para decidir o desenho.
 */
import { Capacitor } from "@capacitor/core";

/** Roda no app instalado (iPhone ou Android), e não no navegador? @returns {boolean} */
export function ehAppNativo() {
  try {
    return Capacitor.isNativePlatform() === true;
  } catch {
    return false;
  }
}

/** @param {"ios"|"android"} nome */
const plataformaEh = (nome) => {
  try {
    return Capacitor.getPlatform() === nome;
  } catch {
    return false;
  }
};

/** @returns {boolean} */
export const ehIos = () => plataformaEh("ios");

/** @returns {boolean} */
export const ehAndroid = () => plataformaEh("android");
