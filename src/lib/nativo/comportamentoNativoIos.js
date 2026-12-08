/** Ponto único: liga os comportamentos nativos do iOS (área segura + classe plataforma-ios, data nativa e hápticos). Fora do iOS não faz nada. */
import { ehIos } from "./escolhaNativaIos.js";
import { ligarDataNativaIos } from "./dataNativaIos.js";
import { ligarHapticaIos } from "./hapticaIos.js";
import { ligarAreaSeguraIos } from "./areaSeguraIos.js";
import "@/styles/ios-nativo.css"; // todas as regras sob html.plataforma-ios

/** @returns {() => void} desliga */
export function ligarComportamentoNativoIos() {
  if (!ehIos() || typeof document === "undefined") return () => {};
  const desligar = [ligarAreaSeguraIos(document), ligarDataNativaIos(document), ligarHapticaIos(document)];
  return () => desligar.forEach((f) => f());
}
