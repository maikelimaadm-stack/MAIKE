import { useAbrirDestino } from "@/components/makAutomacoes/useAbrirDestino";
import { destinoDoAviso } from "@/domain/makAutomacoes/avisos";
import { confirmar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";

/** Há mudança por guardar: pergunta antes de sair. @returns {Promise<boolean>} */
export const querSair = () => confirmar({ titulo: t("reports.sairSemGuardar", "Sair sem guardar?"), descricao: t("reports.sairSemGuardarNota", "As mudanças que ainda não foram guardadas se perdem."), textoConfirmar: t("common.sair", "Sair"), perigo: true });

/**
 * Da linha de uma lista ao registro dela, na tela dele (D-PROD-853). `null` quando o que a lista mostra não tem tela própria.
 * @param {{ empresaId: string, pendente: boolean, tipo: string|null|undefined }} p `pendente`: o relatório tem mudança por guardar; `tipo`: o que cada linha é
 * @returns {null|((registro: string) => Promise<void>)}
 */
export function useAbrirRegistro({ empresaId, pendente, tipo }) {
  const abrirDestino = useAbrirDestino();
  const para = (/** @type {string} */ id) => { const d = tipo ? destinoDoAviso({ registro_tipo: tipo, registro_id: id }, empresaId) : null; return d && d.tipo !== "propostas" ? d : null; };
  if (!para("x")) return null;
  return async (registro) => { const d = para(registro); if (d && (!pendente || (await querSair()))) abrirDestino(d); };
}
