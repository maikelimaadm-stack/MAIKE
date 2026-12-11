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
 * D-PROD-486 — a chave liga/desliga pode ser a desenhada pelo aparelho? Só no app do iPhone, e só quando o motor da
 * página traz o controle de chave (`<input type="checkbox" switch>`). Em qualquer outro lugar vale a chave da página.
 * @returns {boolean}
 */
export function chaveDoSistemaDisponivel() {
  try {
    return ehIos() && typeof document !== "undefined" && "switch" in document.createElement("input");
  } catch {
    return false;
  }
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
