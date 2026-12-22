/**
 * ATIVIDADES-B — regras de tela do Modelo de processo (formulário e lista).
 *
 * "Vale para" usa as mesmas opções do Tipo de atividade. O dia previsto de cada etapa vem da função pura
 * `diasPrevistosDasEtapas` (a mesma conta do servidor).
 */

import { rotuloValePara } from "@/components/tipos-atividade/opcoesTipoAtividade";
import { t } from "@/lib/i18n";

export { VALE_PARA_OPCOES, VALE_PARA_PADRAO, rotuloValePara } from "@/components/tipos-atividade/opcoesTipoAtividade";

/** Os dias depois da etapa anterior vão de 0 a 365. */
export const DIAS_APOS_ANTERIOR_MIN = 0;
export const DIAS_APOS_ANTERIOR_MAX = 365;

/**
 * O tipo de atividade serve para um modelo com este "Vale para"? Modelo de PASTAGEM aceita tipo de PASTAGEM ou AMBOS;
 * de LAVOURA, LAVOURA ou AMBOS; modelo de AMBOS só aceita tipo de AMBOS.
 * @param {unknown} valeParaDoModelo
 * @param {unknown} valeParaDoTipo
 */
export const tipoServeParaModelo = (valeParaDoModelo, valeParaDoTipo) => {
  if (valeParaDoTipo === "AMBOS") return true;
  if (valeParaDoModelo === "AMBOS") return false;
  return valeParaDoTipo === valeParaDoModelo;
};

/**
 * Por que o tipo da etapa precisa ser trocado ("inativo", "não serve para Pastagem"), ou "" quando está certo.
 * @param {{ ativo?: boolean, vale_para?: string } | null | undefined} tipo
 * @param {string} valeParaDoModelo
 */
export const problemaDoTipoNaEtapa = (tipo, valeParaDoModelo) => {
  if (!tipo) return "";
  if (tipo.ativo === false) return t("activities.inativo", "inativo");
  if (!tipoServeParaModelo(valeParaDoModelo, tipo.vale_para)) return t("activities.naoServePara", "não serve para {{uso}}", { uso: rotuloValePara(valeParaDoModelo) });
  return "";
};

/**
 * Leva o número para dentro de 0..365 (texto vazio ou inválido vira 0).
 * @param {unknown} valor
 */
export const limitarDias = (valor) => {
  const n = Number(valor);
  if (!Number.isFinite(n)) return DIAS_APOS_ANTERIOR_MIN;
  return Math.min(DIAS_APOS_ANTERIOR_MAX, Math.max(DIAS_APOS_ANTERIOR_MIN, Math.trunc(n)));
};

/**
 * "50 dias", "1 dia", "0 dias".
 * @param {unknown} dias
 */
export const textoDosDias = (dias) => {
  const n = Number(dias);
  if (!Number.isFinite(n)) return "";
  return n === 1 ? t("activities.dia", "{{n}} dia", { n }) : t("activities.dias", "{{n}} dias", { n });
};
