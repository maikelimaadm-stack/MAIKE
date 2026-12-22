import { t, textoEmPortugues } from "@/lib/i18n";
/** Evento do aviso "Não é possível excluir" — mostrado pelo MaikeAvisosHost (D-PROD-121). */
export const EVENTO_EXCLUSAO_BLOQUEADA = "maike:exclusao-bloqueada";

export function shouldShowDeleteDialog(message) {
  const text = textoEmPortugues(message).toLowerCase();
  return (
    text.includes("não é possível excluir") ||
    text.includes("registros vinculados") ||
    text.includes("registro vinculado") ||
    text.includes("possui ") ||
    text.includes("exclusão bloqueada") ||
    text.includes("não pode ser exclu") ||
    text.includes("não é possível excluir este")
  );
}

export function emitDeleteDialog(message, title = t("common.naoEPossivelExcluir", "Não é possível excluir")) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(EVENTO_EXCLUSAO_BLOQUEADA, {
      detail: {
        title,
        description: String(message || t("common.naoFoiPossivelConcluirAExclusao", "Não foi possível concluir a exclusão.")),
      },
    })
  );
}