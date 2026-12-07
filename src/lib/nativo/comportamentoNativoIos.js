/** Ponto único: liga os comportamentos nativos do iOS (data nativa e hápticos). Fora do iOS não faz nada. */
import { ehIos } from "./escolhaNativaIos.js";
import { ligarDataNativaIos } from "./dataNativaIos.js";
import { ligarHapticaIos } from "./hapticaIos.js";

/** @returns {() => void} desliga */
export function ligarComportamentoNativoIos() {
  if (!ehIos() || typeof document === "undefined") return () => {};
  const desligar = [ligarDataNativaIos(document), ligarHapticaIos(document)];
  return () => desligar.forEach((f) => f());
}
