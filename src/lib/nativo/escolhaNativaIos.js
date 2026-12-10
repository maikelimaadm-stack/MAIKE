/**
 * Diz se a tela roda no app do iPhone/iPad. É a pergunta que as peças do aparelho (`src/lib/nativo/`) fazem antes
 * de chamar o sistema; fora dele, cada uma segue com o componente da página.
 *
 * D-PROD-495: a folha de ações do sistema (a folhinha clara no meio da tela) saiu do produto. Menu e escolha
 * abrem na folha da página, igual no app e no site: `FolhaDeMenu` e a lista inteira (`listaDoSistema.js`).
 */
import { Capacitor } from "@capacitor/core";

/** @returns {boolean} */
export function ehIos() {
  try {
    return Capacitor.getPlatform() === "ios";
  } catch {
    return false;
  }
}
