/**
 * Ponto único: liga os controles do sistema no iPhone (área do relógio, seletor de data do sistema e vibração) e
 * pergunta ao app instalado o que ele sabe fazer (D-PROD-485).
 * Fora do iOS não faz nada. Só coisa do aparelho (R14, D-PROD-461): nenhum visual próprio do iPhone.
 */
import { ehIos } from "./escolhaNativaIos.js";
import { ligarDataNativaIos } from "./dataNativaIos.js";
import { ligarHapticaIos } from "./hapticaIos.js";
import { ligarAreaSeguraIos } from "./areaSeguraIos.js";
import { conferirRecursosNativos } from "./abasNativasIos.js";

/** @returns {() => void} desliga */
export function ligarComportamentoNativoIos() {
  if (!ehIos() || typeof document === "undefined") return () => {};
  const desligar = [ligarAreaSeguraIos(document), ligarDataNativaIos(document), ligarHapticaIos(document)];
  // D-PROD-485: o app instalado traz a lista de opções do sistema? (um app de antes dela não traz)
  conferirRecursosNativos();
  return () => desligar.forEach((f) => f());
}
