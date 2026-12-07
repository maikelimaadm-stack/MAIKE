/**
 * Folha de ações nativa do iOS para escolher uma opção de uma lista. Fora do iOS não abre nada e devolve
 * `{ escolheu: false }`: quem chamou segue com o componente atual.
 */
import { Capacitor } from "@capacitor/core";
import { ActionSheet, ActionSheetButtonStyle } from "@capacitor/action-sheet";

/** @returns {boolean} */
export function ehIos() {
  try {
    return Capacitor.getPlatform() === "ios";
  } catch {
    return false;
  }
}

/**
 * @param {{ titulo?: string, opcoes: { valor: any, rotulo: string, destrutivo?: boolean }[], textoCancelar?: string }} p
 * @returns {Promise<{ escolheu: boolean, valor?: any }>}
 */
export async function escolherOpcaoNativaIos({ titulo, opcoes, textoCancelar } = /** @type {any} */ ({})) {
  if (!ehIos() || !Array.isArray(opcoes) || opcoes.length === 0) return { escolheu: false };
  try {
    const { index } = await ActionSheet.showActions({
      title: titulo,
      options: [
        ...opcoes.map((o) => ({
          title: o.rotulo,
          style: o.destrutivo ? ActionSheetButtonStyle.Destructive : ActionSheetButtonStyle.Default,
        })),
        { title: textoCancelar || "Cancelar", style: ActionSheetButtonStyle.Cancel },
      ],
    });
    if (typeof index !== "number" || index < 0 || index >= opcoes.length) return { escolheu: false };
    return { escolheu: true, valor: opcoes[index].valor };
  } catch {
    return { escolheu: false };
  }
}
