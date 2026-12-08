/**
 * Ponto único: liga os controles do sistema no iPhone (área do relógio, seletor de data do sistema e vibração).
 * Fora do iOS não faz nada. Só coisa do aparelho (R14, D-PROD-461): nenhum visual próprio do iPhone.
 */
import { ehIos } from "./escolhaNativaIos.js";
import { ligarDataNativaIos } from "./dataNativaIos.js";
import { ligarHapticaIos } from "./hapticaIos.js";
import { ligarAreaSeguraIos } from "./areaSeguraIos.js";

/** @returns {() => void} desliga */
export function ligarComportamentoNativoIos() {
  if (!ehIos() || typeof document === "undefined") return () => {};
  const desligar = [ligarAreaSeguraIos(document), ligarDataNativaIos(document), ligarHapticaIos(document)];
  return () => desligar.forEach((f) => f());
}
