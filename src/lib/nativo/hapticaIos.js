/** Hápticos leves no iOS (só no iOS; fora dele não faz nada; erros são engolidos). */
import { textoEmPortugues } from "@/lib/i18n";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { ehIos } from "./escolhaNativaIos.js";

const seguro = (fn) => {
  if (!ehIos()) return Promise.resolve();
  try {
    return Promise.resolve(fn()).catch(() => {});
  } catch {
    return Promise.resolve();
  }
};

export const hapticaLeve = () => seguro(() => Haptics.impact({ style: ImpactStyle.Light }));
export const hapticaSelecao = () => seguro(() => Haptics.selectionChanged());
export const hapticaSucesso = () => seguro(() => Haptics.notification({ type: NotificationType.Success }));
/** D-PROD-568 (R16): a vibração de erro e a de atenção do sistema, ao avisar. */
export const hapticaErro = () => seguro(() => Haptics.notification({ type: NotificationType.Error }));
export const hapticaAviso = () => seguro(() => Haptics.notification({ type: NotificationType.Warning }));

/**
 * A vibração do aviso pelo tom (sucesso, erro, atenção); outro tom não vibra.
 * @param {string} tom
 */
export function hapticaDoAviso(tom) {
  if (tom === "success") return hapticaSucesso();
  if (tom === "error") return hapticaErro();
  if (tom === "warning") return hapticaAviso();
  return Promise.resolve();
}

export const ACAO = /^\s*(salvar|excluir|apagar|remover|confirmar|concluir|enviar|finalizar|registrar)/i;
const SELETOR_SELECAO = '[role="switch"],[role="checkbox"],input[type="checkbox"]';

/**
 * Clique (fase de captura): Salvar/Excluir/Apagar/Remover → leve; switch/checkbox → seleção.
 * @param {Document} [doc]
 * @returns {() => void} desliga
 */
export function ligarHapticaIos(doc = document) {
  if (!ehIos() || !doc) return () => {};
  const aoClicar = (e) => {
    const alvo = e.target;
    if (!alvo?.closest) return;
    if (alvo.closest(SELETOR_SELECAO)) {
      void hapticaSelecao();
      return;
    }
    const botao = alvo.closest('button,[role="button"]');
    if (!botao || botao.disabled || botao.getAttribute("aria-disabled") === "true") return;
    const texto = botao.getAttribute("aria-label") || botao.textContent || "";
    if (ACAO.test(textoEmPortugues(texto))) void hapticaLeve();
  };
  doc.addEventListener("click", aoClicar, true);
  return () => doc.removeEventListener("click", aoClicar, true);
}
