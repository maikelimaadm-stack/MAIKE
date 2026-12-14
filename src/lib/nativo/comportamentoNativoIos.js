/**
 * Ponto único: liga os controles do sistema no iPhone (área do relógio, seletor de data do sistema e vibração) e
 * pergunta ao app instalado o que ele sabe fazer (D-PROD-485). Diz também se a chave liga/desliga é a do aparelho
 * (D-PROD-486).
 * Fora do iOS não faz nada. Só coisa do aparelho (R14, D-PROD-461): nenhum visual próprio do iPhone.
 */
import { ehIos } from "./escolhaNativaIos.js";
import { ligarDataNativaIos } from "./dataNativaIos.js";
import { ligarHapticaIos } from "./hapticaIos.js";
import { ligarAreaSeguraIos } from "./areaSeguraIos.js";
import { ligarLinksExternosIos } from "./linksExternosIos.js";
import { conferirRecursosNativos } from "./abasNativasIos.js";

/**
 * D-PROD-486 — a chave liga/desliga podia ser a desenhada pelo motor da página no iPhone
 * (`<input type="checkbox" switch>`). D-PROD-521: no app do iPhone essa chave sumia ou saía em outro tamanho,
 * porque quem a pinta é o motor da página, não o nosso estilo. Agora vale sempre a chave da página, a mesma da web,
 * que já tem o desenho do sistema (trilho 51×31, bolinha 27px — D-PROD-502).
 * @returns {boolean}
 */
export function chaveDoSistemaDisponivel() {
  return false;
}

/** @returns {() => void} desliga */
export function ligarComportamentoNativoIos() {
  if (!ehIos() || typeof document === "undefined") return () => {};
  // Classe de escopo do CSS só do iPhone (src/styles/ios-nativo.css); o index.html já a põe antes do React.
  document.documentElement.classList.add("plataforma-ios");
  const desligar = [
    () => document.documentElement.classList.remove("plataforma-ios"),
    ligarAreaSeguraIos(document),
    ligarDataNativaIos(document),
    ligarHapticaIos(document),
    ligarLinksExternosIos(document),
  ];
  // D-PROD-485: o app instalado traz a lista de opções do sistema? (um app de antes dela não traz)
  conferirRecursosNativos();
  return () => desligar.forEach((f) => f());
}
